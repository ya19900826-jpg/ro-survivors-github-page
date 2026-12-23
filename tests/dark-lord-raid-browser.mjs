// Single-player and a full raid talking to a local battle service.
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
// The raid is hidden from players for now. These checks open it to keep it working.
const raid=(await readFile(new URL("standalone-dark-lord-raid.js",game),"utf8")).replace("RAID_OPEN = false","RAID_OPEN = true");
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
Be.fpsCap=true;Be.fpsLimit=24;
window.raidTest={
  world:()=>W,
  launch:()=>ce.npcs.find(n=>n.id==="event").onTalk(),
  save:()=>Ts(),
  seed:()=>kI(window.fixtureId,{v:1, stage:"glast_heim", time:78, level:7}),
  saved:()=>Ah(window.fixtureId),
  stored:()=>st(window.fixtureId),
  speed:()=>{oW(3);return qc;},
  make(name,job){
    window.fixtureId=crypto.randomUUID();
    io({...OI(job),id:window.fixtureId,name,slot:0,job,
      ...(["crusader","blacksmith","monk"].includes(job)?{promotion:job}:{}),
      look:{gender:"m",hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:56,jobLevel:50});
    window.dispatchEvent(new Event("ro-local-save-imported"));
  },
};`;
const errors=[];
const five=process.env.RAID_SIZE!=="3";
let browser;
async function player(name,job,phone) {
  const page=await browser.newPage({locale:"zh-TW",viewport:phone??{width:1280,height:900},
    ...(phone?{hasTouch:true,isMobile:true,screen:phone}:{}),serviceWorkers:"block"});
  await page.context().grantPermissions(["local-network-access"]);
  page.on("pageerror",error=>{errors.push(error.message);console.error(name,error);});
  await page.route("**/build/main-B5fPZH1M.js",r=>r.fulfill({contentType:"text/javascript",body:main+hook}));
  await page.route("**/standalone-dark-lord-raid.js",r=>r.fulfill({contentType:"text/javascript",body:raid}));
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
  await page.evaluate(args=>window.raidTest.make(...args),[name,job]);
  await page.locator("#btn-town").click();
  await townReady(page);
  return page;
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
async function dungeon(page, solo = false) {
  await page.evaluate(()=>window.raidTest.launch());
  await page.locator('#sd-list [data-stage="dark_lord_raid"]').click();
  await page.locator('#sd-detail').filter({hasText:"全場震波"}).filter({hasText:"固定五人難度"}).waitFor();
  const option=page.locator("#sd-detail [data-raid-tank]");
  assert.equal(await option.count(),solo?1:0);
  if(solo){
    assert.equal(await option.isChecked(),false);
    await option.check();
    if(process.env.RAID_CAPTURE)await page.screenshot({path:process.env.RAID_CAPTURE+"/solo-option.png"});
  }
  await page.locator("#sd-go").click();
}
async function prepared(page) {
  await page.waitForFunction(()=>window.raidTest.world()?.raid,null,{timeout:40000});
  await page.evaluate(()=>{const w=window.raidTest.world();w.autoChest=true;w.god=true;});
  await page.waitForFunction(()=>{
    const w=window.raidTest.world();
    if(w?.state==="levelup" && !w.autoPick)document.querySelector("#pk-bar button:last-child")?.click();
    return !!w?.raid?.boss;
  },null,{polling:200,timeout:40000});
  await page.locator("#dark-lord-raid").waitFor();
  const stats=await page.evaluate(()=>{
    const api=window.raidTest, w=api.world(),boss=w.raid.boss;
    return [w.stageId,boss.maxHp,boss.damage,w.difficulty.hp,w.difficulty.damage,api.speed(),api.save(),w.pendingLevelUps];
  });
  assert.deepEqual(stats,["dark_lord_raid",2_000_000,200,1,1,1,false,0]);
}
async function checkRoster(page) {
  const overlaps=await page.evaluate(()=>{
    const sections=["#basic-info","#run-party","#dark-lord-raid","#timer-box","#minimap","#buffs"];
    const visible=sections.map(id=>[id,document.querySelector(id)?.getBoundingClientRect()]).filter(([,r])=>r?.width&&r?.height);
    const collisions=[];
    for(const [id,r] of visible){
      if(!["#run-party","#dark-lord-raid"].includes(id))continue;
      if(r.left<0 || r.right>innerWidth || (r.right>innerWidth/3 && r.bottom>innerHeight/2))collisions.push([id,"play area",r.toJSON()]);
      for(const [other,v] of visible)if(id!==other&&r.right>v.left+1&&r.left<v.right-1&&r.bottom>v.top+1&&r.top<v.bottom-1)
        collisions.push([id,other,r.toJSON(),v.toJSON()]);
    }
    return collisions;
  });
  assert.deepEqual(overlaps,[]);
  const bands=await page.evaluate(()=>{
    const {coop,raid}=window.raidTest.world();
    const mate=[...coop.mates.values()].find(m=>m.raidRow && m.avatar.player);
    const {fill,status}=mate.raidRow;
    // Exercise the live roster without sending simulated damage to the party.
    function render(hp,down=false) {
      raid.updateRow({...mate,hp,mhp:100,down,busy:false},hp+"%");
      // Layout keeps fractional pixels at desktop zoom, clientHeight rounds them.
      const track=getComputedStyle(fill),bar=getComputedStyle(fill,"::after");
      return {
        band:mate.row.dataset.health, status:status.textContent, color:bar.backgroundColor,
        overhead:getComputedStyle(mate.bar.firstElementChild).backgroundColor,
        fullRow:fill.clientHeight===mate.row.clientHeight && fill.clientWidth===mate.row.clientWidth &&
          bar.height===track.height && Math.abs(parseFloat(bar.width)-parseFloat(track.width)*hp/100)<1,
      };
    }
    const states=[render(61),render(60),render(30),render(45,true),render(100)];
    raid.updateRow(mate,mate.bar.firstElementChild.style.width);
    return states;
  });
  assert.deepEqual(bands.map(({band,status})=>[band,status]),[
    ["healthy",""],["wounded",""],["low",""],["down","救援 45%"],["healthy",""],
  ]);
  assert.ok(bands.every(row=>row.fullRow),"HP and rescue progress must fill the name row");
  for(const key of ["color","overhead"]) {
    assert.equal(new Set(bands.slice(0,3).map(row=>row[key])).size,3);
    assert.equal(bands[0][key],bands[4][key]);
  }
}
const pages=[];
try {
  const chrome=process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:["--enable-unsafe-swiftshader","--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets","--disable-background-timer-throttling","--disable-renderer-backgrounding","--disable-backgrounding-occluded-windows"]});
  const solo=await player("遠征聖盾","crusader");pages.push(solo);
  const prior=await solo.evaluate(()=>{window.raidTest.seed();return window.raidTest.saved();});
  await dungeon(solo,true);await prepared(solo);
  console.log("Solo ready");
  await solo.waitForFunction(()=>window.raidTest.world().raid.state.until>0);
  await solo.locator("#dark-lord-raid b").filter({hasText:"坦克姿態"}).waitFor();
  const defense=await solo.evaluate(()=>{
    const g=window.raidTest.world(),r=g.raid,b=r.boss;
    g.god=false;g.pickShieldUntil=0;g.stats.maxHp=g.hp=10000;
    g.buffs.clear();g.stats.ext.extraDamageTaken=0;
    b.weakUntil=0;
    g.addBuff("autoguard",1,10,"auto_guard");
    r.threat.clear();
    g.hurtPlayer(100,b,true);
    const blocked=[g.hp,r.threat.get(0)];
    g.buffs.clear();
    g.hurtPlayer(100,b,true);
    g.god=true;
    return [...blocked,g.hp];
  });
  assert.deepEqual(defense,[10000,85*10*5,9915]);
  if(process.env.RAID_CAPTURE)await solo.screenshot({path:process.env.RAID_CAPTURE+"/raid.png"});
  await solo.evaluate(()=>{const w=window.raidTest.world();w.damageEnemy(w.raid.boss,1e8,{src:"bash",final:true});});
  await solo.locator("#gameover:not(.hidden)").waitFor();
  assert.equal(await solo.evaluate(()=>window.raidTest.stored().mvpsDefeated?.includes("dark_lord")??false),false);
  assert.deepEqual(await solo.evaluate(()=>window.raidTest.saved()),prior);
  assert.equal(await solo.locator("#dark-lord-raid").count(),0);
  await solo.locator("#btn-restart").click();
  await townReady(solo);
  await solo.close();pages.length=0;
  console.log("Solo victory without Dark Lord credit");
  // A player who has already created a room need not disband to go alone.
  const single=await player("獨行劍士","swordsman");pages.push(single);
  await open(single);await action(single,"create").click();
  await single.locator(".party-members").waitFor();
  await single.keyboard.press("Escape");
  await dungeon(single);
  await open(single);
  await single.locator(".party-trip-text").filter({hasText:"固定五人難度"}).waitFor();
  await action(single,"ready").click();
  await action(single,"start").click({timeout:12000});
  await prepared(single);
  assert.equal(await single.evaluate(()=>window.raidTest.world().coop.players()),1);
  await single.evaluate(()=>{
    const g=window.raidTest.world();
    g.damageEnemy(g.raid.boss,1e8,{src:"bash",final:true});
  });
  await single.locator("#gameover:not(.hidden)").waitFor();
  await single.close();pages.length=0;
  console.log("Single-member raid room launched and finished at full strength");
  for (const args of [["遠征武道","monk"],["遠征坦克","blacksmith"],["遠征補師","acolyte"]])pages.push(await player(...args));
  const [leader,tank,healer]=pages;
  await open(leader);await action(leader,"create").click();await leader.locator(".party-members").waitFor();
  const code=await leader.locator("#party-current-code").inputValue();
  assert.match(code,/^[A-Z2-9]{6}$/);
  async function join(p){
    await open(p);
    if(!await p.locator(".party-more").evaluate(el=>el.open))await p.locator(".party-more summary").click();
    await p.locator("#party-room-code").fill(code);
    assert.equal(await p.locator("#party-room-code").inputValue(),code);
    await action(p,"join").click();
    await p.locator(".party-members").waitFor({timeout:12000});
  }
  for(const p of [tank,healer])await join(p);
  await leader.waitForFunction(()=>document.querySelector(".pw-trip") && document.querySelectorAll(".party-members li strong").length===3);
  for(const p of pages)assert.equal(await p.locator(".standalone-party [data-raid-tank]").count(),0);
  for(const p of pages)await p.keyboard.press("Escape");
  await dungeon(leader);
  if(five){
    await leader.locator(".pw-heading").filter({hasText:"3/5"}).waitFor({state:"attached"});
    for(const args of [["遠征法師","mage",{width:390,height:844}],["遠征弓箭手","archer",{width:844,height:390}]]){
      const p=await player(...args);
      pages.push(p);
      console.log("Joining",args[0]);
      await join(p);
    }
    await leader.locator(".pw-heading").filter({hasText:"5/5"}).waitFor({state:"attached"});
  }
  for(const p of pages) {
    await open(p);
    await p.locator(".party-trip-text").filter({hasText:"固定五人難度"}).waitFor();
    const option=p.locator(".standalone-party [data-raid-tank]");
    assert.equal(await option.isChecked(),false);
    if(p===tank)await option.check();
    await action(p,"ready").click();
    await p.locator(".standalone-party [data-raid-tank]:disabled").waitFor();
    assert.equal(await option.isChecked(),p===tank);
    if(p===tank){
      await action(p,"ready").click();
      await p.locator(".standalone-party [data-raid-tank]:enabled").waitFor();
      assert.equal(await option.isChecked(),true);
      await action(p,"ready").click();
    }
  }
  await leader.locator(".party-members li").filter({hasText:"遠征坦克"}).filter({hasText:"坦克 · 已準備"}).waitFor();
  if(process.env.RAID_CAPTURE)await Promise.all(pages.map((p,i)=>p.screenshot({animations:"disabled",path:process.env.RAID_CAPTURE+"/party-"+i+".png"})));
  await action(leader,"start").click();
  await Promise.all(pages.map(prepared));
  console.log("Party ready");
  if(five){
    const starts=await Promise.all(pages.map(p=>p.evaluate(()=>window.raidTest.world().script.start)));
    assert.equal(new Set(starts.map(String)).size,5);
    assert.deepEqual(starts[1],[149,248]);
  }
  if(process.env.RAID_CAPTURE)await Promise.all(pages.map((p,i)=>p.screenshot({path:process.env.RAID_CAPTURE+"/combat-"+i+".png"})));
  for(const p of pages){
    await p.locator("#run-party .rp-row:not([hidden])").nth(pages.length-2).waitFor();
    assert.equal(await p.locator("#run-party.raid-compact .rp-row").count(),five?4:0);
    if(five)await checkRoster(p);
  }
  const host=pages[(await Promise.all(pages.map(p=>p.evaluate(()=>window.raidTest.world().coop.isHost)))).indexOf(true)];
  const tankId=await tank.evaluate(()=>window.raidTest.world().coop.me);
  const leaderId=await leader.evaluate(()=>window.raidTest.world().coop.me);
  for(const p of pages)assert.deepEqual(await p.evaluate(()=>{
    const r=window.raidTest.world().raid;
    return [r.tank,...r.tanks];
  }),[p===tank,tankId]);
  // Suppress random attacks and random dodges while retaining the actual
  // skills, engine, timers, hit processing, and network connections.
  await Promise.all(pages.map(p=>p.evaluate(()=>{
    const g=window.raidTest.world();
    g.god=false;
    g.stats.maxHp=g.hp=10000;
    g.stats.flee=0;
    g.stats.lifesteal=0;
    g.pickShieldUntil=0;
    for(const w of g.weapons)w.timer=9999;
    const hurt=g.hurtPlayer.bind(g);
    g.impacts=[];
    g.hurtPlayer=(amount,...args)=>{
      const before=g.hp;hurt(amount,...args);g.impacts.push([amount,before-g.hp]);
    };
  })));
  const cast=async(p,id)=>assert.equal(await p.evaluate(id=>{
    const g=window.raidTest.world();
    return g.weapons.find(w=>w.id===id).fire(g);
  },id),true);
  await tank.waitForFunction(()=>{const g=window.raidTest.world(),b=g.raid.boss;return Math.hypot(b.x-g.player.x,b.y-g.player.y)<400;});
  const combo=await leader.evaluate(()=>{
    const g=window.raidTest.world(),r=g.raid,b=r.boss,before=b.hp,pending=r.pending;
    const credit=()=> (r.replica?r.support:r.threat).get(r.me)??0;
    const initial=credit();
    g.damageEnemy(b,100,{src:"chain_combo",final:true,bossTaken:true});
    // The first connected client hosts. A replica sends the base damage and
    // extra threat separately, while the host records the full value at once.
    const sent=r.pending-pending;
    return [g.slots.includes("chain_combo"),before-b.hp+sent,credit()-initial+sent];
  });
  assert.equal(combo[0],true);
  assert.ok(combo[1]>0);
  assert.equal(combo[2],combo[1]*3);
  await host.evaluate(id=>{
    const r=window.raidTest.world().raid,s=r.state;
    r.threat.clear();
    r.add(id,50000);
    Object.assign(s,{until:0,heavy:s.time+2,wave:s.time+5,barrier:s.time+7});
  },leaderId);
  await host.waitForFunction(id=>{
    const s=window.raidTest.world().raid.state;
    return s.cast==="heavy" && s.victim===id;
  },leaderId);
  await cast(tank,"crazy_uproar");
  const allWait=(fn,value)=>Promise.all(pages.map(p=>p.waitForFunction(fn,value,{timeout:19000})));
  await allWait(id=>{
    const g=window.raidTest.world(),s=g.raid.state;
    return s.target===id&&s.until>s.time&&s.victim===id&&s.cast==="heavy"&&s.shout===1;
  },tankId);
  await allWait(()=>window.raidTest.world().raid.state.hit>=2);
  for(const p of pages) {
    const hits=await p.evaluate(()=>window.raidTest.world().impacts);
    assert.deepEqual(hits.map(h=>h[0]),p===tank?[440,160]:[160]);
    assert.ok(hits.every(h=>h[1]>0));
  }
  console.log("Blacksmith redirected the heavy hit, whole party took the wave once. Tank hosted:",host===tank);
  await cast(healer,"heal");
  const healId=await healer.evaluate(()=>window.raidTest.world().coop.me);
  await host.waitForFunction(id=>window.raidTest.world().raid.threat.get(id)>0,healId);
  await allWait(()=>window.raidTest.world().raid.state.shield>0);
  if(process.env.RAID_CAPTURE)await tank.screenshot({path:process.env.RAID_CAPTURE+"/shield.png"});
  const atShield=await host.evaluate(()=>window.raidTest.world().raid.boss.hp);
  const shield=await host.evaluate(()=>window.raidTest.world().raid.state.shield);
  assert.ok(shield>77_000 && shield<=80_000);
  // Test the hit synchronously. Existing burns can tick between server frames.
  const tankHit=await tank.evaluate(()=>{
    const g=window.raidTest.world(),r=g.raid;
    const before=r.state.shield,pending=r.pending;
    g.procDamage(r.boss,1000,"bash","hit",0xffffff);
    return before-r.state.shield+r.pending-pending;
  });
  assert.equal(tankHit,800);
  await allWait(before=>{
    const s=window.raidTest.world().raid.state;
    return s.shield>0 && s.shield<=before-800;
  },shield);
  const hit=(page,n)=>page.evaluate(n=>{
    const g=window.raidTest.world();
    g.damageEnemy(g.raid.boss,n,{src:"bash",final:true,bossTaken:true});
  },n);
  await hit(healer,5000);
  await allWait(()=>window.raidTest.world().raid.state.shield<77_000);
  assert.equal(await host.evaluate(()=>window.raidTest.world().raid.boss.hp),atShield);
  const remaining=await host.evaluate(()=>window.raidTest.world().raid.state.shield);
  console.log("Partial hit left", remaining, "shield");
  assert.ok(remaining>0 && remaining<77_000);
  await Promise.all([hit(leader,50_000),hit(tank,50_000)]);
  await allWait(()=>{const s=window.raidTest.world().raid.state;return s.stun>s.time&&!s.shield;});
  console.log("Shared shield absorbed damage before HP, successful break stunned boss");
  await host.evaluate(()=>{
    const s=window.raidTest.world().raid.state;
    s.stun=0;s.barrier=s.time;
  });
  await allWait(()=>window.raidTest.world().raid.state.shield>0);
  await allWait(()=>window.raidTest.world().raid.state.attack==="rupture");
  for(const p of pages)assert.equal(await p.evaluate(()=>window.raidTest.world().impacts.filter(([n])=>n===520).length),1);
  await hit(tank,1e8);
  await Promise.all(pages.map(p=>p.locator("#gameover:not(.hidden)").waitFor()));
  for(const p of pages)assert.equal(await p.locator("#dark-lord-raid").count(),0);
  for(const p of pages)assert.equal(await p.evaluate(()=>window.raidTest.stored().mvpsDefeated?.includes("dark_lord")??false),false);
  console.log("Timeout punished the whole party, final hit settled everyone without story credit");
  assert.deepEqual(errors,[]);
} catch(error){
  console.error(error);
  for(const p of pages)if(!p.isClosed()){
    console.error(await p.evaluate(()=>{const w=window.raidTest?.world();return [document.body.innerText.slice(-420),w?.state,w?.time,w?.pendingLevelUps,w?.raid?.frame(),w?.slots];}));
  }
  throw error;
} finally {
  server.kill();await browser?.close();await battle.close();await bus.close();
}
