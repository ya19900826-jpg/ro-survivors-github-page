// Two real players pick and clear Glast Heim, then use their Dark Lord credit
// to enter Geffen Dungeon. Give both characters Biolab credit to test Chivalry,
// whose MVP credit opens the Underprison.
// Control progress, combat timing and loot rolls in the isolated test pages.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";
import {createPartyServer} from "../server/party-server.mjs";
import {townRealtimeFixture} from "./fixtures/town-realtime.mjs";

const root=new URL("../",import.meta.url), game=new URL("ro-survivors-frontend-2026-12-02/",root);
const main=(await readFile(new URL("build/main-B5fPZH1M.js",game),"utf8"))
  .replace("ge() < h.fixedEggChance","(window.eggRoll??ge()) < h.fixedEggChance")
  .replace("o&&ge()<u&&","o&&(window.cardRoll??ge())<u&&")
  .replace("ge() < ry(id, rate, false)","(window.gearRoll??ge()) < ry(id, rate, false)")
  .replace("ge() < bossChance","(window.gearRoll??ge()) < bossChance");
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
  hallGates(){
    const allowed=()=>this.allowed("gl_knt01"),c=this.saved(),before=allowed();
    io({...c,level:68,jobLevel:68,mvpsDefeated:[...c.mvpsDefeated,"lab_hunter"]});
    window.fixtureGS=579;const low=allowed();
    window.fixtureGS=580;const at=allowed();
    window.fixtureGS=999;
    return [before,low,at];
  },
  pets:()=>Ln().pets,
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
  for(const [id,locked] of [["glast_heim",false],["geffen_dungeon",true],["gl_knt01",true],["gl_prison1",true]]){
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
async function checkHallWaves(host,mate){
  for(const p of [host,mate]){
    await p.evaluate(()=>{
      const t=window.expedition,w=t.world(),kill=w.charExp.kill.bind(w.charExp);
      t.expLevels=[];
      w.charExp.kill=(level,...rest)=>{t.expLevels.push(level);return kill(level,...rest);};
      t.enemyStats=mob=>[mob.def.id,mob.def.level,mob.maxHp,mob.damage,mob.gemMult];
    });
  }
  await host.waitForFunction(()=>[...window.expedition.world().coop.mates.values()].some(m=>m.needEggs?.includes(9027)));
  const expected=await host.evaluate(()=>{
    const t=window.expedition,w=t.world();
    w.time=270;
    w.nextBoss=1;
    w.nextHordeAt=w.lullUntil=9999;
    w.script={...w.script,rareMob:{...w.script.rareMob,chance:1}};
    t.spawn(0);
    t.spawn(0);
    const rare=w.enemies.filter(e=>e.def.id==="alice");
    if(rare.length!==1)throw Error("Expected one Alice for the party");
    const position={x:w.player.x+80,y:w.player.y};
    const mobs=[...new Set(w.script.waves.flatMap(wave=>wave.pool))].map(id=>w.spawnEnemy(id,1,false,position));
    const minis=w.script.bosses.slice(0,2).map(({id})=>w.spawnBoss(id,position.x,position.y));
    w.nextBoss=2;
    t.encounters=[...mobs,...rare,...minis];
    for(const mob of t.encounters){w.bossBrains.delete(mob);mob.speedMult=0;}
    return t.encounters.map(t.enemyStats);
  });
  assert.deepEqual(Object.fromEntries(expected.map(([id,level])=>[id,level])),{
    hall_rideword:68,raydric:69,raydric_archer:69,alice:70,hall_khalitzburg:71,whisper_boss:70,mighty_raydric:71,
  });
  await host.waitForFunction(()=>window.expedition.encounters.every(m=>m.nid));
  const ids=await host.evaluate(()=>window.expedition.encounters.map(m=>m.nid));
  await mate.waitForFunction(ids=>{
    const w=window.expedition.world();
    return w.rareMobRolled&&ids.every(id=>w.enemies.some(m=>m.nid===id));
  },ids);
  assert.deepEqual(await mate.evaluate(ids=>{
    const t=window.expedition,w=t.world();
    return ids.map(id=>t.enemyStats(w.enemies.find(m=>m.nid===id)));
  },ids),expected);
  await host.evaluate(()=>{
    const t=window.expedition,w=t.world();
    window.eggRoll=.00999;
    for(const mob of t.encounters){
      window.gearRoll=window.cardRoll=mob.def.id==="raydric_archer"?0:1;
      w.forceKill(mob);
    }
    window.gearRoll=0; // Win both MVP equipment rolls.
    w.vacuum();
  });
  for(const p of [host,mate]){
    await p.waitForFunction(()=>{
      const w=window.expedition.world();
      return w.runEggs.includes(9027)&&w.runCards.includes(4187)&&w.runLoot.length>=2;
    });
    assert.deepEqual(await p.evaluate(()=>window.expedition.expLevels.slice().sort()),[68,69,69,70,70,71,71]);
  }
  console.log("Chivalry mob levels, scaled stats, kill EXP, shared loot and rare egg passed");
}
async function expedition(players,stage,map,mvp){
  const [leader]=players;
  const hall=stage==="gl_knt01",prison=stage==="gl_prison1";
  if(hall)for(const p of players)
    assert.deepEqual(await p.evaluate(()=>window.expedition.hallGates()),[false,false,true]);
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
    await p.locator(".party-trip-text").filter({hasText:prison?"古城監獄 2 樓":hall?"古城騎士團 1 樓":stage==="glast_heim"?"古城":"吉芬地下密穴"}).waitFor();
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
      t.spawn=w.spawn.bind(w);w.spawn=()=>{};
      for(const weapon of w.weapons)weapon.timer=99999;
      t.hits=[];
      w.hurtPlayer=(amount,enemy,share,magic)=>{if(enemy?.def.boss)t.hits.push({amount,share,magic});};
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
  if(hall)await checkHallWaves(host,mate);
  const stats=await host.evaluate(id=>{
    const t=window.expedition,w=t.world(),boss=w.spawnBoss(id,w.player.x,w.player.y);
    t.brain=w.bossBrains.get(boss);w.bossBrains.delete(boss);
    boss.speedMult=0;
    w.nextBoss=w.script.bosses.length;
    return [boss.maxHp,boss.damage,boss.def.level];
  },mvp);
  await mate.waitForFunction(id=>window.expedition.boss()?.def.id===id,mvp);
  assert.deepEqual(await mate.evaluate(()=>{const b=window.expedition.boss();return [b.maxHp,b.damage,b.def.level];}),stats);
  if(stage==="glast_heim"){
    await host.evaluate(()=>window.expedition.cast("Silencio de área"));
    await mate.waitForFunction(()=>window.expedition.world().buffValue("silence")>0);
    await host.evaluate(()=>window.expedition.cast("Juicio oscuro"));
  }else{
    if(hall||prison){
      assert.equal(stats[2],prison?76:72);
      await host.evaluate(name=>window.expedition.cast(name),prison?"Latigazo":"Meteoros oscuros");
      await mate.waitForFunction(magic=>window.expedition.hits.some(h=>!!h.magic===magic&&!h.share),hall);
    }else{
      await host.evaluate(()=>window.expedition.cast("Furia"));
      await mate.waitForFunction(()=>window.expedition.boss().frenzyUntil>0);
    }
    await mate.evaluate(()=>window.expedition.strike());
    for(const p of players){
      await p.waitForFunction(()=>window.expedition.boss()?.tierFury);
      const phase=await p.evaluate(()=>{const t=window.expedition,b=t.boss();return [b.hp,b.damage,t.rate(b)];});
      assert.deepEqual(phase,[Math.floor(stats[0]/2),stats[1]*2,hall||prison?2:4]);
    }
    await host.waitForFunction(()=>window.expedition.boss().furyUntil<=window.expedition.world().time);
    if(prison){
      // The boss blinks away and both clients agree on where it reappears.
      const place=p=>p.evaluate(()=>{const b=window.expedition.boss();return [b.x,b.y];});
      const before=await place(host);
      await host.evaluate(()=>window.expedition.cast("Salto instantáneo"));
      await host.waitForFunction(([x,y])=>{const b=window.expedition.boss();return Math.hypot(b.x-x,b.y-y)>40;},before);
      const after=await place(host);
      await mate.waitForFunction(([x,y])=>{const b=window.expedition.boss();return Math.hypot(b.x-x,b.y-y)<12&&b.sprite.alpha===1;},after);
      // Chains meet at the boss, so standing on it is always a hit.
      const spot=await mate.evaluate(()=>{window.expedition.hits=[];const {x,y}=window.expedition.world().player;return [x,y];});
      await host.evaluate(([x,y])=>Object.assign(window.expedition.boss(),{x,y}),spot);
      await mate.waitForFunction(([x,y])=>{const b=window.expedition.boss();return Math.hypot(b.x-x,b.y-y)<12;},spot);
    }
    await host.evaluate(name=>window.expedition.cast(name),prison?"Danza de cadenas":hall?"Lanzas cruzadas":"Cruz espectral");
  }
  // Zealotus's chains deal ordinary physical damage; the other challenge skills take a share of max HP.
  await mate.waitForFunction(prison=>window.expedition.hits.some(hit=>prison?!hit.magic&&!hit.share:hit.share),prison);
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
  // These MVPs roll two jewels. Chivalry also defeated two minibosses.
  const jewels=await host.evaluate(()=>window.expedition.world().runJewels);
  assert.equal(jewels.length,hall?4:2);
  assert.deepEqual(await mate.evaluate(()=>window.expedition.world().runJewels),jewels);
  let sharedGear;
  for(const p of players){
    await p.locator("#gameover:not(.hidden)").waitFor();
    assert.equal(await p.locator("#picker").isVisible(),false,"a pending choice cannot cover the results");
    assert.ok(await p.evaluate(id=>window.expedition.saved().mvpsDefeated.includes(id),mvp));
    if(stage==="geffen_dungeon"){
      const role=p===host?"host":"mate";
      assert.equal(await p.locator('#go-stats [data-go-card][alt="狂暴小惡魔卡片"]').count(),1,role+" summary");
      assert.equal(await p.evaluate(()=>window.expedition.saved().cards[4204]),1,role+" inventory");
    }
    if(hall){
      const rewards=await p.evaluate(()=>{
        const t=window.expedition,c=t.saved();
        const items=c.inventory.filter(i=>["raydric_archer","dark_illusion"].includes(i.src));
        return {clear:c.stagesCleared.includes("gl_knt01"),alice:!!t.pets().alice,
          card:c.cards[4187],gear:items.map(i=>[i.src,i.itemId,i.tier,i.ilvl,i.quality])};
      });
      assert.ok(rewards.clear&&rewards.alice);
      assert.equal(rewards.card,1);
      assert.deepEqual(rewards.gear.filter(i=>i[0]==="raydric_archer").map(i=>i[1]).sort(),[2515,2678]);
      const bossLoot=rewards.gear.filter(i=>i[0]==="dark_illusion");
      assert.equal(bossLoot.length,2);
      assert.ok(bossLoot.every(i=>[1477,1189,2114,2615].includes(i[1])));
      assert.ok(rewards.gear.every(i=>i[2]===4&&i[3]===72));
      if(sharedGear)assert.deepEqual(rewards.gear,sharedGear,"both inventories receive the same equipment rolls");
      sharedGear=rewards.gear;
    }
    if(prison){
      assert.ok(await p.evaluate(()=>window.expedition.saved().stagesCleared.includes("gl_prison1")));
      // Clearing the last expedition shows the "to be continued" notice.
      await p.locator("#npc-dialog").filter({hasText:"待續"}).waitFor();
      await p.locator("#npc-options button").first().click();
    }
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
  await expedition([leader,mate],"gl_knt01","gl_knt01","dark_illusion");
  await expedition([leader,mate],"gl_prison1","gl_prison1","zealotus");
  assert.deepEqual(errors,[]);
}finally{
  server.kill();
  await Promise.allSettled([browser?.close(),battle.close(),bus.close()]);
}
