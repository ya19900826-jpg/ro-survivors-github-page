// World boss (phase two) in the real game against a local battle service whose
// world boss is always open: the special dungeon shows the shared pool, a world
// run reports hunt points, the queen burrows instead of dying, her phases follow
// the shared pool. A run ends fifteen game minutes after she arrives, with her burrowing
// away and a result screen; she also leaves when the event runs out; she dies
// as soon as everyone has beaten her; and the others' happenings show in battle.
// node tests/world-boss-browser.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createPartyServer } from "../server/party-server.mjs";
import { createWorldBoss } from "../server/world-boss.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));
const results = new URL("../test-results/", import.meta.url);
await mkdir(results, { recursive: true });
// One full bar and the burrow bonus reach phase two without ending the hunt.
// The service's clock can jump to the end of the event.
let shift = Date.UTC(2026, 11, 11, 4, 5) - Date.now(), rewardRoll = .05;
const contributions = [];
const boss = createWorldBoss({ times: "always", minutes: 60, firstPool: 1500, random: () => rewardRoll, now: () => Date.now() + shift,
  log(line) { if (line.startsWith('{"type":"world_boss_contribution"')) contributions.push(JSON.parse(line)); } });
function jumpToNextHunt() {
  // Allow one full report at the maximum rate in the new event.
  shift = boss.view().event.endsAt - Date.now() + (300 + 2) * 1000;
}
const service = createPartyServer({ worldBoss: boss });
const serviceUrl = await service.listen();
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0", "--party-server", serviceUrl + "/"], { cwd: repo });
const url = await new Promise((resolve, reject) => {
  let output = "";
  const timeout = setTimeout(() => reject(new Error("Local test server did not start")), 10000);
  server.stdout.on("data", data => {
    output += data;
    const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
    if (match) { clearTimeout(timeout); resolve(match[0]); }
  });
  server.once("error", reject);
  server.once("exit", code => { if (code) reject(new Error(`Server exited: ${code}`)); });
});

const hook = `
window.__wbTest={stageEnemyDamage,st,io,OI,II,_e,An,Xe,Bc,Pt,Ca,jt,Zt,dg,Lh,ig,vb,yg,
 make(job,id='wb-test'){const c={...OI(job),id,name:'世界王測試',slot:0,job,look:{gender:'m',hair:1,hairColor:0,cloth:0},
  record:II(),createdAt:Date.now(),level:50,jobLevel:50};if((_e(job).rank??1)===2)c.promotion=job;io(c);return st(id);},
 app:Es,getWorld:()=>W,close:cl,start:Zi,hideSplash:()=>Gt.hide(),openSpecialDungeons,
 run:(w,n)=>{for(let i=0;i<n;i++){w.state='playing';w.tick(.05);}},
 // Ticks without forcing the state, so a run that ended stays over.
 play:(w,n)=>{for(let i=0;i<n&&w.state!=='over';i++)w.tick(.05);},
 wbRun:()=>currentWorldBossRun(),armed:()=>worldBossRunArmed(),worldBossPlayerId,saveMayaRewards,Nr,OT,cell:()=>dt/2,setSpeed:oW,speed:()=>qc,
 async armWorld(c){const endpoint=await worldBossServer(),pid=worldBossPlayerId(),job=c.promotion??c.job,
  view=await askWorldBoss(endpoint,{kind:'anon',id:pid,name:c.name,job});armWorldBossRun(createWorldBossRun({endpoint,pid,name:c.name,job,view}));},
 async battle(c){await Zi(c,undefined,{...An,bank:1},'ant_nest');const w=W;await w.world3d.whenReady();w.god=true;
  for(let i=0;i<2;i++){w.state='playing';w.tick(.05);}
  const maya=w.bosses.find(b=>b.def.id==='maya');
  if(!maya || w.nextBoss!==1)throw Error("Maya did not spawn on entry");
  return {w,maya};},
 async waitOver(w){for(let i=0;i<200&&w.state!=='over';i++){for(let j=0;j<5&&w.state!=='over';j++)w.tick(.05);await new Promise(r=>setTimeout(r,20));}
  for(let i=0;i<100&&!document.querySelector('#wb-result')?.textContent.includes('#');i++)await new Promise(r=>setTimeout(r,50));}
};`;

const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
let browser;
try {
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}), headless: true, args: ["--enable-unsafe-swiftshader"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
  // These assertions check the Traditional Chinese announcements, independent of the browser locale.
  await context.addInitScript(() => localStorage.setItem("ro-survivors:settings", JSON.stringify({ lang: "zh-TW", muted: true })));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => { errors.push(error.message); console.error("Page error:", error.message); });
  const main = await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url), "utf8");
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({ contentType: "text/javascript", body: main + hook }));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__wbTest && !document.querySelector("#sp-play").disabled, undefined, { timeout: 120000 });
  await page.evaluate(() => { window.__wbTest.app.ticker.stop(); window.__wbTest.hideSplash(); });

  const sync = await page.evaluate(async () => {
    const { createWorldBossRun, mountWorldBossHud } = await import("/standalone-world-boss.js");
    const view = { active:true, now:Date.now(), event:{id:"hunt", endsAt:Date.now()+60000, share:1}, me:{points:0} };
    const replies = [
      () => { throw new TypeError("network"); },
      () => { throw new DOMException("timeout","TimeoutError"); },
      () => new Response(null,{status:503}),
      () => new Response(null,{status:429,headers:{"Retry-After":"10"}}),
      () => Response.json({...view, report:{accepted:70,reason:"capped"}}),
      () => Response.json(view)
    ];
    const run = createWorldBossRun({endpoint:"local",pid:"test-world-boss-id",name:"甲",view,fetchImpl:async()=>replies.shift()()});
    const hud = mountWorldBossHud(run, (es,en,zh)=>zh);
    try {
      run.add(100);
      const messages = [], outstanding = [];
      for (let i=0; i<6; i++) {
        if (i===4) run.retryAt=0;
        await run.flush();
        messages.push(document.querySelector("#wb-hud .wb-off")?.textContent ?? "");
        if (i >= 4) outstanding.push(run.outstanding);
      }
      return { messages, outstanding, sent: run.sent };
    } finally { hud.remove(); }
  });
  assert.match(sync.messages[0], /連線中斷/);
  assert.match(sync.messages[1], /請求逾時/);
  assert.match(sync.messages[2], /討伐服務暫時無法使用/);
  assert.match(sync.messages[3], /伺服器限流.*0:10.*重試/);
  assert.doesNotMatch(sync.messages.join(" "), /待確認|待補送/);
  assert.deepEqual(sync.messages.slice(4), ["", ""]);
  assert.deepEqual(sync.outstanding, [0, 0]);
  assert.equal(sync.sent, 70);

  // The single-player fountain plaza opens the Special Dungeon without a party
  // getter. No mode choice, local practice launch, or service request.
  const fountain = await page.evaluate(async () => {
    const t = window.__wbTest, c = t.make("knight");
    const asked = [];const original = window.fetch;window.fetch = (url, ...rest) => { asked.push(String(url)); return original(url, ...rest); };
    t.openSpecialDungeons(c.id);
    document.querySelector('#sd-list .stg-card[data-stage="ant_nest"]').click();
    await new Promise(r => setTimeout(r, 600));
    window.fetch = original;
    const state = { world: !!document.querySelector("#sd-detail [data-world]"), mode: !!document.querySelector("[data-nest]"),
      disabled:document.querySelector("#sd-go").disabled,
      asked: asked.filter(url => /world-boss|shared-boss/.test(url)).length };
    document.querySelector("#sd-close").click();
    return state;
  });
  if (fountain.world || fountain.mode || fountain.asked || !fountain.disabled) throw Error("The fountain plaza offers the world boss: " + JSON.stringify(fountain));
  console.log("Fountain:", JSON.stringify(fountain));

  // Closed or unreachable events never launch a local battle. Even a late
  // response cannot change the button after the player switches to Ms008.
  const blocked = await page.evaluate(async () => {
    const t = window.__wbTest, c = t.st("wb-test"), original = window.fetch;
    t.OT({ ...t.Nr(), count: 2, hp: 2, damage: 1.5, pace: 2, easy: 1, bank: 1 });
    const select = id => document.querySelector('#sd-list [data-stage="'+id+'"]').click();
    const go = document.querySelector("#sd-go");
    const waitFor = async selector => {
      for (let i=0; i<100; i++) {
        if (document.querySelector(selector)) return;
        await new Promise(resolve=>setTimeout(resolve,20));
      }
      throw Error("Missing panel " + selector);
    };
    let state=null, release;
    window.fetch = (url,...rest) => String(url).endsWith("/world-boss")
      ? state==="pause" ? new Promise(resolve=>{release=resolve}) : Promise.resolve(Response.json(state))
      : original(url,...rest);
    try {
      t.openSpecialDungeons(c.id, undefined, () => null);
      select("ant_nest");
      await waitFor("#sd-detail .wb-note");
      const unavailable=go.disabled && !document.querySelector("#sd-detail").textContent.includes("練習");
      state={active:false,event:null,now:1000,next:60000};
      select("ant_nest");
      await waitFor("#sd-detail .wb-head");
      const closed=go.disabled && document.querySelector(".wb-head").textContent.includes("下次出現");
      state={active:true,now:1000,event:{id:"open",endsAt:60000,max:1,left:1,share:1,phase:1,players:0}};
      select("ant_nest");
      await waitFor("#sd-detail .wb-head");
      if(go.disabled)throw Error("Open event blocked");
      state={active:false,event:null,now:2000,next:60000};
      go.click();
      await waitFor('#sd-detail .wb-availability[data-state="waiting"]');
      const expired=go.disabled && !t.armed() && !t.getWorld();
      state="pause";
      select("ant_nest");
      const pending=go.disabled;
      select("mvp_arena");
      release(Response.json(null));
      await new Promise(resolve=>setTimeout(resolve,30));
      return {unavailable,closed,expired,pending,back:!go.disabled};
    } finally {
      window.fetch=original;
      document.querySelector("#sd-close").click();
    }
  });
  assert.deepEqual(blocked,{unavailable:true,closed:true,expired:true,pending:true,back:true});
  // Leave the same panel open while the administrator changes the clock.
  // Use a separate ledger so these commands cannot affect the fight below.
  const start=Date.parse("2026-12-18T18:40:00+08:00");
  let clock=start;
  const preview=createWorldBoss({now:()=>clock});
  const configure=(patch,offset=0)=>{
    const s=preview.manage("fixture",{mode:"read"});
    const result=preview.manage("fixture",{mode:offset?"at":"now",version:s.version,
      rules:{...s.rules,...patch},due:start+offset*60000,confirmCancel:s.event?.id});
    assert.ok(!result.error);
  };
  const respond=route=>route.fulfill({json:preview.view()});
  const size=page.viewportSize();
  const slot=page.locator("#sd-detail .wb-availability");
  const go=page.locator("#sd-go");
  const waitState=async (state,label)=>{
    await page.locator('#sd-detail .wb-availability[data-state="'+state+'"]').waitFor({timeout:11000});
    assert.equal(await slot.locator(".wb-current strong").textContent(),label);
    assert.equal(await page.locator("#sd-detail .stg-banner-state").textContent(),label);
    assert.equal(await go.isEnabled(),state==="live");
    assert.ok(await slot.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  };
  const shot=name=>page.screenshot({path:fileURLToPath(new URL("world-boss-status-"+name+".png",results))});
  await page.route("**/world-boss",respond);
  try{
    configure({schedule:"weekly",times:["12:00","20:00"]});
    configure({enabled:false},5);
    configure({enabled:true,times:["19:30","22:30"]},10);
    configure({enabled:false},180);
    await page.evaluate(()=>{
      const t=window.__wbTest;
      t.openSpecialDungeons(t.st("wb-test").id,undefined,()=>null);
      document.querySelector('#sd-list [data-stage="ant_nest"]').click();
    });
    await waitState("waiting","等待開戰");
    assert.match(await slot.locator(".wb-head").innerText(),/下次出現.*19:30/);
    await slot.locator("summary").click();
    assert.match(await slot.innerText(),/恢復開放.*19:30.*22:30/);
    await shot("waiting");
    clock=start+5*60000;
    await waitState("closed","已關閉");
    assert.doesNotMatch(await slot.innerText(),/12:00|20:00|現行時段|下次出現/);
    assert.match(await slot.innerText(),/恢復開放/);
    assert.ok(await slot.locator("details").evaluate(el=>el.open));
    await page.setViewportSize({width:390,height:844});
    await shot("closed-mobile");
    clock=start+50*60000;
    await waitState("live","戰鬥中");
    assert.match(await slot.innerText(),/現行時段.*19:30.*22:30/);
    assert.doesNotMatch(await slot.innerText(),/恢復開放/);
    await shot("live-mobile");
    configure({enabled:false});
    await waitState("closed","已關閉");
    assert.match(await slot.innerText(),/討伐已取消/);
    assert.doesNotMatch(await slot.innerText(),/19:30|22:30|排程預告/);
    assert.equal(await page.locator("#sd-detail .wb-bar").count(),0);
  }finally{
    await page.evaluate(()=>document.querySelector("#sd-close").click());
    await page.unroute("**/world-boss",respond);
    await page.setViewportSize(size);
    preview.history?.close();
  }
  const entry = await page.evaluate(async () => {
    const t = window.__wbTest, c = t.st("wb-test");
    t.openSpecialDungeons(c.id, undefined, () => null);
    document.querySelector('#sd-list .stg-card[data-stage="ant_nest"]').click();
    for (let i = 0; i < 100 && !document.querySelector("#sd-detail .wb-head"); i++) await new Promise(r => setTimeout(r, 50));
    if (document.querySelector("[data-nest]") || document.querySelector("#sd-go").disabled ||
        document.querySelector("#sd-detail .stg-banner-text b").textContent !== "副本王：蟻后")
      throw Error("Ant Hell should have one direct departure");
    const note = document.querySelector('#sd-detail [data-out="nest"]').textContent;
    const card = document.querySelector('#sd-detail .stg-boss[data-mob="maya"] small').textContent;
    const rules = document.querySelector('#sd-detail [data-nest-rules]').textContent;
    if (!rules.includes("蟻后登場起算 15 分鐘")) throw Error("Incorrect world hunt duration: " + rules);
    if (/Tiara|Crown|Safety Ring|蟻后寵物蛋|蟻后卡片/.test(rules)) throw Error("Rewards leaked into the rules");
    const prizes = document.querySelector("#sd-detail .wb-prizes");
    if (prizes?.previousElementSibling?.textContent !== "獎品") throw Error("Missing Ant Hell rewards section");
    const items = [...prizes.querySelectorAll("[data-prize]")];
    if (items.map(el => el.textContent).join() !== "蟻后寵物蛋,后冠,王冠,防禦戒指,蟻后卡片")
      throw Error("Unexpected prizes: " + prizes.textContent);
    if (!/寶箱.*僅限本場使用/.test(rules) || /寶箱|需自行拾取/.test(prizes.textContent))
      throw Error("Run-only chests belong in the battle rules");
    if (prizes.querySelector("dt:last-of-type")?.textContent !== "最後一擊") throw Error("Incorrect last-hit label");
    await Promise.all(items.map(el => el.querySelector("img").decode()));
    const sources = prizes.querySelector("dl").textContent;
    if (!/鑽地掉落.*10%.*T4.*參與獎.*蟻后寵物蛋.*已持有.*貢獻獎.*前 5 名.*一件 T4 聖物裝備.*最後一擊.*蟻后卡片 10%.*聖物.*30%/.test(sources))
      throw Error("Missing world reward details: " + sources);
    document.querySelector("#sd-go").click();
    let w = null;
    for (let i = 0; i < 400 && !(w = t.getWorld())?.stageId?.startsWith("ant_nest"); i++) await new Promise(r => setTimeout(r, 50));
    const shown = document.querySelector("#npc-text .diff");
    const dialog = !!shown && shown.offsetParent !== null;
    await w?.world3d?.whenReady();
    const o = w?.difficulty ?? {};
    // A solo world run plays at a fixed 2x: no speed button, and speed changes are refused.
    await new Promise(r => setTimeout(r, 300));
    const speedButton = !!document.querySelector('[data-battle-control="speed"]');
    t.setSpeed(3);
    const locked = { speed: t.speed(), pace: w.difficulty.pace, button: speedButton };
    const state = { note, card, rules, locked, dialog, stage: w?.stageId, armed: t.armed(),
      difficulty: { count: o.count, hp: o.hp, damage: o.damage, speed: o.speed, events: o.events, easy: o.easy ?? 0, pace: o.pace ?? 1, bank: o.bank } };
    // The queen must spawn on the first tick in the middle chamber.
    const cell = t.cell(), at = ([x, y]) => ({ x: (x + .5) * cell, y: (y + .5) * cell });
    const start = at(w.script.start), mvp = at(w.script.mvpAt);
    state.layout = { start: w.script.start, mvpAt: w.script.mvpAt, bossAt: w.script.bosses[0].t,
      fromStart: Math.round(Math.hypot(w.player.x - start.x, w.player.y - start.y)),
      mapCentre: Math.round(Math.hypot(w.player.x - 150 * cell, w.player.y - 150 * cell) / cell) };
    w.god = true;
    t.run(w, 1);
    state.eliteEvery = w.eliteEvery;
    const maya = w.bosses.find(b => b.def.id === "maya");
    state.queen = maya ? { at: Math.round(w.time), fromSpot: Math.round(Math.hypot(maya.x - mvp.x, maya.y - mvp.y)), scale: maya.def.scale, radius: maya.def.radius, drawn: maya.sprite.scale.x, attack: maya.damage / t.stageEnemyDamage(w, { def: maya.def, damage: maya.def.damage }),
      fromPlayer: Math.round(Math.hypot(maya.x - w.player.x, maya.y - w.player.y)), hud: !!document.querySelector("#wb-hud") } : null;
    // Unlike a stage's final MVP, the queen does not stop the waves: ants keep coming to level on.
    t.run(w, 300);
    state.afterQueen = w.enemies.filter(e => !e.dead && !e.def.boss && !e.summonPower).length;
    t.close();
    return state;
  });
  const d = entry.difficulty;
  if (entry.dialog || entry.stage !== "ant_nest" || !entry.armed || !entry.note.includes("固定標準難度")
    || [d.count, d.hp, d.damage, d.speed, d.events].some(v => v !== 1) || d.pace !== 2 || d.easy !== 0 || d.bank !== 1
    || !entry.note.includes("2 倍速") || !entry.card.includes("0:00") || !entry.rules.includes("鑽地回滿") || entry.locked.speed !== 2 || entry.locked.pace !== 2 || entry.locked.button)
    throw Error("World boss entry did not start at the standard difficulty: " + JSON.stringify(entry));
  console.log("Blocked states:", JSON.stringify(blocked));
  const L = entry.layout, Q = entry.queen;
  if (L.bossAt !== 0 || L.fromStart > 64 || L.mapCentre > 20 || !Q || Q.fromSpot > 120 || Q.scale !== 2 || Q.radius !== 72 || Q.drawn !== 2 || Q.attack !== 1 || !Q.hud)
    throw Error("World layout: " + JSON.stringify({ L, Q }));
  if (entry.eliteEvery !== 15 || entry.afterQueen < 15)
    throw Error("The ant waves stopped during the hunt");
  console.log("Entry:", JSON.stringify(entry));

  // The armed run belongs to the next Ant Nest battle.
  const fight = await page.evaluate(async () => {
    const t = window.__wbTest, c = t.st("wb-test");
    await t.armWorld(c);
    const {w, maya}=await t.battle(c);
    if (!document.querySelector("#wb-hud")) throw Error("World boss HUD did not mount");
    if (maya.hpFloor !== 1) throw Error("Maya can die in a world boss run");
    // Half her bar is 500 points; emptying it makes her burrow and come back for a bonus.
    maya.hp = maya.maxHp * .5; t.run(w, 2);
    maya.hp = 0; t.run(w, 2);
    const burrowed = { dead: maya.dead, full: maya.hp === maya.maxHp, hidden: maya.hiddenUntil > w.time };
    // The burrow drops a chest for the run, and her loot only by chance.
    const drops = () => ({ chests: w.pickups.filter(p => p.kind === "chest").length + w.chestsOpened,
      loot: [...w.pickups.filter(p => p.kind === "loot").map(p => p.ref), ...w.runLoot.map(l => l.id)] });
    burrowed.drops = drops();
    if (w.pickups.some(p => p.kind === "egg" || p.kind === "card")) throw Error("Burrowing gave a pet or card");
    // Her world loot is tier 4 at item level 60, whatever the nest's own tier (one
    // dropped here as a burrow would, besides any the burrow itself dropped).
    w.dropPickup("loot", maya.x, maya.y + 60, 0, 2615, 3, "maya");
    for (const pickup of w.pickups.filter(p => p.kind === "loot" && !p.dead)) { w.collect(pickup); pickup.dead = true; }
    burrowed.gear = w.runLoot.filter(l => l.src === "maya").map(l => ({ id: l.id, tier: l.tier, ilvl: l.ilvl, quality: l.quality }));
    w.state = "playing";
    t.run(w, 60);
    // Wait for the answer with the shared pool, then for her brain to start phase two.
    const eggs = () => w.enemies.some(e => !e.dead && e.def.id === "ant_egg");
    for (let i = 0; i < 100 && !(document.querySelector("#wb-hud .wb-me")?.textContent.includes("#1") && maya.worldShare < .66 && eggs()); i++) { await new Promise(r => setTimeout(r, 50)); t.run(w, 41); }
    return { burrowed, maxHp: maya.maxHp, hud: document.querySelector("#wb-hud").textContent, share: maya.worldShare, eggs: w.enemies.filter(e => !e.dead && e.def.id === "ant_egg").length };
  });
  const after = boss.view();
  // Half a bar (500), the other half and the burrow bonus (700): about 1200 points,
  // capped to 600 points in one full report at the maximum rate.
  if (fight.burrowed.dead || !fight.burrowed.full || !fight.burrowed.hidden) throw Error("Maya did not burrow: " + JSON.stringify(fight));
  const { drops } = fight.burrowed;
  if (drops.chests < 1 || drops.loot.length > 1 || fight.burrowed.gear.length !== drops.loot.length + 1
    || fight.burrowed.gear.some(gear => gear.tier !== 4 || gear.ilvl !== 60 || gear.quality < 3))
    throw Error("The burrow did not drop a chest, or her loot is not tier 4: " + JSON.stringify(fight.burrowed));
  const points = after.event.top[0]?.points ?? 0, taken = after.event.max - after.event.left;
  if (points !== 600 || after.event.top[0]?.name !== "世界王測試" || Math.abs(taken - points) > 1) throw Error("Service pool: " + JSON.stringify(after.event));
  // Under 66% of the shared pool: phase two, so she lays eggs although her own bar is full.
  if (Math.abs(fight.share - after.event.share) > .05 || fight.share > .66 || fight.eggs < 1) throw Error("Phase did not follow the shared pool: " + JSON.stringify(fight));
  console.log("Fight:", JSON.stringify(fight));
  const burrowFeed = boss.view().event.feed.filter(entry => entry.type === "burrow").map(entry => entry.name);
  if (!burrowFeed.includes("世界王測試")) throw Error("The burrow did not reach the event feed: " + JSON.stringify(boss.view().event.feed));

  // Fifteen game minutes after she arrived the run is over: she burrows away, the last
  // points go out and the result screen shows this run's points and rank.
  const timeUp = await page.evaluate(async () => {
    const t = window.__wbTest, w = t.getWorld(), run = t.wbRun(), maya = w.bosses.find(b => b.def.id === "maya");
    // Counted from her arrival in game time (the solo run plays at 2x, so more has passed by now).
    const clock = { left: run.left(), total: run.left() + w.time - maya.bornAt, mvp: w.mvpUntil - w.time };
    // Cross the old ten-minute limit with five game minutes left.
    w.time += run.left() - 300;
    t.play(w, 2);
    if (run.finishing || run.ended || run.left() < 299 || w.script.runLength !== 900)
      throw Error("The hunt did not continue past ten minutes");
    w.time += run.left() - .2;
    t.play(w, 10);
    await run.finishing;
    t.play(w, 3);
    const leaving = { hidden: maya.hiddenUntil > w.time, gone: maya.view.alpha < 1 };
    await t.waitOver(w);
    Object.assign(leaving, { removed: maya.removed, dead: maya.dead, meteors: !!w.meteorsOn });
    const result = document.querySelector("#wb-result")?.textContent ?? "";
    const state = { clock, leaving, over: w.state, ended: run.ended, title: document.querySelector("#go-title").textContent, result,
      visible: !document.querySelector("#gameover").classList.contains("hidden"), hud: !!document.querySelector("#wb-hud") };
    t.close();
    return state;
  });
  if (Math.abs(timeUp.clock.total - 900) > 1 || timeUp.clock.left <= 0 || Math.abs(timeUp.clock.mvp - timeUp.clock.left - .5) > .1)
    throw Error("The run clock is not fifteen minutes: " + JSON.stringify(timeUp.clock));
  if (!timeUp.leaving.hidden || !timeUp.leaving.removed || timeUp.leaving.dead || timeUp.leaving.meteors || timeUp.over !== "over" || timeUp.ended !== "time" || !timeUp.visible
    || timeUp.hud || timeUp.title !== "討伐結束" || !timeUp.result.includes("本場時間到") || !timeUp.result.includes("本場討伐點") || !timeUp.result.includes("#1"))
    throw Error("Fifteen minutes did not end the run: " + JSON.stringify(timeUp));
  console.log("Time up:", JSON.stringify(timeUp));
  assert.doesNotMatch(timeUp.result, /貢獻獎/);

  // The event runs out with the pool left: the queen burrows away mid-run and the
  // run ends. (With back-to-back test events the next one has already opened.)
  const escapedRun = await page.evaluate(async () => {
    const t = window.__wbTest, c = t.st("wb-test");
    await t.armWorld(c);
    const { w, maya } = await t.battle(c);
    window.__wbEscape = { w, maya };
    return { hud: !!document.querySelector("#wb-hud"), floor: maya.hpFloor };
  });
  if (!escapedRun.hud || escapedRun.floor !== 1) throw Error("Second world run did not start: " + JSON.stringify(escapedRun));
  jumpToNextHunt();
  const escaped = await page.evaluate(async () => {
    const t = window.__wbTest, { w, maya } = window.__wbEscape, run = t.wbRun();
    for (let i = 0; i < 100 && !maya.removed; i++) { t.play(w, 41); await new Promise(r => setTimeout(r, 50)); }
    const removed = maya.removed, dead = maya.dead;
    await t.waitOver(w);
    const state = { removed, dead, over: w.state, ended: run.ended, title: document.querySelector("#go-title").textContent,
      result: document.querySelector("#wb-result")?.textContent ?? "" };
    t.close();
    return state;
  });
  if (!escaped.removed || escaped.dead || escaped.over !== "over" || escaped.ended !== "escaped" || escaped.title !== "討伐結束" || !escaped.result.includes("討伐時間結束"))
    throw Error("The queen did not leave when the event ran out: " + JSON.stringify(escaped));
  console.log("Escaped:", JSON.stringify(escaped));
  const stats = contributions.find(row => row.eventId === after.event.id && row.name === "世界王測試");
  assert.equal(stats.result, "escaped");
  assert.ok(stats.rawDamage >= fight.maxHp - 1);
  assert.ok(Math.abs(stats.rawPoints - stats.rawDamage / fight.maxHp * 1000 - 200) < .01);
  assert.ok(stats.clippedReports >= 1 && stats.clippedPoints > 599);

  // A new event: everyone else finishes the pool. Their happenings show in the
  // battle's feed, her floor goes and she can be killed.
  await page.evaluate(async () => {
    const t = window.__wbTest, c = t.st("wb-test");
    await t.armWorld(c);
    window.__wbDefeat = await t.battle(c);
  });
  boss.report({ key: "anon:someone-else-burrows", name: "其他玩家", job: "wizard", run: "run-other-burrow", seq: 1, points: 10, burrows: 1 });
  shift += 2000;
  boss.report({ key: "anon:someone-else-burrows", name: "其他玩家", job: "wizard", run: "run-other-burrow", seq: 2, points: 300, burrows: 1 });
  const feedLine = await page.evaluate(async () => {
    const t = window.__wbTest, { w } = window.__wbDefeat;
    for (let i = 0; i < 100 && !document.querySelector("#wb-hud .wb-feed li"); i++) { await new Promise(r => setTimeout(r, 50)); t.run(w, 41); }
    return document.querySelector("#wb-hud .wb-feed")?.textContent ?? "";
  });
  if (!feedLine.includes("其他玩家 讓蟻后鑽回地底")) throw Error("Others' burrows did not show in battle: " + feedLine);
  // Later events open at least at the floor (50,000): enough other players to empty it.
  for (let i = 0; !boss.view().event.result && i < 200; i++)
    boss.report({ key: `anon:someone-else-${String(i).padStart(5, "0")}`, name: "其他玩家", job: "wizard", run: `run-other-0${i}`, seq: 1, points: 1000 });
  async function finishMaya() {
    return page.evaluate(async () => {
      const t = window.__wbTest, { w, maya } = window.__wbDefeat;
      const run = t.wbRun();
      await run.flush();
      t.play(w, 2);
      const hud = document.querySelector("#wb-hud").textContent;
      const feed = [...document.querySelectorAll("#wb-hud .wb-feed li")].map(li => li.textContent);
      if (!maya.dead || !run.victoryShown || run.ended !== "defeated" || Math.abs(w.closeAt-w.time-15)>.15)
        throw Error("No automatic victory: "+JSON.stringify({dead:maya.dead,ended:run.ended,left:w.closeAt-w.time}));
      const drops = w.pickups.filter(p => ["egg","loot","card"].includes(p.kind)).map(p => p.kind);
      if (w.runEggs.length || w.runLoot.length || w.runCards.length) throw Error("Premature reward");
      const previous = new Set(t.Pt().inventory.map(item => item.uid));
      w.time = w.closeAt-.01;
      t.play(w, 2);
      await run.finishing;
      const eggs = w.runEggs.slice(), gear = w.runLoot.slice();
      if (!document.querySelector('#wb-result [data-reward="participation"]') || document.querySelector('#wb-result [data-reward="last-hit"]'))
        throw Error("Wrong participation breakdown");
      const pet = t.Bc().pets.maya, saved = t.st("wb-test").inventory.filter(item => item.src === "maya" && !previous.has(item.uid));
      t.close();
      return { floor:maya.hpFloor, hud, feed, removed: !document.querySelector("#wb-hud"), drops, eggs, gear, pet, saved };
    });
  }
  const end = await finishMaya();
  if (end.floor !== 0 || !end.hud.includes("全服已擊敗蟻后") || !end.removed || !end.feed.some(line => line.includes("最後一擊")))
    throw Error("Defeat did not reach the battle: " + JSON.stringify(end));
  console.log("End:", JSON.stringify(end));
  assert.deepEqual(end.drops, []);
  assert.deepEqual(end.eggs, [9149]);
  assert.equal(end.pet.intimacy, 250);
  assert.deepEqual(end.gear, []);

  // After hatching the companion, the next event awards one piece of gear.
  jumpToNextHunt();
  await page.evaluate(async () => {
    const t = window.__wbTest, c = t.st("wb-test");
    await t.armWorld(c);
    window.__wbDefeat = await t.battle(c);
  });
  for (let i = 0; !boss.view().event.result && i < 200; i++)
    boss.report({ key: `anon:someone-else-00000${i}`, name: "其他玩家", job: "wizard", run: `run-other-0${i}`, seq: 1, points: 1000 });
  const owned = await finishMaya();
  assert.deepEqual(owned.eggs, []);
  assert.deepEqual(owned.pet, end.pet);
  assert.equal(owned.gear.length, 1);
  const [reward] = owned.gear;
  assert.deepEqual(owned.drops, []);
  assert.ok([2234, 2235, 2615].includes(reward.id));
  assert.equal(owned.saved.length, 1);
  assert.equal(owned.saved[0].itemId, reward.id);
  assert.equal(owned.saved[0].tier, 4);
  assert.equal(owned.saved[0].ilvl, 60);
  assert.ok(owned.saved[0].quality >= 3);

  // Starting from an already closed event cannot mint a second reward.
  const replayed = await page.evaluate(async () => {
    const t = window.__wbTest, c = t.st("wb-test");
    await t.armWorld(c);
    const { w, maya } = await t.battle(c);
    maya.hp = 0;
    w.killEnemy(maya);
    const prize = w.pickups.some(p => ["egg","loot"].includes(p.kind));
    t.close();
    return prize;
  });
  assert.equal(replayed, false);

  // Carry an earlier run's contribution into the winning run. Other players
  // share the same display name, so only the personal rank can identify us.
  const beforePrize = await page.evaluate(() => window.__wbTest.Pt().cards[4146] ?? 0);
  assert.equal(beforePrize, 0, "other players' victory notices must not grant a card");
  const pid = await page.evaluate(() => window.__wbTest.worldBossPlayerId());
  for (const [roll, id, title, rank] of [[.05, 4146, "蟻后卡片", 1], [.2, 2234, "后冠", 5], [.5, 2235, "王冠", 6]]) {
    const topFive = rank <= 5;
    rewardRoll = roll;
    jumpToNextHunt();
    boss.report({ ...reportForPool(999, 450), key: "anon:" + pid });
    for (let i = 0; boss.view().event.left > 5 && i < 300; i++)
      boss.report(reportForPool(i, Math.min(i < rank - 1 ? 600 : 400, boss.view().event.left - 5)));
    assert.equal(boss.view().event.left, 5);
    await page.evaluate(async () => {
      const t = window.__wbTest, c = t.st("wb-test");
      await t.armWorld(c);
      window.__wbPrize = await t.battle(c);
      await t.wbRun().flush(); // Bind the returning hunter before the final hit.
    });
    shift += 2000;
    const prize = await page.evaluate(async item => {
      const t = window.__wbTest, { w, maya } = window.__wbPrize, r = t.wbRun();
      const count = () => item === 4146 ? t.Pt().cards[item] ?? 0 : t.Pt().inventory.filter(i => i.itemId === item).length;
      const before = count();
      // Force normal MVP rolls to Epic so an accidental shared quality roll cannot pass.
      w.rollT3GearQuality = () => 3;
      const prior = new Set(t.Pt().inventory.map(i => i.uid));
      r.add(100);
      if(item===4146){
        // Final points make the kill at the exact fifteen-minute boundary.
        w.time+=r.left();
        t.play(w,1);
        await r.finishing;
      }else{
        // A queen already underground must die without a second burrow.
        maya.hiddenUntil=w.time+2;maya.view.alpha=0;
        await r.flush();
      }
      t.play(w,2);
      const feed = document.querySelector("#wb-hud .wb-feed").textContent;
      if (r.lastHitReward !== item || !maya.dead || !r.victoryShown || count() !== before || !w.wbSafe)
        throw Error("Wrong victory: " + JSON.stringify({feed,item,actual:r.lastHitReward,dead:maya.dead,ended:r.ended}));
      if(w.closeAt-w.time<14.8||w.closeAt-w.time>15)throw Error("Lost victory time");
      if (w.runCards.includes(4146) || t.dg.maya || w.pickups.some(p => ["card","loot","egg"].includes(p.kind))) throw Error("Manual prize");
      w.god=false;const hp=w.hp;w.hurtPlayer(1000,undefined,true);
      if(w.hp!==hp)throw Error("Damaged in victory countdown");
      w.time=w.closeAt-.01;
      t.play(w,2);
      w.events.onGameOver(true);
      // Network settlement can finish before the browser locks and saves the rank prize.
      await r.saving;
      const result = document.querySelector("#wb-result");
      const prizes = [...result.querySelectorAll(".wb-reward")].map(n=>[n.dataset.reward,n.querySelector("strong").textContent]);
      const saved=t.Pt().inventory.filter(i=>!prior.has(i.uid)&&i.src==="maya").map(i=>[i.itemId,i.quality,i.tier,i.ilvl]);
      const relic=result.querySelector('[data-reward="last-hit"] small').textContent.includes("聖物");
      return {feed,prizes,delta:count()-before,bonus:r.participation,card:!!result.querySelector(".wb-card-prize"),saved,relic,
        rank:r.state.me.rank,extra:r.rankReward,label:result.querySelector('[data-reward="rank"] small')?.textContent};
    }, id);
    assert.equal(prize.rank, rank);
    assert.equal(prize.delta, 1 + Number(id===prize.bonus) + Number(id===prize.extra?.id));
    assert.ok(prize.feed.includes(`全服已擊敗蟻后！ 最後一擊: 世界王測試，獲得[${title}]`));
    assert.deepEqual(prize.prizes[0],["last-hit",title]);
    assert.equal(prize.prizes[1][0],"participation");
    assert.equal(prize.prizes.length, topFive ? 3 : 2);
    if (topFive) {
      assert.equal(prize.extra.rank, rank);
      assert.ok([2234,2235,2615].includes(prize.extra.id));
      assert.equal(prize.extra.quality, 5);
      assert.equal(prize.label, "貢獻獎");
    } else assert.equal(prize.extra, null);
    assert.equal(prize.card,id===4146);
    assert.equal(prize.relic,id!==4146);
    assert.deepEqual(prize.saved, [...(id===4146?[]:[[id,5,4,60]]),[prize.bonus,3,4,60],...(topFive?[[prize.extra.id,5,4,60]]:[])]);
    if (topFive) {
      const duplicate = await page.evaluate(async () => {
        const t = window.__wbTest, replay = { ...t.wbRun(), rankReward: null };
        const awarded = [], replies = [];
        const claim = replay.claimRankReward;
        replay.claimRankReward = async () => {
          const result = await claim();
          replies.push(result);
          return result;
        };
        await t.saveMayaRewards(replay, item => awarded.push(item));
        // Erase the browser marker to exercise the server-side guard.
        localStorage.removeItem(`ro-survivors.world-boss.rank.v1.${replay.pid}`);
        await t.saveMayaRewards(replay, item => awarded.push(item));
        return {awarded,replies};
      });
      assert.deepEqual(duplicate, {awarded:[null,null],replies:[{claimed:true}]},
        "local receipt skips the first replay, the server rejects the next one without blocking the normal save");
    }
    if(prize.card)await page.locator("#wb-result").screenshot({path:fileURLToPath(new URL("maya-rewards.png",results)),animations:"disabled",timeout:6000});
    await page.evaluate(()=>window.__wbTest.close());
    console.log("Last hit:", prize.feed);
  }
  function reportForPool(i,points) {
    return {key:"anon:test-finish-"+String(i).padStart(8,"0"),name:"世界王測試",job:"knight",run:"fill-run-"+i,seq:1,points};
  }

  // A player can fall between sending the final hit and receiving its
  // receipt. Save once after that reply, even with a repeated game-over.
  rewardRoll = .98;
  jumpToNextHunt();
  for (let i = 0; boss.view().event.left > 5 && i < 250; i++)
    boss.report(reportForPool(i, Math.min(1000, boss.view().event.left - 5)));
  const late = await page.evaluate(async () => {
    const t = window.__wbTest, c = t.st("wb-test");
    await t.armWorld(c);
    const { w } = await t.battle(c), r = t.wbRun();
    await r.flush();
    const count = () => t.Pt().inventory.filter(i => i.src === "maya").length;
    const before = count();
    w.rollT3GearQuality = () => 3;
    r.add(100);
    const sending = r.flush();
    w.events.onGameOver(false);
    w.events.onGameOver(false);
    if (before !== count() || r.finished) throw Error("Settled while the winning batch was in flight");
    await sending;
    await r.finishing;
    const result = {item:r.lastHitReward, qualities:w.runLoot.map(i=>i.quality), count:count()-before, rows:document.querySelectorAll("#wb-result .wb-reward").length};
    t.close();
    return result;
  });
  assert.deepEqual(late, {item:2615,qualities:[5,3],count:2,rows:2});

  const card = await page.evaluate(async () => {
    const t=window.__wbTest, c=t.st("wb-test"), img=new Image();
    img.src=t.Ca(4146); await img.decode();
    const shield={...t.Lh(2104,t.ig(2104,4)),quality:4,tier:4,refine:0,affixes:[]};
    c.inventory.push(shield);c.equipped.shield=shield.uid;
    const error=t.vb(c,shield.uid,0,4146);
    if(error)throw Error(error);
    t.io(c);
    await t.start(t.st("wb-test"),undefined,{...t.An,bank:1},"ant_nest");
    const w=t.getWorld();await w.world3d.whenReady();
    const chance=w.stats.ext.mayaCounter;
    const mob=w.spawnEnemy("andre",1,false,{x:w.player.x+150,y:w.player.y});
    w.god=false;w.pickShieldUntil=0;w.stats.flee=0;w.stats.ext.mayaCounter=1;
    const hit=(atk,matk,distance,pure,vanish=false)=>{
      mob.x=w.player.x+distance;mob.y=w.player.y;
      mob.hp=mob.maxHp=5000;
      Object.assign(w.stats,{atk,matk});
      const hp=w.hp;
      w.hurtPlayer(20,mob,pure);
      if(w.hp!==hp || mob.hp!==5000)throw Error("Expected a blocked hit and a travelling bolt");
      // Changing stats after firing must not change the bolt already in flight.
      Object.assign(w.stats,{atk:1,matk:1});
      if(vanish)mob.removed=true;
      for(let i=0;i<12;i++)w.updateFxList(50);
      mob.removed=false;
      return 5000-mob.hp;
    };
    const hits=[hit(123,52,8,false),hit(31,222,240,false),hit(65,45,240,true),hit(72,50,20,false,true)];
    const hp=w.hp;
    w.hurtPlayer(10,undefined,true);
    const noSource=hp-w.hp;
    w.stats.ext.mayaCounter=0;
    w.hurtPlayer(10,mob,true);
    const unblocked=hp-w.hp-noSource;
    const state={name:t.jt(4146),size:[img.naturalWidth,img.naturalHeight],tier:t.Zt[4146].tier,chance,hits,noSource,unblocked};
    t.close();return state;
  });
  assert.deepEqual(card,{name:"蟻后卡片",size:[300,400],tier:4,chance:.10,hits:[1230,2220,650,0],noSource:10,unblocked:10});
  console.log("Maya counter:",JSON.stringify(card));

  // A legacy save with custom difficulty cannot claim a world hunt.
  const custom = await page.evaluate(async () => {
    const t = window.__wbTest, c = t.st("wb-test");
    await t.armWorld(c);
    await t.start(c, undefined, { ...t.An, hp: 2, bank: 1 }, "ant_nest");
    const w = t.getWorld(); await w.world3d.whenReady(); w.god = true;
    t.run(w, 4);
    const maya=w.bosses.find(b=>b.def.id==="maya");
    const state = { hud: !!document.querySelector("#wb-hud"), armed: t.armed(), floor: maya.hpFloor ?? 0, run: !!t.wbRun() };
    t.close();
    return state;
  });
  if (custom.hud || custom.armed || custom.floor || custom.run) throw Error("A non-standard battle became a world run: " + JSON.stringify(custom));
  // Preserve the old layout for saved local battles.
  const practice = await page.evaluate(async () => {
    const t = window.__wbTest, c = t.st("wb-test");
    await t.start(c, undefined, { ...t.An }, "ant_nest");
    const w = t.getWorld(), state = { start: w.script.start, bossAt: w.script.bosses[0].t, mvpAt: w.script.mvpAt ?? null };
    t.close();
    return state;
  });
  if (practice.bossAt !== 120 || practice.start.join() !== "234,241" || practice.mvpAt) throw Error("Practice layout changed: " + JSON.stringify(practice));
  console.log("Custom difficulty:", JSON.stringify(custom));
  // Keep a real run connected while changing the shared HP, then close it
  // through the same administrative operation used in production.
  shift=boss.view().event.endsAt-Date.now()+1000;
  await page.evaluate(async()=>{
    const t=window.__wbTest,c=t.st("wb-test");
    await t.armWorld(c);
    window.__wbCancel=await t.battle(c);
  });
  const before=boss.manage("fixture",{mode:"read"});
  const live=boss.manage("fixture",{mode:"now",rules:{...before.rules,auto:false,hp:840000},version:before.version});
  assert.equal(live.event.id,before.event.id);
  assert.equal(await page.evaluate(async()=>{
    const run=window.__wbTest.wbRun();
    await run.flush();
    return run.state.event.max;
  }),840000);
  const stop=boss.manage("fixture",{mode:"now",rules:{...live.rules,enabled:false},
    version:live.version,confirmCancel:live.event.id});
  assert.equal(stop.event.result,"cancelled");
  const cancelled=await page.evaluate(async()=>{
    const t=window.__wbTest,{w,maya}=window.__wbCancel,run=t.wbRun();
    for(let i=0;i<100&&!maya.removed;i++){
      t.play(w,41);
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    await t.waitOver(w);
    const data={dead:maya.dead,removed:maya.removed,won:!!(run.lastHitReward||run.rankReward||run.participation),
      text:document.querySelector("#wb-result")?.textContent};
    t.close();
    return data;
  });
  assert.ok(cancelled.removed&&!cancelled.dead&&!cancelled.won);
  assert.match(cancelled.text,/討伐已取消/);
  console.log("World boss live HP and no-reward cancellation passed.");
  if (errors.length) throw Error("Page errors: " + errors.join(" | "));
  console.log("World boss: OK");
} finally {
  await browser?.close();
  server.kill();
  await service.close();
}
