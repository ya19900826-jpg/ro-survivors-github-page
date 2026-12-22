// The world boss as a party of two at the south gate, against a local battle
// service whose world boss is always open. The leader sets the hunt as the party's
// trip at the Special Dungeon (a member cannot); both start mid-map with Maya at
// entry at the fixed standard difficulty and 2x speed. Each player scores only the damage they
// dealt, under their own player id; the host decides her burrows (the party
// shares the bonus) and the end of the run, and both get their own result.
//
//   node tests/world-boss-party-browser.mjs
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile,mkdir} from "node:fs/promises";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";
import {createPartyServer} from "../server/party-server.mjs";
import {createWorldBoss} from "../server/world-boss.mjs";
import {createTownChatRelay} from "../server/town-chat-relay.mjs";
import {createChatIdentity} from "../ro-survivors-frontend-2026-12-02/standalone-town-chat-protocol.js";
import {townRealtimeFixture} from "./fixtures/town-realtime.mjs";

const root=new URL("../",import.meta.url),results=new URL("../test-results/world-boss-party/",import.meta.url);
await mkdir(results,{recursive:true});
// 12,000 points: seven outside players take it into phase two while the party waits.
const start=Date.now();
let shift=0;
const contributions=[];
const boss=createWorldBoss({times:"always",minutes:60,firstPool:12000,random:()=>.05,
  log(line){if(line.startsWith('{"type":"world_boss_contribution"'))contributions.push(JSON.parse(line));},
  now:()=>Date.UTC(2026,11,11,4,5)+(Date.now()-start)+shift});
// Capture the actual batches: the second hunt can include additional damage
// before the forced last hit, and the two browsers do not tick in lockstep.
const samples=[], submit=boss.report;
boss.report=(request,at)=>{
  const reply=submit(request,at);
  if(request.points>0 && ["ok","capped"].includes(reply.reason))
    samples.push({name:request.name,points:request.points,damage:request.rawDamage});
  return reply;
};
const battle=createPartyServer({worldBoss:boss}),battleURL=await battle.listen();
const server=spawn("python3",["serve_local.py","--no-browser","--port","0","--party-server",battleURL+"/"],{cwd:fileURLToPath(root)});
const url=await new Promise((resolve,reject)=>{
  let output="";const timer=setTimeout(()=>reject(Error("Local game did not start")),10000);
  server.stdout.on("data",data=>{output+=data;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});server.once("error",reject);
});
const main=await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js",import.meta.url),"utf8");
const town=JSON.parse(await readFile(new URL("../ro-survivors-frontend-2026-12-02/standalone-town-config.json",import.meta.url),"utf8"));town.room+="-world-boss-test-"+crypto.randomUUID().slice(0,8);
const townBus=await townRealtimeFixture();
const relayIdentity=await createChatIdentity();town.chatRelay={enabled:true,publicKey:relayIdentity.publicKey};
const chatRelay=await createTownChatRelay({config:town,identity:relayIdentity,heartbeatMs:100,clientFactory:townBus.clientFactory});
const hook=`
window.__wbParty={
 world:()=>W,run:()=>currentWorldBossRun(),speed:()=>qc,setSpeed:oW,
 ownMaya(){ww({pets:{maya:{intimacy:925,name:"小后"}}});},
 cards(){return Pt().cards[4146]??0;},
 rewards(){return {pet:Bc().pets.maya,gear:st(Ht.id).inventory.filter(item=>item.src==="maya")};},
 make(name,job){const c={...OI(job),id:crypto.randomUUID(),name,slot:0,job,look:{gender:'f',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:50,jobLevel:50};io(c);window.dispatchEvent(new Event('ro-local-save-imported'));return c.id;},
 talk(id){const npc=ce?.npcs?.find(n=>n.id===id);if(!npc)return false;npc.onTalk();return true;},
 // Fixture players take no hits, so nobody falls and ends the run early.
 guard(){W.autoPick=true;W.autoChest=true;W.hurtPlayer=()=>{};},
 maya:()=>W?.bosses?.find(b=>b.def.id==="maya"&&!b.removed)??null,
};`;
const report={errors:[]};let browser;
async function person(name){
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:"block"});
  await context.grantPermissions(["local-network-access"]);
  // These assertions check the Traditional Chinese announcements, independent of the browser locale.
  await context.addInitScript(() => localStorage.setItem("ro-survivors:settings", JSON.stringify({ lang: "zh-TW", muted: true })));
  const page=await context.newPage();
  page.on("pageerror",error=>{report.errors.push(error.message);console.error(name,error.stack);});
  await page.route("**/build/main-B5fPZH1M.js",r=>r.fulfill({contentType:"text/javascript",body:main+hook}));
  await page.route("**/standalone-town-config.json",r=>r.fulfill({json:town}));
  await page.route("**/vendor/supabase-client.js",r=>r.fulfill({contentType:"text/javascript",body:townBus.vendorSource}));
  await page.route(url,async route=>{const response=await route.fetch();const headers={...response.headers()};headers['content-security-policy']=headers['content-security-policy'].replace("connect-src 'self'",`connect-src 'self' ${townBus.address}`);await route.fulfill({response,headers});});
  await page.goto(url,{waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>window.__wbParty&&!document.querySelector("#sp-play").disabled,null,{timeout:120000});
  await page.locator("#sp-play").click();await page.locator("#charselect:not(.hidden)").waitFor();
  return {page,context,name};
}
async function enterTown(person){
  await person.page.evaluate(name=>window.__wbParty.make(name,"knight"),person.name);
  await person.page.locator("#btn-town").click();
  await person.page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:20000});
  await person.page.locator("#loading").waitFor({state:"hidden",timeout:120000});await person.page.locator("#town-party").waitFor();
}
async function openPartyUI(person){if(!await person.page.locator(".standalone-party").isVisible())await person.page.locator("#town-party").click();await person.page.locator(".standalone-party").waitFor();}
// Talks to the Special Dungeon NPC, picks Ant Hell and sets the target directly.
async function enterWorldBoss(person){
  await person.page.evaluate(()=>window.__wbParty.talk("event"));
  await person.page.locator('#sd-list .stg-card[data-stage="ant_nest"]').click();
  await person.page.locator("#sd-detail .wb-head").waitFor({timeout:15000});
  const note=await person.page.locator('#sd-detail [data-out="nest"]').textContent();
  assert.equal(await person.page.locator("[data-nest]").count(),0);
  assert.equal(await person.page.locator("#sd-go").textContent(),"設為隊伍目標");
  await person.page.locator("#sd-go").click();
  return note;
}
const run=(person,fn,arg)=>person.page.evaluate(fn,arg);
try{
  const chrome=process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:["--enable-unsafe-swiftshader","--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets","--disable-background-timer-throttling","--disable-renderer-backgrounding","--disable-backgrounding-occluded-windows"]});
  const leader=await person("蟻穴隊長"),member=await person("蟻穴隊員");
  for(const p of [leader,member])await enterTown(p);
  // The south gate subscribes to the world boss stream: the ticker shows the open
  // event, and a phase change by other players arrives as a chat line at once.
  for(const p of [leader,member])await p.page.locator("#town-wb-ticker:not([hidden])").filter({hasText:"副本王：蟻后出現中"}).waitFor({timeout:20000});
  report.ticker=await member.page.locator("#town-wb-ticker").textContent();
  for(let i=0;i<7;i++)boss.report({key:`anon:outside-${String(i).padStart(14,"0")}`,name:`外部${i}`,job:"wizard",run:`run-outside-${i}`,seq:1,points:1000});
  for(const p of [leader,member])await p.page.waitForFunction(()=>document.body.innerText.includes("全服蟻后進入產卵期"),null,{timeout:10000});
  await member.page.locator("#town-wb-ticker").filter({hasText:/ 6\d%/}).waitFor({timeout:12000});
  report.tickerAfter=await member.page.locator("#town-wb-ticker").textContent();
  await member.page.screenshot({path:fileURLToPath(new URL("south-gate-ticker.png",results))});
  await openPartyUI(leader);await leader.page.locator('[data-party-action="create"]').click();await leader.page.locator(".party-members").waitFor();
  const code=await leader.page.locator("#party-current-code").inputValue();
  await openPartyUI(member);
  if(!await member.page.locator('.party-more').evaluate(node=>node.open))await member.page.locator('.party-more summary').click();
  await member.page.locator("#party-room-code").fill(code);await member.page.locator('[data-party-action="join"]').click();await member.page.locator(".party-members").waitFor();
  await leader.page.waitForFunction(()=>document.querySelectorAll(".party-members li").length>=2,null,{timeout:15000});
  for(const p of [leader,member])await p.page.keyboard.press("Escape");

  // A member cannot set the trip; the leader's Enter makes the hunt the party's trip.
  await enterWorldBoss(member);
  await member.page.locator("#npc-text").filter({hasText:"由隊長"}).waitFor();
  report.memberSays=await member.page.locator("#npc-text").textContent();
  assert.match(report.memberSays,/由隊長在特殊副本設定副本王討伐/);
  await member.page.keyboard.press("Escape");
  if(await member.page.locator("#sd-close").isVisible())await member.page.locator("#sd-close").click();
  await member.page.locator("#special-dungeons").waitFor({state:"hidden"});
  report.leaderNote=await enterWorldBoss(leader);
  assert.match(report.leaderNote,/由隊長設定隊伍目標/);
  for(const p of [leader,member]){
    await p.page.waitForFunction(()=>document.querySelector('.standalone-party .party-trip-text')?.textContent.includes("副本王：蟻后"),null,{timeout:15000});
  }
  report.trip=await member.page.locator('.standalone-party .party-trip-text').textContent();
  assert.match(report.trip,/2 倍速.*一場 15 分鐘/);
  async function startHunt(){
    for(const p of [leader,member]){
      if(!await p.page.locator('[data-party-action="ready"]').isVisible())await openPartyUI(p);
      await p.page.locator('[data-party-action="ready"]').click();
    }
    try{await leader.page.waitForFunction(()=>!document.querySelector('[data-party-action="start"]')?.disabled,null,{timeout:15000});}
    catch(error){report.partyDebug=await Promise.all([leader,member].map(p=>p.page.evaluate(()=>({text:document.querySelector(".standalone-party")?.innerText,buttons:[...document.querySelectorAll("[data-party-action]")].map(b=>`${b.dataset.partyAction}:${b.disabled}`)}))));throw error;}
    await leader.page.locator('[data-party-action="start"]').click();
    for(const p of [leader,member]){
      await p.page.waitForFunction(()=>{const w=window.__wbParty.world();return w?.coop?.started&&w.stageId==="ant_nest";},null,{timeout:90000});
      await run(p,async()=>{const w=window.__wbParty.world();await w.world3d.whenReady();window.__wbParty.guard();});
    }
    const hostFirst=await run(leader,()=>window.__wbParty.world().coop.isHost);
    const [host,mate]=hostFirst?[leader,member]:[member,leader];
    report.layout=await Promise.all([host,mate].map(p=>run(p,()=>{const w=window.__wbParty.world(),o=w.difficulty;
      const initial=window.__wbParty.speed();
      window.__wbParty.setSpeed(1);
      const afterSlow=window.__wbParty.speed();
      window.__wbParty.setSpeed(3);
      return{world:o.world,start:w.script.start,bossAt:w.script.bosses[0].t,standard:[o.count,o.hp,o.damage,o.speed,o.events].every(v=>v===1),
        speeds:[initial,afterSlow,window.__wbParty.speed(),o.pace],speedButton:!!document.querySelector('[data-battle-control="speed"]')};})));
    for(const layout of report.layout)assert.deepEqual(layout,{world:1,start:[150,136],bossAt:0,standard:true,speeds:[2,2,2,2],speedButton:false},"world layout on both: "+JSON.stringify(report.layout));

    // No warm-up or test clock jump. Each replica receives the opening boss.
    for(const p of [host,mate])await p.page.waitForFunction(()=>!!window.__wbParty.maya()&&!!window.__wbParty.run()&&!!document.querySelector("#wb-hud"),null,{timeout:20000});
    return [host,mate];
  }
  const [host,mate]=await startHunt();
  for(const p of [host,mate]){
    const left=await run(p,()=>window.__wbParty.run().left());
    assert.ok(left>870&&left<=900,"Both players start with fifteen minutes after Maya arrives: "+left);
  }
  report.copies=await Promise.all([host,mate].map(p=>run(p,()=>{const m=window.__wbParty.maya();return{floor:m.hpFloor,scale:m.def.scale,maxHp:Math.round(m.maxHp)};})));
  for(const copy of report.copies)assert.equal(copy.floor,1,"every copy keeps her alive: "+JSON.stringify(report.copies));

  // Each player's own damage: the host takes 30% of her bar, the member 20%.
  await run(host,()=>{const m=window.__wbParty.maya();m.hp-=m.maxHp*.3;});
  await run(mate,()=>{const m=window.__wbParty.maya();m.hp-=m.maxHp*.2;});
  const name={[host.name]:"host",[mate.name]:"mate"};
  const points=()=>Object.fromEntries((boss.view().event.top??[]).map(row=>[name[row.name],row.points]));
  for(let i=0;i<80&&!(points().host>=290&&points().mate>=190);i++)await new Promise(r=>setTimeout(r,250));
  report.points=points();
  assert.ok(Math.abs(report.points.host-300)<=15&&Math.abs(report.points.mate-200)<=15,"each scores their own damage: "+JSON.stringify(report.points));

  // The host empties her bar: she burrows and comes back full on both copies, and
  // each of the two gets half of the burrow bonus.
  const before=await Promise.all([host,mate].map(p=>run(p,()=>window.__wbParty.run().earned)));
  // Emptying it is also the host's own damage: what was left of her bar.
  const rest=await run(host,()=>{const m=window.__wbParty.maya();return (m.hp-1)/m.maxHp*1000;});
  await run(host,()=>{const m=window.__wbParty.maya();m.hp=0;});
  await mate.page.waitForFunction(()=>{const m=window.__wbParty.maya();return m&&m.hp>m.maxHp*.9;},null,{timeout:15000});
  await new Promise(r=>setTimeout(r,500));
  const after=await Promise.all([host,mate].map(p=>run(p,()=>window.__wbParty.run().earned)));
  report.burrowBonus=[Math.round(after[0]-before[0]-rest),Math.round(after[1]-before[1])];
  assert.ok(report.burrowBonus.every(bonus=>Math.abs(bonus-100)<=5),"the party shares the burrow bonus: "+JSON.stringify({bonus:report.burrowBonus,rest}));
  for(let i=0;i<40&&!boss.view().event.feed.some(e=>e.type==="burrow");i++)await new Promise(r=>setTimeout(r,250));
  report.feed=boss.view().event.feed.map(e=>`${e.type}:${e.name??""}`);
  assert.ok(report.feed.includes(`burrow:${host.name}`),"the host's burrow reaches the feed: "+JSON.stringify(report.feed));

  // Fifteen minutes after she arrived the host makes her leave; both get their result.
  await run(host,()=>{const w=window.__wbParty.world(),r=window.__wbParty.run();w.time+=r.left()-.2;});
  for(const p of [host,mate])await p.page.waitForFunction(()=>window.__wbParty.world()?.state==="over"&&document.querySelector("#wb-result")?.textContent.includes("#"),null,{timeout:30000});
  report.results=await Promise.all([host,mate].map(p=>run(p,()=>({ended:window.__wbParty.run().ended,victory:document.body.innerText.includes("勝利！"),title:document.querySelector("#go-title").textContent,result:document.querySelector("#wb-result").textContent,hud:!!document.querySelector("#wb-hud")}))));
  for(const result of report.results){
    assert.equal(result.ended,"time");assert.equal(result.victory,false,"no victory loot countdown when she leaves");assert.equal(result.title,"討伐結束");assert.equal(result.hud,false);
    assert.match(result.result,/本場時間到/);assert.match(result.result,/#\d+ \/ 9/);
  }
  for(const p of [host,mate]){
    const first=samples.filter(row=>row.name===p.name);
    const damage=first.reduce((sum,row)=>sum+row.damage,0);
    const rawShare=damage/report.copies[0].maxHp;
    assert.ok(Math.abs(rawShare - (p === host ? .8 : .2)) < .02, "each client reports only their own HP damage");
    const points=first.reduce((sum,row)=>sum+row.points,0);
    assert.ok(Math.abs(points-rawShare*1000-100)<.01,"each member's half bonus adds points but no damage");
  }
  await mate.page.screenshot({path:fileURLToPath(new URL("member-result.png",results))});

  // A second hunt with mixed ownership. The same victory settles differently
  // for each player, regardless of which player hosts the fight.
  const previousGear = new Map();
  for(const p of [leader,member]){
    const prior=await run(p,()=>window.__wbParty.rewards());
    assert.equal(prior.pet,undefined);
    previousGear.set(p,new Set(prior.gear.map(item=>item.uid)));
    await p.page.locator("#btn-restart").click();
    await p.page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:60000});
    await p.page.locator("#loading").waitFor({state:"hidden",timeout:60000});
  }
  await run(leader,()=>window.__wbParty.ownMaya());
  const [finalHost,finalMate]=await startHunt();
  // Bind returning players before the next full reporting interval.
  for(const p of [leader,member])await run(p,()=>window.__wbParty.run().flush());
  shift+=2000;
  // The two hunters' totals across both runs now exceed each outside player's 600.
  for(const p of [leader,member])await run(p,async()=>{
    const r=window.__wbParty.run();r.add(600);await r.flush();
  });
  for(let i=0;i<25&&boss.view().event.left>100;i++)
    boss.report({key:`anon:finish-${String(i).padStart(16,"0")}`,name:"外部",job:"wizard",run:`run-finish-${i}`,seq:1,points:Math.min(1000,boss.view().event.left-100)});
  assert.equal(boss.view().event.left,100);
  shift+=2000;
  // Both see the victory. Only the winning member gets the card at settlement.
  // Leave the member's winning points unsent until the host reaches 15:00.
  await run(finalMate,async()=>{const r=window.__wbParty.run();await r.flush();r.add(500);});
  await run(finalHost,()=>{const w=window.__wbParty.world();w.time+=window.__wbParty.run().left();});
  const victory="全服已擊敗蟻后！ 最後一擊: "+finalMate.name+"，獲得[蟻后卡片]";
  for(const p of [leader,member]){
    await p.page.locator("#wb-hud .wb-feed").filter({hasText:victory}).waitFor({timeout:12000});
    assert.equal(await run(p,()=>window.__wbParty.cards()),0);
    await p.page.waitForFunction(()=>{
      const w=window.__wbParty.world();
      return w.lootUntil>=0&&window.__wbParty.run()?.ended==="defeated"&&w.wbSafe;
    },null,{timeout:10000});
  }
  for(const p of [leader,member]){
    assert.equal(boss.view().event.lastHit?.name,finalMate.name);
    const stats=contributions.filter(row=>row.name===p.name);
    assert.equal(stats.length,1,"one contribution summary across both runs");
    const submitted=samples.filter(row=>row.name===p.name);
    assert.equal(stats[0].reports,submitted.length);
    assert.equal(stats[0].rawPoints,submitted.reduce((sum,row)=>sum+row.points,0));
    assert.equal(stats[0].rawDamage,submitted.reduce((sum,row)=>sum+row.damage,0));
    await p.page.locator('#wb-result [data-reward="participation"]').waitFor({timeout:35000});
    assert.equal(await p.page.locator('#wb-result [data-reward="last-hit"]').count(),p===finalMate?1:0);
    const rank=boss.view().event.top.findIndex(row=>row.name===p.name)+1;
    assert.ok(rank===1||rank===2);
    const prize=await run(p,()=>window.__wbParty.run().rankReward);
    assert.equal(prize.rank,rank);
    assert.equal(prize.quality,5);
    assert.equal(await p.page.locator('#wb-result [data-reward="rank"] small').textContent(),"貢獻獎");
  }
  report.rewards=await Promise.all([leader,member].map(p=>run(p,()=>window.__wbParty.rewards())));
  for (const [i,p] of [leader,member].entries())
    report.rewards[i].gear=report.rewards[i].gear.filter(item=>!previousGear.get(p).has(item.uid));
  const [owner,first]=report.rewards;
  assert.deepEqual(owner.pet,{name:"小后",intimacy:925});
  assert.equal(owner.gear.length,2);
  assert.ok([2234,2235,2615].includes(owner.gear[0].itemId));
  assert.equal(owner.gear[0].tier,4);
  assert.equal(first.pet?.intimacy,250);
  assert.equal(first.gear.length,1);
  for(const [i,p] of [leader,member].entries()){
    const prize=await run(p,()=>window.__wbParty.run().rankReward);
    const saved=report.rewards[i].gear.at(-1);
    assert.deepEqual([saved.itemId,saved.quality,saved.tier,saved.ilvl],[prize.id,prize.quality,4,60]);
  }
  for(const p of [leader,member])assert.equal(await run(p,()=>window.__wbParty.cards()),p===finalMate?1:0);
  // A reconnect to the south gate must reconstruct the same notice from state.
  await member.page.locator("#btn-restart").click();
  await member.page.locator("#town-wb-ticker").filter({hasText:victory}).waitFor({timeout:30000});
  await member.page.setViewportSize({width:360,height:760});
  const ticker=member.page.locator("#town-wb-ticker");
  assert.ok((await ticker.textContent()).startsWith("副本王 · "+victory));
  assert.ok(await ticker.evaluate(n=>n.scrollWidth<=n.clientWidth && n.scrollHeight<=n.clientHeight));
  await ticker.screenshot({path:fileURLToPath(new URL("last-hit.png",results))});
  assert.deepEqual(report.errors,[]);report.ok=true;
  console.log(JSON.stringify(report,null,1));
  console.log("World boss party: OK");
}catch(error){
  console.error(JSON.stringify(report,null,1));
  throw error;
}finally{
  await browser?.close();server.kill();await battle.close();await chatRelay?.close?.();await townBus?.close?.();
}
