// The shared world boss map in the real game: two browsers and 98 simulated
// players fill one map. Both browsers must follow the same Maya, see each other,
// break one bar together, stand still when the service drops, and go on once it
// is back. The dungeon boss runs beside it and must not notice any of this.
// node tests/world-boss-arena-browser.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { WebSocket } from "ws";
import { ARENA_PROTOCOL } from "../ro-survivors-frontend-2026-12-02/standalone-world-boss-arena-protocol.js";
import { createPartyServer } from "../server/party-server.mjs";
import { createWorldBoss } from "../server/world-boss.mjs";
import { createWorldBossArena } from "../server/world-boss-arena.mjs";
import { joinBots } from "./fixtures/world-boss-bots.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));
const results = new URL("../test-results/", import.meta.url);
await mkdir(results, { recursive: true });
const boss = createWorldBoss({ mode: "world", times: "always", minutes: 60, firstPool: 5e6 });
const dungeon = createWorldBoss({ times: "always", minutes: 60, firstPool: 5e6 });
const arena = createWorldBossArena({ worldBoss: boss });
let service = createPartyServer({ worldBoss: dungeon, sharedBoss: boss, sharedBossArena: arena });
const serviceUrl = await service.listen(), port = Number(new URL(serviceUrl).port);
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0", "--party-server", serviceUrl + "/"], { cwd: repo });
const url = await new Promise((resolve, reject) => {
  let output = "";
  const timeout = setTimeout(() => reject(new Error("Local test server did not start")), 10000);
  server.stdout.on("data", data => {
    const match = (output += data).match(/http:\/\/127\.0\.0\.1:\d+\//);
    if (match) { clearTimeout(timeout); resolve(match[0]); }
  });
  server.once("error", reject);
});

// Start through the real Special Dungeon panel, as a player would.
const hook = `
window.__arena={st,io,OI,II,_e,hideSplash:()=>Gt.hide(),world:()=>W,openSpecialDungeons,
 make(job,name){const c={...OI(job),id:'arena-test',name,slot:0,job,look:{gender:'m',hair:1,hairColor:0,cloth:0},
  record:II(),createdAt:Date.now(),level:50,jobLevel:50};if((_e(job).rank??1)===2)c.promotion=job;io(c);return st(c.id);},
 state(){const w=W,b=w?.bosses?.find(b=>b.def.id==='maya'),r=w?.wbRun;return b&&{status:r?.arena?.status(),count:r?.arena?.count,x:b.x,y:b.y,
  body:[b.def.radius,b.def.scale,b.sprite.scale.x],attack:b.damage/stageEnemyDamage(w,{def:b.def,damage:b.def.damage}),
  bar:r?.arena?.bar,shown:parseFloat(document.querySelector("#boss-bar .bar > div")?.style.width)/100,hidden:b.hiddenUntil>w.time,alpha:b.view.alpha,visible:b.view.visible,sink:b.sprite.y,busy:b.busyUntil>w.time,px:w.player.x,py:w.player.y,earned:r.earned,sent:r.sent,time:w.time,state:w.state,labels:document.querySelectorAll('.hunt-mate').length,
  names:[...document.querySelectorAll('.hunt-mate b')].map(n=>n.textContent),hud:document.querySelector('#wb-hud')?.innerText}}};`;
const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const main = await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url), "utf8");
let browser, crowd;
const errors = [];
async function hunter(job, name, viewport, touch = false) {
  const context = await browser.newContext({ viewport, serviceWorkers: "block", hasTouch: touch, isMobile: touch });
  await context.addInitScript(() => localStorage.setItem("ro-survivors:settings", JSON.stringify({ lang: "zh-TW", muted: true })));
  const page = await context.newPage(), started = Date.now(), socket = [];
  page.on("websocket", ws => { if (!ws.url().includes("/shared-boss/socket")) return; socket.push(["open", Date.now() - started]); ws.on("close", () => socket.push(["close", Date.now() - started])); });
  await page.addInitScript(() => { const Native = window.WebSocket; window.__closes = []; window.WebSocket = class extends Native { constructor(...args) { super(...args); if (String(args[0]).includes("/shared-boss/socket")) this.addEventListener("close", event => window.__closes.push([event.code, event.reason])); } }; });
  page.on("pageerror", error => { errors.push(`${name}: ${error.message}`); console.error("Page error:", name, error.message); });
  page.on("console", message => { if (message.type() === "warning" && /ghost|partida/.test(message.text())) errors.push(`${name}: ${message.text()}`); });
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({ contentType: "text/javascript", body: main + hook }));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__arena && !document.querySelector("#sp-play").disabled, undefined, { timeout: 120000 });
  await page.evaluate(([job, name]) => {
    const t = window.__arena, c = t.make(job, name);
    t.hideSplash();
    t.openSpecialDungeons(c.id, undefined, () => null);
    document.querySelector('#sd-list [data-stage="shared_boss"]').click();
  }, [job, name]);
  assert.deepEqual(await page.locator("#sd-list .stg-card b").allInnerTexts(),
    ["Ms008的挑戰", "世界王：蟻后", "副本王：蟻后", "哥布靈營地防衛戰", "大型遠征", "大型遠征"]);
  await page.waitForFunction(() => !document.querySelector("#sd-go").disabled, undefined, { timeout: 15000 });
  const panel = await page.locator("#sd-detail").innerText();
  assert.match(panel, /同一張地圖迎戰同一隻蟻后，每張地圖最多 100 人/);
  await page.locator("#sd-go").click();
  // Immortal from the first frame: on a busy computer a hunter could fall before the next step.
  await page.waitForFunction(() => { const w = window.__arena.world(); if (w) w.god = true; return window.__arena.state()?.status === "live"; }, undefined, { timeout: 90000 });
  // Immortal and on automatic upgrades: this test is about the map.
  await page.evaluate(() => { const w = window.__arena.world(); w.god = true; w.autoPick = true; w.autoDeity = true; w.autoChest = true; if (w.state === "levelup") w.events.onLevelUp(w.rollChoices()); });
  return { page, name, socket: () => JSON.stringify(socket), state: () => page.evaluate(() => window.__arena.state()),
    shot: file => page.screenshot({ path: fileURLToPath(new URL(file, results)) }), close: () => context.close() };
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

try {
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}), headless: true,
    args: ["--enable-unsafe-swiftshader", "--use-angle=metal", "--disable-renderer-backgrounding", "--disable-background-timer-throttling"] });
  crowd = await joinBots(serviceUrl, 98);
  const [a, b] = await Promise.all([hunter("knight", "騎士甲", { width: 1280, height: 860 }), hunter("wizard", "法師乙", { width: 390, height: 844 }, true)]);
  await sleep(4000);
  for (const p of [a, b]) { const now = await p.state(); if (now.status !== "live") console.log("Not live:", p.name, now.status, p.socket(), JSON.stringify(await p.page.evaluate(() => { const w = window.__arena.world(), r = w?.wbRun; return { closes: window.__closes, god: w?.god, dead: w?.player.dead, hp: w?.hp, state: w?.state, time: w?.time, finished: r?.finished, closed: r?.closed, ended: r?.ended, result: document.querySelector("#wb-result")?.innerText }; }))); }
  assert.deepEqual((await fetch(serviceUrl + "/shared-boss").then(r => r.json())).arena, { cap: 100, maps: 1, players: 100 });
  const gaps = [];
  for (let i = 0; i < 8; i++) {
    const [one, two] = await Promise.all([a.state(), b.state()]);
    gaps.push(Math.hypot(one.x - two.x, one.y - two.y));
    await sleep(300);
  }
  gaps.sort((x, y) => x - y);
  const [one, two] = await Promise.all([a.state(), b.state()]);
  console.log("Knight:", JSON.stringify({ ...one, names: one.names.length }), "\nWizard:", JSON.stringify({ ...two, names: two.names.length }), "\nGaps:", gaps.map(Math.round).join(" "));
  assert.ok(gaps[4] < 60, "both screens show the same Maya: " + gaps);
  for (const s of [one, two]) { assert.equal(s.status, "live"); assert.match(s.hud, /同場 100 人/); }
  // Against the dungeon boss: three times the attack (1.3 more when enraged), one and a half times the size.
  for (const s of [one, two]) {
    assert.ok([3, 3.9].some(times => Math.abs(s.attack - times) < .02), "attack: " + s.attack);
    assert.deepEqual(s.body, [108, 3, 3]);
  }
  assert.ok(one.labels >= 30 && one.labels <= 48, "desktop draws the nearest players: " + one.labels);
  assert.ok(two.labels >= 10 && two.labels <= 18, "phones draw fewer: " + two.labels);
  // Photograph her above ground, with the crowd around her.
  const surfaced = p => p.page.waitForFunction(() => { const s = window.__arena.state(); return !s.hidden && !s.busy && s.sink === 0 && s.alpha === 1; }, undefined, { timeout: 15000, polling: 50 });
  await Promise.all([a, b].map(async (p, i) => { await surfaced(p); await p.shot(["world-boss-arena-desktop.png", "world-boss-arena-phone.png"][i]); }));
  const fps = await Promise.all([a, b].map(p => p.page.evaluate(() => new Promise(done => { let n = 0; const t0 = performance.now(); const f = () => { n++; performance.now() - t0 < 3000 ? requestAnimationFrame(f) : done(n / 3); }; requestAnimationFrame(f); }))));
  console.log("Frames per second:", fps.map(n => n.toFixed(0)).join(" / "));

  // A change in the dashboard reaches a running battle with the next report.
  const { rules, version } = boss.manage("tester", { mode: "read" });
  assert.equal(boss.manage("tester", { mode: "now", version, rules: { ...rules, attack: 600, size: 200 } }).error, undefined);
  await Promise.all([a, b].map(p => p.page.waitForFunction(() => { const s = window.__arena.state(); return [6, 7.8].some(times => Math.abs(s.attack - times) < .04) && s.body.join() === "144,4,4"; }, undefined, { timeout: 15000 })));

  // With only the two browsers left they must draw each other.
  crowd.close(); crowd = null;
  await a.page.waitForFunction(() => window.__arena.state().names.join() === "法師乙", undefined, { timeout: 10000 });
  await b.page.waitForFunction(() => window.__arena.state().names.join() === "騎士甲", undefined, { timeout: 10000 });

  // One bar for both: a heavy hit by one of them lowers it on both screens.
  const strike = share => a.page.evaluate(share => { const w = window.__arena.world(), m = w.bosses[0]; if (w.state !== "playing" || m.hiddenUntil > w.time) return 0; m.hp -= m.maxHp * share; return share * 1000; }, share);
  // The crowd wore it down for as long as the browsers took to load. Start full.
  arena.maps.get(1).maya.bar = 1;
  let landed = 0;
  for (let i = 0; i < 30 && landed < 300; i++) { landed += await strike(.1); await sleep(500); }
  const [hitA, hitB] = await Promise.all([a.state(), b.state()]);
  // The wizard may land a few points of their own, which halves everyone's part.
  assert.equal(landed, 300);
  assert.ok(hitA.bar > .65 && hitA.bar < .9 && Math.abs(hitA.bar - hitB.bar) < .05, `one bar: ${hitA.bar} ${hitB.bar}`);
  assert.ok(Math.abs(hitA.shown - hitA.bar) < .05, `the HUD shows it: ${hitA.shown} ${hitA.bar}`);
  const before = (await a.state()).earned;
  await Promise.all([a, b].map(p => p.page.evaluate(() => { const g = window.__arena.world(); g.__said = []; const f = g.events.onAnnounce; g.events.onAnnounce = m => { g.__said.push(m); f(m); }; })));
  let dealt = 0;
  for (let i = 0; i < 14; i++) { dealt += await strike(.25); await sleep(600); }
  const said = await a.page.evaluate(() => window.__arena.world().__said);
  assert.ok(said.some(m => /蟻后鑽回地底/.test(m)), "she burrowed: " + said);
  // Every hit counts in full, however little was left on the shared bar; the
  // rest is the bonus for the burrows, a fifth of the damage at most.
  const gain = (await a.state()).earned - before;
  console.log("Hits:", dealt, "earned:", Math.round(gain));
  assert.ok(dealt >= 1000 && gain >= dealt - 1 && gain <= dealt * 1.2 + 250, `${gain} for ${dealt}`);
  assert.ok((await a.state()).sent > 500, "hunt points still go through the normal reports");

  // Choosing a card does not stop the fight: both open a level-up and leave it.
  const look = p => p.page.evaluate(() => { const w = window.__arena.world(), picker = document.querySelector("#picker");
    return { state: w.state, time: w.time, hp: w.hp, max: w.stats.maxHp, x: w.player.x, pending: w.pendingLevelUps, open: !picker.classList.contains("hidden"), title: document.querySelector("#pk-title").textContent,
      cards: [...document.querySelectorAll("#pk-cards .pk-name")].map(n => n.textContent).join(), zeny: w.zeny, loot: w.runLoot.length, chests: w.pickups.filter(p => p.kind === "chest" && !p.dead).length,
      away: document.querySelectorAll(".hunt-mate.away").length, dead: w.player.dead }; });
  const opened = p => p.page.waitForFunction(() => !document.querySelector("#picker").classList.contains("hidden"), undefined, { timeout: 5000 });
  const act = (p, fn, arg) => p.page.evaluate(fn, arg);
  // The cards float, so press where the first one is: a mouse on the desktop, a finger on the phone.
  // A new offer ignores presses for its first moments, against choosing by accident.
  const choose = async p => {
    await sleep(900);
    const spot = await act(p, () => { const r = document.querySelector("#pk-cards .pk-slot:not(.gone):not(.chosen) .pk-card")?.getBoundingClientRect(); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    if (spot) await (p === b ? p.page.touchscreen.tap(spot.x, spot.y) : p.page.mouse.click(spot.x, spot.y));
    await sleep(1000);
  };
  for (const p of [a, b]) await p.page.mouse.move(5, 400);
  for (const p of [a, b]) {
    await act(p, () => { const w = window.__arena.world(); w.autoPick = w.autoChest = w.autoDeity = false;
      // Only the chest this test drops: walking over another one would open it.
      for (const p of w.pickups) if (p.kind === "chest") p.dead = true;
      const drop = w.dropPickup.bind(w); w.dropPickup = (kind, ...rest) => { if (kind !== "chest" || w.__chest) drop(kind, ...rest); };
      // Levels come from this test alone, not from what the player happens to kill.
      const gain = w.gainExp.bind(w); w.gainExp = () => {}; w.__level = () => gain(w.expNext - w.exp);
      w.__level(); });
    await opened(p);
  }
  await sleep(900);
  await a.shot("world-boss-arena-pick.png"); await b.shot("world-boss-arena-pick-phone.png");
  const open = await look(a), openB = await look(b);
  assert.equal(open.state, "levelup"); assert.equal(openB.state, "levelup");
  // Hits land (some are dodged), the player walks, gear is collected and another level is gained.
  const wound = await act(a, () => { const w = window.__arena.world(), full = w.hp; w.god = false; w.pickShieldUntil = 0; for (let i = 0; i < 40 && w.hp >= full; i++) w.hurtPlayer(50); w.god = true; const lost = full - w.hp;
    w.dropPickup("loot", w.player.x, w.player.y, 0, 2301, 1, "maya"); w.__level(); return lost; });
  await a.page.keyboard.down("d"); await sleep(1500); await a.page.keyboard.up("d");
  const during = await look(a);
  console.log("While choosing:", JSON.stringify({ open, during }));
  assert.ok(during.open && during.state === "levelup", "the cards stay open");
  assert.ok(during.time > open.time + 1, "the fight goes on");
  assert.ok(wound > 0, "and she can hurt a player who is choosing");
  assert.ok(Math.abs(during.x - open.x) > 40, "walking works");
  assert.ok(during.loot > open.loot, "gear does not close or stop anything");
  assert.equal(during.cards, open.cards, "a new level does not change the open offer");
  assert.equal(during.pending, open.pending + 1);
  assert.equal(during.away + (await look(b)).away, 0, "nobody looks paused to the others");
  assert.ok([...arena.maps.get(1).players.values()].every(p => p.state === 0), "the service still counts them as fighting");
  // Real clicks: one choice for each level, then the fight is back to normal.
  for (const p of [a, b]) for (let i = 0; i < 12 && (await look(p)).open; i++) await choose(p);
  for (const p of [a, b]) { const now = await look(p); assert.ok(!now.open && now.state === "playing" && now.pending === 0, JSON.stringify(now)); }
  // A chest is chosen live too, and a level gained meanwhile is offered after it.
  await act(a, () => { const w = window.__arena.world(); w.zeny = 1e5; w.__chest = true; w.dropPickup("chest", w.player.x, w.player.y, 0); w.__chest = false; });
  await opened(a);
  const chest = await look(a);
  await act(a, () => { const w = window.__arena.world(); w.__level(); });
  await sleep(600);
  assert.ok((await look(a)).time > chest.time + .5 && (await look(a)).title === chest.title);
  await choose(a);
  await a.page.waitForFunction(title => !document.querySelector("#picker").classList.contains("hidden") && document.querySelector("#pk-title").textContent !== title, chest.title, { timeout: 5000 }).catch(async error => { await a.shot("world-boss-arena-fail.png"); throw new Error("no level offer after the chest: " + JSON.stringify(await look(a)), { cause: error }); });
  // Falling with cards open closes them; after a revive the level is offered again.
  await act(a, () => { const w = window.__arena.world(); w.god = false; w.pickShieldUntil = 0; w.revivesUsed = 99; w.perksLeft.revive = 1; w.hurtPlayer(1e9); });
  await a.page.waitForFunction(() => !document.querySelector("#gameover").classList.contains("hidden"), undefined, { timeout: 10000 });
  const fallen = await look(a);
  assert.ok(!fallen.open && fallen.state === "over" && fallen.pending > 0, JSON.stringify(fallen));
  await act(a, () => { const w = window.__arena.world(); w.god = true; w.autoPick = true; document.querySelector("#gameover").classList.add("hidden"); document.querySelector("#btn-revive")?.remove(); w.perkRevive(); });
  await a.page.waitForFunction(() => { const w = window.__arena.world(); return w.state === "playing" && w.pendingLevelUps === 0; }, undefined, { timeout: 5000 });
  await act(b, () => { const w = window.__arena.world(); w.autoPick = w.autoChest = w.autoDeity = true; });

  // The service restarts: both stand still and say so, then go on together.
  await service.close();
  await a.page.waitForFunction(() => window.__arena.state().status === "lost", undefined, { timeout: 10000 });
  for (const p of [a, b]) await p.page.locator("#wb-wait", { hasText: "重新連線中" }).waitFor({ timeout: 5000 });
  const lost = await a.state();
  await a.shot("world-boss-arena-waiting.png"); await b.shot("world-boss-arena-waiting-phone.png");
  await sleep(1500);
  const held = await a.state();
  assert.deepEqual([held.time, held.x, held.y, held.earned], [lost.time, lost.x, lost.y, lost.earned], "nothing moves while waiting");
  service = createPartyServer({ worldBoss: dungeon, sharedBoss: boss, sharedBossArena: createWorldBossArena({ worldBoss: boss }) });
  await service.listen(port);
  await Promise.all([a, b].map(p => p.page.waitForFunction(() => window.__arena.state().status === "live", undefined, { timeout: 40000 })));
  await a.page.waitForFunction(time => window.__arena.state().time > time + 1 && document.querySelector("#wb-wait").hidden, held.time, { timeout: 10000 });

  // Leaving frees the seat.
  await a.page.evaluate(() => { const w = window.__arena.world(); w.god = false; w.revivesUsed = 99; w.perksLeft.revive = 0; w.hp = 1; w.hurtPlayer(1e9); });
  await a.page.waitForFunction(() => !document.querySelector("#gameover").classList.contains("hidden") && document.querySelector("#wb-result"), undefined, { timeout: 20000 });
  await b.page.waitForFunction(() => window.__arena.state().labels === 0, undefined, { timeout: 10000 });
  // Entering from another window ends the hunt here, with the reason. No solo copy.
  const pid = await b.page.evaluate(() => JSON.parse(localStorage.getItem("ro-survivors.world-boss.v1")).pid);
  const other = new WebSocket(serviceUrl.replace("http", "ws") + "/shared-boss/socket", { origin: "http://localhost:1" });
  other.on("open", () => other.send(JSON.stringify({ t: "hello", v: ARENA_PROTOCOL, kind: "anon", id: pid, profile: { name: "Other", look: { job: "knight", gender: "m", hair: 1, hairColor: 0, cloth: 0, equip: {} } } })));
  await b.page.locator("#wb-result", { hasText: "你已在另一個視窗進入多人戰場" }).waitFor({ timeout: 20000 });
  assert.match(await b.page.locator("#wb-result").innerText(), /世界王：蟻后/);
  await b.shot("world-boss-arena-replaced-phone.png");
  other.terminate();
  await b.close();
  // Winning settles at once with the reward: the closing map must not hold the fight.
  const c = await hunter("hunter", "獵人丙", { width: 1280, height: 860 });
  const settings = boss.manage("test", { mode: "read" });
  assert.equal(boss.manage("test", { mode: "now", version: settings.version, rules: { ...settings.rules, auto: false, hp: 1 } }).error, undefined);
  await sleep(2500);
  assert.equal(boss.report({ key: "anon:last-hitter-000000", name: "最後一擊", job: "knight", run: "run-last-hit-1", seq: 1, points: 100, eventId: boss.view().event.id }).reason, "ok");
  await c.page.locator('#wb-result [data-reward="participation"]').waitFor({ timeout: 45000 });
  assert.match(await c.page.locator("#wb-result").innerText(), /世界王：蟻后[\s\S]*全服已擊敗蟻后/);
  assert.equal(await c.page.locator("#wb-wait:not([hidden])").count(), 0);
  // All of it counted for the world boss alone.
  assert.ok(boss.view().event.players >= 2 && boss.view().event.left < boss.view().event.max);
  assert.deepEqual([dungeon.view().event.players, dungeon.view().event.left], [0, dungeon.view().event.max]);
  assert.deepEqual(errors, []);
  console.log("World boss arena browser checks passed");
} finally {
  // Closing has hung on rare occasions: name the step instead of waiting forever.
  let step = "browser";
  const stuck = setTimeout(() => { console.error("Closing hangs at:", step, process.getActiveResourcesInfo().join(" ")); server.kill(); process.exit(1); }, 10000);
  crowd?.close();
  await browser?.close();
  step = "service";
  await service.close().catch(() => {});
  clearTimeout(stuck);
  server.kill();
}
