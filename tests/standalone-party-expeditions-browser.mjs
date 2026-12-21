// Two real players pick and clear Glast Heim, then use their Dark Lord credit
// to enter Geffen Dungeon. Inject fixture progress, combat timing and one last-tick card pickup.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";
import {createPartyServer} from "../server/party-server.mjs";
import {townRealtimeFixture} from "./fixtures/town-realtime.mjs";

const root=new URL("../",import.meta.url), game=new URL("ro-survivors-frontend-2026-12-02/",root);
const main=await readFile(new URL("build/main-B5fPZH1M.js",game),"utf8");
const town=JSON.parse(await readFile(new URL("standalone-town-config.json",game),"utf8"));
town.chatRelay={enabled:false};
const bus=await townRealtimeFixture(), battle=createPartyServer();
const server=spawn("python3",["serve_local.py","--no-browser","--port","0","--party-server",await battle.listen()],{cwd:fileURLToPath(root)});
const url=await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error("Game did not start")),10000);
  server.stdout.on("data",data=>{
    const match=String(data).match(/http:\/\/127\.0\.0\.1:\d+\//);
    if(match){clearTimeout(timer);resolve(match[0]);}
  });
  server.once("error",reject);
});
const hook=`
Be.fpsCap=true;Be.fpsLimit=20;
const score=hl;
hl=c=>c.id===window.fixtureId?window.fixtureGS:score(c);
window.expedition={
  // Run one long frame after the party countdown, including the real tick budget.
  slowFrame(){
    const ticker=Es.ticker, before=W.time, limit=ticker.maxFPS;
    try {
      ticker.maxFPS=0;
      ticker.update(ticker.lastTime+1000/12);
      return W.time-before;
    } finally { ticker.maxFPS=limit; }
  },
  world:()=>W, rate:bossAttackRate, index:id=>We.findIndex(s=>s.id===id),
  saved:()=>st(window.fixtureId),
  allowed:stage=>!canStartStandaloneParty(window.fixtureId,{stage,diff:{...An}}),
  make(name){
    window.fixtureId=crypto.randomUUID();
    window.fixtureGS=999;
    io({...OI("knight"),id:window.fixtureId,name,slot:0,job:"knight",promotion:"knight",
      look:{gender:"m",hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),
      level:56,jobLevel:50,mvpsDefeated:["baphomet"]});
    window.dispatchEvent(new Event("ro-local-save-imported"));
  },
  rescue(){io({...this.saved(),glastRescued:true,advancedJob:"lord_knight"});},
  quick(){chooseStandaloneQuickTrip(window.fixtureId,()=>{},()=>{});},
  boss:()=>W.bosses.find(e=>e.def.boss==="mvp"&&!e.dead),
  cast(name){
    const mid=[...W.coop.mates.keys()][0], i=this.brain.skills.findIndex(s=>s.name===name);
    if(i<0)throw Error("Missing skill "+name);
    this.brain.cast(W,i,{mid,pos:W.coop.posOf(mid)});
  },
  strike(){W.damageEnemy(this.boss(),1e9,{final:true,part:"party test",bossTaken:true});}
};`;
const errors=[];
let browser;
async function player(name) {
  const page=await browser.newPage({locale:"zh-TW",viewport:{width:1280,height:900},serviceWorkers:"block"});
  await page.context().grantPermissions(["local-network-access"]);
  page.on("pageerror",error=>{errors.push(error.message);console.error(name,error);});
  await page.route("**/build/main-B5fPZH1M.js",r=>r.fulfill({contentType:"text/javascript",body:main+hook}));
  await page.route("**/standalone-town-config.json",r=>r.fulfill({json:town}));
  await page.route("**/vendor/supabase-client.js",r=>r.fulfill({contentType:"text/javascript",body:bus.vendorSource}));
  await page.route(url,async route=>{
    const response=await route.fetch(), headers={...response.headers()};
    headers["content-security-policy"]=headers["content-security-policy"].replace("connect-src 'self'",`connect-src 'self' ${bus.address}`);
    await route.fulfill({response,headers});
  });
  await page.goto(url,{waitUntil:"domcontentloaded"});
  await page.locator("#sp-play").click({timeout:120000});
  await page.locator("#charselect:not(.hidden)").waitFor();
  await page.evaluate(name=>window.expedition.make(name),name);
  const gates=await page.evaluate(()=>{
    const t=window.expedition, allowed=()=>t.allowed("glast_heim");
    const before=allowed();
    t.rescue();
    window.fixtureGS=459;const low=allowed();
    window.fixtureGS=460;const at=allowed();
    window.fixtureGS=999;
    t.quick();
    return [before,low,at,t.allowed("geffen_dungeon")];
  });
  assert.deepEqual(gates,[false,false,true,false]);
  for(const [id,locked] of [["glast_heim",false],["geffen_dungeon",true]]){
    await (await card(page,id)).click();
    assert.equal(await page.locator("#stg-go").isDisabled(),locked,id);
    assert.equal(await page.locator("#stg-story").isVisible(),false);
  }
  await page.locator("#stg-close").click();
  await page.locator("#btn-town").click();
  await townReady(page);
  return page;
}
async function card(page,id){
  const index=await page.evaluate(id=>window.expedition.index(id),id);
  await page.locator("#stg-pages button").nth(1).click();
  return page.locator(`#stg-list .stg-card[data-i="${index}"]`);
}
async function townReady(page){
  await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:60000});
  await page.locator("#loading").waitFor({state:"hidden",timeout:90000});
  await page.locator("#town-party").waitFor();
}
const action=(page,id)=>page.locator(`[data-party-action="${id}"]`);
async function open(page){
  if(!await page.locator(".standalone-party").isVisible())await page.locator("#town-party").click();
  await page.locator(".standalone-party").waitFor();
}
async function expedition(players,stage,map,mvp){
  const [leader]=players;
  await open(leader);
  await action(leader,"trip").click();
  await (await card(leader,stage)).click();
  assert.equal(await leader.locator("#stg-story").isVisible(),false);
  await leader.locator("#stg-go").click();
  await leader.locator('#npc-dialog [data-t3="bossUp"]').check();
  const pace=stage==="glast_heim"?2:3;
  await leader.locator(`#npc-dialog [data-speed="${pace}"]`).click();
  // Inspect the same task as the click, before the socket can confirm the new trip.
  const pending=await leader.locator("#npc-options button.primary").evaluate(button=>{
    button.click();
    return {
      summary:document.querySelector(".party-trip-text").textContent,
      footer:document.querySelector(".pw-trip").textContent,
      blocked:["ready","trip","start"].every(key=>document.querySelector(`[data-party-action="${key}"]`).disabled),
    };
  });
  assert.ok(pending.summary.includes("x"+pace),pending.summary);
  assert.ok(pending.footer.includes("確認中")&&pending.footer.includes(pace+"×"),pending.footer);
  assert.equal(pending.blocked,true);
  for(const p of players){
    await open(p);
    await p.locator(".party-trip-text").filter({hasText:stage==="glast_heim"?"古城":"吉芬地下密穴"}).waitFor();
    await p.locator(".pw-trip").filter({hasText:`目的地：${pace}×`}).waitFor();
    assert.ok((await p.locator(".party-trip-text").textContent()).includes("x"+pace));
    await action(p,"ready").click();
  }
  await action(leader,"start").click();
  for(const p of players){
    await p.waitForFunction(id=>{const w=window.expedition.world();return w?.coop?.started&&w.stageId===id;},stage,{timeout:90000});
    const result=await p.evaluate(async()=>{
      const t=window.expedition,w=t.world();
      await w.world3d.whenReady();
      w.autoPick=w.autoChest=true;
      w.spawn=()=>{};
      for(const weapon of w.weapons)weapon.timer=99999;
      t.hits=[];
      w.hurtPlayer=(amount,enemy,share)=>{if(enemy?.def.boss)t.hits.push({amount,share});};
      return [w.map.name,!!w.glastStory,!!w.isStory,w.charExp.jobCap,w.t3Boss,w.difficulty.pace];
    });
    assert.deepEqual(result,[map,false,false,100,true,pace]);
    assert.equal(await p.locator("#speed-btn").isVisible(),true);
    assert.equal(await p.locator("#speed-label").textContent(),"x"+pace);
    assert.equal(await p.locator('[data-battle-control="speed"]').count(),0);
    const elapsed=await p.evaluate(()=>window.expedition.slowFrame());
    assert.ok(Math.abs(elapsed-pace/12)<1e-6,JSON.stringify({stage,pace,elapsed}));
  }
  const [host,mate]=await leader.evaluate(()=>window.expedition.world().coop.isHost)?players:[...players].reverse();
  console.log(stage,"both clients entered",map);
  const stats=await host.evaluate(id=>{
    const t=window.expedition,w=t.world(),boss=w.spawnBoss(id,w.player.x,w.player.y);
    t.brain=w.bossBrains.get(boss);w.bossBrains.delete(boss);
    boss.speedMult=0;
    w.nextBoss=w.script.bosses.length;
    return [boss.maxHp,boss.damage];
  },mvp);
  await mate.waitForFunction(id=>window.expedition.boss()?.def.id===id,mvp);
  assert.deepEqual(await mate.evaluate(()=>{const b=window.expedition.boss();return [b.maxHp,b.damage];}),stats);
  if(stage==="glast_heim"){
    await host.evaluate(()=>window.expedition.cast("Silencio de área"));
    await mate.waitForFunction(()=>window.expedition.world().buffValue("silence")>0);
    await host.evaluate(()=>window.expedition.cast("Juicio oscuro"));
  }else{
    await host.evaluate(()=>window.expedition.cast("Furia"));
    await mate.waitForFunction(()=>window.expedition.boss().frenzyUntil>0);
    await mate.evaluate(()=>window.expedition.strike());
    for(const p of players){
      await p.waitForFunction(()=>window.expedition.boss()?.tierFury);
      const phase=await p.evaluate(()=>{const t=window.expedition,b=t.boss();return [b.hp,b.damage,t.rate(b)];});
      assert.deepEqual(phase,[Math.floor(stats[0]/2),stats[1]*2,4]);
    }
    await host.waitForFunction(()=>window.expedition.boss().furyUntil<=window.expedition.world().time);
    await host.evaluate(()=>window.expedition.cast("Cruz espectral"));
  }
  await mate.waitForFunction(()=>window.expedition.hits.some(hit=>hit.share));
  if(stage==="geffen_dungeon")await host.evaluate(()=>{
    // The last pickup travels over the real room socket before the host sends
    // "over". Its echo cannot arrive until after this simulation tick returns.
    const w=window.expedition.world(),update=w.updatePickups;
    w.updatePickups=function(dt){
      if(this.closeAt>=0&&this.time>=this.closeAt){
        this.updatePickups=update;
        this.dropPickup("card",this.player.x,this.player.y-20,0,4204,4);
      }
      return update.call(this,dt);
    };
  });
  await host.evaluate(()=>window.expedition.strike());
  for(const p of players)await p.waitForFunction(id=>window.expedition.world().mvpsKilled.includes(id),mvp);
  for(const p of players)await p.waitForFunction(()=>window.expedition.world().lootUntil>=0);
  // Both of these MVPs roll two jewels, even when the host is standing on the drop.
  const jewels=await host.evaluate(()=>window.expedition.world().runJewels);
  assert.equal(jewels.length,2);
  assert.deepEqual(await mate.evaluate(()=>window.expedition.world().runJewels),jewels);
  for(const p of players){
    await p.locator("#gameover:not(.hidden)").waitFor();
    assert.equal(await p.locator("#picker").isVisible(),false,"a pending choice cannot cover the results");
    assert.ok(await p.evaluate(id=>window.expedition.saved().mvpsDefeated.includes(id),mvp));
    if(stage==="geffen_dungeon"){
      const role=p===host?"host":"mate";
      assert.equal(await p.locator('#go-stats [data-go-card][alt="狂暴小惡魔卡片"]').count(),1,role+" summary");
      assert.equal(await p.evaluate(()=>window.expedition.saved().cards[4204]),1,role+" inventory");
    }
    // Clock Tower and Biolab follow Geffen. Neither tested stage ends the adventure.
    assert.equal(await p.locator("#npc-dialog").isVisible(),false,"results are ready to dismiss");
    await p.locator("#btn-restart").click();
    await townReady(p);
  }
  console.log(stage,"shared boss, challenge skill and saved MVP credit passed");
}

try{
  const chrome=process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),args:["--enable-unsafe-swiftshader","--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets","--disable-background-timer-throttling","--disable-renderer-backgrounding","--disable-backgrounding-occluded-windows"]});
  const leader=await player("遠征隊長"),mate=await player("遠征隊員");
  await open(leader);await action(leader,"create").click();
  const code=await leader.locator("#party-current-code").inputValue();
  await open(mate);await mate.locator(".party-more summary").click();
  await mate.locator("#party-room-code").fill(code);await action(mate,"join").click();
  await mate.locator(".party-members").waitFor();
  await expedition([leader,mate],"glast_heim","gl_chyard","dark_lord");
  await expedition([leader,mate],"geffen_dungeon","gef_dun01","doppelganger");
  assert.deepEqual(errors,[]);
}finally{
  server.kill();
  await Promise.allSettled([browser?.close(),battle.close(),bus.close()]);
}
