import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile,mkdir} from "node:fs/promises";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";
import {createPartyServer} from "../server/party-server.mjs";
import {townRealtimeFixture} from "./fixtures/town-realtime.mjs";

// Quick party end to end: two players start it from the south-gate captain,
// a third from the central plaza; all three meet and leave without any manual
// invitation, readiness or start.
const root=new URL("../",import.meta.url),results=new URL("../test-results/quick-party/",import.meta.url);
await mkdir(results,{recursive:true});
const battle=createPartyServer(),battleURL=await battle.listen();
const server=spawn("python3",["serve_local.py","--no-browser","--port","0","--party-server",battleURL],{cwd:fileURLToPath(root)});
const url=await new Promise((resolve,reject)=>{
  let output="";const timer=setTimeout(()=>reject(Error("Local game did not start")),10000);
  server.stdout.on("data",data=>{output+=data;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});server.once("error",reject);
});
const main=await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js",import.meta.url),"utf8");
const town=JSON.parse(await readFile(new URL("../ro-survivors-frontend-2026-12-02/standalone-town-config.json",import.meta.url),"utf8"));
town.room+="-quick-party-"+crypto.randomUUID().slice(0,8);town.chatRelay={...town.chatRelay,enabled:false};
const townBus=await townRealtimeFixture();
const hook=`
window.__qpTest={world:()=>W,lobby:()=>ce,battleSpeed:()=>qc,
 make(name,job){const c={...OI(job),id:crypto.randomUUID(),name,slot:0,job,look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:1,jobLevel:1};io(c);window.dispatchEvent(new Event('ro-local-save-imported'));}};`;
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
// Quick party asks only for the map: no difficulty dialog follows.
async function pickProntera(page){
  await page.locator("#stages:not(.hidden)").waitFor();
  // Quick party does not offer the sewer (1), Byalan (3) or Prontera Castle (6).
  for(const index of [1,3,6])assert.equal(await page.locator(`#stg-list .stg-card[data-i="${index}"]`).count(),0,`stage ${index} is hidden from quick party`);
  await page.locator('#stg-list .stg-card[data-i="0"]').click();await page.locator("#stg-go").click();
  await page.waitForTimeout(300);
  assert.equal(await page.locator("#npc-dialog .diff").count(),0,"quick party never opens the difficulty dialog");
}
async function quickFromCaptain(value){
  await value.page.locator("[data-town-captain]").click();
  await value.page.locator('[data-captain-action="quick"]').waitFor({timeout:15000});
  assert.match(await value.page.locator(".town-captain-menu").textContent(),/戰鬥速度固定為 3x/);
  await value.page.locator('[data-captain-action="quick"]').click();
  await pickProntera(value.page);
  await value.page.locator("#town-quick-party:not([hidden])").waitFor();
  assert.match(await value.page.locator("#town-quick-party .ro-title").textContent(),/3x/);
}
const status=value=>value.page.locator("#town-quick-party p").textContent();

try{
  const chrome=process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:["--enable-unsafe-swiftshader","--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets","--disable-background-timer-throttling","--disable-renderer-backgrounding","--disable-backgrounding-occluded-windows"]});
  const a=await person("快速測試甲","swordsman"),b=await person("快速測試乙","mage");
  for(const value of [a,b])await value.page.waitForFunction(()=>document.querySelectorAll(".town-player-name").length===1);

  // Cancelling clears the seek and the room.
  await quickFromCaptain(a);
  await a.page.waitForFunction(()=>/正在南門尋找/.test(document.querySelector("#town-quick-party p")?.textContent??""));
  // Searching alone holds no party, and the ordinary party UI stays out of the way.
  await a.page.waitForTimeout(1500);
  assert.equal(await a.page.locator("#town-party").isVisible(),false,"the 組隊 button is hidden while quick party runs");
  assert.equal(await a.page.locator("#town-party-window").isVisible(),false,"no party window while searching alone");
  assert.match(await a.page.locator("#town-party").textContent(),/^組隊$/,"no room was opened");
  await a.page.locator('[data-quick-party="cancel"]').click();
  await a.page.locator("#town-quick-party").waitFor({state:"hidden"});
  assert.equal(await a.page.locator("#town-party").textContent(),"組隊");
  assert.equal(await a.page.locator("#town-party").isVisible(),true,"the 組隊 button returns after cancelling");
  report.cancel=true;

  await quickFromCaptain(a);
  await a.page.screenshot({path:fileURLToPath(new URL("quick-party-seeking.png",results)),animations:"disabled"});
  await quickFromCaptain(b);
  for(const value of [a,b])await value.page.waitForFunction(()=>/2\/3/.test(document.querySelector("#town-quick-party p")?.textContent??""),null,{timeout:20000});
  assert.match(await status(a),/秒內沒有人加入就出發/);
  assert.match(await status(b),/已加入隊伍（2\/3），\d+ 秒內沒有人加入就出發/,"members see the countdown");
  assert.equal(await b.page.locator("#town-party-invitation:not([hidden])").count(),0,"quick invitations never open the invitation panel");
  for(const value of [a,b])assert.equal(await value.page.locator("#town-party-window").isVisible(),false,`${value.name}: the matched party stays in the quick party window`);
  await a.page.screenshot({path:fileURLToPath(new URL("quick-party-two.png",results)),animations:"disabled"});
  // The status window sits clear of the heading and the action buttons.
  for(const [label,size] of [["desktop",{width:1280,height:900}],["mobile",{width:390,height:844}],["landscape",{width:844,height:390}]]){
    await a.page.setViewportSize(size);
    const [panel,place]=await Promise.all(["#town-quick-party",".town-place-body"].map(selector=>a.page.locator(selector).boundingBox()));
    assert.ok(panel.y>=place.y+place.height-1,`${label}: below the place name`);
    // On phones .town-actions is display:contents inside the heading and has no box
    // of its own, and 離開 moves to the heading's title bar, so check each button.
    const buttons=(await Promise.all((await a.page.locator(".town-actions .ro-btn, #town-exit").all()).map(button=>button.boundingBox()))).filter(Boolean);
    // 人物 and 離開 at least; 組隊 is hidden while the quick party is open.
    assert.ok(buttons.length>=2,`${label}: the action buttons are on screen (${buttons.length})`);
    const apart=(p,q)=>p.x+p.width<=q.x||q.x+q.width<=p.x||p.y+p.height<=q.y||q.y+q.height<=p.y;
    assert.ok(buttons.every(button=>apart(panel,button)),`${label}: clear of the action buttons`);
    assert.ok(panel.x>=0&&panel.x+panel.width<=size.width,`${label}: on screen`);
    await a.page.screenshot({path:fileURLToPath(new URL(`quick-party-two-${label}.png`,results)),animations:"disabled"});
  }
  await a.page.setViewportSize({width:1280,height:900});
  report.pairFromCaptain=true;

  // The third player starts from the central plaza and is carried to the south gate.
  const c=await person("快速測試丙","acolyte",{mobile:true,central:true});
  await c.page.screenshot({path:fileURLToPath(new URL("quick-party-central.png",results)),animations:"disabled"});
  // The entry sits in the plaza sign, clear of the action row on a phone.
  const [entry,actions]=await Promise.all(["#lobby-quick","#lobby-actions"].map(id=>c.page.locator(id).boundingBox()));
  assert.ok(entry.x>=0&&entry.x+entry.width<=390,"the entry stays on a phone screen");
  assert.ok(entry.y+entry.height<=actions.y,"the entry does not cover the action row");
  await c.page.locator("#lobby-quick").click();
  await pickProntera(c.page);
  for(const value of [a,b,c])await value.page.waitForFunction(()=>!!window.__qpTest.world()?.standaloneParty,null,{timeout:60000});
  const sizes=await Promise.all([a,b,c].map(value=>value.page.evaluate(()=>window.__qpTest.world().coop.mates.size)));
  assert.deepEqual(sizes,[2,2,2]);
  assert.deepEqual(await Promise.all([a,b,c].map(value=>value.page.evaluate(()=>window.__qpTest.world().stageId))),["prontera","prontera","prontera"]);
  // Normal mode, default details and 3x speed on every client.
  const difficulties=await Promise.all([a,b,c].map(value=>value.page.evaluate(()=>{const d=window.__qpTest.world().difficulty;return{count:d.count,damage:d.damage,hp:d.hp,speed:d.speed,events:d.events,easy:d.easy??0,bank:d.bank??0,pace:d.pace,challenges:["bossUp","revenge","totem","caster"].filter(key=>d[key]===1)};})));
  for(const value of difficulties)assert.deepEqual(value,{count:1,damage:1,hp:1,speed:1,events:1,easy:0,bank:0,pace:3,challenges:[]});
  for(const {page,name} of [a,b,c]){
    assert.equal(await page.evaluate(()=>window.__qpTest.battleSpeed()),3,`${name}: the battle runs at 3x`);
    assert.equal(await page.locator('[data-battle-control="speed"]').count(),0,`${name}: no manual speed control`);
  }
  report.fixedDifficulty=difficulties[0];
  report.threeFromCaptainAndCentral=true;
  // A quick-party match lasts one battle: back in the south gate nobody is in
  // a party any more, unlike a party the players built themselves.
  const people3=[a,b,c];let host=null;
  for(const value of people3)if(await value.page.evaluate(()=>window.__qpTest.world().coop.isHost)){host=value;break;}
  assert.ok(host,"one player hosts the battle");
  await host.page.evaluate(()=>window.__qpTest.world().events.onGameOver(true));
  for(const value of people3)await value.page.locator("#gameover:not(.hidden)").waitFor({timeout:30000});
  for(const value of people3)await value.page.evaluate(()=>{const w=window.__qpTest.world();w.coop.onData(w.coop.host,{k:"over",win:true});});
  for(const value of people3){await value.page.locator("#btn-restart").click();await value.page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:60000});}
  for(const value of people3){
    await value.page.locator('#chat-log .chat-line').filter({hasText:'隊伍已解散'}).first().waitFor({state:'attached',timeout:15000});
    assert.equal(await value.page.locator('#chat-log .chat-line').filter({hasText:'隊伍仍保留'}).count(),0,`${value.name}: the quick party is not kept`);
    assert.equal(await value.page.locator("#town-party-window").isVisible(),false,`${value.name}: no party window`);
    assert.equal(await value.page.locator("#town-quick-party").isVisible(),false,`${value.name}: quick party is not searching again`);
    assert.equal(await value.page.locator("#town-party").textContent(),"組隊",`${value.name}: the 組隊 button shows no party`);
    assert.equal(await value.page.evaluate(()=>sessionStorage.getItem("ro-party-session")),null,`${value.name}: no saved party slot to restore`);
  }
  await a.page.screenshot({path:fileURLToPath(new URL("quick-party-disbanded.png",results)),animations:"disabled"});
  report.disbandsAfterBattle=true;
  assert.deepEqual(report.errors,[]);
  report.ok=true;console.log(JSON.stringify(report,null,2));
}catch(error){
  report.ok=false;report.error=error.stack;console.error(JSON.stringify(report,null,2));
  for(const [index,value] of people.entries())await value.page.screenshot({path:fileURLToPath(new URL(`quick-party-failure-${index}.png`,results))}).catch(()=>{});
  process.exitCode=1;
}finally{
  let timer;await Promise.race([browser?.close(),new Promise(resolve=>{timer=setTimeout(resolve,10000);})]);clearTimeout(timer);
  server.kill("SIGKILL");await battle.close();await townBus.close?.();
}
