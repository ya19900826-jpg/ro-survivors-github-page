import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const repo = new URL("../", import.meta.url);
const results = new URL("test-results/inventory-skills/", repo);
const main = await readFile(new URL("ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", repo), "utf8");
// Only this isolated browser response exposes the fixture. The game receives a
// normal character and shared inventory and opens the real character panel.
const hook = `
window.testInventory = (size = 0, lang = "zh-TW", job = "assassin") => {
  Es.ticker.stop();
  Gt.hide();
  Be.lang = lang;
  const id = "skill-test-" + job;
  const hero = {...OI(job), id, slot:0, job, promotion:job, name:"測試角色", starterGiven:true,
    level:54, jobLevel:50, look:{gender:"m",hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now()};
  const piece = (uid, skill, itemId=2335, extra={}) => ({
    ...Lh(itemId,ig(itemId,5)),uid,quality:5,tier:4,
    affixes:skill?[{stat:"skill",skill,value:.15}]:[],...extra,
  });
  const promoted = ug.assassin.find(s => s==="venom_knife" && EL("assassin").includes(s));
  const armor = [2311,2321,2353,2316,2335,2330,2314,2367,2320];
  const inventory = [
    piece("bolt","firebolt",2321,{isNew:true}),piece("poison","envenom",2316),
    piece("poison-bomb","poison_bomb",2320,{isNew:true}),piece("stone","throw_stone",2311),
    piece("promotion",promoted,2353),piece("cold","coldbolt",2314),piece("bash","bash",2330),
    piece("plain",null,2335,{quality:1,tier:2}),piece("hidden","envenom",2335,{owner:"other"}),
    piece("top","envenom",2254),piece("mid","firebolt",2201),piece("bottom","coldbolt",2297),
    piece("ruby","firebolt",1604,{jewels:["r.firebolt.0","r.coldbolt.1"]}),
    piece("yellow",null,2605,{jewels:["y.fire_wall.area.0"]}),
    piece("refined","envenom",2607,{refine:3}),
    ...Array.from({length:size}, (_,i)=>piece("bulk-"+i,["bash","envenom",promoted,"throw_stone","poison_bomb"][i%5],
      armor[i%armor.length], {isNew:i%4===0, tier:i%3===1?3:4, quality:i%6===1?4:5})),
  ];
  sd([{...hero,equipped:{armor:"poison"}}]);
  Yo({...Pt(),inventory,materials:{[Ut.phracon]:7}});
  LG(id,{onBack:()=>{}});
  return {promoted, expected:Math.round(ed(3)*150)/10, count:Pt().inventory.length};
};
window.skillServices = {
  seed() {
    Be.lang = "zh-TW";
    const id = "skill-services";
    const sword = (uid, skill, extra) => ({
      ...Lh(1105, ig(1105, 5)), uid, quality:5, tier:4,
      affixes:skill ? [{stat:"skill", skill, value:.15}] : [], ...extra
    });
    const inventory = [
      sword("worn","bash",{tier:2}), sword("safe","bash",{safe:true}),
      sword("combo","bash",{jewels:["r.firebolt.0","r.bash.0"]}),
      sword("basic",null,{affixes:[{stat:"basic",value:.2}]}),
      sword("plain",null,{tier:2}), sword("cold","coldbolt",{refine:10}),
      sword("risk","envenom",{itemId:2303,refine:4}),
      ...Array.from({length:50},(_,i)=>sword("batch-"+i,"bash")),
    ];
    sd([{...OI("swordsman"), id, name:"測試劍士", job:"swordsman", starterGiven:true, slot:0,
      look:{gender:"m",hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),equipped:{weapon:"worn"}}]);
    Yo({...Pt(),inventory,cards:{4115:2},materials:{[Ut.phracon]:3,[Ut.emveretarcon]:1}});
  },
  shop:()=>KU(()=>{},"skill-services"),
  smith:()=>WU("skill-services",()=>{}),
  snapshot:()=>Pt().inventory.map(item=>item.uid),
  seedBatch() {
    const hero = st("skill-services");
    const piece = (uid,itemId,extra={}) => ({
      ...Lh(itemId,ig(itemId,5)), uid, quality:5, tier:4, refine:0, affixes:[], ...extra,
    });
    const foreign = Object.keys(Ae).map(Number).find(id => au(Ae[id]) && !Ao(hero,Ae[id]));
    const inventory = [
      piece("coat",2303,{affixes:[{stat:"skill",skill:"bash",value:.15}]}),
      piece("shield",2104), piece("other-job",foreign), piece("worn",1105),
      piece("break",1105,{refine:4,jewels:["r.bash.0"],cards:[4115]}),
      piece("max",1105,{refine:10}),
    ];
    Yo({...Pt(),inventory,cards:{},materials:{[Ut.phracon]:7,[Ut.emveretarcon]:2}});
  },
  batchSave() {
    const {inventory,cards,materials} = Pt();
    return {levels:Object.fromEntries(inventory.map(it=>[it.uid,it.refine])),
      ore:materials[Ut.phracon]??0, next:materials[Ut.emveretarcon]??0, cards};
  },
};`;
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], {cwd: repo});
let browser;
try {
  const url = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error("Local server timeout")), 20000);
    server.stdout.on("data", chunk => {
      const match = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) {clearTimeout(timeout); resolve(match[0]);}
    });
    server.once("error", reject);
  });
  await mkdir(results,{recursive:true});
  const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await chromium.launch({ ...(existsSync(chrome) ? {executablePath:chrome} : {}),
    headless:true, args:["--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({locale:"zh-TW",viewport:{width:1080,height:890},hasTouch:true,serviceWorkers:"block"});
  const errors=[];
  page.on("pageerror", e=>{ errors.push(e.message); console.error(e.stack); });
  page.setDefaultTimeout(4500);
  const shot = name=>page.screenshot({path:fileURLToPath(new URL(name+".png",results))});
  await page.route("**/build/main-B5fPZH1M.js",route=>route.fulfill({contentType:"text/javascript",body:main+hook}));
  await page.route("https://**/*",route=>route.abort());
  await page.goto(url,{waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>window.testInventory&&!document.querySelector("#sp-play").disabled,null,{timeout:90000});
  const tab=page.locator('#charpanel [data-tab="inv"]');
  const bag=page.locator("#cp-tab-inv");
  const grid=bag.locator("#cp-inventory");
  const field=bag.locator(".inv-skill-search");
  const picker=bag.locator(".inv-skill-picker");
  const clear=bag.locator(".inv-skill-clear");
  const groupIds=()=>grid.locator("section").evaluateAll(els=>els.map(el=>el.dataset.skill));
  const cellIds=()=>grid.locator("[data-uid]").evaluateAll(els=>els.map(el=>el.dataset.uid));
  const sort=id=>bag.locator('[data-s="'+id+'"]').click();
  const part=id=>bag.locator('[data-f="'+id+'"]').click();
  const pick=async id=>bag.locator('button[data-skill="'+id+'"]').click();
  const pager=bag.locator("#cp-inventory-pages select");
  try {
    const first=await page.evaluate(()=>window.testInventory());
    assert.ok(first.promoted);
    await tab.click();
    assert.equal((await cellIds()).length,first.count-1);
    assert.ok(!(await cellIds()).includes("hidden"));
    await part("armor");
    await sort("skill");
    const mine=await grid.locator(".inv-skill-section:has(.inv-skill-own)").evaluateAll(els=>els.map(el=>el.dataset.skill));
    assert.deepEqual(new Set(mine),new Set(["envenom","throw_stone","poison_bomb",first.promoted]));
    assert.deepEqual((await groupIds()).slice(0,4),mine);
    assert.equal((await groupIds()).length,5);
    await shot("groups");
    await pager.selectOption({index:1});
    assert.equal((await groupIds()).at(-1),"");
    await picker.click();
    await field.fill("火");
    assert.equal(await bag.locator(".inv-skill-option").count(),1);
    await field.press("Enter");
    assert.deepEqual(await cellIds(),["bolt"]);
    assert.equal(await grid.locator(".inv-skill-pct").innerText(),"+15%");
    assert.ok(!await pager.isVisible());
    await grid.locator("[data-uid=bolt]").click();
    assert.ok((await bag.locator("#cp-inv-detail").innerText()).includes("火箭術"));
    await clear.click();
    assert.equal(await pager.evaluate(select=>select.selectedIndex),0);
    await picker.click();
    await field.fill("nothingMatches");
    assert.equal(await bag.locator(".inv-skill-list .empty-note").count(),1);
    await field.press("Escape");
    assert.ok(await bag.isVisible()&&!await field.isVisible());
    await part("weapon");
    await picker.click();
    await field.fill("火");
    await pick("firebolt");
    assert.deepEqual(await cellIds(),["ruby"]);
    assert.equal(await grid.locator(".inv-skill-pct").innerText(),"+19%");
    await clear.click();
    assert.equal((await cellIds()).length,2);
    await part("acc");
    await picker.click();
    await field.fill("火");
    await pick("fire_wall");
    assert.deepEqual(await cellIds(),["yellow"]);
    assert.equal(await grid.locator(".inv-skill-pct").count(),0);
    await part("armor");
    assert.deepEqual(await cellIds(),[]);
    await clear.click();
    await part("acc");
    await picker.click();
    await pick("envenom");
    assert.equal(await grid.locator(".inv-skill-pct").innerText(),"+"+first.expected+"%");
    await clear.click();
    await part("head");
    await bag.locator('[data-head-slot="head_mid"]').click();
    assert.deepEqual(await cellIds(),["mid"]);
    await part("mats");
    assert.ok(!await picker.isVisible());
    assert.equal(await grid.locator("[data-ore]").count(),1);
    await part("armor");
    for (const mode of ["gs","quality","tier","new"]) {
      await sort(mode);
      assert.equal((await groupIds()).length,0);
      assert.equal((await cellIds()).length,8);
    }
    await bag.locator("#cp-only-new").check();
    assert.deepEqual(await cellIds(),["poison-bomb"]);
    await bag.locator("#cp-only-new").uncheck();
    await bag.locator("[data-t='2']").click();
    assert.deepEqual(await cellIds(),["plain"]);
    await bag.locator("[data-t='0']").click();
    await bag.locator("#cp-only-mine").check();
    await sort("skill");
    await grid.locator("[data-uid=stone]").click();
    await bag.locator("#cp-inv-equip").click();
    assert.ok(await grid.locator(".equipped[data-uid=stone]").count());
    await page.locator("#cp-back").click();
    await page.evaluate(()=>window.testInventory(40));
    await tab.click();
    await grid.locator("[data-uid=promotion]").click();
    await shot("backpack");
    await picker.click();
    await shot("picker");
    await field.press("Escape");
    await page.locator("#cp-back").click();
    await page.evaluate(()=>window.testInventory(1363));
    await tab.click();
    const total=await pager.locator("option").count();
    assert.ok(total>20);
    assert.ok((await cellIds()).length<=48);
    await pager.selectOption({index:total-1});
    assert.equal((await groupIds()).at(-1),"");
    await pager.selectOption({index:0});
    await picker.click();
    await shot("menu");
    await field.press("Escape");
    await page.setViewportSize({width:390,height:844});
    await picker.tap();
    await field.fill("毒");
    await shot("phone");
    const bounds=await field.boundingBox();
    assert.ok(bounds&&bounds.x>=0&&bounds.x+bounds.width<=390);
    await bag.locator('button[data-skill="envenom"]').tap();
    assert.deepEqual(await groupIds(),["envenom"]);
    await page.locator("#cp-back").click();
    await page.evaluate(()=>window.testInventory(0,"en","wizard"));
    await tab.click();
    assert.equal(await picker.innerText(),"All skills");
    assert.deepEqual((await groupIds()).slice(0,2),["firebolt","coldbolt"]);
    assert.deepEqual(await grid.locator(".inv-skill-section:has(.inv-skill-own)").evaluateAll(els=>els.map(el=>el.dataset.skill)),["firebolt","coldbolt"]);
    await picker.tap();
    await field.fill("fire");
    await bag.locator('button[data-skill="firebolt"]').tap();
    assert.deepEqual(await cellIds(),["bolt"]);
    await page.locator("#cp-back").click();
    await page.evaluate(()=>{ window.skillServices.seed(); window.skillServices.shop(); });
    const shop = page.locator("#shop");
    const smith = page.locator("#smith");
    const choose = async (panel, name, exclude = false) => {
      await panel.locator(exclude ? ".inv-skill-exclude" : ".inv-skill-picker:not(.inv-skill-exclude)").tap();
      const search = panel.locator(".inv-skill-search");
      await search.fill(name);
      await search.press("Enter");
    };
    const all = shop.locator('[data-q="all"]');
    const picked = () => shop.locator(".picked").count();
    const sale = shop.locator("#shop-sell-btn");
    const clearShop = shop.locator(".inv-skill-clear");
    await choose(shop,"狂擊");
    assert.equal(await all.locator("small").innerText(),"51");
    await shop.locator('[data-q="5"]').click();
    assert.equal(await picked(),46);
    await shop.locator("[data-next]").click();
    assert.equal(await picked(),5);
    await shop.locator('[data-t="2"]').click();
    assert.equal(await shop.locator(".item-cell").count(),1);
    assert.ok(await all.isDisabled());
    await sale.click();
    assert.match(await page.locator("#npc-text").innerText(),/其他篩選條件下勾選的 51 件/);
    await page.locator("#npc-options button:first-of-type").click();
    await choose(shop,"火箭術",true);
    await shop.locator('[data-t="2"]').click();
    assert.equal(await all.locator("small").innerText(),"50");
    assert.equal(await shop.locator("#shop-items-pages select").evaluate(el=>el.selectedIndex),0);
    await choose(shop,"狂擊",true);
    assert.ok(await sale.isDisabled(),"excluded skills remove prior picks on all pages");
    assert.equal(await shop.locator(".inv-skill-excluded button").count(),2);
    assert.equal(await shop.locator('[data-uid="combo"]').count(),0);
    await page.waitForTimeout(150);
    await shot("shop-exclusions");
    await shop.locator('[data-f="cards"]').click();
    assert.ok(await shop.locator(".gear-skills").isHidden());
    assert.equal(await shop.locator("[data-card]").count(),1);
    await shop.locator('[data-f="all"]').click();
    await shop.getByRole("button",{name:"取消排除 狂擊"}).click();
    assert.ok(await sale.isDisabled(),"removing an exclusion does not reselect items");
    await choose(shop,"普通攻擊",true);
    await choose(shop,"狂擊");
    assert.equal(await shop.locator('[data-uid="combo"]').count(),0);
    await all.click();
    await sale.click();
    await page.locator("#npc-options button.primary").click();
    const left=await page.evaluate(()=>window.skillServices.snapshot());
    assert.deepEqual(left,["worn","safe","combo","basic","plain","cold","risk"]);
    await clearShop.click();
    await shop.locator(".inv-skill-picker:not(.inv-skill-exclude)").click();
    await shop.locator('button[data-skill="-"]').click();
    assert.deepEqual(await shop.locator("[data-uid]").evaluateAll(cells=>cells.map(c=>c.dataset.uid)),["plain"]);
    assert.equal(await shop.locator("[data-card]").count(),0);
    await shop.locator("#shop-close").click();

    await page.evaluate(()=>window.skillServices.smith());
    const bonus = id => smith.locator('[data-uid="'+id+'"] .skill-bonus');
    const go = smith.locator("#smith-go");
    assert.equal(await bonus("basic").innerText(),"普通攻擊 +20%");
    assert.equal(await bonus("plain").count(),0);
    await choose(smith,"火箭術");
    assert.equal(await smith.locator("#smith-list .cand").count(),1);
    assert.equal(await bonus("combo").innerText(),"狂擊 +19% · 火箭術 +4%");
    await smith.locator('[data-uid="combo"]').click();
    await go.click();
    assert.equal(await bonus("combo").innerText(),"狂擊 +19.6% · 火箭術 +4%");
    const preview = await smith.locator(".ref-gain").innerText();
    assert.match(preview,/狂擊 \+19\.6%/);
    assert.match(preview,/狂擊 \+20\.2%/);
    assert.doesNotMatch(preview,/狂擊 \+15\.6%/);
    await shot("smith-phone");
    await choose(smith,"普通攻擊");
    assert.ok(await go.isDisabled(),"a new skill cannot leave a hidden target active");
    await smith.locator('[data-uid="basic"]').click();
    await go.click();
    assert.equal(await bonus("basic").innerText(),"普通攻擊 +20.8%");
    await smith.locator(".inv-skill-clear").click();
    await page.setViewportSize({width:1100,height:800});
    await page.waitForTimeout(150);
    await shot("smith");
    await smith.locator('[data-uid="cold"]').click();
    assert.equal(await smith.locator("#smith-detail .skill-bonus").innerText(),await bonus("cold").innerText());
    await choose(smith,"施毒");
    await smith.locator('[data-uid="risk"]').click();
    await go.click();
    await page.locator("#npc-options button.primary").evaluate(button=>{
      const saved=Math.random;
      try {Math.random=()=>.999;button.click();} finally {Math.random=saved;}
    });
    assert.equal(await smith.locator("#smith-list .cand").count(),0);
    assert.ok(await smith.locator(".ref-result.fail").isVisible());
    assert.ok(await go.isDisabled());
    await smith.locator(".inv-skill-clear").click();
    assert.equal(await smith.locator("#smith-list .cand").count(),6);
    await smith.locator("#smith-close").click();
    await page.evaluate(()=>{ window.skillServices.seedBatch(); window.skillServices.smith(); });
    const auto = smith.locator("#smith-auto"), target = smith.locator("#smith-target");
    const confirm = page.locator("#npc-options button.primary");
    const select = id => smith.locator('[data-uid="'+id+'"]').click();
    const snapshot = () => page.evaluate(()=>window.skillServices.batchSave());
    const initial = await snapshot();
    await page.setViewportSize({width:390,height:844});
    await smith.locator("#smith-mine").check();
    assert.equal(await smith.locator('[data-uid="other-job"]').count(),0);
    await smith.locator('[data-f="armor"]').click();
    assert.equal(await smith.locator('#smith-parts [data-part=""] small').innerText(),"2");
    assert.ok(await smith.locator('[data-part="head_mid"]').isDisabled());
    await smith.locator('[data-part="armor"]').click();
    assert.equal(await smith.locator("#smith-list .cand").count(),1);
    await choose(smith,"狂擊");
    assert.ok(await smith.locator('[data-part="shield"]').isDisabled());
    await select("coat");
    assert.equal(await target.inputValue(),"4");
    await shot("smith-armor-phone");
    await auto.click();
    assert.match(await page.locator("#npc-text").innerText(),/\+0 → \+4/);
    await page.locator("#npc-options button:first-of-type").click();
    assert.deepEqual(await snapshot(),initial);
    await smith.locator(".inv-skill-clear").click();
    await smith.locator('[data-f="all"]').click();
    assert.ok(await smith.locator("#smith-parts").isHidden());
    await auto.click();
    await confirm.evaluate(button=>{
      button.click();
      document.querySelector('#smith-list [data-uid="shield"]').click();
    });
    await page.waitForTimeout(400);
    assert.deepEqual((await snapshot()).levels,{...initial.levels,coat:1});
    await auto.click();
    await confirm.evaluate(button=>{button.click();document.querySelector("#smith-auto").click()});
    await page.waitForTimeout(400);
    assert.equal((await snapshot()).levels.shield,1);
    await auto.click();
    await confirm.evaluate(button=>{button.click();document.querySelector("#smith-close").click()});
    await page.evaluate(()=>window.skillServices.smith());
    await page.waitForTimeout(400);
    assert.equal((await snapshot()).levels.shield,2);
    assert.ok(await smith.locator("#smith-mine").isChecked());
    await select("worn");
    await target.selectOption("10");
    await auto.click();
    assert.match(await page.locator("#npc-text .ref-warn").innerText(),/1[.]04%/);
    await page.screenshot({path:fileURLToPath(new URL("smith-confirm-risk.png",results)),animations:"disabled"});
    await page.locator("#npc-options button:first-of-type").click();
    await select("coat");
    assert.equal(await target.inputValue(),"4","a risky goal must not follow a new piece");
    await auto.click();
    await confirm.click();
    assert.ok(await go.isDisabled());
    assert.ok(await target.isDisabled());
    await smith.locator('[data-uid="coat"] b').first().filter({hasText:/^\+4 /}).waitFor();
    assert.equal(await target.inputValue(),"");
    assert.ok(await auto.isDisabled());
    assert.equal((await snapshot()).ore,1);
    await select("worn");
    await auto.click();
    await confirm.click();
    await smith.locator(".ref-result").filter({hasText:/礦石不足/}).waitFor();
    assert.equal((await snapshot()).levels.worn,1);
    assert.equal((await snapshot()).ore,0);
    await select("max");
    assert.ok(await auto.isDisabled() && await target.isDisabled());
    await select("break");
    assert.ok(await auto.isDisabled());
    await target.selectOption("7");
    await auto.click();
    assert.match(await page.locator("#npc-text").innerText(),/寶石/);
    await confirm.evaluate(button=>{
      const saved = Math.random;
      try {Math.random=()=>.999;button.click();} finally {Math.random=saved;}
    });
    assert.ok(await smith.locator(".ref-result.fail").isVisible());
    const broken = await snapshot();
    assert.equal(broken.levels.break,undefined);
    assert.deepEqual(broken.cards,{});
    assert.equal(broken.next,1);
    assert.ok(await auto.isDisabled());
    assert.equal(errors.length,0);
    console.log("Inventory skill checks passed", {mine,largePages:total});
  } catch(e) {
    await shot("failure");
    console.error((await bag.innerText({timeout:1500}).catch(()=>"")).slice(0,560));
    throw e;
  }
} finally {
  await browser?.close();
  server.kill();
}
