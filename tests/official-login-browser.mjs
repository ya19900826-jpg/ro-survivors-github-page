// Serve the real game, popup and hidden frame from distinct HTTPS origins.
// No browser requests, credentials or saves are sent to live services.
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {chromium,webkit} from "playwright";
import {guildDatabase} from "./fixtures/guild-db.mjs";
import {createPairingServer} from "../server/login-pairing/pairing.mjs";
import {officialSite, officialAPI} from "../ro-survivors-frontend-2026-12-02/official-account.js";
import {createWhisperIdentity,createWhisperTransport} from "../ro-survivors-frontend-2026-12-02/standalone-town-whisper.js";

const root = new URL("../ro-survivors-frontend-2026-12-02/", import.meta.url);
const fork = "https://fork.example.test";
const base = fork + "/ro-survivors-github-page/";
const second = "https://another.example.test";
const alice = {id:randomUUID(), handle:"fork_player", email:"player@example.test", aud:"authenticated"};
const bob = {id:randomUUID(), handle:"official_player"};
const applicant = {id:randomUUID(), handle:"applicant"};
const channels = new Map();
const db = guildDatabase([alice,bob,applicant], channels);
const jwt = part => Buffer.from(JSON.stringify(part)).toString("base64url");
const access = [jwt({alg:"HS256",typ:"JWT"}), jwt({sub:alice.id,exp:Math.floor(Date.now()/1000)+3600}),jwt("fixture")].join(".");
const refresh = randomUUID();
const password = "fixture-password";
const loginCode = "016824";
const mobileWebKit = process.argv.includes("--webkit-home");
const pairing = createPairingServer({verify:(proof,ip,binding) => proof === "fixture-pair_login-"+binding});
const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
let browser, saved, renewals = 0;
const errors = [], requests = [];
const townRoom = "ro-survivors-south-gate-v1";
const visitor = await createWhisperIdentity();
const tempMessages = [];
let sendTown, visit;
const gate = createWhisperTransport({
  id:visitor.id,identity:visitor,room:townRoom,online:()=>true,
  getPeer:id => visit?.id === id ? visit : undefined,
  sendInbox:async (_,payload) => {
    sendTown("broadcast",{type:"broadcast",event:"whisper",payload});
    return true;
  },
  onWhisper:({text})=>tempMessages.push(text),
});
async function verifyHomeScreen(context, usePassword) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.setViewportSize({width:355,height:724});
  await page.addInitScript(() => {
    if (window !== top) return;
    Object.defineProperty(navigator,"standalone",{value:true});
    window.open = () => { throw new Error("No popup in a Home Screen app"); };
  });
  await page.goto(base,{waitUntil:"domcontentloaded"});
  const start = page.getByRole("button",{name:usePassword ? "使用 RO Survivors 官方帳號登入" : "使用 Email 驗證碼登入"});
  const modal = page.locator("#official-whispers");
  const frame = page.frameLocator("#official-whispers iframe");
  const next = frame.locator("#next");
  const code = frame.locator('[name="code"]');
  // The official iframe is a new cross-origin input surface. Move the
  // pointer into it before clicking on desktop, and exercise taps on WebKit.
  async function activate(target) {
    if (mobileWebKit) return target.tap();
    await target.hover();
    await target.click();
  }
  const capture = async (name, target=page) => {
    if (!process.env.RO_HOME_PREVIEW) return;
    await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations===1)
      .map(a=>a.finished.catch(()=>{}))));
    await target.screenshot({path:process.env.RO_HOME_PREVIEW+"/"+name+".png",fullPage:target!==page});
  };
  await start.waitFor();
  await capture("home");
  if (!usePassword) {
    // Password pairing can roll out independently of the existing email path.
    await page.route(officialAPI+"/ro-login/v1/start",route=>route.fulfill({
      status:503,headers:{"access-control-allow-origin":officialSite},json:{},
    }));
    await page.getByRole("button",{name:"使用 RO Survivors 官方帳號登入"}).click();
    await frame.getByText(/暫時無法開啟官方登入頁/).waitFor();
    assert.equal(await frame.locator('input[type="password"]').count(),0);
    await activate(frame.locator("#cancel"));
    await modal.waitFor({state:"detached"});
  }
  await start.click();
  await frame.locator("#site").waitFor();
  assert.equal(await frame.locator("#site").textContent(),fork);
  assert.equal(await frame.locator('input[type="password"]').count(),0);
  if (usePassword) await frame.locator("#pair-open").waitFor();
  await activate(frame.locator("#cancel"));
  await modal.waitFor({state:"detached"});
  assert.deepEqual(requests,[]);
  await start.click();
  let remember;
  if (usePassword) {
    const open = frame.locator("#pair-open");
    async function follow() {
      const pending = context.waitForEvent("page",{timeout:10000});
      await activate(open);
      const official = await pending;
      official.setDefaultTimeout(12000);
      await official.setViewportSize({width:355,height:724});
      await official.locator("#signin").waitFor();
      assert.equal(official.url(),officialSite+"/authorize.html");
      assert.equal(await official.evaluate(()=>window.opener),null);
      assert.equal(await official.locator("#site").textContent(),fork);
      const number = await frame.locator("#pair-code").textContent();
      assert.match(number,/^\d{6}$/);
      assert.equal(await official.locator("#pair-code").textContent(),number);
      return official;
    }
    await open.waitFor();
    const expiredLink = await open.getAttribute("href");
    const declined = await follow();
    await declined.locator("#cancel").click();
    await declined.getByText("已取消登入",{exact:true}).waitFor();
    await declined.close();
    await modal.waitFor({state:"detached"});
    const replay = await context.newPage();
    await replay.goto(expiredLink);
    await replay.getByText(/連結已失效/).waitFor();
    assert.equal(await replay.locator("#signin").isVisible(),false);
    await replay.close();
    assert.deepEqual(requests,[]);
    await start.click();
    await open.waitFor();
    await capture("pair-link");
    const official = await follow();
    // A Home Screen WebView can be suspended through the entire approval.
    await frame.locator("body").evaluate(() => Object.defineProperty(document,"hidden",{value:true,configurable:true}));
    await capture("pair-password",official);
    await official.locator('[name="email"]').fill(alice.email);
    await official.locator('[name="password"]').fill(password);
    await official.locator("#next").click();
    await official.locator("#consent").waitFor();
    assert.deepEqual(requests,["token"]);
    remember = await official.locator("#remember").isChecked();
    assert.ok(!await official.locator("#risk").isChecked() && await official.locator("#allow").isDisabled());
    assert.equal(await page.evaluate(() => Boolean(window.gamePort)),false);
    await capture("pair-consent",official);
    await official.locator("#risk").check();
    await official.locator("#allow").click();
    await official.getByText("授權完成",{exact:true}).waitFor();
    await capture("pair-done",official);
    await official.close();
    await page.bringToFront();
    assert.equal(await page.evaluate(() => Boolean(window.gamePort)),false);
    await frame.locator("body").evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    });
  } else {
    await frame.locator('[name="email"]').fill(alice.email);
    await next.click();
    await code.waitFor();
    assert.deepEqual(requests,["otp","otp"]);
    await capture("code");
    // A short viewport leaves the form scrollable while the keyboard is open.
    await page.setViewportSize({width:355,height:370});
    await page.waitForFunction(()=>document.getElementById("official-whispers").clientHeight<=window.visualViewport.height);
    await code.fill("333333");
    await next.click();
    await frame.getByText(/驗證碼錯誤/).waitFor();
    await page.setViewportSize({width:355,height:724});
    assert.equal(await page.evaluate(() => Boolean(window.gamePort)),false);
    await code.fill(loginCode);
    await next.click();
    await frame.locator("#consent").waitFor();
    remember = await frame.locator("#remember").isChecked();
    assert.ok(!await frame.locator("#risk").isChecked() && await frame.locator("#allow").isDisabled());
    assert.equal(await page.evaluate(() => Boolean(window.gamePort)),false);
    await capture("consent");
    await frame.locator("#risk").check();
    await frame.locator("#allow").click();
  }
  await page.locator("#charselect:not(.hidden)").waitFor({timeout:30000});
  await modal.waitFor({state:"hidden"});
  assert.ok(!requests.includes(usePassword ? "otp" : "token"));
  assert.equal(await page.evaluate(() => Boolean(window.gamePort)),true);
  const outer = await page.evaluate(()=>JSON.stringify([responses,document.body.innerText,localStorage,sessionStorage]));
  for (const secret of [password,loginCode,alice.email,access,refresh,"verifier","decision","ticket"]) assert.ok(!outer.includes(secret));
  await capture("signed-in");
  if (await page.locator(".phone-save").isVisible()) await page.locator(".phone-save").click();
  await page.locator("#save-friends").click();
  await page.locator("#friends-lists [data-whisper]").first().click();
  await frame.locator("#friend-message").waitFor();
  assert.equal(await frame.locator("#signin").count(),0);
  await frame.locator("#guild-whisper-close").click();
  await modal.waitFor({state:"hidden"});
  if (remember) {
    await page.reload({waitUntil:"domcontentloaded"});
    await page.locator("#charselect:not(.hidden)").waitFor({timeout:30000});
    assert.equal(requests.filter(r=>r==="verify").length,usePassword ? 0 : 2);
    assert.equal(requests.filter(r=>r==="token").length,usePassword ? 1 : 0);
  }
  if (await page.locator(".phone-save").isVisible() && !await page.locator("#save-cloud").isVisible())
    await page.locator(".phone-save").click();
  await page.locator("#save-cloud").click();
  await page.locator("#cloud-save").getByRole("button",{name:"登出",exact:true}).click();
  await modal.waitFor({state:"detached"});
  await page.close();
  db.setOffline(alice,true);
  saved = undefined;
  requests.length = 0;
  console.log("Home Screen login passed without opener, including",usePassword ? "password pairing" : "OTP", "consent, private whispers and sign-out.");
}

async function run() {
  db.befriend(alice,bob);
  const p_lease = db.rpc("ro_cloud_claim",bob,{p_device:randomUUID()}).lease_id;
  const identity = await createWhisperIdentity();
  assert.ok(db.rpc("ro_friend_presence",bob,{p_lease,p_peer:identity.id,p_key:identity.publicKey,p_place:"select"}));
  const contact = db.rpc("ro_town_contact",bob,{p_peer:randomUUID()});
  function act(p_action, p_data) {
    assert.equal(db.rpc("ro_guild_action",bob,{p_action,p_data}),"ok");
  }
  act("claim",{contact});
  act("create",{value:"跨站公會",emblem:1});
  const member_id = db.rpc("ro_guild_snapshot",bob).guild.member_id;
  act("invite",{member_id,value:alice.handle});
  browser = mobileWebKit ? await webkit.launch() : await chromium.launch({...(existsSync(chrome) ? {executablePath:chrome} : {}),
    args:["--enable-unsafe-swiftshader"]});
  const context = await browser.newContext({viewport:{width:390,height:740},locale:"zh-TW",reducedMotion:"reduce",serviceWorkers:"block",
    isMobile:mobileWebKit,hasTouch:mobileWebKit});
  context.on("page", page => {
    page.on("pageerror", error => { errors.push(error.message); console.error(error); });
    if (process.env.DEBUG_LOGIN) page.on("console", msg => {
      if (["error","warning"].includes(msg.type())) console.error(msg.text().slice(0,180));
    });
  });
  await context.routeWebSocket("**/*", ws => {
    if (!ws.url().includes("/realtime/")) { ws.onMessage(()=>{}); return; }
    assert.ok(ws.url().startsWith("wss://supabase.xaidating.com/realtime/"));
    ws.onMessage(raw => {
      // Public movement and chat use binary broadcasts, not account RPCs.
      if (typeof raw !== "string") return;
      const packet = JSON.parse(String(raw));
      const [join,ref,topic,event,payload] = Array.isArray(packet) ? packet :
        [packet.join_ref,packet.ref,packet.topic,packet.event,packet.payload];
      const send = (type, body, seq = null) => ws.send(JSON.stringify(Array.isArray(packet)
        ? [join,seq,topic,type,body] : {join_ref:join,ref:seq,topic,event:type,payload:body}));
      if (topic === "realtime:"+townRoom) {
        const roster = meta => send("presence_state",{[visitor.id]:{metas:[{
          ...meta,id:visitor.id,name:"主站旅人",whisperKey:visitor.publicKey,phx_ref:"town-guest",v:1,map:"prt_fild08",
        }]}});
        send("phx_reply",{status:"ok",response:{}},ref);
        if (event === "phx_join" && !payload.config.presence.key) roster({});
        if (event === "presence" && payload.event === "track") {
          visit = payload.payload;
          roster(visit);
        }
        return;
      } else if (topic.startsWith("realtime:"+townRoom+":inbox:")) {
        if (event === "phx_join") sendTown = send;
      }
      else if (event === "phx_join" && topic !== "realtime:"+townRoom+":chat-v1") {
        assert.equal(topic,"realtime:ro-play:" + alice.id);
        assert.equal(payload.config.private,true);
        channels.set(alice.id,send);
      }
      send("phx_reply",{status:"ok",response:{}},ref);
    });
    ws.onClose(() => channels.delete(alice.id));
  });
  let released = false;
  // WebKit also routes blob: URLs for the local packed startup assets.
  await context.route(/^https?:/, async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === "https://challenges.cloudflare.com" && url.pathname === "/turnstile/v0/api.js") {
      assert.equal(new URL(req.frame().url()).pathname,"/official-challenge.html");
      return route.fulfill({contentType:"application/javascript",body:
        'window.turnstile={render(_,opts){ opts.callback("fixture-"+opts.action+(opts.cData ? "-"+opts.cData : "")); return 1; },remove(){}};'});
    }
    if (url.origin === officialSite || req.url().startsWith(base) || url.origin === second) {
      const name = decodeURIComponent(url.pathname.slice(url.origin === fork ? new URL(base).pathname.length : 1)) || "index.html";
      const file = new URL(name,root);
      if (!file.href.startsWith(root.href) || !existsSync(file)) return route.abort();
      return route.fulfill({path:fileURLToPath(file)});
    }
    if (url.origin !== officialAPI) return route.abort();
    if (url.pathname.startsWith("/ro-login/v1/")) {
      const body = req.postData();
      const headers = req.headers();
      assert.equal(headers.origin,officialSite);
      assert.equal(headers.authorization,undefined);
      assert.equal(headers.cookie,undefined);
      for (const secret of [password,alice.email,access,refresh]) assert.ok(!body?.includes(secret));
      const result = await fetch("http://127.0.0.1:"+pairing.address().port+url.pathname,{
        method:req.method(),body,headers:{origin:headers.origin,"content-type":"application/json","x-ro-client-ip":"127.0.0.1"},
      });
      return route.fulfill({status:result.status,body:await result.text(),headers:{
        "access-control-allow-origin":officialSite,"access-control-allow-methods":"POST","access-control-allow-headers":"content-type",
        "content-type":"application/json",
      }});
    }
    const name = url.pathname.split("/").at(-1);
    if (req.method() === "OPTIONS") return route.fulfill({status:204,headers:{
      "access-control-allow-origin":officialSite,"access-control-allow-headers":req.headers()["access-control-request-headers"],
      "access-control-allow-methods":"GET,POST,PATCH,PUT,DELETE",
    }});
    const body = req.postDataJSON();
    if (url.pathname.includes("/events/")) {
      if (name === "whisper") {
        assert.equal(req.headers().origin,officialSite);
        void gate.receive(body);
      }
      return route.fulfill({status:202,headers:{"access-control-allow-origin":req.headers().origin}});
    }
    requests.push(name);
    const reply = json => route.fulfill({json,headers:{"access-control-allow-origin":officialSite}});
    assert.equal(req.headers().origin,officialSite);
    if (name === "otp") {
      assert.equal(body.email,alice.email);
      assert.equal(body.create_user,false);
      assert.equal(url.searchParams.get("redirect_to"),"https://xaidating.com/auth/callback?client=ro-survivors");
      assert.equal(body.gotrue_meta_security.captcha_token,"fixture-otp");
      if (requests.length===1) return route.fulfill({status:429,json:{},headers:{
        "access-control-allow-origin":officialSite,"access-control-expose-headers":"x-sb-error-code",
        "x-sb-error-code":"mail_challenge_required",
      }});
      assert.equal(body.gotrue_meta_security.extra_captcha_token,"fixture-confirm_otp");
      return reply({});
    }
    if (name === "verify") {
      assert.equal(body.type,"email");
      assert.equal(body.email,alice.email);
      if (body.token!==loginCode) return route.fulfill({status:403,json:{message:"Invalid code"},headers:{"access-control-allow-origin":officialSite}});
      return reply({access_token:access,refresh_token:refresh,expires_in:3600,user:alice});
    }
    if (name === "token") {
      if (url.searchParams.get("grant_type") === "refresh_token") {
        assert.equal(body.refresh_token,refresh);
        renewals++;
      } else {
        assert.equal(req.frame(),req.frame().page().mainFrame());
        assert.equal(new URL(req.frame().url()).origin,officialSite);
        assert.equal(body.email,alice.email);
        assert.equal(body.password,password);
      }
      return reply({access_token:access,refresh_token:refresh,expires_in:3600,user:alice});
    }
    assert.equal(req.headers().authorization,"Bearer " + access);
    if (name === "user") return reply(alice);
    if (name === "ro_cloud_release") {
      released = true;
      db.setOffline(alice,true);
    }
    if (name === "logout" || name === "ro_cloud_release") return reply(true);
    if (name === "ro_player_profiles") {
      assert.equal(url.searchParams.get("owner_id"),"eq." + alice.id);
      return reply([{owner_id:alice.id,handle:alice.handle}]);
    }
    if (name === "ro_cloud_commit") {
      saved = {save:body.p_save,revision:randomUUID(),updated_at:new Date().toISOString()};
      return reply({revision:saved.revision,updated_at:saved.updated_at});
    }
    if (name === "ro_cloud_saves") return reply(saved ? [saved] : []);
    // An in-flight roster refresh can arrive after logout releases the lease.
    // Model PostgREST's permission denial instead of crashing the test server.
    if (released && name === "ro_guild_snapshot") return route.fulfill({
      status:403,headers:{"access-control-allow-origin":officialSite},json:{code:"42501",message:"lease_required"},
    });
    const response = db.rpc(name,alice,body);
    if (name === "ro_cloud_claim") released = false;
    if (name === "ro_cloud_claim" && saved) response.head = {revision:saved.revision,updated_at:saved.updated_at};
    return reply(response);
  });
  await context.addInitScript(() => {
    if (window !== top || !location.hostname.endsWith(".example.test")) return;
    window.responses = [];
    window.addEventListener("message", event => {
      if (event.origin !== "https://ro.philforge.com") return;
      window.responses.push(event.data);
      if (event.data.type === "authorized") {
        window.gamePort = event.ports[0];
        window.gamePort.addEventListener("message", e => window.responses.push(e.data));
      }
    });
  });
  await verifyHomeScreen(context,true);
  await verifyHomeScreen(context,false);
  assert.deepEqual(errors,[]);
  if (mobileWebKit) return;
  let page = await context.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(base,{waitUntil:"domcontentloaded"});
  const loginButton = () => page.getByRole("button",{name:"使用 RO Survivors 官方帳號登入"});
  let login = loginButton();
  await login.waitFor();
  assert.equal(await page.locator("#sp-login-panel input").count(),0);
  await page.locator("#sp-register-tab").click();
  await page.getByRole("button",{name:"前往官方網站註冊"}).waitFor();
  await page.locator("#sp-login-tab").click();
  await page.evaluate(() => { window.originalOpen = window.open; window.open = () => null; });
  for (const keyboard of [false,true]) {
    await login.click();
    await page.locator("#cloud-save-status").getByText(/彈出式視窗/).waitFor();
    await page.getByRole("button",{name:"使用 Email 驗證碼登入"}).click();
    const emailFrame = page.frameLocator("#official-whispers iframe");
    await emailFrame.getByRole("button",{name:"寄送驗證碼"}).waitFor();
    const cancel = emailFrame.getByRole("button",{name:"取消",exact:true});
    if (keyboard) {
      await cancel.focus();
      await cancel.press("Enter");
    } else {
      await cancel.hover();
      await cancel.click();
    }
    await page.locator("#official-whispers").waitFor({state:"detached"});
  }
  await page.evaluate(() => { window.open = window.originalOpen; });
  async function start() {
    const pending = page.waitForEvent("popup");
    await login.click();
    const popup = await pending;
    await popup.locator("#site").waitFor({timeout:10000});
    assert.equal(new URL(popup.url()).origin,officialSite);
    assert.equal(await popup.locator("#site").textContent(),new URL(page.url()).origin);
    return popup;
  }
  const cancelled = await start();
  // Only the embedded official document can provide the grant. Neither an
  // unsolicited parent message nor a copied popup URL should sign us in.
  await page.evaluate(() => {
    const state = document.querySelector('iframe[src*="authorize"]').src.split("/").at(-1);
    const {port1,port2} = new MessageChannel();
    window.postMessage({type:"authorized",state,id:"wrong"}, location.origin, [port2]);
    port1.close();
  });
  const standalone = await context.newPage();
  await standalone.goto(cancelled.url());
  assert.equal(await standalone.locator("#signin").isVisible(),false);
  await standalone.close();
  if (process.env.RO_SIGNIN_PREVIEW) await cancelled.screenshot({path:process.env.RO_SIGNIN_PREVIEW});
  await cancelled.locator("#cancel").click();
  await page.locator("iframe[src*='authorize']").waitFor({state:"detached"});
  assert.deepEqual(requests,[]);
  async function review() {
    const popup = await start();
    await popup.locator('[name="email"]').fill(alice.email);
    await popup.locator('[name="password"]').fill(password);
    await popup.locator("#next").click();
    await popup.locator("#allow").waitFor({timeout:10000});
    assert.equal(await popup.locator("#consent input[type=checkbox]").count(),2);
    assert.equal(await popup.locator("#permissions").textContent(),"分站可能獲得以下權限：");
    assert.equal(await popup.getByRole("checkbox",{name:"我已了解從分站登入的風險",exact:true}).isChecked(),false);
    assert.ok(await popup.locator("#allow").isDisabled());
    assert.equal(await popup.locator("#saves").textContent(),"讀取與更新玩家資料、雲端存檔。");
    assert.equal(await popup.locator("#friends").textContent(),"查看及管理好友。");
    assert.equal(await popup.locator("#guilds").textContent(),"建立、加入或退出公會。");
    assert.equal(await page.evaluate(() => Boolean(window.gamePort)),false);
    return popup;
  }
  async function approve(popup) {
    await popup.locator("#risk").check();
    assert.ok(await popup.locator("#allow").isEnabled());
    await popup.locator("#allow").click();
  }
  const refused = await review();
  assert.deepEqual(requests,["token"]);
  await refused.locator("#cancel").click();
  await page.locator("iframe[src*='authorize']").waitFor({state:"detached"});
  assert.deepEqual(requests,["token","logout"]);
  requests.length = 0;
  const popup = await review();
  assert.deepEqual(requests,["token"]);
  assert.ok(await popup.locator("#remember").isChecked());
  if (process.env.RO_LOGIN_PREVIEW) await popup.screenshot({path:process.env.RO_LOGIN_PREVIEW, fullPage:true});
  await popup.locator("#risk-label").click();
  assert.ok(await popup.locator("#allow").isEnabled());
  await popup.locator("#risk").uncheck();
  assert.ok(await popup.locator("#allow").isDisabled());
  await approve(popup);
  await page.locator("#charselect:not(.hidden)").waitFor({timeout:30000});
  await page.locator("#save-friends").click();
  await page.locator("#friends-lists").getByText(bob.handle,{exact:false}).first().waitFor();
  const modal = page.locator("#official-whispers");
  const inbox = page.frameLocator("#official-whispers iframe");
  const received = [];
  const friend = db.rpc("ro_friend_snapshot",bob).contacts[0];
  assert.ok(friend.presence,"Official document published the fork player's presence");
  const peer = {id:friend.presence.id,whisperKey:friend.presence.key,name:alice.handle};
  function transport(room,deliver) {
    return createWhisperTransport({id:identity.id,identity,room,getPeer:id => id === peer.id ? peer : null,
      online:()=>true,sendInbox:async (_,packet) => deliver(packet),onWhisper:({text}) => received.push(text)});
  }
  const friendScope = {p_lease,p_request:friend.request_id};
  const direct = transport("ro-friends",p_packet=>db.rpc("ro_friend_packet",bob,{...friendScope,p_packet}));
  let members;
  channels.set(bob.id,(_,{payload}) => {
    if (payload.packet) void (payload.kind==="guild_whisper" ? members : direct).receive(payload.packet);
  });
  const first = "這是主站送來的密語";
  const reply = "收到！等等一起去南門吧";
  const privateGuild = "從公會成員名單傳來的密語";
  const draft = "尚未送出的私人草稿";
  async function whisper(channel,scope,p_body) {
    assert.ok((await channel.send(peer,p_body,"message",{
      deliver:async (_,p_packet) => db.rpc("ro_whisper_send",bob,{...scope,p_packet,p_body}),
    })).ok,"Private receipt returned to sender");
  }
  await whisper(direct,friendScope,first);
  await page.locator("#friends-lists [data-whisper][data-unread]").click();
  await inbox.getByText(first,{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.querySelector("#official-whispers iframe").contentDocument),null);
  await inbox.locator("#friend-message").fill(reply);
  await inbox.getByRole("button",{name:"傳送",exact:true}).click();
  await inbox.getByText("已送達",{exact:true}).waitFor();
  assert.deepEqual(received,[reply]);
  await inbox.locator("#friend-message").fill(draft);
  if (process.env.RO_INBOX_PREVIEW) await page.screenshot({path:process.env.RO_INBOX_PREVIEW});
  await inbox.locator("#guild-whisper-back").click();
  await modal.waitFor({state:"hidden"});
  assert.equal(await page.locator("#friends-lists [data-unread]").count(),0);
  await page.locator("#friends-close").click();
  assert.ok((await direct.send(peer,{type:"invite",inviteId:randomUUID(),code:"ABC234",expiresAt:Date.now()+40000},"party")).ok);
  await page.locator("#friend-notice").getByText(/官方|official_player/).waitFor();
  await page.locator("#save-guild").click();
  const guild = page.locator("#game-guild");
  await guild.getByRole("button",{name:"接受",exact:true}).click();
  await guild.getByText("公會 Lv.1",{exact:true}).waitFor();
  assert.equal(db.rpc("ro_guild_snapshot",alice).guild.name,"跨站公會");
  act("chat",{member_id,value:"主站來訊"});
  await page.waitForFunction(() => responses.some(m => m.type === "broadcast" && m.event === "guild"));
  const guildScope = {p_lease,p_sender:member_id,p_target:db.rpc("ro_guild_snapshot",alice).guild.member_id};
  members = transport("ro-guild-whispers",p_packet=>db.rpc("ro_guild_whisper",bob,{...guildScope,p_packet}));
  await whisper(members,guildScope,privateGuild);
  await guild.locator('[data-page="members"][data-unread]').click();
  await guild.locator("[data-whisper][data-unread]").click();
  await inbox.getByText(privateGuild,{exact:true}).waitFor();
  await inbox.getByText(first,{exact:true}).waitFor();
  assert.equal(await inbox.locator("#guild-message").inputValue(),draft);
  await inbox.locator("#guild-whisper-close").click();
  await modal.waitFor({state:"hidden"});
  await guild.waitFor({state:"hidden"});
  const beforePrivacy = requests.length;
  await page.evaluate(thread => {
    const probes = ["ro_whisper_history","ro_whisper_send","ro_friend_presence","ro_friend_packet","ro_guild_whisper","ro_guild_application_packet"];
    probes.forEach((name,i) => gamePort.postMessage({id:112000+i,operation:"rpc",value:{name,args:{p_thread:thread}}}));
    gamePort.postMessage({id:112006,operation:"social",value:{action:"message",thread,value:"not authorized"}});
  },friend.whisper_id);
  await page.waitForFunction(() => responses.filter(m=>m.id>=112000 && m.id<=112006).length===7);
  assert.ok(await page.evaluate(() => responses.filter(m=>m.id>=112000 && m.id<=112006)
    .every(m=>m.result?.error?.code==="game_request_failed" || m.result?.data===false)));
  assert.ok(!requests.slice(beforePrivacy).some(name=>name.includes("whisper")));
  assert.ok(!await page.evaluate(() => responses.some(m=>m.payload?.packet)));
  console.log("Friend and guild whispers, drafts and history stay inside the official origin.");
  await page.locator("#btn-create").click();
  await page.locator("#cc-name").fill("ForkHero");
  await page.locator("#cc-ok").click();
  await page.waitForFunction(() => document.querySelector("#pb-name").textContent === "fork_player");
  await page.locator("#save-cloud").click();
  assert.equal(await page.getByRole("button",{name:/設定.*密碼/}).count(),0);
  await page.evaluate(() => {
    gamePort.postMessage({id:123456,operation:"rpc",value:{name:"ro_war_admin_pass"}});
    gamePort.postMessage({id:123457,operation:"auth"});
  });
  await page.waitForFunction(() => responses.filter(m => m.id >= 123456 && m.result?.error).length === 2);
  assert.ok(!requests.includes("ro_war_admin_pass"));
  const aliceMember = db.rpc("ro_guild_snapshot",alice).guild.member_id;
  async function setNotice(id,value) {
    await page.evaluate(({id,p_data}) => gamePort.postMessage({id,operation:"rpc",value:{
      name:"ro_guild_action",args:{p_action:"notice",p_data},
    }}),{id,p_data:{member_id:aliceMember,value}});
    await page.waitForFunction(id => responses.some(m => m.id === id),id);
    return page.evaluate(id => responses.find(m => m.id === id).result,id);
  }
  assert.deepEqual(await setNotice(123458,"會員公告"),{data:"denied"});
  act("transfer",{member_id,target:aliceMember});
  assert.deepEqual(await setNotice(123459,"分站公告"),{data:"ok"});
  assert.equal(db.rpc("ro_guild_snapshot",bob).guild.notice,"分站公告");
  const exposed = await page.evaluate(() => JSON.stringify([responses,localStorage,sessionStorage,document.body.innerText]));
  for (const secret of [access,refresh,password,alice.email,alice.id,first,reply,privateGuild,draft]) assert.ok(!exposed.includes(secret));
  await page.locator("#cloud-save").getByRole("button",{name:"登出",exact:true}).click();
  await page.locator("iframe[src*='authorize']").waitFor({state:"detached"});
  assert.ok(requests.includes("ro_cloud_release"));
  assert.ok(requests.includes("logout"));
  assert.ok(JSON.stringify(saved).includes("ForkHero"));
  const firstId = await page.evaluate(() => responses.find(m => m.type === "authorized").id);
  await page.goto(second + "/",{waitUntil:"domcontentloaded"});
  await login.waitFor();
  await page.locator("#sp-guest-tab").click();
  await page.locator("#sp-play.ready").click({timeout:30000});
  await page.locator("#save-guild").click();
  await guild.getByRole("button",{name:"前往登入"}).click();
  const otherLogin = await review();
  await approve(otherLogin);
  await guild.getByText("公會 Lv.1",{exact:true}).waitFor();
  await page.locator("#guild-close").click();
  await page.locator("#slot-info .n").getByText("ForkHero").waitFor();
  assert.ok(requests.includes("ro_cloud_saves"));
  assert.notEqual(await page.evaluate(() => responses.find(m => m.type === "authorized").id),firstId);
  const marker = "ro-survivors.official-approval.v1";
  const approval = await page.evaluate(key => localStorage.getItem(key),marker);
  assert.ok(approval);
  const authCalls = () => requests.filter(name => name === "token" || name === "logout").length;
  const before = authCalls();
  await page.reload({waitUntil:"domcontentloaded"});
  await page.locator("#slot-info .n").getByText("ForkHero").waitFor();
  assert.equal(authCalls(),before);
  assert.equal(await page.evaluate(() => Boolean(window.gamePort)),true);
  await page.locator("#save-friends").click();
  await page.locator("#friends-lists [data-whisper]").click();
  await inbox.getByText(privateGuild,{exact:true}).waitFor();
  assert.equal(await inbox.locator("#friend-message").inputValue(),"");
  await inbox.locator("#guild-whisper-close").click();
  await modal.waitFor({state:"hidden"});
  assert.deepEqual(await setNotice(123460,"更新公告"),{data:"ok"});
  assert.equal(db.rpc("ro_guild_snapshot",bob).guild.notice,"更新公告");
  console.log("Guild management follows the current role and works after reload without a new prompt.");
  // Application chat is optional on deployments without the guild extension.
  if (existsSync(new URL("standalone-guild-application-network.js",root))) {
    const applicantLease = db.rpc("ro_cloud_claim",applicant,{p_device:randomUUID()}).lease_id;
    const candidate = await createWhisperIdentity();
    assert.ok(db.rpc("ro_friend_presence",applicant,{p_lease:applicantLease,p_peer:candidate.id,p_key:candidate.publicKey,
      p_place:"select",p_name:"ApplicantHero",p_look:{job:"swordsman",gender:"m"}}));
    assert.equal(db.rpc("ro_guild_action",applicant,{p_action:"apply",p_data:{value:"跨站公會"}}),"ok");
    await page.locator("#save-guild").click();
    await guild.locator('[data-page="members"]').click();
    await guild.locator(".guild-application [data-whisper]").waitFor();
    const application = db.rpc("ro_guild_snapshot",alice).application_contacts[0];
    const scope = {p_lease:applicantLease,p_application:application.application_id,p_reviewer:application.reviewer_id};
    let reviewer;
    const notes = [];
    const applicationInbox = createWhisperTransport({
      id:candidate.id,identity:candidate,room:"ro-guild-application:"+scope.p_application+":"+scope.p_reviewer,
      getPeer:id => reviewer?.id === id ? reviewer : null,online:()=>true,
      sendInbox:async (_,p_packet) => db.rpc("ro_guild_application_packet",applicant,{...scope,p_packet}),
      onWhisper:({text})=>notes.push(text),
      onInspect:({data})=>{
        if (data.type === "request") void applicationInbox.send(reviewer,{
          type:"profile",requestId:data.requestId,profile:{level:21,jobLevel:5,stats:{},gear:[],talents:{}},
        },"inspect");
      },
    });
    channels.set(applicant.id,(_,{payload})=>{
      if (!payload.packet) return;
      reviewer={id:payload.packet.from,whisperKey:payload.key};
      void applicationInbox.receive(payload.packet);
    });
    await page.evaluate(({application_id,reviewer_id,presence})=>gamePort.postMessage({
      id:115001,operation:"social",value:{action:"applicant",id:application_id,reviewer:reviewer_id,peer:presence.id},
    }),application);
    await page.waitForFunction(()=>responses.some(m=>m.id===115001),null,{timeout:12000});
    assert.equal(await page.evaluate(()=>responses.find(m=>m.id===115001).result.data?.profile?.level),21);
    await guild.locator(".guild-application [data-whisper]").click();
    const question="這週能參加公會戰嗎？", confirmation="星期六可以";
    await inbox.locator("#guild-message").fill(question);
    await inbox.locator("#guild-message").press("Enter");
    await inbox.getByText("已送達",{exact:true}).waitFor();
    assert.deepEqual(notes,[question]);
    assert.ok((await applicationInbox.send(reviewer,confirmation)).ok);
    await inbox.getByText(confirmation,{exact:true}).waitFor();
    const appData = await page.evaluate(()=>JSON.stringify([responses,localStorage,sessionStorage,document.body.innerText]));
    for (const secret of [question,confirmation]) assert.ok(!appData.includes(secret));
    await inbox.locator("#guild-whisper-close").click();
    await guild.waitFor({state:"hidden"});
    applicationInbox.close();
    console.log("Application whispers work in both directions without exposing them to the fork.");
  }
  await page.locator("#pb-exit").click();
  await page.locator("#sp-guest-tab").click();
  await page.locator("#sp-guest-panel").waitFor();
  await page.locator("#sp-login-tab").click();
  await page.locator("#slot-info .n").getByText("ForkHero").waitFor();
  assert.equal(authCalls(),before);
  const foreign = await context.newPage();
  await foreign.addInitScript(({key,value}) => {
    if (window === top) localStorage.setItem(key,value);
  },{key:marker,value:approval});
  await foreign.goto(base,{waitUntil:"domcontentloaded"});
  await foreign.locator("#sp-login-panel .primary:enabled").waitFor();
  assert.equal(await foreign.evaluate(key => localStorage.getItem(key),marker),null);
  await foreign.close();
  // Simulate an expired access token, then close the tab and open a new
  // one after the old device's play lease has expired.
  const bridge = page.frames().find(frame => frame.url().startsWith(officialSite + "/authorize.html#bridge/"));
  await bridge.evaluate(id => {
    const key = Object.keys(localStorage).find(k => k.endsWith(":" + id));
    const session = JSON.parse(localStorage.getItem(key));
    session.expires_at = 1;
    localStorage.setItem(key,JSON.stringify(session));
  },approval);
  await page.close();
  db.setOffline(alice,true);
  page = await context.newPage();
  login = loginButton();
  await page.goto(second + "/",{waitUntil:"domcontentloaded"});
  await page.locator("#slot-info .n").getByText("ForkHero").waitFor({timeout:15000}).catch(async error => {
    console.error("Restore diagnostics",requests.slice(-12),renewals,await page.evaluate(key => [
      Boolean(localStorage.getItem(key)), document.querySelector("#cloud-save-status")?.innerText,
      document.querySelector("#cloud-device")?.innerText,document.querySelector("#charselect")?.className,
    ],marker));
    throw error;
  });
  assert.equal(renewals,1);
  assert.equal(authCalls(),before + 1);
  assert.equal(await page.evaluate(key => localStorage.getItem(key),marker),approval);
  const storage = await page.evaluate(() => JSON.stringify([localStorage,sessionStorage]));
  for (const secret of [access,refresh,password,alice.email,alice.id]) assert.ok(!storage.includes(secret));
  console.log("A fresh tab renewed the official session. Another site could not use a copy of the approval reference.");
  await page.locator("#save-cloud").click();
  await page.locator("#cloud-save").getByRole("button",{name:"登出",exact:true}).click();
  await page.locator("iframe[src*='authorize']").waitFor({state:"detached"});
  assert.equal(await page.evaluate(key => localStorage.getItem(key),marker),null);
  // A stale or copied marker is insufficient after the official frame signs out.
  await page.evaluate(({key,value}) => localStorage.setItem(key,value),{key:marker,value:approval});
  await page.reload({waitUntil:"domcontentloaded"});
  await login.waitFor();
  await page.locator("#sp-login-panel .primary:enabled").waitFor();
  assert.equal(await page.evaluate(() => Boolean(window.gamePort)),false);
  assert.equal(await page.evaluate(key => localStorage.getItem(key),marker),null);
  const temporary = await review();
  await temporary.locator("#remember").uncheck();
  await approve(temporary);
  await page.locator("#slot-info .n").getByText("ForkHero").waitFor();
  await page.reload({waitUntil:"domcontentloaded"});
  await login.waitFor();
  assert.equal(await page.evaluate(() => Boolean(window.gamePort)),false);
  // A browser that denies storage to the embedded origin still supports
  // explicit, temporary login. The popup explains why it cannot remember.
  db.setOffline(alice,true);
  await context.addInitScript(() => {
    if (window !== top && location.origin === "https://ro.philforge.com") {
      Object.defineProperty(window,"localStorage",{get() { throw new DOMException("Denied","SecurityError"); }});
    }
  });
  const restricted = await review();
  assert.ok(await restricted.locator("#remember").isDisabled());
  assert.ok(!await restricted.locator("#remember").isChecked());
  await approve(restricted);
  await page.locator("#slot-info .n").getByText("ForkHero").waitFor();
  assert.equal(await page.evaluate(key => localStorage.getItem(key),marker),null);
  await page.locator("#btn-town").click();
  await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:45000});
  await page.locator("#loading").waitFor({state:"hidden"});
  if (await page.locator("#chat-toggle").isVisible()) await page.locator("#chat-toggle").click();
  await page.locator("#chat-tabs .whisper").click();
  const townUI = page.frameLocator("#official-whispers iframe");
  await townUI.locator("#town-contacts").getByText(/主站旅人/).click();
  const townText = "南門臨時訊息", answer = "南門回信";
  await townUI.locator("#guild-message").fill(townText);
  await townUI.locator("#guild-message").press("Enter");
  await townUI.getByText("已送達",{exact:true}).waitFor({timeout:10000});
  assert.deepEqual(tempMessages,[townText]);
  await townUI.locator("#guild-whisper-close").click();
  await page.locator("#official-whispers").waitFor({state:"hidden",timeout:4500});
  const delivery = await gate.send(visit,answer);
  if (!delivery.ok) console.error("Town delivery failed",delivery,requests.slice(-8),await page.evaluate(()=>
    responses.slice(-8).map(m=>[m.type,m.result?.error?.code,m.result?.data===true,!!m.counts?.["town-whispers"]?.length])));
  assert.ok(delivery.ok);
  await page.locator("#chat-tabs .whisper.new").waitFor({timeout:5000});
  await page.locator("#chat-input").fill("/r ");
  await townUI.getByText(answer,{exact:true}).waitFor({timeout:5000});
  if (process.env.RO_TOWN_INBOX_PREVIEW) await page.screenshot({path:process.env.RO_TOWN_INBOX_PREVIEW});
  await townUI.locator("#guild-message").press("Escape");
  await page.locator("#official-whispers").waitFor({state:"hidden",timeout:4500});
  await page.locator("#chat-input").fill("/w ");
  await townUI.locator("#town-contacts").getByText(/主站旅人/).waitFor({timeout:5000});
  await townUI.locator("#town-whispers > header button").press("Enter");
  await page.locator("#official-whispers").waitFor({state:"hidden",timeout:4500});
  await page.locator(".town-player-name").first().press("Enter",{timeout:6000});
  await page.locator('[data-town-party="whisper"]').click();
  await townUI.getByText(answer,{exact:true}).waitFor({timeout:5000});
  const outer = await page.evaluate(()=>JSON.stringify([responses,document.body.innerText,localStorage,sessionStorage]));
  for (const secret of [townText,answer]) assert.ok(!outer.includes(secret));
  console.log("Temporary south-gate whispers stay in the official frame across tabs, commands and the player menu.");
  assert.deepEqual(errors,[]);
  console.log("Official login passed across HTTPS origins, including consent, private realtime, shared PostgreSQL friends and guilds, save, revocation and permission limits.");
}
try {
  await new Promise(resolve => pairing.listen(0,"127.0.0.1",resolve));
  await run();
} finally {
  pairing.close();
  gate.close();
  await browser?.close();
  db.close();
}
