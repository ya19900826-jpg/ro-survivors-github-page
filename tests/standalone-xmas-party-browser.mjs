// Two real game clients take the Snow Festival together: the leader picks it in the party stage
// picker, both land on Lutie Field with snow, a replicated boss cast leaves the same ice for both,
// and each player gets their own gift ball and green jewel.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";
import {createPartyServer} from "../server/party-server.mjs";
import {runPartyHealingChecks} from "./fixtures/party-healing-checks.mjs";
import {createTownChatRelay} from "../server/town-chat-relay.mjs";
import {createChatIdentity} from "../ro-survivors-frontend-2026-12-02/standalone-town-chat-protocol.js";
import {createLegacyChatProbe,runPartyPublicChatChecks} from "./fixtures/party-public-chat-checks.mjs";
import {townRealtimeFixture} from "./fixtures/town-realtime.mjs";
import {PARTY_VERSION,PARTY_STAGES} from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";

const root=new URL("../",import.meta.url),results=new URL("../test-results/xmas-party/",import.meta.url);
await mkdir(results,{recursive:true});
const battle=createPartyServer(),battleURL=await battle.listen();
const server=spawn("python3",["serve_local.py","--no-browser","--port","0","--party-server",battleURL],{cwd:fileURLToPath(root)});
const url=await new Promise((resolve,reject)=>{
  let output="";const timer=setTimeout(()=>reject(Error("Local game did not start")),10000);
  server.stdout.on("data",data=>{output+=data;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});server.once("error",reject);
});
const [main,clientSource]=await Promise.all([
  readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js",import.meta.url),"utf8"),
  readFile(new URL("../ro-survivors-frontend-2026-12-02/standalone-party-client.js",import.meta.url),"utf8"),
]);
const town=JSON.parse(await readFile(new URL("../ro-survivors-frontend-2026-12-02/standalone-town-config.json",import.meta.url),"utf8"));town.room+="-xmas-party-test-"+crypto.randomUUID().slice(0,8);
const liveTown=process.argv.includes("--live-town"), directInvites=process.argv.includes("--direct-invites");
const townBus=!liveTown?await townRealtimeFixture():null;
const relayIdentity=await createChatIdentity();town.chatRelay={enabled:true,publicKey:relayIdentity.publicKey};
const relayOptions={config:town,identity:relayIdentity,heartbeatMs:100,...townBus?{clientFactory:townBus.clientFactory}:{}};
let chatRelay=await createTownChatRelay(relayOptions),legacyProbe;
const townFixture=`export async function createTownNetwork(options){
 let closed=false;
 queueMicrotask(()=>{options.onStatus('online');options.onCount(1);});
 return {get online(){return !closed;},sendMotion:async()=>true,sendLook:async()=>true,
  peer:()=>undefined,sendWhisper:async()=>({ok:false,reason:'missing'}),
  sendChat:async(text,channel)=>({ok:true,text,channel,messageId:crypto.randomUUID()}),sendEmote:async()=>true,resync(){},async close(){closed=true;}};
}`;
const hook=`
window.__partyTest={
 lobby:()=>ce, stages:()=>We,world:()=>W,launch:()=>standalonePartyLaunch,jobs:()=>[...Wt,...za].map(job=>job.id),mvpDuration:()=>tb,lootCatalog:()=>({card:Number(Object.keys(Zt)[0]),egg:Number(Object.keys(B5)[0])}),
 character:()=>st(window.__partyCharacter),
 giveGarm(){ww({pets:{garm:{intimacy:910,at:1}}});},
 savedDrops:()=>({gear:Pt().inventory.filter(item=>item.itemId===2507).length,card:Pt().cards[4235]??0,garm:Bc().pets.garm?.intimacy}),
 make(name,job){const c={...OI(job),id:crypto.randomUUID(),name,slot:0,job,look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:1,jobLevel:1};io(c);window.__partyCharacter=c.id;window.dispatchEvent(new Event('ro-local-save-imported'));},
 auto(){W.autoPick=true;W.autoChest=true;},
 choose(){const choice=W.hand?.level?.[0];if(choice){rf();W.choose(choice);}},
 end(win){W.events.onGameOver(win);}
};`;
const feedSource=await readFile(new URL("../ro-survivors-frontend-2026-12-02/standalone-town-chat-feed.js",import.meta.url),"utf8");
const participants=[];
const report={liveTown,errors:[],packetKinds:{},battleDestinations:[],sharedReceipts:[]};let browser;
async function person(name,job,mobile=false,invitation=null){
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:900},isMobile:mobile,hasTouch:mobile,serviceWorkers:"block"});
  if(townBus)await context.grantPermissions(["local-network-access"]);
  let personRef;
  const page=await context.newPage();
  page.on("console",message=>{if(message.type()==="error"&&!/Content Security Policy|Service Worker|service worker:|Failed to load resource/.test(message.text()))console.error(name,message.text().slice(0,500));});
  page.on("pageerror",error=>{report.errors.push(error.message);console.error(name,error.stack);});
  page.on("websocket",socket=>socket.on("framesent",frame=>{try{const packet=JSON.parse(frame.payload);if(packet.t==="loot")report.sharedReceipts.push(packet.d);if(packet.t==="run"){report.packetKinds[packet.d.k]=(report.packetKinds[packet.d.k]??0)+1;if(!report.battleDestinations.includes(socket.url()))report.battleDestinations.push(socket.url());}}catch{}}).on("framereceived",frame=>{try{const raw=JSON.parse(frame.payload),message=Array.isArray(raw)?raw[4]?.payload:raw.payload;if(personRef?.inBattle&&message?.kind==='motion'&&message.payload?.seq>=9000)personRef.receivedTownMotion++;}catch{}}));
  await page.addInitScript(()=>{window.__partyErrors=[];Object.defineProperty(navigator,"share",{value:undefined});Object.defineProperty(navigator,"clipboard",{value:{writeText:async value=>{window.__copiedPartyInvite=value;}}});});
  // Force just the egg roll, leaving the stage, ownership and pickup checks intact.
  await page.route("**/build/main-B5fPZH1M.js",r=>r.fulfill({contentType:"text/javascript",body:main.replace("ge()<un(!!e.def.boss)*c","0<un(!!e.def.boss)*c")+hook}));
  await page.route("**/standalone-party-client.js",r=>r.fulfill({contentType:"text/javascript",body:clientSource.replace('case "error": onError(message.error);break;','case "error": window.__partyErrors.push(message.error);onError(message.error);break;').replace('const ws=new WebSocketImpl(socketURL.href);socket=ws;','const ws=new WebSocketImpl(socketURL.href);socket=ws;window.__partyTestSocket=ws;').replace('function connect(){','function connect(){if(window.__holdPartyReconnect)return;')}));
  await page.route("**/standalone-town-chat-feed.js",r=>r.fulfill({contentType:"text/javascript",body:feedSource.replace("staleMs=30000","staleMs=3000")}));
  await page.route("**/standalone-town-config.json",r=>r.fulfill({json:town}));
  if(townBus)await page.route("**/vendor/supabase-client.js",r=>r.fulfill({contentType:"text/javascript",body:townBus.vendorSource}));

  if(townBus)await page.route(url,async route=>{const response=await route.fetch();const headers={...response.headers()};headers['content-security-policy']=headers['content-security-policy'].replace("connect-src 'self'",`connect-src 'self' ${townBus.address}`);await route.fulfill({response,headers});});
  await page.goto(invitation??url,{waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>window.__partyTest&&!document.querySelector("#sp-play").disabled,null,{timeout:120000});
  await page.locator("#sp-play").click();await page.locator("#charselect:not(.hidden)").waitFor();
  await page.evaluate(({name,job})=>window.__partyTest.make(name,job),{name,job});if(invitation)assert.equal(await page.locator(".party-invite-hint").isVisible(),true);await page.locator("#btn-town").click();
  await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:20000});
  await page.locator("#loading").waitFor({state:"hidden",timeout:120000});await page.locator("#town-party").waitFor();
  const person={page,context,name,inBattle:false,receivedTownMotion:0};participants.push(person);
  personRef=person;
  console.log(`${name}: town ready`);return person;
}
async function openPartyUI(person){if(!await person.page.locator(".standalone-party").isVisible())await person.page.locator("#town-party").click();await person.page.locator(".standalone-party").waitFor();}
async function hostOf(people){for(const person of people)if(await person.page.evaluate(()=>window.__partyTest.world().coop.isHost))return person;throw Error("No active host");}
try{
  const chrome=process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:["--enable-unsafe-swiftshader",...(townBus?["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets"]:[]),"--disable-background-timer-throttling","--disable-renderer-backgrounding","--disable-backgrounding-occluded-windows"]});
  // Two players take the Snow Festival together through the leader's stage picker.
  const a=await person("雪夜祭甲","swordsman");
  await openPartyUI(a);await a.page.locator('[data-party-action="create"]').click();await a.page.locator(".party-members").waitFor();
  const code=await a.page.locator("#party-current-code").inputValue();
  await a.page.locator('[data-party-action="share"]').click();
  const invitation=await a.page.evaluate(()=>window.__copiedPartyInvite);
  const b=await person("雪夜祭乙","mage",false,invitation),people=[a,b];
  await openPartyUI(b);
  if(await b.page.locator('.party-more').count()&&!await b.page.locator('.party-more').evaluate(node=>node.open))await b.page.locator('.party-more summary').click();
  await b.page.locator("#party-room-code").fill(code);await b.page.locator('[data-party-action="join"]').click();await b.page.locator(".party-members").waitFor();
  const xmasIndex=await a.page.evaluate(()=>window.__partyTest.stages().findIndex(stage=>stage.id==="xmas"));
  assert.ok(xmasIndex>0);
  await a.page.locator('[data-party-action="trip"]').click();await a.page.locator('#stages:not(.hidden)').waitFor();
  // The picker is paged by chapter: open the Snow Festival's page first.
  const card=a.page.locator(`#stg-list .stg-card[data-i="${xmasIndex}"]`);
  await a.page.locator(`#stg-pages button:nth-child(${Number(await card.getAttribute("data-page"))+1})`).click();
  await card.click();await a.page.locator('#stg-go').click();
  await a.page.locator('#npc-dialog .diff').waitFor();
  await a.page.locator('#npc-options button.primary').click();await a.page.locator('.standalone-party .party-trip').waitFor();
  for(const person of people){
    if(!await person.page.locator('[data-party-action="ready"]').isVisible())await openPartyUI(person);
    await person.page.waitForFunction(()=>window.__partyTest.lobby().partyTrip?.()?.stage==="xmas"||/雪夜祭|Nieve|Snow/.test(document.querySelector('.standalone-party .party-trip-text')?.textContent??""),null,{timeout:15000});
    await person.page.locator('[data-party-action="ready"]').click();
  }
  await a.page.waitForFunction(()=>!document.querySelector('[data-party-action="start"]').disabled,null,{timeout:15000});
  report.tripAccepted=true;
  await a.page.evaluate(()=>window.__partyTest.giveGarm());
  await a.page.locator('[data-party-action="start"]').click();
  for(const person of people){await person.page.waitForFunction(()=>window.__partyTest.world()?.coop,null,{timeout:60000});await person.page.evaluate(()=>window.__partyTest.auto());}
  for(const person of people)await person.page.waitForFunction(()=>{const w=window.__partyTest.world();return w?.coop?.started&&w.coop.mates.size===1&&[...w.coop.mates.values()].every(m=>m.avatar.player);},null,{timeout:60000});
  report.bothInBattle=true;
  for(const person of people){
    const state=await person.page.evaluate(()=>{const w=window.__partyTest.world();return{map:w.map.name,stage:w.stageId,season:!!w.script.season,snow:!!w.atmosphere?.snow,ice:(w.xmasIce??[]).length};});
    assert.deepEqual({map:state.map,stage:state.stage,season:state.season,snow:state.snow},{map:"xmas_fild01",stage:"xmas",season:true,snow:true},person.name);
  }
  report.lutieFieldForBoth=true;
  for(const person of people)await person.page.evaluate(()=>{const w=window.__partyTest.world();w.god=true;w.spawn=()=>{};for(const weapon of w.weapons)weapon.timer=99999;});
  // Either client can finish loading first. Make the pet owner the battle host.
  if(await hostOf(people)===b){
    await b.page.evaluate(()=>window.__partyTestSocket.send(JSON.stringify({t:"away",away:true})));
    await a.page.waitForFunction(()=>window.__partyTest.world().coop.isHost);
    await b.page.evaluate(()=>window.__partyTestSocket.send(JSON.stringify({t:"away",away:false})));
  }
  // The host's Ice Titan casts Frozen Stomp: the replicated cast leaves the same ice for everyone.
  const host=await hostOf(people);
  const titan=await host.page.evaluate(()=>{const w=window.__partyTest.world(),e=w.spawnBoss("ice_titan",w.player.x+260,w.player.y);return{nid:null,ok:!!e};});
  assert.ok(titan.ok);
  await host.page.waitForFunction(()=>window.__partyTest.world().enemies.some(e=>e.def.id==="ice_titan"&&e.nid));
  const nid=await host.page.evaluate(()=>window.__partyTest.world().enemies.find(e=>e.def.id==="ice_titan"&&!e.dead).nid);
  for(const person of people)await person.page.waitForFunction(nid=>window.__partyTest.world().enemies.some(e=>e.nid===nid),nid);
  await host.page.evaluate(()=>{const w=window.__partyTest.world(),boss=w.enemies.find(e=>e.def.id==="ice_titan"&&!e.dead),brain=w.bossBrains.get(boss);brain.gcd=99;brain.cast(w,brain.skills.findIndex(skill=>skill.name==="Pisotón helado"),w.bossTarget(boss));});
  const ice=[];
  for(const person of people){
    await person.page.waitForFunction(()=>(window.__partyTest.world().xmasIceTemp??[]).length>0,null,{timeout:15000});
    ice.push(await person.page.evaluate(()=>window.__partyTest.world().xmasIceTemp.map(p=>[Math.round(p.x),Math.round(p.y),p.r])));
  }
  assert.deepEqual(ice[0],ice[1],"both players get the same ice patch");
  report.sharedIce=ice[0];
  // Each player gets their own Christmas Gift, also when another player lands the killing blow.
  await host.page.evaluate(()=>{const w=window.__partyTest.world(),boss=w.enemies.find(e=>e.def.id==="ice_titan"&&!e.dead);boss.x=w.player.x+900;boss.hp=0;w.killEnemy(boss);});
  for(const person of people)await person.page.waitForFunction(()=>window.__partyTest.world().runBalls.includes(3),null,{timeout:15000});
  report.giftEach=true;
  // Let the teammate pick theirs up first. Both clients must be able to identify
  // the same drop and picking it up must only credit each player once.
  const ordered=[people.find(person=>person!==host),host];
  report.jewels=[];
  for(const person of ordered){
    const key=await person.page.evaluate(()=>{
      const w=window.__partyTest.world(),drop=w.pickups.find(p=>p.kind==="drop"&&p.value===2);
      if(!drop)throw Error("Missing Ice Titan jewel");
      drop.vacuum=drop.magnet=true;
      return drop.jewel??null;
    });
    await person.page.waitForFunction(()=>!window.__partyTest.world().pickups.some(p=>p.kind==="drop"&&p.value===2),null,{timeout:10000});
    report.jewels.push({key,earned:await person.page.evaluate(()=>window.__partyTest.world().runJewels)});
  }
  const jewel=report.jewels[1].key;
  assert.match(jewel,/^g\.(str|agi|vit|int|dex|luk)\.[0-4]$/);
  assert.deepEqual(report.jewels,[{key:jewel,earned:[jewel]},{key:jewel,earned:[jewel]}]);
  // Place a Christmas Cookie's gear and card beside the real Garm egg.
  // Only the non-host walks up to collect the drops.
  report.ground=await a.page.evaluate(()=>{
    const w=window.__partyTest.world(),x=w.player.x+600,y=w.player.y;
    w.dropPickup("loot",x,y,0,2507,3,"cookie_xmas");
    w.dropPickup("card",x,y,0,4235,3);
    const boss=w.spawnBoss("garm",x,y);
    boss.x=x;boss.y=y;boss.hp=0;w.killEnemy(boss);
    return w.pickups.filter(p=>["loot","card","egg"].includes(p.kind)).map(p=>p.ref);
  });
  assert.deepEqual(report.ground,[2507,4235,9150]);
  await b.page.waitForFunction(()=>window.__partyTest.world().pickups.some(p=>p.kind==="egg"&&p.ref===9150));
  await b.page.evaluate(()=>{
    const w=window.__partyTest.world(),egg=w.pickups.find(p=>p.ref===9150);
    w.player.x=egg.x;w.player.y=egg.y+20;
  });
  for(const person of people)await person.page.waitForFunction(()=>{
    const w=window.__partyTest.world();
    return w.runCards.includes(4235)&&w.runLoot.some(item=>item.id===2507);
  });
  await b.page.waitForFunction(()=>window.__partyTest.world().runEggs.includes(9150));
  report.eggs=await Promise.all(people.map(p=>p.page.evaluate(()=>window.__partyTest.world().runEggs)));
  assert.deepEqual(report.eggs,[[],[9150]]);
  await a.page.evaluate(()=>window.__partyTest.end(true));
  for(const person of people)await person.page.locator("#gameover:not(.hidden)").waitFor();
  report.saved=await Promise.all(people.map(p=>p.page.evaluate(()=>window.__partyTest.savedDrops())));
  assert.deepEqual(report.saved,[{gear:1,card:1,garm:910},{gear:1,card:1,garm:250}]);
  assert.deepEqual(report.errors,[]);report.ok=true;
}catch(error){
  report.ok=false;report.error=error.stack;console.error(error);
  report.debug=[];
  for(const [index,context]of (browser?.contexts()??[]).entries())for(const page of context.pages()){
    report.debug.push(await page.evaluate(()=>{const t=window.__partyTest,w=t?.world();return{partyErrors:window.__partyErrors,text:document.body.innerText.slice(-1800),world:w?{state:w.state,me:w.coop?.me,host:w.coop?.host,started:w.coop?.started,mates:w.coop?.mates.size}:null};}).catch(()=>null));
    await page.screenshot({path:fileURLToPath(new URL(`failure-${index}.png`,results))}).catch(()=>{});
  }
  process.exitCode=1;
}finally{
  let timer;await Promise.race([browser?.close(),new Promise(resolve=>{timer=setTimeout(resolve,10000);})]);clearTimeout(timer);server.kill("SIGKILL");await battle.close();await legacyProbe?.close();await chatRelay.close();await townBus?.close();
  await writeFile(new URL("report.json",results),JSON.stringify(report,null,2));
}
console.log(JSON.stringify(report,null,2));process.exit(process.exitCode??0);
