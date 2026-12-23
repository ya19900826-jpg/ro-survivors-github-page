import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const repo = fileURLToPath(new URL("../", import.meta.url));
const artifacts = new URL("../test-results/battle-controls/", import.meta.url);
await mkdir(artifacts, { recursive: true });
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: repo });
const url = await new Promise((resolve, reject) => {
  let output = "";
  const timeout = setTimeout(() => reject(new Error("Local server did not start")), 10000);
  server.stdout.on("data", data => {
    output += data;
    const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
    if (match) { clearTimeout(timeout); resolve(match[0]); }
  });
  server.once("error", reject);
});

// Test controls are response-only and run in an isolated browser profile.
const hook = `
window.__battleTest={
 app:Es,world:()=>W,hud:()=>yt,speed:()=>qc,close:cl,
 qualityNames:()=>Ue.map(q=>q.name),stash:()=>Pt(),soldKafra:autoSoldKafra,
 commit:id=>Rw(st(id),{time:1,level:1,kills:0,bossKills:0,mvps:[],stage:'prontera',win:false,loot:W.runLoot,cards:[],eggs:[],baseExp:0,jobExp:0,killsBy:{},skipped:true}),
 gameOver:id=>{DC(W,false,null,st(id),()=>{});return document.querySelector("#go-stats").innerHTML;},
 hideGameOver:()=>ve("gameover"),
 settings:Eo,
 graphics(){
  return {resolution:Be.resolution,preferred:BP("fxQuality"),effects:Be.fxQuality,
    world:W.world3d.renderer.getPixelRatio(),overlay:Es.renderer.resolution};
 },
 slowFrames(count){
  // Feed actual ticker intervals without advancing into a level-up or death.
  const game=W,advance=game.advance;
  try {
   game.advance=()=>{};
   for(let i=0;i<count;i++)this.frame(100);
  } finally {game.advance=advance;}
  return this.graphics();
 },
 tier3:We.filter(stage=>stage.tier===3).map(stage=>stage.id),
 // Glast Heim offers the regular difficulty picker after the rescue story.
 difficulty(stage){cl();Hg({...st('battle-test'),glastRescued:true},stage);},
 async start(saved,stage='prontera'){
  cl();Gt.hide();Es.ticker.stop();
  const job='swordsman';
  const c={...OI(job),id:'battle-test',name:'戰鬥設定測試',slot:0,job,
   look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:60,jobLevel:50};
  io(c);await Zi(st(c.id),saved,{...An,pace:1},stage);
  await W.world3d.whenReady();yt.update();W.renderWorld();Es.render();
 },
 // Play the same seeded battle with one or several drawings per frame.
 async replay(stage,batched){
  const supports=battlePace.supports,random=Math.random;let seed=5;
  Math.random=()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);
   t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
  try {
   if(!batched)battlePace.supports=()=>false;
   await this.start(undefined,stage);
   const game=W,log=[];seed=777;
   game.shake=()=>{}; // Shaking draws random numbers on every camera update.
   for(let i=1;i<=900;i++){
    game.hp=game.stats.maxHp;
    if(game.state!=="playing"){game.pendingLevelUps=0;game.state="playing";}
    if(i%7===0)for(const enemy of game.enemies)if(!enemy.def.boss){enemy.kx+=40;enemy.ky-=25;}
    game.advance(1/60,3);
    if(i%150===0)log.push([game.time,game.kills,seed,...game.enemies.flatMap(e=>[e.x,e.y,e.hp,e.state,e.stateTime])]);
   }
   return log;
  } finally {battlePace.supports=supports;Math.random=random;}
 },
 frame(ms){
  const before=W.time;
  Es.ticker.maxFPS=0; // The stopped ticker may still have the lobby frame cap.
  Es.ticker.update(Es.ticker.lastTime+ms);
  return W.time-before;
 }
};`;
let browser, page;
try {
  const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}),
    headless: true, args: ["--enable-unsafe-swiftshader"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale:"zh-TW", serviceWorkers: "block" });
  page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const main = await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url), "utf8");
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({ contentType: "text/javascript", body: main + hook }));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__battleTest && !document.querySelector("#sp-play").disabled, undefined, { timeout: 120000 });
  await page.evaluate(() => window.__battleTest.start());
  const control = key => page.locator(`[data-battle-control="${key}"]`);
  const graphics = () => page.evaluate(() => window.__battleTest.graphics());
  const slowFrames = count => page.evaluate(n => window.__battleTest.slowFrames(n), count);
  for (const stage of ["prontera", "xmas"]) {
    const [stepwise, batched] = await page.evaluate(async stage => {
      const t = window.__battleTest;
      t.settings({weatherFx:false}); // Rain also uses Math.random.
      const logs = [await t.replay(stage, false), await t.replay(stage, true)];
      t.settings({weatherFx:true});
      return logs;
    }, stage);
    assert.ok(stepwise.at(-1)[0] > 40 && stepwise.at(-1).length > 20, "The replay reaches a populated battle");
    assert.deepEqual(batched, stepwise, stage + " plays out the same when drawing is batched");
  }
  await page.evaluate(() => window.__battleTest.start());
  const desktop = await graphics();
  const minimapToggle = page.locator("#minimap-toggle");
  const mapCanvas = page.locator("#minimap canvas");
  assert.equal(await minimapToggle.getAttribute("aria-label"), "關閉小地圖");
  await page.locator('#minimap [data-zoom="in"]').click();
  await minimapToggle.click();
  assert.equal(await minimapToggle.getAttribute("aria-expanded"), "false");
  assert.equal(await mapCanvas.isVisible(), false);
  assert.equal(await page.locator(".mm-zoom").isVisible(), false);
  assert.equal(await page.evaluate(() => {
    const map = window.__battleTest.hud().minimap, before = map.blink;
    map.update(0.1);
    return map.blink === before;
  }), true, "A folded minimap skips drawing");
  await page.locator("#dps-toggle").click();
  assert.equal(await page.locator("#dps").isVisible(), true);
  await page.locator("#dps-toggle").click();
  await minimapToggle.press("Enter");
  assert.equal(await mapCanvas.isVisible(), true);
  assert.equal(await page.evaluate(() => window.__battleTest.hud().minimap.zoomIndex), 1);
  await minimapToggle.press("Space");
  assert.equal(await minimapToggle.getAttribute("aria-label"), "開啟小地圖");
  assert.equal(await control("speed").count(), 1);
  assert.equal(await page.locator("#battle-controls > button").getAttribute("data-battle-control"), "speed");
  const autoTitle = page.locator("#battle-auto-title");
  assert.equal(await autoTitle.textContent(), "自動");
  assert.equal(await autoTitle.getAttribute("aria-expanded"), "true", "Desktop starts with the auto group open");
  assert.equal(await control("autoPick").isVisible(), true);
  await autoTitle.click();
  assert.equal(await autoTitle.getAttribute("aria-expanded"), "false");
  assert.equal(await control("autoPick").isVisible(), false);
  assert.equal(await page.evaluate(() => window.__battleTest.speed()), 1, "Collapsing does not touch battle state");
  await page.evaluate(() => window.__battleTest.start());
  assert.equal(await autoTitle.getAttribute("aria-expanded"), "false", "The collapsed group is remembered");
  assert.equal(await mapCanvas.isVisible(), false, "The next battle remembers the folded minimap");
  await minimapToggle.click();
  assert.equal(await mapCanvas.isVisible(), true, "A remounted minimap toggles just once");
  await autoTitle.click();
  assert.equal(await control("autoPick").isVisible(), true);
  assert.deepEqual(await page.locator(".battle-auto-controls .battle-control-label").allTextContents(), ["略過展示", "選取卡片", "選取寶箱", "選取神祇", "賣出"]);
  assert.equal(await page.evaluate(() => window.__battleTest.speed()), 1);

  async function checkSpeed(expected) {
    // A 12 fps frame used to cap both accelerated modes at normal speed.
    const rates = [60, 30, 15, 12];
    const frame = await page.evaluate(rates => {
      const t = window.__battleTest;
      return { speed: t.speed(), difficulty: t.world().difficulty.pace,
        elapsed: rates.map(fps => t.frame(1000 / fps)) };
    }, rates);
    assert.equal(frame.speed, expected);
    assert.equal(frame.difficulty, expected);
    for (const [index, fps] of rates.entries()) {
      assert.ok(Math.abs(frame.elapsed[index] - expected / fps) < 1e-8, JSON.stringify({fps, ...frame}));
    }
    assert.equal(await control("speed").locator(".battle-control-label").textContent(), `${expected}×`);
  }
  for (const expected of [2, 3, 1]) {
    await control("speed").click();
    await checkSpeed(expected);
    assert.deepEqual(await graphics(), desktop, "Speed changes alone preserve both renderers and effects");
  }
  await control("speed").focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => window.__battleTest.speed()), 2);
  assert.equal(await page.locator("#speed-btn").isVisible(), false, "Keep a single speed indicator");
  assert.equal(await control("speed").getAttribute("aria-label"), "戰鬥加速 2×");
  assert.equal(await control("speed").locator(".battle-control-label").textContent(), "2×");

  await control("autoPick").click();
  await control("autoChest").click();
  const auto = await page.evaluate(async () => {
    const t = window.__battleTest, w = t.world();
    w.pendingLevelUps = 2;w.openLevelUp();
    await new Promise(resolve => queueMicrotask(resolve));
    await new Promise(resolve => queueMicrotask(resolve));
    if (w.pendingLevelUps !== 0 || w.state !== "playing") throw Error("Auto cards stalled");
    // Exercise the real chest generator/payment path rather than fabricating an award.
    w.zeny = 100000;
    const before = w.zeny, cost = w.chestCost();
    w.tryOpenChest({dead:false});
    await new Promise(resolve => queueMicrotask(resolve));
    if (w.state !== "playing") throw Error("Auto chest stalled");
    if (!(before - w.zeny === cost || before === w.zeny)) throw Error("Wrong chest payment");
    return { pick:w.autoPick, chest:w.autoChest, saved:w.snapshot() };
  });
  assert.equal(auto.pick, true);
  assert.equal(auto.chest, true);
  assert.equal(auto.saved.autoPick, 1);
  assert.equal(auto.saved.autoChest, 1);
  await page.evaluate(saved => window.__battleTest.start(saved), auto.saved);
  assert.equal(await page.evaluate(() => window.__battleTest.speed()), 2);
  assert.equal(await control("autoPick").getAttribute("aria-pressed"), "true");
  assert.equal(await control("autoChest").getAttribute("aria-pressed"), "true");
  await control("autoPick").click();
  await control("autoChest").click();
  const manual = await page.evaluate(() => {
    const w = window.__battleTest.world();w.pendingLevelUps=1;w.openLevelUp();
    return {state:w.state,choices:w.hand.level.length};
  });
  assert.equal(manual.state, "levelup");
  assert.ok(manual.choices > 0);
  // The native picker intentionally locks input while its cards enter.
  await page.waitForTimeout(1200);
  await page.keyboard.press("1");
  await page.locator("#picker").waitFor({state:"hidden"});

  await control("compact").click();
  assert.match(await control("compact").getAttribute("aria-label"), /^略過展示/);
  assert.match(await control("compact").getAttribute("title"), /^略過掉落展示/);
  const drops = await page.evaluate(() => {
    const t=window.__battleTest,w=t.world(),before=w.runCards.length;
    w.collect({kind:"card",ref:4003,quality:2});
    if(w.runCards.length!==before+1||w.runCards.at(-1)!==4003)throw Error("Card reward changed");
    if(w.state!=="playing"||!document.querySelector("#drop-reveal").classList.contains("hidden"))throw Error("Compact drop paused combat");
    w.collect({kind:"egg",ref:9148,quality:4});
    if(w.runEggs.at(-1)!==9148||w.state!=="playing")throw Error("Egg reward changed");
    const gearBefore=w.runLoot.length;
    w.collect({kind:"loot",ref:2311,quality:0});
    if(w.runLoot.length!==gearBefore+1||w.runLoot.at(-1).id!==2311||w.state!=="playing")throw Error("Gear reward changed");
    let done=0,closed=0;t.hud().reveal({kind:"gear",id:2311,quality:0,affixes:[],closed:()=>closed++},()=>done++);
    if(done!==1||closed!==1)throw Error("Compact reveal completion was not called once");
    return {cards:w.runCards.length-before,egg:w.runEggs.at(-1),toasts:document.querySelectorAll("#toasts .toast").length};
  });
  assert.equal(drops.cards, 1);
  assert.equal(drops.egg, 9148);
  assert.ok(drops.toasts > 0);
  await page.evaluate(() => window.__battleTest.start());
  assert.equal(await control("compact").getAttribute("aria-pressed"), "true");
  await control("compact").click();
  await page.evaluate(() => window.__battleTest.world().collect({kind:"card",ref:4003,quality:2}));
  await page.locator("#drop-reveal").waitFor({state:"visible"});
  await page.locator("#drop-reveal").waitFor({state:"hidden"});
  assert.equal(await page.evaluate(() => window.__battleTest.world().state), "playing");

  // 賣出: the last auto button opens a menu of every quality, each written in its colour;
  // the chosen quality and every lower one are sold when the run is saved.
  const sell = control("autoSell"), sellMenu = page.locator("#battle-sell-menu");
  const qualityNames = await page.evaluate(() => window.__battleTest.qualityNames());
  assert.equal(await sell.locator(".battle-control-label").textContent(), "賣出");
  assert.equal(await sell.getAttribute("aria-expanded"), "false");
  assert.equal(await sellMenu.isVisible(), false);
  await sell.click();
  assert.equal(await sell.getAttribute("aria-expanded"), "true");
  const sellOptions = await sellMenu.evaluate(element => {
    const strip = document.querySelector("#battle-controls").getBoundingClientRect(), box = element.getBoundingClientRect();
    const options = [...element.querySelectorAll(".battle-sell-option")];
    return {names:options.map(option => option.textContent.trim()), colors:options.map(option => getComputedStyle(option).color),
      checked:options.map(option => option.getAttribute("aria-checked")), beside:box.right <= strip.left && box.top >= 0};
  });
  assert.deepEqual(sellOptions.names, qualityNames);
  assert.equal(new Set(sellOptions.colors).size, qualityNames.length, JSON.stringify(sellOptions.colors));
  assert.deepEqual(sellOptions.checked, qualityNames.map(() => "false"));
  assert.ok(sellOptions.beside, "The menu opens beside the strip, toward the middle of the screen");
  await page.keyboard.press("Escape");
  assert.equal(await sellMenu.isVisible(), false, "Escape closes the menu");
  await sell.click();
  await page.mouse.click(400, 400);
  assert.equal(await sellMenu.isVisible(), false, "Pressing elsewhere closes the menu");
  await sell.click();
  const rareColor = await sellMenu.locator(".battle-sell-option.q2").evaluate(option => getComputedStyle(option).color);
  assert.equal(await sellMenu.locator(".battle-sell-title").count(), 0, "No heading above the qualities");
  await sellMenu.locator(".battle-sell-option.q3").hover();
  assert.deepEqual(await sellMenu.locator(".battle-sell-option").evaluateAll(options => options.map(o => o.classList.contains("preview"))),
    qualityNames.map((_, quality) => quality <= 3), "Pointing at a quality previews it and every lower one");
  await sellMenu.locator(".battle-sell-option.q2").click();
  // The menu stays open and checks the chosen quality with every lower one.
  assert.equal(await sellMenu.isVisible(), true);
  assert.deepEqual(await sellMenu.locator(".battle-sell-option").evaluateAll(options => options.map(o => o.getAttribute("aria-checked"))),
    qualityNames.map((_, quality) => String(quality <= 2)));
  await page.screenshot({ path:fileURLToPath(new URL("sell-range.png", artifacts)), clip:{x:820,y:0,width:460,height:560} });
  await page.keyboard.press("Escape");
  assert.equal(await sellMenu.isVisible(), false);
  assert.equal(await sell.locator(".battle-control-label").textContent(), `賣出${qualityNames[2]}`);
  assert.equal(await sell.locator(".battle-sell-quality").evaluate(chip => getComputedStyle(chip).color), rareColor);
  assert.equal(await sell.getAttribute("class"), "battle-control active");
  assert.equal(await page.evaluate(() => localStorage.getItem("ro-survivors:battle-auto-sell")), "2");
  await page.screenshot({ path:fileURLToPath(new URL("sell-selected.png", artifacts)), clip:{x:820,y:0,width:460,height:560} });
  // Pressing it while on turns selling off; the next press offers the qualities again.
  await sell.click();
  assert.equal(await sellMenu.isVisible(), false);
  assert.equal(await page.evaluate(() => [window.__battleTest.world().autoSell, localStorage.getItem("ro-survivors:battle-auto-sell")]).then(JSON.stringify), "[null,null]");
  await sell.click();
  assert.equal(await sellMenu.isVisible(), true);
  await sellMenu.locator(".battle-sell-option.q2").click();
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => localStorage.getItem("ro-survivors:battle-auto-sell")), "2");
  await page.evaluate(() => window.__battleTest.start());
  assert.equal(await sell.locator(".battle-control-label").textContent(), `賣出${qualityNames[2]}`, "The sell quality carries into the next run");
  const sold = await page.evaluate(() => {
    const w = window.__battleTest.world();
    w.collect({kind:"loot",ref:2311,quality:0});
    w.collect({kind:"loot",ref:2311,quality:2});
    const state = w.state, toast = document.querySelector("#toasts .toast:last-child")?.textContent;
    return {marks:w.runLoot.map(item => [item.quality, !!item.autoSold]), state, toast};
  });
  assert.deepEqual(sold.marks, [[0, true], [2, true]]);
  assert.equal(sold.state, "playing", "Sold gear does not stop the battle for a reveal");
  assert.match(sold.toast, /^已賣出：/);
  await page.evaluate(() => window.__battleTest.world().collect({kind:"loot",ref:2311,quality:3}));
  await page.locator("#drop-reveal").waitFor({state:"visible"});
  await page.locator("#drop-reveal").waitFor({state:"hidden"});
  const committed = await page.evaluate(() => {
    const t = window.__battleTest, w = t.world();
    const before = t.stash(), kafra = t.soldKafra(w.runLoot), screen = t.gameOver("battle-test");
    t.commit("battle-test");
    t.hideGameOver();
    const after = t.stash();
    return {kafra, gained:after.kafra - before.kafra, added:after.inventory.length - before.inventory.length,
      kept:after.inventory.at(-1)?.quality, marks:w.runLoot.map(item => !!item.autoSold), screen};
  });
  assert.deepEqual(committed.marks, [true, true, false]);
  assert.ok(committed.kafra > 0);
  assert.equal(committed.gained, committed.kafra, "Sold gear pays what the Ore Merchant would");
  assert.equal(committed.added, 1, "Only the unsold piece enters the bag");
  assert.equal(committed.kept, 3);
  assert.match(committed.screen, /自動賣出/);
  await page.evaluate(() => window.__battleTest.start());
  // On, the button itself is the off switch: no menu opens.
  assert.equal(await sell.getAttribute("aria-pressed"), "true");
  await sell.click();
  assert.equal(await sellMenu.isVisible(), false);
  assert.equal(await sell.locator(".battle-control-label").textContent(), "賣出");
  assert.equal(await sell.getAttribute("aria-haspopup"), "true");
  assert.equal(await page.evaluate(() => localStorage.getItem("ro-survivors:battle-auto-sell")), null);
  assert.equal(await page.evaluate(() => window.__battleTest.world().autoSell), null);

  // Lv 20 deity: its own auto switch on the bar and in its picker; auto
  // cards and auto chests leave it to the player.
  const topSkills = () => page.evaluate(() => {
    const w=window.__battleTest.world();w.level=20;
    const rank=id=>w.weapons.find(x=>x.id===id)?.rank??0,skills=w.skillDeitySkills();
    const best=Math.max(...skills.map(rank));
    return skills.filter(id=>rank(id)===best);
  });
  const deityState = () => page.evaluate(() => {const w=window.__battleTest.world();
    return {state:w.state,deity:w.runItems.skillDeity()?.item??null,pending:w.skillDeityPending,auto:w.autoDeity,
      slot:!!document.querySelector("#runitems [data-pick-deity]"),
      picker:!document.querySelector("#picker").classList.contains("hidden")};});
  const deityAuto = page.locator("#pk-bar .pk-act", {hasText:"自動神祇"});

  await control("autoPick").click();
  await control("autoChest").click();
  await topSkills();
  assert.equal(await page.evaluate(() => window.__battleTest.world().askSkillDeity()), true);
  await page.locator("#picker").waitFor({state:"visible"});
  assert.equal(await deityAuto.count(), 1, "The deity picker offers its own auto button");
  await page.waitForTimeout(1200);
  await page.keyboard.press("1");
  await page.locator("#picker").waitFor({state:"hidden"});
  const picked = await deityState();
  assert.deepEqual([picked.state, picked.pending, picked.auto], ["playing", false, false], JSON.stringify(picked));
  assert.ok(picked.deity, JSON.stringify(picked));

  await page.evaluate(() => window.__battleTest.start());
  const fromMenu = await topSkills();
  await page.evaluate(() => window.__battleTest.world().askSkillDeity());
  await page.locator("#picker").waitFor({state:"visible"});
  await page.waitForTimeout(1200);
  await page.screenshot({path:fileURLToPath(new URL("deity-picker.png",artifacts))});
  await deityAuto.click();
  await page.locator("#picker").waitFor({state:"hidden"});
  const menu = await deityState();
  assert.deepEqual([menu.state, menu.auto], ["playing", true], JSON.stringify(menu));
  assert.ok(fromMenu.includes(menu.deity), JSON.stringify({fromMenu,menu}));
  // The bar refreshes with the HUD each frame; the test holds the ticker.
  await page.evaluate(() => window.__battleTest.hud().update());
  assert.equal(await control("autoDeity").getAttribute("aria-pressed"), "true");
  const saved = await page.evaluate(() => window.__battleTest.world().snapshot());
  assert.equal(saved.autoDeity, 1);
  await page.evaluate(saved => window.__battleTest.start(saved), saved);
  assert.equal(await control("autoDeity").getAttribute("aria-pressed"), "true");

  await page.evaluate(() => window.__battleTest.start());
  const waiting = await topSkills();
  await page.evaluate(() => window.__battleTest.hud().update());
  assert.equal((await deityState()).slot, true, "A missing deity shows the slot's pick button");
  await control("autoDeity").click();
  const filled = await deityState();
  assert.deepEqual([filled.state, filled.picker, filled.auto], ["playing", false, true], JSON.stringify(filled));
  assert.ok(waiting.includes(filled.deity), JSON.stringify({waiting,filled}));

  await page.evaluate(() => window.__battleTest.start());
  await control("autoDeity").click();
  const top = await topSkills();
  assert.equal(await page.evaluate(() => window.__battleTest.world().askSkillDeity()), true);
  await page.evaluate(() => new Promise(resolve => queueMicrotask(resolve)));
  const chosen = await deityState();
  assert.deepEqual([chosen.state, chosen.picker, chosen.pending], ["playing", false, false], JSON.stringify(chosen));
  assert.ok(top.includes(chosen.deity), JSON.stringify({top,chosen}));
  await control("autoDeity").click();

  // Start through the real T3 difficulty dialog and check both the clock and the saved preference.
  const [firstStage, ...otherStages] = await page.evaluate(() => window.__battleTest.tier3);
  assert.ok(firstStage, "Expected at least one T3 stage");
  const activeSpeed = page.locator("#npc-text [data-speed].active");
  async function openDifficulty(stage, expected) {
    await page.evaluate(id => window.__battleTest.difficulty(id), stage);
    assert.deepEqual(await page.locator("#npc-text .diff [data-speed]").allTextContents(), ["x1", "x2", "x3"], stage);
    assert.equal(await activeSpeed.getAttribute("data-speed"), String(expected), stage);
    assert.equal(await page.locator("#npc-text .diff-t3").isVisible(), true, stage);
  }
  await openDifficulty(firstStage, 1);
  await page.locator('#npc-text [data-speed="3"]').click();
  await page.locator('#npc-text [data-easy="1"]').click();
  assert.equal(await activeSpeed.getAttribute("data-speed"), "3");
  await page.locator('#npc-text [data-easy="0"]').click();
  await page.locator("#npc-options button.primary").click();
  await page.waitForFunction(id => window.__battleTest.world()?.stageId === id, firstStage);
  await page.evaluate(async () => {
    const t = window.__battleTest;
    await t.world().world3d.whenReady();
    t.hud().update();
  });
  await checkSpeed(3);
  for (const expected of [1, 2]) {
    await control("speed").click();
    await checkSpeed(expected);
  }
  const checkpoint = await page.evaluate(() => window.__battleTest.world().snapshot());
  await page.evaluate(saved => window.__battleTest.start(saved, saved.stage), checkpoint);
  await checkSpeed(2);
  for (const stage of otherStages) {
    await openDifficulty(stage, 3);
    await page.locator("#npc-options button:not(.primary)").click();
  }

  // Native tower/story pickers and speed rules remain separate.
  await page.evaluate(() => {
    const t=window.__battleTest;t.close();
    if(!document.querySelector("#battle-controls").hidden)throw Error("Controls remained after exit");
  });
  await page.evaluate(() => window.__battleTest.start());
  await control("autoPick").click();
  await control("speed").click();
  for (const [name,width,height] of [["desktop",1280,900],["large-desktop",3840,2160],["retina-desktop",1920,1000],["tablet",768,1024],["mobile",390,844],["small-mobile",320,568],["short-mobile",320,480],["landscape",844,390],["small-landscape",568,320]]) {
    if(name === "mobile" || name === "retina-desktop") {
      const touch = name === "mobile";
      const layoutContext = await browser.newContext({viewport:{width,height},locale:"zh-TW",hasTouch:touch,isMobile:touch,deviceScaleFactor:2,serviceWorkers:"block"});
      page = await layoutContext.newPage();
      page.on("pageerror",error=>errors.push(error.message));
      await page.route("**/build/main-B5fPZH1M.js",route=>route.fulfill({contentType:"text/javascript",body:main+hook}));
      await page.goto(url,{waitUntil:"domcontentloaded"});
      await page.waitForFunction(()=>window.__battleTest&&!document.querySelector("#sp-play").disabled,undefined,{timeout:120000});
      await page.evaluate(()=>window.__battleTest.start());
      const original = await graphics();
      assert.equal(await page.locator("#battle-auto-title").getAttribute("aria-expanded"), String(!touch), "Phones start collapsed, desktops open");
      if(touch) await page.locator("#battle-auto-title").tap();
      await control("speed")[touch?"tap":"click"]();
      await control("autoPick")[touch?"tap":"click"]();
      assert.equal(await page.evaluate(()=>window.__battleTest.speed()),2);
      assert.deepEqual(await graphics(), original);
      if (touch) {
        assert.deepEqual(original, {resolution:"high", preferred:"high", effects:"high", world:1.5, overlay:1.5});
        assert.deepEqual(await slowFrames(29), original);
        assert.deepEqual(await slowFrames(1), {...original, effects:"mid"});
        await control("speed").tap();
        assert.deepEqual(await graphics(), {...original, effects:"mid"}, "2× to 3× keeps the current effects level");
        assert.deepEqual(await slowFrames(30), {...original, effects:"low", world:1, overlay:1}, "A phone that stays slow also renders fewer pixels");
        const saved = await page.evaluate(() => {
          window.__battleTest.settings({fxOpacity:0.8});
          return JSON.parse(localStorage.getItem("ro-survivors:settings"));
        });
        assert.equal(saved.fxQuality, "high");
        assert.equal(saved.resolution, "high");
        await control("speed").tap();
        assert.deepEqual(await slowFrames(1), original, "1× restores the chosen effects and resolution on the next frame");
        assert.deepEqual(await slowFrames(30), original, "1× does not adapt");
        await page.evaluate(() => window.__battleTest.settings({fxOpacity:1}));
        await control("speed").tap();
      }
    }
    await page.setViewportSize({width,height});
    await page.evaluate(() => {const t=window.__battleTest;t.app.resize();t.hud().update();t.world().renderWorld();t.app.render()});
    const bounds = await page.locator("#battle-controls").evaluate(el => {
      const r=el.getBoundingClientRect();
      const overlaps = ["#basic-info","#minimap","#timer-box","#skillbar","#runitems",".tc-pause"].flatMap(selector=>{
        const target=document.querySelector(selector);if(!target)return [];
        const t=target.getBoundingClientRect();
        return t.width&&t.height&&r.x<t.right&&r.right>t.x&&r.y<t.bottom&&r.bottom>t.y?[selector]:[];
      });
      return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,overlaps,
        zoom:Number(getComputedStyle(el).zoom)||1,
        touch:matchMedia("(pointer: coarse)").matches,
        width:r.width,height:r.height,
        heights:[...el.querySelectorAll(".battle-control:not([data-battle-control=speed])")].map(b=>b.getBoundingClientRect().height),
        rows:["[data-battle-control=speed]","#battle-auto-title"].map(s=>el.querySelector(s).getBoundingClientRect().height)};
    });
    assert.ok(bounds.x>=0&&bounds.y>=0&&bounds.right<=width&&bounds.bottom<=height, JSON.stringify({name,bounds}));
    assert.deepEqual(bounds.overlaps, [], JSON.stringify({name,bounds}));
    assert.ok(bounds.width/bounds.zoom<=56, JSON.stringify({name,bounds}));
    // Six toggles plus the open auto-group header row: the four-button budget (12500) scaled by 13/8.
    assert.ok(bounds.width*bounds.height/(bounds.zoom*bounds.zoom)<20400, JSON.stringify({name,bounds}));
    assert.equal(bounds.rows[0], bounds.rows[1], JSON.stringify({name,bounds,note:"Speed matches the 自動 header"}));
    assert.ok(bounds.rows[0]/bounds.zoom>=(bounds.touch?31.9:27.9), JSON.stringify({name,bounds}));
    assert.ok(bounds.heights.every(h=>h/bounds.zoom>=(bounds.touch?43.9:31.9)), JSON.stringify({name,bounds}));
    const selected = await control("autoPick").evaluate(button => {
      const style=getComputedStyle(button);
      const rgb=value=>value.match(/[\d.]+/g).slice(0,3).map(Number);
      const luminance=value=>rgb(value).map(n=>{n/=255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4}).reduce((sum,n,i)=>sum+n*[.2126,.7152,.0722][i],0);
      const foreground=luminance(style.color),background=luminance(style.backgroundColor);
      return {contrast:(Math.max(foreground,background)+.05)/(Math.min(foreground,background)+.05),
        marker:getComputedStyle(button.querySelector(".battle-control-check")).display};
    });
    assert.ok(selected.contrast>=4.5, JSON.stringify({name,selected}));
    assert.equal(selected.marker,"block");
    await page.screenshot({ path:fileURLToPath(new URL(`${name}.png`,artifacts)) });
    // The 賣出 menu fits on screen beside the strip in every layout.
    if (await control("autoSell").isVisible()) {
      await control("autoSell").click();
      const placed = await page.locator("#battle-sell-menu").evaluate(menu => {
        const strip=document.querySelector("#battle-controls").getBoundingClientRect(),r=menu.getBoundingClientRect();
        return {inside:r.left>=0&&r.top>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5,beside:r.right<=strip.left+.5||r.left>=strip.right-.5};
      });
      assert.ok(placed.inside&&placed.beside, JSON.stringify({name,placed}));
      await page.screenshot({ path:fileURLToPath(new URL(`${name}-sell.png`,artifacts)) });
      await page.locator("#battle-sell-menu .battle-sell-option.q2").click();
      await page.screenshot({ path:fileURLToPath(new URL(`${name}-sell-range.png`,artifacts)) });
      await page.keyboard.press("Escape");
      await page.screenshot({ path:fileURLToPath(new URL(`${name}-sell-on.png`,artifacts)) });
      const sellLayout = await control("autoSell").evaluate(button => {
        const label=button.querySelector(".battle-control-label"),chip=label.querySelector(".battle-sell-quality");
        const tops=[...document.querySelectorAll("#battle-auto-list .battle-control")].map(b=>b.getBoundingClientRect().top);
        const word=document.createRange();word.selectNodeContents(label.firstChild);
        const a=word.getBoundingClientRect(),b=chip.getBoundingClientRect();
        return {sideBySide:Math.abs((a.top+a.bottom)/2-(b.top+b.bottom)/2)<2&&b.left>=a.right-.5,
          inside:b.right<=button.getBoundingClientRect().right+.5,
          phone:document.documentElement.classList.contains("phone-ui"),
          top:button.getBoundingClientRect().top===Math.min(...tops),bottom:button.getBoundingClientRect().top===Math.max(...tops)};
      });
      assert.ok(sellLayout.sideBySide&&sellLayout.inside, JSON.stringify({name,sellLayout}));
      // 賣出 ends the list: at the bottom under the 自動 header, at the top on phones where the strip grows upward.
      assert.ok(sellLayout.phone?sellLayout.top:sellLayout.bottom, JSON.stringify({name,sellLayout}));
      await control("autoSell").click();
      assert.equal(await page.locator("#battle-sell-menu").isVisible(), false);
      assert.equal(await page.evaluate(() => window.__battleTest.world().autoSell), null);
    }
    if(name.includes("desktop")) {
      await page.screenshot({path:fileURLToPath(new URL(`${name}-hud.png`,artifacts)),clip:{x:width-560,y:0,width:560,height:440}});
    }
  }
  // A cached renderer can still export the old speed toggle under the same
  // module URL. Only replace that export, leaving its settings internals intact.
  const renderer = await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/soul_linker-JI7_ZzFw.js", import.meta.url), "utf8");
  assert.ok(renderer.includes("GY as hS"));
  await page.route("**/build/soul_linker-JI7_ZzFw.js", route => route.fulfill({
    contentType: "text/javascript",
    body: renderer.replace("GY as hS", "legacyToggle as hS") + "\nfunction legacyToggle() {}",
  }));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__battleTest && !document.querySelector("#sp-play").disabled, undefined, { timeout: 120000 });
  await page.evaluate(() => window.__battleTest.start());
  await checkSpeed(1);
  for (const speed of [2, 3, 1]) {
    await control("speed").tap();
    await checkSpeed(speed);
  }
  assert.deepEqual(errors, []);
  console.log("Battle controls passed: T3 difficulty and resume, 1/2/3x simulation and keyboard, auto choices/payment, auto deity, compact rewards, exit, desktop/mobile/landscape layout.");
} catch (error) {
  if(page) {
    await page.screenshot({path:fileURLToPath(new URL("failure.png",artifacts))}).catch(()=>{});
    console.error(await page.evaluate(()=>({state:window.__battleTest?.world()?.state,
      controls:document.querySelector("#battle-controls")?.outerHTML})).catch(()=>({})));
  }
  throw error;
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}
