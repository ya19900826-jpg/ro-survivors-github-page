import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {mkdir,readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";

const repo = new URL("../",import.meta.url);
const results = fileURLToPath(new URL("test-results/skill-test/",repo));
await mkdir(results,{recursive:true});
const main = await readFile(new URL("ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js",repo),"utf8");
const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const server = spawn("python3",["serve_local.py","--no-browser","--port","0"],{cwd:repo});
let browser, page;
try {
  const url = await new Promise((resolve,reject) => {
    const timeout = setTimeout(() => reject(Error("Server startup timeout")),10000);
    let output = "";
    server.stdout.on("data", data => {
      output += data;
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timeout); resolve(match[0]); }
    });
    server.once("error",reject);
  });
  browser = await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,
    args:["--enable-unsafe-swiftshader"]});
  const context = await browser.newContext({viewport:{width:1280,height:850},serviceWorkers:"block",locale:"zh-TW"});
  page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror",error => {errors.push(error.message);console.error(error);});
  page.on("console",message => {if (message.type()==="error" && !/fonts\.googleapis\.com|Fixture battle asset unavailable/.test(message.text())) console.error(message.text().slice(0,220));});
  await page.route("**/*",route => route.request().url().startsWith(url) ? route.continue() : route.abort());
  await page.route("**/cloud-save-config.json",r => r.fulfill({json:{}}));
  // This harness is appended only to the intercepted module, never the site.
  await page.route("**/build/main-B5fPZH1M.js",r => r.fulfill({contentType:"text/javascript",body:main+`
    window.practiceTest = {
      make() {
        const hero = {...OI("swordsman"), id:"practice-test", name:"測試角色", slot:0, job:"swordsman",
          look:{gender:"m",hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:1,jobLevel:1};
        io(hero);
        window.dispatchEvent(new Event("ro-local-save-imported"));
      },
      plaza:()=>ce, world:()=>W, practicing, save:Ts, settle:Pc, check:checkpointImportantRun,
      tick(n) { for(let i=0;i<n;i++) W.tick(.05); },
      setup() { ce.npcs.find(n=>n.id==="skilltest").onTalk(); },
      async normal() { Gt.hide(); Ws(); await Zi(st("practice-test"),undefined,{...An},"prontera"); await W.world3d.whenReady(); },
      stop(){ Es.ticker.stop(); },
      failLoad() {
        const load = re.loadBattle;
        re.loadBattle = async () => {
          re.loadBattle = load;
          throw Error("Fixture battle asset unavailable");
        };
      },
    };
  `}));
  const ready = () => page.waitForFunction(()=>window.practiceTest&&!document.querySelector("#sp-play").disabled,null,{timeout:90000});
  const shot = name => page.screenshot({path:results+name+".png",animations:"disabled"});
  await page.goto(url,{waitUntil:"domcontentloaded"});
  await ready();
  await page.locator("#sp-play").click();
  await page.locator("#charselect:not(.hidden)").waitFor();
  await page.evaluate(()=>window.practiceTest.make());
  await page.locator("#btn-play").click();
  const town = async () => {
    await page.waitForFunction(()=>window.practiceTest.plaza()?.npcs.some(n=>n.id==="skilltest") &&
    document.querySelector("#loading").classList.contains("hidden"));
    if (await page.locator("#npc-dialog").isVisible()) {
      assert.match(await page.locator("#npc-text").innerText(), /1:23/);
      await page.keyboard.press("Escape");
    }
  };
  await town();
  const snapshot = () => page.evaluate(async () => {
    const {progressStorage} = await import("./save-storage.js");
    return Object.fromEntries([...progressStorage.keys()].map(key => [key, progressStorage.getItem(key)]));
  });
  await page.evaluate(async () => {
    const {progressStorage} = await import("./save-storage.js");
    const {accountSlot} = await import("./save-slots.js");
    // A suspended expedition and another slot must survive byte for byte.
    progressStorage.setItem("ro-survivors.run.v1.practice-test",JSON.stringify({v:1,stage:"prontera",level:5,time:83}));
    progressStorage.setItem(accountSlot("other","player")+"ro-survivors.run.v1.2",JSON.stringify({stage:"skill_test",time:75}));
    window.saveMutations = [];
    for(const method of ["setItem","removeItem"]) {
      const original = progressStorage[method];
      progressStorage[method] = function(key,...args) {
        window.saveMutations.push([method,key]);
        return original.call(this,key,...args);
      };
    }
    const plaza = window.practiceTest.plaza(), npc = plaza.npcs.find(n=>n.id==="skilltest");
    plaza.player.x = npc.x;
    plaza.player.y = npc.y + 64;
    plaza.movePath = null;
  });
  const before = await snapshot();
  const prompt = page.locator("#lobby-prompt").filter({hasText:"技能測試場"});
  await prompt.waitFor();
  await shot("npc");
  await prompt.click();
  const select = page.locator(".practice-option[data-skill=coldbolt]");
  const skills = await page.locator(".practice-option").evaluateAll(rows=>rows.map(row=>row.dataset.skill));
  assert.ok(skills.length>100);
  await page.locator(".practice-search").fill("冰箭");
  await select.waitFor();
  assert.ok(await page.locator(".practice-option:visible").count() < skills.length);
  await page.locator(".practice-search").clear();
  await select.click();
  await page.locator(".practice-modes [data-count='40']").click();
  for(const field of await page.locator(".practice-item select").all()) await field.selectOption({index:1});
  await shot("setup");
  await page.setViewportSize({width:390,height:844});
  await shot("mobile");
  await page.setViewportSize({width:1280,height:850});
  await page.locator(".practice-actions .primary").click();
  const card = page.locator(".practice-card").first();
  await card.waitFor({timeout:30000});
  await shot("cards");
  await card.click();
  await page.getByRole("button",{name:"上一步"}).click();
  assert.equal(await page.evaluate(()=>window.practiceTest.world().picks.length),0);
  const choose = async () => {
    await page.evaluate(()=>{
      for(let i=0;i<15;i++) document.querySelector(".practice-card").click();
    });
    await page.locator(".practice-readout").waitFor();
  };
  await choose();
  await page.waitForFunction(()=>window.practiceTest.world()?.time>0.5);
  await shot("battle");
  const actual = await page.evaluate(()=>{
    const t = window.practiceTest;
    t.stop();
    const w = t.world();
    t.tick(221);
    const hits = w.total;
    for(const target of [...w.enemies]) if (!target.dead) w.damageEnemy(target,1e8,{final:true,src:"coldbolt"});
    const total = w.total;
    w.spawn();
    w.gainExp(500);
    w.dropGem(0,0,100);
    w.dropPickup("loot",10,10,0,2311,3);
    w.collect({kind:"loot",ref:2311,quality:2},undefined,true);
    w.collect({kind:"card",ref:4115,quality:1},undefined,true);
    t.check(w);
    window.dispatchEvent(new Event("pagehide"));
    const alive = w.enemies.filter(e=>!e.dead);
    return {targets:alive.length, peaceful:alive.every(e=>e.hp===12500 && !e.damage && !e.def.damage && !e.elite),
      hits, total, kills:w.kills, level:w.level, exp:w.exp, base:w.charExp.base, job:w.charExp.job,
      pickups:w.pickups.length, loot:w.runLoot.length, cards:w.runCards.length, eggs:w.runEggs.length,
      jewels:w.runJewels.length, choices:w.picks.length, rank:w.weapons[0].rank, chest:w.runItems.refine("potion"),
      save:t.save(),active:t.practicing()};
  });
  console.log(actual);
  assert.ok(actual.hits>0);
  assert.deepEqual({...actual,hits:0},{targets:40,peaceful:true,hits:0,total:500000,kills:40,level:1,exp:0,base:0,job:0,
    pickups:0,loot:0,cards:0,eggs:0,jewels:0,choices:15,rank:16,chest:10,save:false,active:true});
  assert.deepEqual(await snapshot(),before);
  // Drive the remainder through the real simulation, across all ten bins.
  await page.evaluate(()=>window.practiceTest.tick(6000));
  const bins = await page.evaluate(()=>window.practiceTest.world().bins);
  assert.equal(bins.length,10);
  assert.ok(bins.every(value=>value>0));
  assert.equal(bins.reduce((a,b)=>a+b,0),await page.evaluate(()=>window.practiceTest.world().total));
  await page.locator(".practice-graph").waitFor();
  assert.equal(await page.locator(".practice-graph i").count(),10);
  await shot("results");
  await page.evaluate(()=>{
    Object.defineProperty(navigator, "clipboard", {value:{writeText:async text=>{window.copiedResult=text;}}});
  });
  await page.getByRole("button",{name:"複製結果"}).click();
  await page.getByRole("button",{name:"已複製"}).waitFor();
  const copied = await page.evaluate(()=>window.copiedResult);
  assert.match(copied,/冰箭術.*500,000/);
  assert.match(copied,/DPS .*\n擊殺 .*\n每 30 秒傷害/);
  assert.doesNotMatch(copied,/測試角色|practice-test/);
  await page.getByRole("button",{name:"再測一次"}).click();
  await card.waitFor();
  await page.getByRole("button",{name:"放棄並返回廣場"}).click();
  await town();
  assert.deepEqual(await snapshot(),before);
  await page.evaluate(()=>window.practiceTest.setup());
  await select.click();
  await page.locator(".practice-actions .primary").click();
  await card.waitFor();
  await choose();
  await page.evaluate(()=>window.practiceTest.tick(10));
  assert.equal(await page.evaluate(()=>window.practiceTest.world().enemies[0].maxHp),500000);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#btn-quit").innerText(),"結束測試並返回廣場");
  await page.locator("#btn-quit").click();
  await town();
  assert.deepEqual(await page.evaluate(()=>window.saveMutations),[]);
  assert.deepEqual(await snapshot(),before);
  await page.evaluate(()=>window.practiceTest.setup());
  await select.click();
  await page.locator(".practice-actions .primary").click();
  await card.waitFor();
  // Validate all listed weapons against the real run item and card rules.
  const failures = await page.evaluate(async ids=>{
    const {practiceChoices} = await import("./standalone-skill-test.js");
    const game = window.practiceTest.world(), problems = [];
    for (const skill of ids) {
      try {
        game.runItems.slots.clear();
        game.prepare({skill,items:{},count:1},{});
        for(let i=0;i<15;i++) {
          const choices = practiceChoices(game);
          if(!choices.length) { problems.push([skill,i]); break; }
          const upgrade = choices[i%choices.length].upgrade;
          if(upgrade.rarity!==0) throw Error("Unexpected card rarity");
          game.weapons[0].applyUpgrade(upgrade);
          game.recomputeStats();
        }
      } catch(error) { problems.push([skill,error.message]); }
    }
    return problems;
  },skills);
  console.log("Checked",skills.length,"skills",failures);
  assert.deepEqual(failures,[]);
  await page.evaluate(()=>window.practiceTest.settle(true));
  await town();
  assert.deepEqual(await snapshot(),before);
  assert.equal(await page.evaluate(()=>window.practiceTest.practicing()),false);
  await page.evaluate(()=>{
    const scene = window.practiceTest.plaza(), original = scene.inParty;
    scene.inParty = () => true;
    try { window.practiceTest.setup(); } finally { scene.inParty = original; }
  });
  await page.locator("#npc-text").filter({hasText:"請先離開隊伍"}).waitFor();
  await page.locator("#npc-options button.primary").click();
  assert.equal(await page.locator(".skill-test").count(),0);
  await page.evaluate(()=>{window.practiceTest.failLoad();window.practiceTest.setup();});
  await select.click();
  await page.locator(".practice-actions .primary").click();
  await page.locator("#npc-text").filter({hasText:"無法載入測試場"}).waitFor();
  await page.locator("#npc-options button.primary").click();
  await town();
  assert.equal(await page.evaluate(()=>window.practiceTest.practicing()),false);
  assert.deepEqual(await snapshot(),before);
  assert.deepEqual(await page.evaluate(()=>window.saveMutations),[]);
  await page.evaluate(()=>window.practiceTest.setup());
  await select.click();
  await page.locator(".practice-actions .primary").click();
  await card.waitFor();
  await choose();
  await page.reload({waitUntil:"domcontentloaded"});
  await ready();
  assert.deepEqual(await snapshot(),before);
  // Leaving practice must not disable the next ordinary expedition.
  await page.evaluate(()=>window.practiceTest.normal());
  assert.equal(await page.evaluate(()=>window.practiceTest.save()),true);
  const after = await snapshot();
  assert.equal(JSON.parse(after["ro-survivors.run.v1.practice-test"]).stage,"prontera");
  assert.notEqual(after["ro-survivors.run.v1.practice-test"],before["ro-survivors.run.v1.practice-test"]);
  assert.deepEqual(errors,[]);
  console.log("Practice isolation passed");
} catch (error) {
  if(page) await page.screenshot({path:results+"error.png"}).catch(()=>{});
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
