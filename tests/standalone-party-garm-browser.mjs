import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile,mkdir} from "node:fs/promises";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";
import {createPartyServer} from "../server/party-server.mjs";
import {townRealtimeFixture} from "./fixtures/town-realtime.mjs";

// Garm in a party Snow Festival, like Evil Snake Lord in the Lantern Festival:
// Santa stands at the south gate beside the festival host and opens his panel
// there. Three players quick-party into the festival with the solo chance set
// to 0 and a hung wish stocking in their stash. The party must still always get
// Garm, nobody's stocking is used, every member has him in its boss list with
// his sprite loaded, non-hosts see the host's Garm, and the member who takes
// over keeps him. Stormy Knight's and Garm's personal gifts and jewels survive
// the handoff and reach every remaining player's stash.
const root=new URL("../",import.meta.url),results=new URL("../test-results/party-garm/",import.meta.url);
await mkdir(results,{recursive:true});
const battle=createPartyServer(),battleURL=await battle.listen();
const server=spawn("python3",["serve_local.py","--no-browser","--port","0","--party-server",battleURL],{cwd:fileURLToPath(root)});
const url=await new Promise((resolve,reject)=>{
  let output="";const timer=setTimeout(()=>reject(Error("Local game did not start")),10000);
  server.stdout.on("data",data=>{output+=data;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});server.once("error",reject);
});
const main=await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js",import.meta.url),"utf8");
const town=JSON.parse(await readFile(new URL("../ro-survivors-frontend-2026-12-02/standalone-town-config.json",import.meta.url),"utf8"));
town.room+="-party-garm-"+crypto.randomUUID().slice(0,8);town.chatRelay={...town.chatRelay,enabled:false};
const townBus=await townRealtimeFixture();
const hook=`
Be.fpsCap=true;Be.fpsLimit=15;
window.__qpTest={world:()=>W,lobby:()=>ce,materials:()=>Pt().materials,stageIndex:id=>We.findIndex(stage=>stage.id===id),sheet:id=>{try{return!!re.sheetInfo(id)}catch{return false}},stockings:()=>Pt().materials[XMAS_STOCKING.item]??0,giveStockings(n){const s=Pt();Yo({...s,materials:{...s.materials,[XMAS_STOCKING.item]:n}});xmasFestivalControls.light(true);},
 jewels:()=>Pt().jewels??{},
 gs:0,
 make(name,job){const c={...OI(job),id:crypto.randomUUID(),name,slot:0,job,look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:1,jobLevel:1};
   const originalScore=hl;
   hl=character=>character.id===c.id?this.gs:originalScore(character);
   io(c);window.dispatchEvent(new Event('ro-local-save-imported'));}};`;
const report={errors:[]};let browser;const people=[];

async function person(name,job,{mobile=false,central=false}={}){
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:900},isMobile:mobile,hasTouch:mobile,serviceWorkers:"block"});
  await context.grantPermissions(["local-network-access"]);
  const page=await context.newPage();
  page.on("pageerror",error=>{report.errors.push(`${name}: ${error.message}`);console.error(name,error.stack);});
  await page.route("**/build/main-B5fPZH1M.js",r=>r.fulfill({contentType:"text/javascript",body:main+hook}));
  await page.route("**/standalone-town-config.json",r=>r.fulfill({json:town}));
  await page.route("**/vendor/supabase-client.js",r=>r.fulfill({contentType:"text/javascript",body:townBus.vendorSource}));
  await page.route(url,async route=>{const response=await route.fetch();const headers={...response.headers()};headers['content-security-policy']=headers['content-security-policy'].replace("connect-src 'self'",`connect-src 'self' ${townBus.address}`);await route.fulfill({response,headers});});
  await page.goto(url,{waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>window.__qpTest&&!document.querySelector("#sp-play").disabled,null,{timeout:120000});
  await page.locator("#sp-play").click();await page.locator("#charselect:not(.hidden)").waitFor();
  await page.evaluate(({name,job})=>window.__qpTest.make(name,job),{name,job});
  if(central){
    await page.locator("#btn-play").click();
    await page.locator("#lobby-quick:not([hidden])").waitFor({timeout:120000});await page.locator("#loading").waitFor({state:"hidden",timeout:120000});
  }else{
    await page.locator("#btn-town").click();
    await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:60000});
    await page.locator("#loading").waitFor({state:"hidden",timeout:120000});await page.locator("[data-town-captain]").waitFor();
  }
  const value={page,context,name};people.push(value);console.log(`${name}: ready`);return value;
}

async function pickXmas(page){
  // Open the captain's real menu without walking three clients to the NPC.
  await page.evaluate(()=>window.__qpTest.lobby().npcs.find(npc=>npc.id==="captain").onTalk());
  await page.locator('[data-captain-action="quick"]').click({timeout:15000});
  await page.locator("#stages:not(.hidden)").waitFor();
  const index=await page.evaluate(()=>window.__qpTest.stageIndex("xmas"));
  const card=page.locator(`#stg-list .stg-card[data-i="${index}"]`);
  for(let i=0;i<await page.locator("#stg-pages button").count()&&!await card.isVisible();i++)await page.locator("#stg-pages button").nth(i).click();
  await card.click();
  assert.match(await page.locator("#stg-detail .stg-banner-lv").textContent(),/T4 · .*68–72/);
}
async function quick(value){
  await pickXmas(value.page);
  assert.ok(await value.page.locator("#stg-go").isEnabled(),"every character can enter the Snow Festival");
  await value.page.locator("#stg-go").click();
  await value.page.locator("#town-quick-party:not([hidden])").waitFor();
}
const rareState=value=>value.page.evaluate(()=>{const w=window.__qpTest.world();return{rare:w.rareId??null,inScript:w.script.bosses.some(b=>b.id==="garm"),sheet:window.__qpTest.sheet("garm"),host:!!w.coop?.isHost,garm:w.enemies.some(e=>!e.dead&&e.def.id==="garm"),stage:w.stageId};});
try{
  const chrome=process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:["--enable-unsafe-swiftshader","--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets","--disable-background-timer-throttling","--disable-renderer-backgrounding","--disable-backgrounding-occluded-windows"]});

  const people=[await person("聖誕測試甲","swordsman"),await person("聖誕測試乙","mage"),await person("聖誕測試丙","acolyte")];
  // Santa stands at the south gate to the festival host's right and opens his own panel there.
  const first=people[0].page;
  report.southGate=await first.evaluate(()=>{const npcs=window.__qpTest.lobby().npcs,santa=npcs.find(n=>n.id==="xmas"),host=npcs.find(n=>n.id==="festival");
    return{santa:!!santa,label:santa?.label?.textContent??null,right:!!santa&&!!host&&santa.x>host.x};});
  assert.ok(report.southGate.santa&&report.southGate.right,JSON.stringify(report.southGate));
  await first.screenshot({path:fileURLToPath(new URL("south-gate.png",results))});
  await first.evaluate(()=>{const lobby=window.__qpTest.lobby(),santa=lobby.npcs.find(n=>n.id==="xmas");lobby.moveTo(santa.x-90,santa.y+60);});
  await first.waitForTimeout(6000);
  await first.screenshot({path:fileURLToPath(new URL("south-gate-santa.png",results))});
  await first.evaluate(()=>window.__qpTest.lobby().npcs.find(n=>n.id==="xmas").onTalk());
  await first.locator("#festival:not(.hidden) .festival-window.xmas").waitFor({timeout:15000});
  await first.locator('#festival .tab-btn[data-fe="inc"]').click();
  report.southGate.hint=await first.locator("#fe-inc .fe-hint").textContent();
  assert.match(report.southGate.hint,/100\s*%/);assert.match(report.southGate.hint,/20\s*%/);assert.match(report.southGate.hint,/組隊時不需要掛許願襪/);
  await first.screenshot({path:fileURLToPath(new URL("santa-panel.png",results))});
  await first.locator("#festival-close").click();
  console.log("south gate:",JSON.stringify(report.southGate));
  for(const value of people)await value.page.evaluate(async()=>{const m=await import(new URL("build/soul_linker-JI7_ZzFw.js",location.href).href);m.c5.xmas.rare.chance=0;});
  for(const value of people)await value.page.evaluate(()=>window.__qpTest.giveStockings(3));
  for(const value of people)await quick(value);
  for(const value of people)await value.page.waitForFunction(()=>!!window.__qpTest.world()?.standaloneParty&&window.__qpTest.world().coop?.started,null,{timeout:90000});
  const states=await Promise.all(people.map(rareState));console.log("after start",JSON.stringify(states));
  report.afterStart=states;
  {
    for(const s of states){assert.equal(s.stage,"xmas");assert.equal(s.rare,"garm");assert.ok(s.inScript);assert.ok(s.sheet,"sprite loaded");}
    // Party runs never use a stocking, not even the host's.
    report.stockingsLeft=await Promise.all(people.map(value=>value.page.evaluate(()=>window.__qpTest.stockings())));
    assert.deepEqual(report.stockingsLeft,[3,3,3]);
    const host=people[states.findIndex(s=>s.host)],rest=people.filter(p=>p!==host);
    for(const value of people)await value.page.evaluate(()=>{const w=window.__qpTest.world();w.autoPick=true;w.damagePlayer=()=>0;});
    await host.page.evaluate(()=>{const w=window.__qpTest.world();w.spawnBoss("knight_of_windstorm",w.player.x+900,w.player.y);});
    for(const value of rest)await value.page.waitForFunction(()=>window.__qpTest.world().enemies.some(e=>!e.dead&&e.def.id==="knight_of_windstorm"),null,{timeout:30000});
    await host.page.evaluate(()=>{const w=window.__qpTest.world(),boss=w.enemies.find(e=>!e.dead&&e.def.id==="knight_of_windstorm");boss.hp=0;w.killEnemy(boss);});
    for(const value of people)await value.page.waitForFunction(()=>window.__qpTest.world().runBalls.filter(b=>b===4).length===1,null,{timeout:30000});
    report.stormyBalls=await Promise.all(people.map(value=>value.page.evaluate(()=>[...window.__qpTest.world().runBalls])));
    assert.deepEqual(report.stormyBalls,[[4],[4],[4]]);
    report.stormyJewels=await Promise.all(people.map(value=>value.page.evaluate(()=>window.__qpTest.world().runJewels)));
    assert.equal(report.stormyJewels[0].length,1);
    for(const jewels of report.stormyJewels)assert.deepEqual(jewels,report.stormyJewels[0]);
    console.log("all three players received Stormy Knight's gift");
    await host.page.evaluate(()=>{const w=window.__qpTest.world();if(!w.enemies.some(e=>!e.dead&&e.def.id==="garm"))w.spawnBoss("garm",w.player.x+220,w.player.y);});
    for(const value of rest)await value.page.waitForFunction(()=>window.__qpTest.world().enemies.some(e=>!e.dead&&e.def.id==="garm"&&e.sprite),null,{timeout:30000});
    report.replicasSeeGarm=true;console.log("replicas see Garm");
    await host.context.close();
    await Promise.race(rest.map(value=>value.page.waitForFunction(()=>!!window.__qpTest.world()?.coop?.isHost,null,{timeout:120000})));
    const after=await Promise.all(rest.map(rareState));console.log("after handoff",JSON.stringify(after));
    const next=after.find(s=>s.host);assert.ok(next&&next.rare==="garm"&&next.inScript&&next.garm,"the new host keeps Garm");
    report.handoffKeepsGarm=true;
    const successor=rest[after.findIndex(s=>s.host)];
    // Settle on the killing tick, before another mobs packet or pickup.
    const earned=await successor.page.evaluate(()=>{
      const w=window.__qpTest.world(),boss=w.enemies.find(e=>!e.dead&&e.def.id==="garm");
      boss.hp=0;w.killEnemy(boss);
      const jewels=[...w.runJewels];
      w.events.onGameOver(true);
      return jewels;
    });
    assert.equal(earned.length,2);
    assert.equal(earned[0],report.stormyJewels[0][0]);
    for(const value of rest)await value.page.locator("#gameover:not(.hidden)").waitFor({timeout:30000});
    report.settledGifts=await Promise.all(rest.map(value=>value.page.evaluate(()=>{const m=window.__qpTest.materials();return[m[22685]??0,m[7036]??0];})));
    assert.deepEqual(report.settledGifts,[[1,1],[1,1]]);
    const expected={};
    for(const key of earned)expected[key]=(expected[key]??0)+1;
    report.settledJewels=await Promise.all(rest.map(value=>value.page.evaluate(()=>window.__qpTest.jewels())));
    assert.deepEqual(report.settledJewels,[expected,expected]);
  }
  assert.deepEqual(report.errors,[]);report.ok=true;
}catch(error){report.ok=false;report.error=String(error.stack??error);}
finally{
  console.log(JSON.stringify(report,null,1));server.kill();
  // Closing the proxy and browser together prevents idle network connections
  // from leaving a completed test waiting indefinitely during teardown.
  await Promise.race([
    Promise.allSettled([browser?.close(),battle.close?.(),townBus.close?.()]),
    new Promise(resolve=>setTimeout(resolve,10000)),
  ]);
  process.exit(report.ok?0:1);
}
