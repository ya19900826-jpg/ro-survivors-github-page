import {officialSite, officialAPI} from "./official-account.js";
import {siteSessions} from "./official-session.js";
import {serveGame} from "./official-game-access.js";
import {createOfficialInbox} from "./official-inbox.js";
import {createClient} from "./vendor/supabase-client.js";

const [mode, state, frameIndex] = location.hash.slice(1).split("/");
const byId = id => document.getElementById(id);
const main = document.querySelector("main");
const section = document.querySelector("section");
const form = byId("signin");
const status = byId("status");
const zh = navigator.language.startsWith("zh");
const text = (chinese, english) => zh ? chinese : english;
const retry = text("無法連線，請關閉視窗並從分站重試。", "Could not connect. Close this window and try again from the game.");
const permission = {
  title: text("官方帳號登入", "Official account sign-in"),
  "site-label": text("要求連線的分站", "Site requesting access"),
  password: text("密碼", "Password"),
  next: text("登入並查看權限", "Sign in to review access"),
  help: text("前往主站註冊或重設密碼", "Register or reset your password on the main site"),
  permissions: text("分站可能獲得以下權限：", "This site may be able to do the following"),
  saves: text("讀取與更新玩家資料、雲端存檔。", "Read and update your player profile and cloud saves."),
  friends: text("查看及管理好友。", "View and manage friends."),
  guilds: text("建立、加入或退出公會。", "Create, join or leave guilds."),
  persistence: text("在此瀏覽器保持登入，下次開啟這個分站時自動連線。共用裝置請取消勾選。", "Stay signed in on this browser. This site can reconnect automatically. Uncheck on shared devices."),
  warning: text("只授權你信任的分站。分站可能保留遊戲資料。可在「雲端存檔」登出。", "Only allow sites you trust. They can retain game data. Sign out in Cloud Save to end access."),
  "risk-label": text("我已了解從分站登入的風險", "I understand the risks of signing in through this site."),
  allow: text("同意並回到分站", "Allow and return to game"),
  cancel: text("取消", "Cancel"),
};

async function configuration() {
  const response = await fetch("./cloud-save-config.json", {redirect:"error", signal:AbortSignal.timeout(10000)});
  const config = await response.json();
  if (!response.ok || config.supabaseUrl !== officialAPI) throw new Error("Wrong game service");
  return config;
}

// Keep third-party scripts out of the document that holds the session and
// whispers. The short-lived challenge document only receives a public key.
async function proof(key, action) {
  const widget = document.createElement("iframe");
  widget.title = text("安全驗證", "Security check");
  widget.src = "./official-challenge.html";
  const ready = new Promise((resolve, reject) => {
    widget.onload = resolve;
    widget.onerror = reject;
  });
  byId("next").before(widget);
  try {
    await ready;
    return await widget.contentWindow.emailChallenge(key, action);
  } finally {
    widget.remove();
  }
}

async function officialClient(refresh, saved, config) {
  const {publishableKey, turnstileSiteKey} = config ?? await configuration();
  async function request(url, options) {
    const send = (init, ms = 15000) => fetch(url, {...init, redirect:"error", credentials:"omit", signal:AbortSignal.timeout(ms)});
    const response = await send(options);
    // The mail guard can require a second proof before consuming the first.
    if (response.status !== 429 || new URL(url).pathname !== "/auth/v1/otp" ||
        response.headers.get("x-sb-error-code") !== "mail_challenge_required") return response;
    const body = JSON.parse(options.body);
    body.gotrue_meta_security.extra_captcha_token = await proof(turnstileSiteKey, "confirm_otp");
    return send({...options, body:JSON.stringify(body)}, 21000);
  }
  return createClient(officialAPI, publishableKey, {
    auth:{persistSession:Boolean(saved), autoRefreshToken:refresh, detectSessionInUrl:false,
      storageKey:saved?.key ?? "ro-grant-" + state},
    global:{fetch:request},
  });
}

async function connectGame(site, client, user, remembered) {
  const owner = user.id;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(site + "/" + owner));
  const id = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  if (remembered && !remembered.active()) throw new Error("Session changed");
  const game = new MessageChannel();
  const detach = serveGame(game.port1, client, owner, {
    remembered, createInbox:options => createOfficialInbox({...options, client}),
  });
  remembered?.watch(detach);
  client.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT" || (session && session.user.id !== owner)) {
      remembered?.forget();
      queueMicrotask(detach);
    }
  });
  window.addEventListener("pagehide", () => detach("pagehide"), {once:true});
  parent.postMessage({type:"authorized", state, id, approval:remembered?.id}, site, [game.port2]);
}

async function accept(site, sessions, {tokens, remember}) {
  const saved = remember === true && sessions.available() ? sessions.create() : null;
  const client = await officialClient(true, saved);
  const {data, error} = await client.auth.setSession(tokens);
  if (error || !data.user || data.user.is_anonymous) throw new Error("Login failed");
  sessions.forgetPrevious();
  const remembered = saved?.activate() ? saved : null;
  await connectGame(site, client, data.user, remembered);
}

// A reload uses the previously approved site's own session. The parent can
// only supply the ID returned on approval, never credentials or permissions.
async function restore(site, approval) {
  const saved = siteSessions(site).restore(approval);
  const missing = () => parent.postMessage({type:"missing", state}, site);
  if (!saved) return missing();
  try {
    const client = await officialClient(true, saved);
    const {data, error} = await client.auth.getUser();
    if (!saved.active()) return missing();
    if (error || !data.user || data.user.is_anonymous) {
      if (error && (!error.status || error.status >= 500 || error.status === 429)) throw error;
      saved.forget();
      saved.clearSession();
      return missing();
    }
    await connectGame(site, client, data.user, saved);
  } catch {
    // A transient failure must not erase a valid session.
    parent.postMessage({type:"unavailable", state}, site);
  }
}

// One binding to the immediate top-level page. Only the official window
// (password) or the official frame itself (email) holds the credential channel.
// Never take a port, a claimed site name or an identity from the parent.
function bridge() {
  let site;
  function receive(event) {
    if (event.data?.state !== state) return;
    if (!site && event.source === parent && event.origin.startsWith("https://") && event.origin !== officialSite) {
      if (event.data.type === "resume") {
        window.removeEventListener("message", receive);
        void restore(event.origin, event.data.approval);
      } else if (event.data.type === "email") {
        window.removeEventListener("message", receive);
        startReview(event.origin);
      } else if (event.data.type === "attach") {
        site = event.origin;
      }
      return;
    }
    if (!site || event.origin !== officialSite || event.data.type !== "offer" ||
        !event.source || event.source === parent || event.source.top !== event.source ||
        event.source.opener !== parent) return;
    window.removeEventListener("message", receive);
    startReview(site, event.source);
  }
  window.addEventListener("message", receive);
}

function startReview(site, popup) {
  const sessions = siteSessions(site);
  const {port1, port2} = new MessageChannel();
  port1.onmessage = async ({data}) => {
    port1.onmessage = null;
    if (data === "cancel") {
      port1.close();
      return parent.postMessage({type:"cancelled", state}, site);
    }
    try {
      await accept(site, sessions, data);
      if (!popup) {
        form.reset();
        byId("account").textContent = "";
        main.remove();
        document.body.classList.remove("email-login");
      }
      port1.postMessage("done");
    } catch {
      port1.postMessage("failed");
      if (!popup) parent.postMessage({type:"unavailable", state}, site);
    }
    port1.close();
  };
  const info = {type:"review", state, site, canRemember:sessions.available()};
  if (popup) popup.postMessage(info, officialSite, [port2]);
  else {
    prepare();
    review(port2, info, true);
  }
  parent.postMessage({type:"ready", state}, site);
}

function review(port, {site, canRemember}, byCode = false) {
  const risk = byId("risk");
  const allow = byId("allow");
  risk.onchange = () => { allow.disabled = !risk.checked; };
  byId("site").textContent = site;
  byId("remember").checked = canRemember;
  byId("remember").disabled = !canRemember;
  if (!canRemember) byId("persistence").textContent = text("瀏覽器限制網站儲存，這次只能在此頁面登入。", "Browser storage is restricted. Sign-in is available for this page only.");
  section.hidden = false;
  status.textContent = "";
  const email = form.elements.email;
  const code = form.elements.code;
  const next = byId("next");
  const change = byId("change-email");
  let client, session, config, sentTo;
  function codeStep(address) {
    sentTo = address;
    email.readOnly = Boolean(address);
    change.hidden = code.disabled = byId("code-label").hidden = !address;
    code.value = "";
    next.textContent = address ? permission.next : text("寄送驗證碼", "Send code");
    status.classList.toggle("info", Boolean(address));
    status.textContent = address ? text("請輸入信件中的登入驗證碼。", "Enter the code from your email.") : "";
  }
  if (byCode) {
    document.body.classList.add("email-login");
    form.elements.password.closest("label").remove();
    byId("help").remove();
    byId("code-text").textContent = text("Email 驗證碼", "Email code");
    change.textContent = text("更換信箱或重新寄送", "Change email or resend");
    change.onclick = () => { codeStep(); email.focus(); };
    codeStep();
  }
  form.onsubmit = async event => {
    event.preventDefault();
    if (next.disabled) return;
    change.disabled = next.disabled = true;
    status.classList.remove("info");
    status.textContent = "";
    try {
      config ??= await configuration();
      client ??= await officialClient(false, null, config);
      if (byCode && !sentTo) {
        const address = email.value.trim();
        email.readOnly = true;
        let captchaToken;
        try {
          captchaToken = await proof(config.turnstileSiteKey, "otp");
        } catch {
          status.textContent = text("安全驗證未完成，請重試或用瀏覽器開啟分站。", "Security check failed. Retry or open the site in your browser.");
          return;
        }
        const {error} = await client.auth.signInWithOtp({
          email:address, options:{shouldCreateUser:false, emailRedirectTo:config.emailRedirectTo, captchaToken},
        });
        if (error) {
          status.textContent = error.status === 429
            ? text("寄送次數過多，請稍後再試。", "Too many requests. Try again later.")
            : text("無法寄送驗證碼，請確認信箱已註冊後再試。", "Could not send a code. Check your registered email.");
          return;
        }
        codeStep(address);
        code.focus();
        return;
      }
      const {data, error} = byCode
        ? await client.auth.verifyOtp({type:"email", email:sentTo, token:code.value.trim()})
        : await client.auth.signInWithPassword({email:email.value.trim(), password:form.elements.password.value});
      if (error || !data.session) {
        status.textContent = error?.status === 429
          ? text("登入次數過多，請稍後再試。", "Too many attempts. Try again later.")
          : byCode ? text("驗證碼錯誤或已過期，請重新輸入。", "Invalid or expired code. Try again.")
          : text("無法登入，請檢查信箱和密碼。", "Could not sign in. Check your email and password.");
        return;
      }
      session = data.session;
      risk.checked = false;
      allow.disabled = true;
      byId("account").textContent = session.user.email;
      form.hidden = true;
      byId("title").textContent = text("允許分站使用遊戲帳號？", "Allow this site to use your game account?");
      byId("consent").hidden = false;
      byId("cancel").focus({preventScroll:true});
      if (byCode) window.scrollTo(0,0);
    } catch {
      status.textContent = retry;
    } finally {
      if (byCode) {
        email.readOnly = Boolean(sentTo);
        code.value = "";
      } else form.elements.password.value = "";
      change.disabled = next.disabled = false;
    }
  };
  byId("cancel").onclick = async () => {
    risk.disabled = allow.disabled = byId("cancel").disabled = true;
    if (session) await client.auth.signOut({scope:"local"}).catch(() => {});
    port.postMessage("cancel");
    if (!byCode) window.close();
  };
  allow.onclick = () => {
    if (!session || !risk.checked) return;
    risk.disabled = allow.disabled = byId("cancel").disabled = true;
    status.textContent = text("正在連線…", "Connecting…");
    const timeout = setTimeout(() => { status.textContent = retry; }, 20000);
    port.onmessage = ({data}) => {
      clearTimeout(timeout);
      if (data === "done") {
        if (!byCode) window.close();
      } else status.textContent = retry;
    };
    // Both ends of this port belong to the official origin. Only the
    // embedded document persists a session, never the game site.
    port.postMessage({
      tokens:{access_token:session.access_token, refresh_token:session.refresh_token},
      remember:byId("remember").checked,
    });
    session = null;
  };
}

function prepare() {
  document.documentElement.lang = zh ? "zh-Hant" : "en";
  for (const [id, label] of Object.entries(permission)) byId(id).textContent = label;
  document.title = "RO Survivors · " + permission.title;
  main.hidden = false;
}

function login() {
  prepare();
  status.textContent = retry;
  if (!window.opener || !/^\d{1,4}$/.test(frameIndex)) return;
  const frame = window.opener.frames[Number(frameIndex)];
  if (!frame) return;
  status.textContent = text("正在確認分站網址…", "Checking the site address…");
  function offer() { frame.postMessage({type:"offer", state}, officialSite); }
  function stop() {
    window.removeEventListener("message", receive);
    clearInterval(timer);
    clearTimeout(timeout);
  }
  function receive(event) {
    if (event.origin !== officialSite || event.source !== frame || event.data?.type !== "review" ||
        event.data.state !== state || !event.ports[0]) return;
    stop();
    window.opener = null;
    review(event.ports[0], event.data);
  }
  const timer = setInterval(offer, 300);
  const timeout = setTimeout(() => { stop(); status.textContent = retry; }, 15000);
  window.addEventListener("message", receive);
  offer();
}

if (location.origin === officialSite && /^[a-f0-9-]{36}$/.test(state)) {
  if (mode === "bridge" && window !== top && parent === top) bridge();
  if (mode === "login" && window === top) login();
}
