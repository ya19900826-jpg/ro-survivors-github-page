// A party of two enters the shared world boss from the south gate. The busiest map
// has a single seat left, so the service must put both on another one together.
// They see each other marked among strangers, score their own points, chat, heal and
// bless each other. The one who falls first can go back to the other, or wait in the
// party. Whoever closes the game can be removed at once.
//
//   node tests/world-boss-shared-party-browser.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createPartyServer } from "../server/party-server.mjs";
import { createWorldBoss } from "../server/world-boss.mjs";
import { createWorldBossArena } from "../server/world-boss-arena.mjs";
import { createTownChatRelay } from "../server/town-chat-relay.mjs";
import { createChatIdentity } from "../ro-survivors-frontend-2026-12-02/standalone-town-chat-protocol.js";
import { townRealtimeFixture } from "./fixtures/town-realtime.mjs";
import { joinBots } from "./fixtures/world-boss-bots.mjs";

const root = new URL("../", import.meta.url), results = new URL("../test-results/world-boss-shared-party/", import.meta.url);
const read = path => readFile(new URL("../ro-survivors-frontend-2026-12-02/" + path, import.meta.url), "utf8");
await mkdir(results, { recursive: true });
const boss = createWorldBoss({ mode: "world", times: "always", minutes: 60, firstPool: 5e6 });
const arena = createWorldBossArena({ worldBoss: boss, cap: 8 });
const battle = createPartyServer({ worldBoss: createWorldBoss({ times: "always", minutes: 60 }), sharedBoss: boss, sharedBossArena: arena });
const battleURL = await battle.listen();
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0", "--party-server", battleURL + "/"], { cwd: fileURLToPath(root) });
const url = await new Promise((resolve, reject) => {
  let output = ""; const timer = setTimeout(() => reject(Error("Local game did not start")), 10000);
  server.stdout.on("data", data => { const match = (output += data).match(/http:\/\/127\.0\.0\.1:\d+\//); if (match) { clearTimeout(timer); resolve(match[0]); } });
  server.once("error", reject);
});
const main = await read("build/main-B5fPZH1M.js"), town = JSON.parse(await read("standalone-town-config.json"));
town.room += "-shared-party-test-" + crypto.randomUUID().slice(0, 8);
const townBus = await townRealtimeFixture(), relayIdentity = await createChatIdentity();
town.chatRelay = { enabled: true, publicKey: relayIdentity.publicKey };
const chatRelay = await createTownChatRelay({ config: town, identity: relayIdentity, heartbeatMs: 100, clientFactory: townBus.clientFactory });
const hook = `
window.__t={world:()=>W,run:()=>currentWorldBossRun(),
 make(name,job){const c={...OI(job),id:crypto.randomUUID(),name,slot:0,job,look:{gender:'f',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:50,jobLevel:50};io(c);window.dispatchEvent(new Event('ro-local-save-imported'));},
 talk(id){ce.npcs.find(n=>n.id===id).onTalk();},
 state(){const w=W,a=w?.wbRun?.arena;return a&&{status:a.status(),count:a.count,mates:a.mates,coop:!!w.coop,map:w.wbRun.arenaMap,earned:w.wbRun.earned,sent:w.wbRun.sent,
  party:[...document.querySelectorAll('.hunt-mate.party b')].map(n=>n.textContent),strangers:document.querySelectorAll('.hunt-mate:not(.party)').length,
  color:document.querySelector('.hunt-mate.party b')&&getComputedStyle(document.querySelector('.hunt-mate.party b')).color}}};`;
const errors = [], report = {};
let browser, full, strangers;
const wait = (p, fn, arg, timeout = 20000) => p.page.waitForFunction(fn, arg, { timeout });
async function person(name, job, viewport, touch = false) {
  const context = await browser.newContext({ viewport, serviceWorkers: "block", hasTouch: touch, isMobile: touch });
  await context.grantPermissions(["local-network-access"]);
  await context.addInitScript(() => localStorage.setItem("ro-survivors:settings", JSON.stringify({ lang: "zh-TW", muted: true })));
  const page = await context.newPage();
  page.on("pageerror", error => { errors.push(`${name}: ${error.message}`); console.error(name, error.stack); });
  await page.route("**/build/main-B5fPZH1M.js", r => r.fulfill({ contentType: "text/javascript", body: main + hook }));
  await page.route("**/standalone-town-config.json", r => r.fulfill({ json: town }));
  await page.route("**/vendor/supabase-client.js", r => r.fulfill({ contentType: "text/javascript", body: townBus.vendorSource }));
  await page.route(url, async route => {
    const response = await route.fetch(), headers = { ...response.headers() };
    headers["content-security-policy"] = headers["content-security-policy"].replace("connect-src 'self'", `connect-src 'self' ${townBus.address}`);
    await route.fulfill({ response, headers });
  });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__t && !document.querySelector("#sp-play").disabled, undefined, { timeout: 120000 });
  await page.locator("#sp-play").click(); await page.locator("#charselect:not(.hidden)").waitFor();
  await page.evaluate(([name, job]) => window.__t.make(name, job), [name, job]);
  await page.locator("#btn-town").click();
  const p = { page, name, state: () => page.evaluate(() => window.__t.state()), shot: file => page.screenshot({ path: fileURLToPath(new URL(file, results)) }) };
  await atGate(p);
  return p;
}
async function atGate(p) {
  await p.page.locator('#south-gate-town[data-connection="online"]').waitFor({ timeout: 60000 });
  await p.page.locator("#loading").waitFor({ state: "hidden", timeout: 60000 }); await p.page.locator("#town-party").waitFor();
}
async function openParty(p) { if (!await p.page.locator(".standalone-party").isVisible()) await p.page.locator("#town-party").click(); await p.page.locator(".standalone-party").waitFor(); }
async function panel(p) {
  await p.page.evaluate(() => window.__t.talk("event"));
  await p.page.locator('#sd-list [data-stage="shared_boss"]').click();
  await wait(p, () => !document.querySelector("#sd-go").disabled);
  assert.equal(await p.page.locator("#sd-go").textContent(), "設為隊伍目標");
  await p.page.locator("#sd-go").click();
}
async function depart(list, leader) {
  for (const p of list) { await openParty(p); await p.page.locator('[data-party-action="ready"]').click(); }
  await wait(leader, () => document.querySelector('[data-party-action="start"]')?.disabled === false);
  await leader.page.locator('[data-party-action="start"]').click();
  for (const p of list) {
    await wait(p, () => window.__t.state()?.status === "live", undefined, 90000);
    await p.page.evaluate(() => { const w = window.__t.world(); w.god = true; w.autoPick = true; w.autoDeity = true; w.autoChest = true; if (w.state === "levelup") w.events.onLevelUp(w.level); });
  }
}
try {
  const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}), headless: true,
    args: ["--enable-unsafe-swiftshader", "--use-angle=metal", "--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"] });
  full = await joinBots(battleURL, 7, { prefix: "Full", pointsPerSecond: 0 });
  const [leader, member] = await Promise.all([person("王城隊長", "knight", { width: 1280, height: 860 }), person("王城隊員", "wizard", { width: 390, height: 844 }, true)]);
  const both = [leader, member];
  await openParty(leader); await leader.page.locator('[data-party-action="create"]').click(); await leader.page.locator(".party-members").waitFor();
  const code = await leader.page.locator("#party-current-code").inputValue();
  await openParty(member); await member.page.locator(".party-more summary").click();
  await member.page.locator("#party-room-code").fill(code); await member.page.locator('[data-party-action="join"]').click();
  await wait(leader, () => document.querySelectorAll(".party-members li:not(.party-empty)").length === 2);
  for (const p of both) { await p.page.locator('[data-party-action="close"]').click(); await p.page.locator("#npc-dialog").waitFor({ state: "hidden" }); }

  // Only the leader picks the destination.
  await panel(member);
  await member.page.locator("#npc-text").filter({ hasText: "由隊長在特殊副本設定世界王討伐" }).waitFor();
  await member.page.keyboard.press("Escape");
  if (await member.page.locator("#sd-close").isVisible()) await member.page.locator("#sd-close").click();
  await panel(leader);
  for (const p of both) await wait(p, () => /世界王：蟻后/.test(document.querySelector(".party-window, #town-party-window, .pw-trip")?.textContent ?? document.body.innerText));
  await openParty(member);
  report.trip = await member.page.locator(".standalone-party .party-trip-text").innerText();
  assert.match(report.trip, /世界王：蟻后[\s\S]*整隊進入同一張多人地圖/);

  await depart(both, leader);
  strangers = await joinBots(battleURL, 3, { prefix: "Near", pointsPerSecond: 0 });
  const [one, two] = await Promise.all(both.map(p => p.state()));
  Object.assign(report, { one, two });
  assert.deepEqual([one.map, two.map], [2, 2], "together, although the busiest map had one seat");
  assert.deepEqual([one.mates, two.mates], [["王城隊員"], ["王城隊長"]]);
  assert.deepEqual([one.coop, two.coop], [false, false], "the service hosts the fight");
  for (const [p, name] of [[leader, "王城隊員"], [member, "王城隊長"]])
    await wait(p, name => { const s = window.__t.state(); return s.party.join() === name && s.strangers >= 1; }, name);
  const colors = await leader.page.evaluate(() => [".hunt-mate.party b", ".hunt-mate:not(.party) b"].map(q => getComputedStyle(document.querySelector(q)).color));
  assert.notEqual(colors[0], colors[1]);
  // Points stay personal.
  const before = await Promise.all(both.map(p => p.state()));
  await leader.page.evaluate(() => window.__t.run().add(900));
  const after = await Promise.all(both.map(p => p.state()));
  assert.ok(after[0].earned - before[0].earned >= 900 && after[1].earned - before[1].earned < 500);
  await leader.shot("desktop.png"); await member.shot("phone.png");
  // The party chats while fighting; the words also appear over the speaker.
  assert.equal(await leader.page.locator("#hud > #lobby-chat").isVisible(), true);
  assert.equal(await member.page.locator("#hud > #chat-toggle").isVisible(), true);
  const at = await leader.page.evaluate(() => { const { player } = window.__t.world(); return [player.x, player.y]; });
  await leader.page.locator("#chat-input").fill("wasd 補我一下"); await leader.page.locator("#chat-input").press("Enter");
  for (const p of both) {
    await wait(p, () => /王城隊長[\s\S]*補我一下/.test(document.querySelector("#chat-log").textContent));
    await wait(p, () => [...document.querySelectorAll(".run-bubble")].some(n => n.textContent === "wasd 補我一下"));
  }
  report.typed = await leader.page.evaluate(at => { const { player } = window.__t.world(); return Math.hypot(player.x - at[0], player.y - at[1]); }, at);
  assert.ok(report.typed < 1, "typing does not walk");
  await leader.shot("chat-desktop.png"); await member.shot("chat-phone.png");
  // Heals, blessings and potions reach the friend, through the game's own skills.
  const near = await leader.page.evaluate(() => { const { player } = window.__t.world(); return { x: player.x, y: player.y }; });
  for (const p of both) await p.page.evaluate(({ x, y }) => {
    const w = window.__t.world();
    w.player.x = x; w.player.y = y; w.movePath = null; w.walk.updateFlow(x, y);
    w.weapons.length = 0; w.flushHeal = w.trickleHeal = () => {}; w.stats = { ...w.stats, regen: 0, regen5: 0, regenStill: 0, regenMoving: 0 }; w.recomputeStats = () => {}; w.buffs.clear();
  }, near);
  const hurt = share => member.page.evaluate(share => { const w = window.__t.world(); w.hp = w.stats.maxHp * share; }, share);
  const seen = share => wait(leader, share => { const w = window.__t.world(), mate = [...w.huntTeam.mates.values()][0]; return Math.abs(mate.hp - share) < .02 && mate.avatar?.player && Math.hypot(mate.avatar.x - w.player.x, mate.avatar.y - w.player.y) < 60; }, share);
  const fire = id => leader.page.evaluate(id => { const w = window.__t.world(); w.addWeapon(id); const weapon = w.weapons.find(x => x.id === id); weapon.timer = 99999; return weapon.fire(w); }, id);
  await hurt(.2); await seen(.2);
  assert.equal(await fire("heal"), true, "a full-health healer notices the hurt friend");
  await wait(member, () => { const w = window.__t.world(); return w.hp > w.stats.maxHp * .2 + 1; });
  assert.equal(await fire("blessing"), true);
  await wait(member, () => { const w = window.__t.world(); return w.buffValue("blessing") > 0 && w.buffValue("castHaste") > 0; });
  await hurt(.1); await seen(.1);
  assert.equal(await fire("potion_pitcher"), true);
  await wait(member, () => { const w = window.__t.world(); return w.hp > w.stats.maxHp * .1 + 1; });
  report.support = await member.page.evaluate(() => { const w = window.__t.world(); return { hp: w.hp / w.stats.maxHp, blessing: w.buffValue("blessing") }; });
  // Away from the queen, the friend stands out on the minimap: only party members are this green.
  await member.page.evaluate(() => {
    const w = window.__t.world(), b = w.bosses[0];
    for (let d = 700; d > 300; d -= 40) for (let a = 0; a < 6.28; a += .2) {
      const x = b.x + Math.cos(a) * d, y = b.y + Math.sin(a) * d;
      if (w.walk.walkable(x, y)) { w.player.x = x; w.player.y = y; w.movePath = null; w.walk.updateFlow(x, y); return; }
    }
    throw Error("No free spot");
  });
  await wait(leader, () => {
    const canvas = document.querySelector("#minimap canvas"), { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    let green = 0;
    for (let i = 0; i < data.length; i += 4) green += Math.abs(data[i] - 0x3f) < 12 && Math.abs(data[i + 1] - 0xbf) < 12 && Math.abs(data[i + 2] - 0x4d) < 12;
    return green >= 6;
  });
  await leader.page.locator("#minimap").screenshot({ path: fileURLToPath(new URL("minimap.png", results)) });

  // The member goes home first, and waits in the party.
  const home = async p => { await p.page.evaluate(() => { const w = window.__t.world(); w.god = false; w.autoPick = false; w.time += window.__t.run().left(); }); await p.page.locator("#btn-restart").click({ timeout: 40000 }); await atGate(p); };
  await home(member);
  await openParty(member);
  await wait(member, () => /討伐世界王中/.test(document.querySelector(".party-members")?.textContent));
  const rows = await member.page.locator(".party-members li:not(.party-empty)").allInnerTexts();
  report.rows = rows;
  assert.equal(rows.length, 2); assert.match(rows[0], /王城隊長[\s\S]*討伐世界王中/); assert.match(rows[1], /王城隊員[\s\S]*尚未準備/);
  await member.page.locator('[data-party-action="rejoin"]').waitFor();
  await member.shot("waiting.png");
  assert.equal((await leader.state()).status, "live", "the other one fights on");
  // Back to the friend without waiting for them, from the small party window.
  await member.page.locator('[data-party-action="close"]').click();
  assert.equal(await leader.page.locator('[data-party-window="rejoin"]').isVisible(), false);
  if (!await member.page.locator('[data-party-window="rejoin"]').isVisible()) await member.page.locator(".pw-toggle").click();
  await member.shot("waiting-window.png");
  await member.page.locator('[data-party-window="rejoin"]').click();
  await wait(member, () => window.__t.state()?.status === "live", undefined, 90000);
  await member.page.evaluate(() => { const w = window.__t.world(); w.god = true; w.autoPick = true; w.autoDeity = true; w.autoChest = true; if (w.state === "levelup") w.events.onLevelUp(w.level); });
  await wait(leader, () => window.__t.state().party.join() === "王城隊員");
  const back = await Promise.all(both.map(p => p.state()));
  report.back = back.map(s => [s.map, s.mates]);
  assert.equal(back[0].map, back[1].map); assert.deepEqual(back[1].mates, ["王城隊長"]);
  await home(member);
  await home(leader);
  // Together again: the same party goes for a second hunt.
  strangers.close();
  for (const p of both) await wait(p, () => !/討伐/.test(document.querySelector(".pw-state")?.textContent ?? ""));
  await depart(both, leader);
  const again = await Promise.all(both.map(p => p.state()));
  report.again = again.map(s => [s.map, s.mates]);
  assert.equal(again[0].map, again[1].map);
  assert.deepEqual(again.map(s => s.mates), [["王城隊員"], ["王城隊長"]]);
  // The member closes the game for good. The leader comes home and is not held up.
  await member.page.context().close();
  await home(leader); await openParty(leader);
  const remove = leader.page.locator("[data-party-remove]");
  await remove.waitFor();
  assert.equal(await leader.page.locator('[data-party-action="rejoin"], [data-party-window="rejoin"]:visible').count(), 0, "nobody is there any more");
  await remove.click(); assert.equal(await remove.textContent(), "確定移出？"); await leader.shot("remove.png"); await remove.click();
  await wait(leader, () => document.querySelectorAll(".party-members li:not(.party-empty)").length === 1);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(report, null, 1));
  console.log("Shared world boss party: OK");
} catch (error) {
  console.error(JSON.stringify(report, null, 1));
  for (const [i, page] of (browser?.contexts() ?? []).flatMap(c => c.pages()).entries()) await page.screenshot({ path: fileURLToPath(new URL(`failure-${i}.png`, results)) }).catch(() => {});
  console.error(error);
  process.exitCode = 1;
} finally {
  full?.close(); strangers?.close();
  await browser?.close(); server.kill(); await battle.close(); await chatRelay?.close?.(); await townBus?.close?.();
}
process.exit();
