import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {existsSync,readFileSync} from "node:fs";
import {chromium} from "playwright";
import {townRealtimeFixture} from "./fixtures/town-realtime.mjs";
import {createPartyServer} from "../server/party-server.mjs";

import {createLedger} from "./fixtures/guild-war-ledger.mjs";
import {encodeGuildPixels,loadGuildEncoder} from "../ro-survivors-frontend-2026-12-02/standalone-guild-emblem-editor.js";
let warSeed=193,warOffset=0;
const warEpoch=Date.now();
// The green diamond's fallback is red. A green flag proves custom pixels
// reached the shared texture for both players.
const crest=new Uint8ClampedArray(64*64*4);
for(let y=0;y<64;y++)for(let x=0;x<64;x++){
  const d=Math.abs(x-32)+Math.abs(y-32);
  if(d<=30)crest.set(d>26?[29,55,112,255]:d<=11?[255,228,100,255]:[10,170,95,255],4*(y*64+x));
}
const pixels=process.argv.includes("--war") ? encodeGuildPixels(crest,await loadGuildEncoder(
  readFileSync(new URL("../ro-survivors-frontend-2026-12-02/vendor/webp/webp_enc.wasm",import.meta.url)))) : null;
const war = process.argv.includes("--war") ? {
  pixels,
  arena:createLedger({
    owner:{id:"prior",name:"守城旅團",emblem:5,pixels},
    reportProgress:report=>guildDB.reportProgress(report),
    now:()=>600000+Date.now()-warEpoch+warOffset,random:()=>war.potionFixture?0:((warSeed=warSeed*16807%2147483647)/2147483647),
  },true),
  redeem(token){
    const user=guildDB.redeem(token);
    // Keep distinct redeemed seats but group the two clients for the healing round.
    return user&&war.potionFixture?{...user,guild:"potion-fixture",name:"同會測試",emblem:1}:user;
  },
  advance(ms){warOffset+=ms;},
  nextHour(){warOffset+=3600000;}
} : null;
const battle = createPartyServer({guildWar:war});
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0", "--party-server", await battle.listen()], {
  cwd: new URL("../", import.meta.url),
});
const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const alice = {id: randomUUID(), handle: "alice_hero", email: "alice@example.test", token: "friend-test-alice"};
const bob = {id: randomUUID(), handle: "bob_hero", display_name: "波利騎士", email: "bob@example.test", token: "friend-test-bob"};
const newcomer = {id: randomUUID(), handle: null, email: "new@example.test", token: "friend-test-new"};
const novice = {id: randomUUID(), handle: null, email: "novice@example.test", token: "guild-test-novice"};
const recruit = {id: randomUUID(), handle: "recruit", email: "recruit@example.test", token: "guild-test-recruit"};
const accounts = [alice, bob, newcomer, novice, recruit];
const errors = [];
let browser;
let relationship;
const town = await townRealtimeFixture();
const contacts = new Map();
const leases = new Map();
const saves = new Map();
const room = "friends-isolated-test";
const channels = new Map();
const activity = new Map();
let guildDB;

function notify(from, to, kind) {
  const visit = contacts.get(to);
  if (!visit) return;
  const send = channels.get(to.id);
  assert.ok(send);
  send("broadcast", {type: "broadcast", event: "friend", payload: {
    request: relationship.id, kind, handle: from.handle, peer: contacts.get(from)?.peer, to: visit.peer,
  }});
}

function stateFor(account) {
  if (!relationship) return "available";
  if (relationship.accepted) return "friend";
  return relationship.sender === account.id ? "outgoing" : "incoming";
}

function answerRpc(name, account, args) {
  if (name === "ro_mail_list") return {total:0,waiting:0,items:[]};
  if (guildDB && (name.startsWith("ro_guild_") || name.startsWith("ro_whisper_") || name.startsWith("ro_friend_") || name === "ro_town_contact" || name === "ro_town_friend")) {
    return guildDB.rpc(name, account, args);
  }
  const peer = account === alice ? bob : alice;
  const handle = args.player_handle?.toLowerCase();
  const status = stateFor(account);
  if (name === "ro_cloud_claim") {
    if (guildDB) {
      // The simulated save commit below owns the revision, even on renewals.
      const claim = guildDB.rpc(name, account, args);
      leases.set(account,claim.lease_id);
      return {...claim, head: saves.get(account)?.head ?? null};
    }
    if (!leases.has(account)) leases.set(account, randomUUID());
    return {lease_id: leases.get(account), head: saves.get(account)?.head ?? null};
  }
  if (name === "ro_cloud_commit") {
    const head = {revision: randomUUID(), updated_at: new Date().toISOString()};
    saves.set(account, {head, save: args.p_save});
    return head;
  }
  if (name === "ro_cloud_release") { activity.delete(account); return true; }
  if (name === "ro_friend_presence") {
    assert.equal(args.p_lease,leases.get(account));
    if (!args.p_place) activity.delete(account);
    else activity.set(account,{name:args.p_name,place:args.p_place,id:args.p_peer,key:args.p_key,look:args.p_look});
    return true;
  }
  if (name === "ro_friend_packet") {
    const packet = args.p_packet, sender = activity.get(account);
    if (status !== "friend" || args.p_request !== relationship.id || packet.to !== activity.get(peer)?.id) return false;
    assert.equal(packet.from,sender.id);
    assert.equal(args.p_lease,leases.get(account));
    assert.ok(!JSON.stringify(packet).includes("跨場景測試"));
    channels.get(peer.id)?.("broadcast",{type:"broadcast",event:"friend",payload:{
      kind:"packet",request:relationship.id,handle:account.handle,display_name:account.display_name,key:sender.key,name:sender.name,look:sender.look,packet,
    }});
    return true;
  }
  if (name === "ro_town_contact") {
    if (args.p_leave) { contacts.delete(account); return null; }
    assert.ok(account.handle);
    const ticket = randomUUID();
    contacts.set(account, {peer: args.p_peer, ticket});
    return ticket;
  }
  if (name === "ro_town_friend") {
    const target = contacts.get(peer);
    assert.equal(args.p_contact, target.ticket);
    assert.equal(args.p_peer, target.peer);
    if (!args.p_send || status !== "available") return status;
    return answerRpc("ro_request_friend", account, {player_handle: peer.handle});
  }
  if (name === "ro_friend_snapshot") {
    const live = activity.get(peer);
    const presence = live && {id:live.id,key:live.key,place:live.place,name:live.name,...contacts.get(peer)};
    return {player_id:account.handle,display_name:account.display_name ?? null,
      contacts:relationship ? [{handle:peer.handle,display_name:peer.display_name ?? null,status,request_id:relationship.id,
      ...(status === "friend" ? {presence:presence ?? null} : {})}] : []};
  }
  if (name === "ro_find_friend") {
    if (handle === account.handle) return {handle, status: "self"};
    return handle === peer.handle ? {handle, display_name:peer.display_name ?? null, status} : null;
  }
  if (name === "ro_request_friend") {
    assert.equal(handle, peer.handle);
    if (!relationship) {
      relationship = {id: randomUUID(), sender: account.id, accepted: false};
      notify(account, peer, "incoming");
    }
    return stateFor(account);
  }
  assert.equal(name, "ro_change_friend");
  assert.equal(args.request_id_to_change, relationship.id);
  if (args.friend_action === "accept" && status === "incoming") {
    relationship.accepted = true;
    notify(account, peer, "accepted");
    return true;
  }
  if ((args.friend_action === "reject" && status === "incoming")
    || (args.friend_action === "cancel" && status === "outgoing")
    || (args.friend_action === "remove" && status === "friend")) {
    notify(account, peer, {cancel: "cancelled", reject: "rejected", remove: "removed"}[args.friend_action]);
    relationship = undefined;
    return true;
  }
  return false;
}

async function device(url, viewport, hasTouch=false) {
  const context = await browser.newContext({viewport, hasTouch, locale: "zh-TW", reducedMotion: "reduce", serviceWorkers: "block"});
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await context.grantPermissions(["local-network-access"]);
  await page.route(url, async route => {
    const response = await route.fetch();
    const headers = response.headers();
    headers["content-security-policy"] = headers["content-security-policy"].replace("connect-src 'self'", "connect-src 'self' " + town.address);
    await route.fulfill({response, headers});
  });
  await page.route("**/standalone-town-config.json", route => route.fulfill({json: {
    room, supabaseUrl: "https://town.example.test", publishableKey: "sb_publishable_town",
  }}));
  // Keep the normal Auth client and isolate only the town transport.
  await page.route("**/standalone-town-network.js", async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: (await response.text()).replace("./vendor/supabase-client.js", "./fixture-town.js")});
  });
  await page.route("**/fixture-town.js", route => route.fulfill({contentType: "text/javascript", body: town.vendorSource}));
  await page.route("**/cloud-save-config.json", route => route.fulfill({json: {
    supabaseUrl: new URL("friend-api/", url).href, publishableKey: "sb_publishable_test",
    friendsEnabled: true, saveProtection: true, townFriendsEnabled: true, guildsEnabled: !!guildDB,
  }}));
  // The game reuses the authenticated device channel for private notifications.
  await page.routeWebSocket("**/realtime/v1/websocket*", ws => {
    let owner, listener;
    const leave = () => { if (channels.get(owner) === listener) channels.delete(owner); };
    ws.onClose(leave);
    ws.onMessage(raw => {
      const packet = JSON.parse(String(raw));
      const [join, ref, topic, event, payload] = Array.isArray(packet) ? packet
        : [packet.join_ref, packet.ref, packet.topic, packet.event, packet.payload];
      const send = (kind, body, seq = null) => ws.send(JSON.stringify(Array.isArray(packet)
        ? [join, seq, topic, kind, body] : {join_ref: join, ref: seq, topic, event: kind, payload: body}));
      if (event === "phx_join") {
        assert.ok(payload.config.private);
        owner = accounts.find(player => topic === "realtime:ro-play:" + player.id)?.id;
        assert.ok(owner);
        listener = send;
        channels.set(owner, send);
      }
      if (event === "phx_leave") leave();
      send("phx_reply", {status: "ok", response: {}}, ref);
    });
  });
  await page.route("**/friend-api/**", async route => {
    const request = route.request();
    const target = new URL(request.url());
    const data = request.postDataJSON();
    if (target.pathname.endsWith("/token")) {
      const account = accounts.find(player => player.email === data.email);
      assert.ok(account);
      return route.fulfill({json: {
        access_token: account.token, refresh_token: "fixture-refresh-token", expires_in: 3600,
        user: {id: account.id, email: account.email, aud: "authenticated", app_metadata: {}, user_metadata: {}},
      }});
    }
    const account = accounts.find(player => "Bearer " + player.token === request.headers().authorization);
    assert.ok(account);
    if (target.pathname.endsWith("/ro_player_profiles")) {
      if (request.method() === "POST") {
        assert.deepEqual(Object.keys(data), ["handle"]);
        assert.match(data.handle, /^[a-z0-9_]{3,20}$/);
        if (account.handle || accounts.some(player => player.handle === data.handle)) {
          return route.fulfill({status: 409, json: {code: "23505", message: "Duplicate handle"}});
        }
        guildDB?.setHandle(account,data.handle);
        account.handle = data.handle;
        return route.fulfill({status: 201, json: {handle: account.handle}});
      }
      assert.equal(target.searchParams.get("owner_id"), "eq." + account.id);
      if (request.method() === "PATCH") {
        assert.deepEqual(Object.keys(data), ["display_name"]);
        assert.equal(target.searchParams.get("select"), "display_name");
        if (account.failRename) return route.fulfill({status: 403, json: {code: "42501", message: "Update failed"}});
        account.display_name = data.display_name;
        return route.fulfill({json: {display_name: account.display_name}});
      }
      return route.fulfill({json: account.handle ? [{handle: account.handle, display_name: account.display_name ?? null}] : []});
    }
    if (target.pathname.endsWith("/ro_cloud_saves")) {
      const saved = saves.get(account);
      return route.fulfill({json: saved ? [{...saved.head, save: saved.save}] : []});
    }
    const [rpc, name] = target.pathname.split("/").slice(-2);
    assert.equal(rpc, "rpc");
    return route.fulfill({json: answerRpc(name, account, data)});
  });
  if(war)await page.route("**/build/main-*.js",async route=>{
    const response=await route.fetch();
    // The last round borrows a promoted character without mutating either save.
    const main=(await response.text()).replace("scene:friendScene, appearance:friendAppearance",
      "scene:()=>window.__warFixture?{...friendScene(),read:()=>window.__warFixture}:friendScene(), appearance:friendAppearance");
    await route.fulfill({response,body:main+`
      window.__warGame=()=>W;
      window.__warHero=()=>Ht;
      window.__warTown=()=>ce;
      window.__warDress=hat=>{
        jE([hat,1718]);VP(pc,"head_top",hat);VP(pc,"weapon",1718);
        return Qs(st(pc)).headTop;
      };
      window.__warPortraitMatches=()=>{
        const canvas=document.createElement("canvas");
        jC(canvas,W.player.sprite.sheets);
        return canvas.toDataURL()===document.getElementById("hud-portrait").src;
      };
      const originalLook=KA.prototype.setLook;
      window.__warPeers=new Map();
      KA.prototype.setLook=function(look){
        if(W?.guildWar)window.__warPeers.set(this.id,this);
        return originalLook.call(this,look);
      };`});
  });
  await page.goto(url, {waitUntil: "domcontentloaded"});
  await page.locator('#sp-login-tab[aria-selected="true"]').waitFor();
  await page.locator("#sp-guest-tab").click();
  await page.locator("#sp-play.ready").click({timeout: 120000});
  await page.locator("#save-friends").waitFor();
  return page;
}

async function signIn(page, account) {
  await page.locator("#save-friends").click();
  const friends = page.locator("#game-friends");
  await friends.getByText(/登入後即可加好友|Sign in to add friends/).waitFor();
  assert.ok(await friends.locator("#friends-rename").isHidden());
  assert.ok(await friends.getByRole("button", {name: "設定玩家 ID"}).isHidden());
  await friends.locator("#friends-account").click();
  const cloud = page.locator("#cloud-save");
  await cloud.locator('input[name="email"]').fill(account.email);
  await cloud.locator('input[name="password"]').fill("fixture-password");
  await cloud.locator('input[name="password"]').press("Enter");
  await cloud.getByRole("button", {name: /^(好友|Friends)$/}).click();
  if (account.handle) {
    await friends.locator("#friends-owner-id").getByText(account.handle, {exact: false}).waitFor();
    assert.ok(await friends.getByRole("button", {name: "設定玩家 ID"}).isHidden());
  }
  return friends;
}

async function verifyGuestHeading(url) {
  const page = await device(url, {width: 1280, height: 900});
  await page.locator("#btn-create").click();
  await page.locator("#cc-name").fill("GuestHero");
  await page.locator("#cc-ok").click();
  await page.locator("#btn-town").click();
  await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout: 60000});
  assert.equal(await page.locator("#town-connection").innerText(), "已連線 · 訪客");
  assert.ok(await page.locator("#town-player-id").isHidden());
  await page.context().close();
}

async function verifyPlayerIdSetup(url) {
  const page = await device(url, {width: 390, height: 750});
  const friends = await signIn(page, newcomer);
  const setup = friends.getByRole("button", {name: "設定玩家 ID", exact: true});
  const save = friends.getByRole("button", {name: "儲存玩家 ID", exact: true});
  const input = friends.locator("#friends-player-id");
  const close = friends.locator("#friends-close");
  assert.ok(await friends.locator("#friends-rename").isHidden());
  await setup.click();
  await friends.getByText(/儲存後固定/).waitFor();
  assert.ok(await input.evaluate(node => node === document.activeElement));
  await input.fill("aa");
  await save.click();
  assert.equal(newcomer.handle, null);
  await friends.getByRole("button", {name: "取消", exact: true}).click();
  await setup.waitFor();
  await close.click();

  await page.setViewportSize({width: 1280, height: 900});
  await page.locator("#btn-create").click();
  await page.locator("#cc-name").fill("NewHero");
  await page.locator("#cc-ok").click();
  await page.locator("#btn-play").click();
  await page.locator("#lobby-friends").click({timeout: 60000});
  await setup.click();
  assert.equal(await input.inputValue(), "");
  await input.fill("ALICE_HERO");
  await save.click();
  await friends.getByText("這個玩家 ID 已有人使用。").waitFor();
  await close.click();

  await page.locator("#lobby-town").click();
  await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout: 60000});
  assert.equal(await page.locator("#town-connection").innerText(), "已連線 · 已登入");
  assert.ok(await page.locator("#town-player-id").isHidden());
  await page.locator("#town-friends").click({timeout: 60000});
  await setup.click();
  assert.equal(await input.inputValue(), "");
  await input.fill("New_Hero");
  await save.click();
  await friends.getByText("我的玩家 ID · new_hero").waitFor();
  await friends.getByRole("button", {name: "設定名稱"}).waitFor();
  assert.ok(await setup.isHidden());
  assert.equal(await page.locator("#pb-name").textContent(), "new_hero");
  assert.equal(await page.locator("#town-player-id").textContent(), "ID：new_hero");
  assert.ok(!(await page.locator(".town-heading").textContent()).includes(newcomer.email));
  assert.equal(await input.inputValue(), "");
  await search(friends, "alice_hero");
  await friends.getByRole("button", {name: "送出好友邀請"}).waitFor();
  await friends.locator("#friends-lookup").getByText("alice_hero", {exact:true}).waitFor();
  await close.click();
  // Servers with the ID-only schema still support friend search.
  await page.route("**/rpc/ro_friend_snapshot", route => route.fulfill({json: {
    player_id:newcomer.handle, contacts:[],
  }}), {times:1});
  await page.locator("#town-friends").click();
  await friends.getByText("我的玩家 ID · new_hero").waitFor();
  assert.ok(await friends.locator("#friends-rename").isHidden());
  assert.ok(await input.isEnabled());
  assert.ok(await setup.isHidden());
  await page.context().close();
}

async function verifyTownFriends(source, recipient) {
  for (const page of [source, recipient]) {
    await page.locator("#friends-close").click();
    await page.setViewportSize({width: 1280, height: 900});
    await page.locator("#btn-create").click();
    await page.locator("#cc-name").fill("SameName");
    await page.locator("#cc-ok").click();
    await page.locator("#btn-town").click();
    await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout: 60000});
    await page.locator("#loading").waitFor({state: "hidden"});
  }
  await recipient.setViewportSize({width: 390, height: 740});
  for (const [page, account] of [[source, alice], [recipient, bob]]) {
    await page.locator("#town-player-id").getByText(account.handle, {exact: false}).waitFor();
    assert.ok((await page.locator("#town-connection").textContent()).includes("已連線 · 已登入"));
    assert.ok(!(await page.locator(".town-heading").textContent()).includes(account.email));
  }
  const open = async page => {
    await page.locator(".town-player-name").click();
    const button = page.locator("#player-menu button").first();
    assert.equal(await button.textContent(), "加入好友");
    return button;
  };
  const close = page => page.locator('[data-town-party="close"]').click();
  const from = await open(source);
  await from.click();
  const invitation = recipient.locator("#town-friend-invitation");
  await invitation.getByText(/SameName.*alice_hero/).waitFor();
  assert.ok(await invitation.getByRole("button", {name: "接受"}).isEnabled());
  assert.ok(await invitation.getByRole("button", {name: "拒絕"}).isEnabled());
  await source.getByText(/已向 SameName 送出好友邀請/).first().waitFor();
  assert.equal(relationship.sender, alice.id);
  const presence = JSON.stringify(town.presence(room));
  for (const user of [alice,bob]) {
    for (const secret of [user.handle,user.display_name,user.email,user.id,user.token]) assert.ok(!presence.includes(secret));
  }
  const unavailable = async (page, title) => {
    const button = await open(page);
    await page.locator('#player-menu [data-town-party="friend"][title*="' + title + '"]').waitFor();
    assert.ok(await button.isDisabled());
    await close(page);
  };
  await unavailable(source, "等待對方回覆");
  await invitation.getByRole("button", {name: "拒絕"}).click();
  await invitation.waitFor({state:"hidden"});
  await source.getByText(/bob_hero 已拒絕你的好友邀請/).first().waitFor();
  assert.equal(relationship, undefined);
  await (await open(source)).click();
  await invitation.waitFor();
  assert.deepEqual(await invitation.getByRole("button").allTextContents(), ["接受","拒絕","稍後"]);
  const pending = relationship.id;
  await invitation.getByRole("button", {name: "稍後"}).click();
  await invitation.waitFor({state:"hidden"});
  assert.equal(relationship.id, pending);
  assert.equal(relationship.accepted, false);
  await recipient.locator("#town-friends").click();
  const inbox = recipient.locator("#game-friends");
  await locate(inbox, alice.handle).getByRole("button", {name: "接受", exact:true}).waitFor();
  await inbox.locator("#friends-close").click();
  await recipient.setViewportSize({width: 1280, height: 900});
  await unavailable(recipient, "已收到對方");
  await source.locator("#town-friends").click();
  const panel = source.locator("#game-friends");
  await locate(panel, bob.handle).getByRole("button", {name: "取消", exact:true}).click();
  await locate(panel, bob.handle).waitFor({state:"hidden"});
  await panel.locator("#friends-close").click();
  await invitation.waitFor({state:"hidden"});
  await (await open(source)).click();
  await invitation.getByRole("button", {name: "接受", exact:true}).click();
  await invitation.waitFor({state:"hidden"});
  await source.getByText(/bob_hero 已接受你的好友邀請/).first().waitFor();
  assert.ok(relationship.accepted);
  await unavailable(source, "已經是好友");
  await unavailable(recipient, "已經是好友");
  await recipient.locator("#town-friends").click();
  await locate(recipient.locator("#game-friends"), alice.handle).getByRole("button", {name:"移除好友"}).waitFor();
  const row = locate(inbox,alice.handle);
  await row.getByText(/在線.*SameName.*普隆德拉南門/).waitFor();
  await row.getByRole("button",{name:"密語"}).click();
  await inbox.locator(".whisper-presence").filter({hasText:"SameName"}).waitFor();
  await inbox.getByRole("button",{name:"返回好友名單"}).click();
  await row.getByRole("button",{name:"查看裝備"}).click();
  await recipient.locator("#inspect:not(.hidden) #ins-title").getByText(/SameName/).waitFor();
  await recipient.locator("#ins-close").click();
  await recipient.locator("#town-friends").click();
  await source.locator("#town-friends").click();
  await row.getByRole("button",{name:"邀請組隊"}).click();
  await panel.locator('#town-party-invitation [data-town-party="decline"]').click();
  await panel.locator("#friends-close").click();
  console.log("Town menu and private friend invitations passed for two same-name characters.");

  await recipient.setViewportSize({width:390,height:740});
  await recipient.locator("#town-friends").click();
  await row.getByText(/在線.*SameName.*普隆德拉南門/).waitFor();
  assert.ok(await inbox.evaluate(el => el.scrollWidth <= el.clientWidth && el.querySelector(".ro-body").scrollWidth <= el.querySelector(".ro-body").clientWidth));
  if (process.env.FRIEND_SCREENSHOT) await recipient.screenshot({path:process.env.FRIEND_SCREENSHOT});
  await source.locator("#town-exit").click();
  await source.locator("#charselect:not(.hidden)").waitFor();
  await row.getByText(/在線.*SameName.*角色選擇/).waitFor();
  await source.locator("#save-friends").click();
  await locate(panel,bob.handle).getByRole("button",{name:"查看裝備"}).click();
  await source.locator("#inspect:not(.hidden) #ins-title").getByText(/SameName/).waitFor({timeout:10000});
  await source.locator("#ins-close").click({timeout:5000});
  await source.locator("#charselect:not(.hidden)").waitFor();
  await source.locator("#slots .slot.empty").first().click();
  await source.locator("#btn-create").click();
  await source.locator("#cc-name").fill("OtherHero");
  await source.locator("#cc-ok").click();
  await source.locator("#slots .slot").nth(1).click();
  await source.locator("#slot-info .n").getByText("OtherHero").waitFor();
  await source.locator("#btn-play").click();
  await row.getByText(/在線.*OtherHero.*噴泉廣場/).waitFor();
  await row.getByRole("button",{name:"查看裝備"}).click();
  await recipient.locator("#inspect:not(.hidden) #ins-title").getByText(/OtherHero/).waitFor({timeout:10000});
  await recipient.locator("#ins-close").click();
  await recipient.locator("#town-friends").click();
  await row.getByRole("button",{name:"邀請組隊"}).click();
  await source.locator("#friend-notice").click({timeout:10000});
  await locate(panel,bob.handle).getByRole("button",{name:"前往南門並入隊"}).click();
  await recipient.locator("#town-party-window .pw-member").nth(1).waitFor({timeout:30000});
  await recipient.locator("#town-friends").click();
  activity.delete(alice);
  await row.getByText("離線",{exact:true}).waitFor();
  await row.getByText(alice.display_name,{exact:true}).waitFor();
  assert.equal(await row.locator(".fr-acts").count(),0);
  console.log("Private equipment, cross-scene party, character switch and offline refresh passed.");
}

const search = (panel, handle) => panel.locator("#friends-player-id").fill(handle)
  .then(() => panel.locator("#friends-player-id").press("Enter"));
const locate = (panel, handle) => panel.locator("#friends-lists li").filter({hasText: handle});

try {
  const url = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Local server timed out")), 10000);
    server.once("error", reject);
    server.stdout.on("data", chunk => {
      const address = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (address) {
        clearTimeout(timeout);
        resolve(address[0]);
      }
    });
  });
  browser = await chromium.launch({
    ...(existsSync(chrome) ? {executablePath: chrome} : {}),
    args: ["--enable-unsafe-swiftshader", "--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets"],
  });
  await verifyGuestHeading(url);
  await verifyPlayerIdSetup(url);
  if (process.argv.includes("--guilds")) {
    const {guildDatabase} = await import("./fixtures/guild-db.mjs");
    const {verifyGuilds} = await import("./guild-browser-steps.mjs");
    guildDB = guildDatabase(accounts,channels,bob);
    await guildDB.raceLastSeat();
    await verifyGuilds({url,device,alice,bob,novice,newcomer,recruit,town,room,war,guildDB});
    assert.deepEqual(errors,[]);
  } else await verifyFriends(url);
} finally {
  try {
    if (browser) await Promise.all(browser.contexts().map(context => context.close()));
  } finally {
    guildDB?.close();
    server.kill();
    await town.close();
    await battle.close();
    await browser?.close();
  }
}

async function verifyFriends(url) {
  const source = await device(url, {width: 1280, height: 900});
  const a = await signIn(source, alice);
  const name = a.locator("#friends-player-name");
  await a.getByRole("button", {name:"設定名稱"}).click();
  for (const invalid of ["   ", "名".repeat(25), "隱\u202e藏"]) {
    await name.fill(invalid);
    await name.press("Enter");
    await a.locator("#friends-status[data-error]").getByText(/1–24/).waitFor();
    assert.equal(alice.display_name, undefined);
  }
  await name.fill("  小波利🌱  ");
  alice.failRename = true;
  await name.press("Enter");
  await a.getByText(/無法儲存玩家名稱/).waitFor();
  assert.equal(await name.inputValue(),"  小波利🌱  ");
  alice.failRename = false;
  await name.press("Enter");
  await a.locator("#friends-owner-name").getByText("小波利🌱").waitFor();
  assert.equal(await source.locator("#pb-name").textContent(),"小波利🌱");
  assert.equal(alice.handle, "alice_hero");
  await search(a, "BOB_HERO");
  await a.locator("#friends-lookup").getByText(bob.display_name, {exact: true}).waitFor();
  assert.ok((await a.locator("#friends-lookup").textContent()).includes(bob.handle));
  await a.getByRole("button", {name: /送出好友邀請|Send request/}).click();
  await locate(a, bob.handle).getByRole("button", {name: /取消|Cancel/}).waitFor();
  await locate(a, bob.handle).getByText(bob.display_name, {exact:true}).waitFor();
  const recipient = await device(url, {width: 390, height: 640});
  const b = await signIn(recipient, bob);
  await locate(b, alice.handle).getByText("小波利🌱").waitFor();
  await locate(b, alice.handle).getByRole("button", {name: /拒絕|Decline/}).click();
  await b.getByText(/已拒絕邀請|Request declined/).waitFor();
  await a.locator("#friends-refresh").click();
  await locate(a, bob.handle).waitFor({state: "hidden"});
  await search(a, bob.handle);
  await a.getByRole("button", {name: /送出好友邀請|Send request/}).click();
  await locate(a, bob.handle).waitFor();
  await b.locator("#friends-refresh").click();
  await locate(b, alice.handle).getByRole("button", {name: /接受|Accept/}).click();
  await b.getByText(/已加為好友|Friend added/).waitFor();
  await a.locator("#friends-refresh").click();
  await locate(a, bob.handle).getByRole("button", {name: /移除好友|Remove friend/}).waitFor();
  await locate(a,bob.handle).getByText(/在線.*角色選擇/).waitFor();
  const bobName = b.locator("#friends-player-name");
  await b.getByRole("button", {name:"更改名稱"}).click();
  assert.equal(await bobName.inputValue(), "波利騎士");
  if (process.env.FRIEND_EDIT_SCREENSHOT) await recipient.screenshot({path: process.env.FRIEND_EDIT_SCREENSHOT});
  await bobName.fill("暫時的名字");
  await b.locator("#friends-name-form").getByRole("button", {name:"取消"}).click();
  assert.equal(bob.display_name, "波利騎士");
  if (process.env.FRIEND_PROFILE_SCREENSHOT) await recipient.screenshot({path: process.env.FRIEND_PROFILE_SCREENSHOT});
  await b.getByRole("button", {name:"更改名稱"}).click();
  assert.equal(await bobName.inputValue(), "波利騎士");
  const longName = "波利".repeat(12);
  await bobName.fill(longName);
  await b.locator("#friends-name-form").getByRole("button", {name:"儲存"}).click();
  await b.locator("#friends-owner-name").getByText(longName).waitFor();
  await a.locator("#friends-refresh").click();
  await locate(a,bob.handle).getByText(longName).waitFor();
  await locate(a,bob.handle).getByRole("button",{name:"密語"}).click();
  await a.locator("#friend-message").fill("跨場景測試");
  await a.locator("#friend-message").press("Enter");
  await b.locator(".fr-acts .primary").click();
  await b.locator("#guild-whisper-title").filter({hasText:/小波利🌱.*alice_hero/}).waitFor();
  await b.getByRole("group",{name:"小波利🌱"}).getByText("跨場景測試").waitFor();
  await a.getByRole("group",{name:"我",exact:true}).getByText("已送達").waitFor();
  await a.getByRole("button",{name:"返回好友名單"}).click();

  await recipient.reload({waitUntil: "domcontentloaded"});
  await recipient.locator("#charselect:not(.hidden)").waitFor({timeout: 120000});
  await recipient.locator("#save-friends").click();
  await b.locator("#friends-owner-name").getByText(longName).waitFor();
  assert.equal(await recipient.locator("#pb-name").textContent(),longName);
  await locate(b, alice.handle).getByRole("button", {name: /移除好友|Remove friend/}).click();
  assert.equal(relationship.accepted, true);
  await locate(b, alice.handle).getByRole("button", {name: /確認移除|Confirm removal/}).click();
  await b.getByText(/已移除好友|Friend removed/).waitFor();
  await a.locator("#friends-refresh").click();
  await locate(a, bob.handle).waitFor({state: "hidden"});
  await verifyTownFriends(source, recipient);
  assert.deepEqual(errors, []);
  console.log("Game friends passed inline player ID setup from selection, plaza and town, guest sign-in, exact player ID, request, decline, accept, reload and removal in two browser contexts.");
}
