import {officialSite, officialAPI} from "./official-account.js";
import {siteSessions} from "./official-session.js";
import {startPairing, reviewPairing} from "./official-pairing.js";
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
  "pair-label": text("配對號碼", "Pairing number"),
  "pair-open": text("前往官方網站登入", "Open official sign-in"),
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
// whispers. The challenge only receives public inputs.
async function proof(key, action, binding) {
  const widget = document.createElement("iframe");
  widget.title = text("安全驗證", "Security check");
  widget.src = "./official-challenge.html";
  const ready = new Promise((resolve, reject) => {
    widget.onload = resolve;
    widget.onerror = reject;
  });
  byId(binding ? "cancel" : "next").before(widget);
  try {
    await ready;
    return await widget.contentWindow.loginChallenge(key, action, binding);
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
// or the official frame itself holds the credential channel.
// Never take a port, a claimed site name or an identity from the parent.
function bridge() {
  let site;
  function receive(event) {
    if (event.data?.state !== state) return;
    if (!site && event.source === parent && event.origin.startsWith("https://") && event.origin !== officialSite) {
      if (event.data.type === "resume") {
        window.removeEventListener("message", receive);
        void restore(event.origin, event.data.approval);
      } else if (event.data.type === "pair") {
        window.removeEventListener("message", receive);
        void pairFromGame(event.origin);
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

function showNumber(code, hint) {
  byId("pair").hidden = false;
  byId("pair-code").textContent = code;
  byId("pair-hint").textContent = hint;
}

// Home Screen apps may suspend this entire document while the official site
// is open. Check immediately on return, with at most one outstanding pickup.
async function pairFromGame(site) {
  const sessions = siteSessions(site);
  const link = byId("pair-open");
  let pair, timer, expiry, stopped = false, busy = false;
  prepare();
  document.body.classList.add("email-login");
  form.remove();
  section.hidden = false;
  byId("site").textContent = site;
  status.className = "info";
  status.textContent = text("正在準備官方登入頁…", "Preparing official sign-in…");
  parent.postMessage({type:"ready", state}, site);
  function stop() {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(expiry);
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("pageshow", check);
    window.removeEventListener("focus", check);
    link.removeAttribute("href");
    link.onclick = null;
  }
  function end(type) {
    stop();
    parent.postMessage({type,state},site);
  }
  function expire() {
    stop();
    byId("pair").hidden = true;
    status.className = "";
    status.textContent = text("配對已失效，請回到遊戲重新登入。", "Pairing expired. Return to the game and sign in again.");
    byId("cancel").textContent = text("回到遊戲", "Back to game");
    byId("cancel").onclick = () => end("cancelled");
  }
  byId("cancel").onclick = () => {
    if (stopped) return;
    pair?.cancel().catch(() => {});
    end("cancelled");
  };
  async function check() {
    if (stopped || busy || document.hidden) return;
    clearTimeout(timer);
    busy = true;
    try {
      const result = await pair.poll();
      if (stopped) return;
      if (result.status === "cancelled") return end("cancelled");
      if (result.status === "approved") {
        stop();
        byId("cancel").disabled = true;
        status.textContent = text("正在登入…", "Signing in…");
        await accept(site, sessions, result.session);
        main.remove();
        document.body.classList.remove("email-login");
        return;
      }
    } catch (error) {
      if (error.status === 410 && !stopped) return expire();
      if (stopped || (error.status && error.status < 500) || error.name === "OperationError") return end("unavailable");
      // Connectivity can lag behind visibilitychange after switching apps.
    } finally {
      busy = false;
    }
    if (!stopped) timer = setTimeout(check, 2000);
  }
  try {
    const {turnstileSiteKey} = await configuration();
    pair = await startPairing(site, sessions.available(), binding => proof(turnstileSiteKey,"pair_login",binding));
    if (stopped) return void pair.cancel().catch(() => {});
    expiry = setTimeout(expire, 300000);
    status.textContent = "";
    showNumber(pair.code, text("請在 5 分鐘內前往 ro.philforge.com，核對號碼後再登入。無須輸入號碼。",
      "Open ro.philforge.com within 5 minutes. Check that the numbers match. No typing required."));
    link.href = pair.url;
    link.hidden = false;
    link.onclick = () => {
      link.onclick = null;
      link.hidden = true;
      byId("pair-hint").textContent = text("請在官方頁面完成授權，再關閉該頁回到遊戲。遊戲會自動登入。",
        "Approve on the official site, then close it and return here to sign in automatically.");
      document.addEventListener("visibilitychange", check);
      window.addEventListener("pageshow", check);
      window.addEventListener("focus", check);
      timer = setTimeout(check, 2000);
    };
  } catch {
    if (!stopped) {
      status.className = "";
      status.textContent = text("暫時無法開啟官方登入頁，請稍後再試或改用 Email 驗證碼。", "Official sign-in is unavailable. Try again later or use an email code.");
      byId("cancel").textContent = text("回到遊戲", "Back to game");
    }
  }
}

async function pairOnOfficialSite() {
  window.opener = null;
  history.replaceState(null,"",location.pathname);
  prepare();
  status.textContent = retry;
  if (!/^[\w-]{43}$/.test(frameIndex)) return;
  status.className = "info";
  status.textContent = text("正在確認分站網址…", "Checking the site address…");
  try {
    const pairing = await reviewPairing(state, frameIndex);
    showNumber(pairing.code, text("確認分站網址與遊戲中的配對號碼都相符。若有人傳給你這個連結，請勿登入。",
      "Match the site and number with your game. Do not sign in through a link sent by someone else."));
    status.className = "";
    byId("allow").textContent = text("同意授權", "Allow access");
    review(null,pairing);
  } catch {
    status.className = "";
    status.textContent = text("連結已失效或無法連線，請關閉此頁並從遊戲重新登入。", "Link expired or unavailable. Close this page and start again in the game.");
  }
}

function review(port, {site, canRemember, finish}, byCode = false) {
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
      if (finish) byId("pair-hint").hidden = true;
      byId("cancel").focus({preventScroll:true});
      if (byCode || finish) window.scrollTo(0,0);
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
  async function decide(grant) {
    section.hidden = true;
    status.className = "info";
    status.textContent = text("正在連線…", "Connecting…");
    try {
      await finish(grant);
      byId("title").textContent = grant ? text("授權完成", "Access granted") : text("已取消登入", "Sign-in cancelled");
      status.textContent = text("請關閉此頁，回到主畫面的遊戲。", "Close this page and return to the game on your Home Screen.");
    } catch {
      status.className = "";
      status.textContent = retry;
      if (grant) await client.auth.signOut({scope:"local"}).catch(() => {});
    }
    session = null;
  }
  byId("cancel").onclick = async () => {
    risk.disabled = allow.disabled = byId("cancel").disabled = true;
    if (session) await client.auth.signOut({scope:"local"}).catch(() => {});
    if (finish) return decide(null);
    port.postMessage("cancel");
    if (!byCode) window.close();
  };
  allow.onclick = () => {
    if (!session || !risk.checked || allow.disabled) return;
    risk.disabled = allow.disabled = byId("cancel").disabled = true;
    const grant = {
      tokens:{access_token:session.access_token, refresh_token:session.refresh_token},
      remember:byId("remember").checked,
    };
    if (finish) return decide(grant);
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
    port.postMessage(grant);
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
  if (mode === "pair" && window === top) void pairOnOfficialSite();
}
