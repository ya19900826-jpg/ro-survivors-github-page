import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";

const repo=fileURLToPath(new URL("../",import.meta.url)),results=new URL("../test-results/",import.meta.url);
await mkdir(results,{recursive:true});
const server=spawn("python3",["serve_local.py","--no-browser","--port","0"],{cwd:repo});
const url=await new Promise((resolve,reject)=>{
  let output="";const timeout=setTimeout(()=>reject(Error("Test server did not start")),10000);
  server.stdout.on("data",data=>{output+=data;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timeout);resolve(match[0]);}});
  server.once("error",reject);
});
const hook=`
window.__towerTest={
 st,io,Pt,Yo,OI,II,Ps,Wc,Xn,mA,rf,ve,Rw,MI,sC,e3,b9,g9,Cn,Qs,Ta,Rf,iS,yv,Al,
 app:Es,scene:()=>re,world:()=>W,character:()=>Ht,transport:()=>Qt,
 store:standaloneTower,close:cl,settle:Pc,suspend:QV,skills:dB,upgrade:lB,reset:LB,resetFloors:cB,
 syncDyes:syncStandaloneTowerDyes,rewards:towerDyeRewards,
 hideOver(){ve('gameover');ve('npc-dialog');ve('towerkeeper');rf();},
 ready(){Es.ticker.stop();Gt.hide();},
 make({job='knight',promotion=job==='knight'?job:null,castle=false,mvps=Ps.length}={}){
  const c={...OI(job),id:'tower-browser',name:'塔測試角色',slot:0,job,look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:60,jobLevel:50,
    stagesCleared:castle?['prt_castle']:[],mvpsDefeated:Ps.slice(0,mvps).map(p=>p.mvp.id)};
  if(promotion)c.promotion=promotion;io(c);return st(c.id);
 },
 show(){m9('tower-browser',(run,floors)=>{Ws();return Zi(st('tower-browser'),undefined,{...An},'endless',null,1,null,run??null,floors??null);});},
 async start(run=null,floors=null){await Zi(st('tower-browser'),undefined,{...An},'endless',null,1,null,run,floors);await W?.world3d.whenReady();},
 choose(){const n=W.endless;for(let guard=0;n.offer&&guard<100;guard++){rf();n.choose(0);}rf();},
 async clearThrough(target){
  const game=W,n=game.endless;
  // Exercise the real engine's completed-floor hooks at every supported floor.
  // This test seam is served only to the temporary browser, never shipped.
  for(let guard=0;n.wave.n<=target&&n.state!=='done'&&guard<100;guard++){
    await re.loadSheets(gA([n.wave.block,Math.min(Ps.length-1,n.wave.block+1)]));
    this.choose();n.startWave_();n.clearWave();
    if(!document.getElementById('drop-reveal').classList.contains('hidden'))break;
  }
  return {wave:n.wave.n,state:n.state,cleared:n.cleared,progress:standaloneTower.info('tower-browser')};
 }
};`;
const chrome=process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
let browser;
const report={};
try{
  browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:["--enable-unsafe-swiftshader"]});
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:"block"});
  const page=await context.newPage(),errors=[],requests=[];
  page.on("pageerror",e=>{errors.push(e.message);console.error("Page error:",e.stack);});
  page.on("request",r=>{if(/\/api\/(?:endless|ladder)/.test(r.url()))requests.push(r.url());});
  const main=await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js",import.meta.url),"utf8");
  await page.route("**/build/main-B5fPZH1M.js",r=>r.fulfill({contentType:"text/javascript",body:main+hook}));
  await page.route("**/extensions/local.js",r=>r.fulfill({contentType:"text/javascript",body:`
    export const localExtensions = [{ id: "tower-test", apiVersion: 1, hooks: {
      battle({ stage, resumed }) { window.towerEntry = { stage, resumed }; }
    }}];
  `}));
  const ready=async()=>{
    await page.waitForFunction(()=>window.__towerTest&&!document.querySelector('#sp-play').disabled,undefined,{timeout:120000});
    await page.evaluate(()=>window.__towerTest.ready());
  };
  const worldReady=async()=>{
    await page.waitForFunction(()=>window.__towerTest.world()?.endless,undefined,{timeout:30000});
    await page.evaluate(async()=>{await window.__towerTest.world().world3d.whenReady();});
  };
  await page.goto(url,{waitUntil:"domcontentloaded"});await ready();
  const openTower=options=>page.evaluate(options=>{
    const t=window.__towerTest,hero=t.make(options);
    t.show();
    return t.Wc(hero);
  },options);
  for(const options of [
    {job:'swordsman'},{job:'taekwon'},{job:'ninja'},{job:'gunslinger'},
    {mvps:0},{job:'ninja',castle:true,mvps:0},
  ]){
    assert.equal(await openTower(options),0);
    const hint=await page.locator('#tk-detail .info-panel').innerText();
    assert.equal(hint.includes('MVP'),options.mvps===0);
    assert.equal(await page.locator('#tk-new').count(),0);
    await page.locator('#tk-nav [data-tab="floors"]').click();
    assert.equal(await page.locator('#tk-floor').isDisabled(),true);
    assert.equal(await page.locator('#tk-floor small').innerText(),hint);
    await page.locator('#tk-close').click();
  }
  await page.evaluate(()=>{const t=window.__towerTest;t.make();t.show();});
  await page.locator('#tk-new').waitFor({state:'visible'});
  assert.equal(await page.locator('#tk-new').isEnabled(),true);
  assert.equal(await page.locator('#tk-nav [data-tab="ladder"]').count(),0);
  assert.equal(await page.evaluate(()=>window.__towerTest.Wc(window.__towerTest.st('tower-browser'))),60);
  await page.screenshot({path:fileURLToPath(new URL('tower-desktop.png',results))});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:fileURLToPath(new URL('tower-mobile.png',results))});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.setViewportSize({width:1280,height:900});

  await page.locator('#tk-nav [data-tab="skills"]').click();
  const tile=page.locator('#tk-detail .tk-tile[data-skill]').first();
  const skill=await tile.getAttribute('data-skill');
  assert.ok(skill);await tile.click();
  await page.waitForFunction(()=>window.__towerTest.Xn(window.__towerTest.st('tower-browser')).skills.length===1);
  report.skill=skill;
  await page.locator('#tk-nav [data-tab="tower"]').click();await page.locator('#tk-new').click();
  if(await page.locator('#npc-dialog').isVisible())await page.locator('#npc-options button').first().click();
  await worldReady();
  assert.deepEqual(await page.evaluate(()=>window.towerEntry), { stage: "endless", resumed: false });
  report.scoreCheckpoint=await page.evaluate(()=>{
    const t=window.__towerTest,w=t.world();
    // Wait at the initial choice to produce a nonzero replay cut without
    // injecting kills or damage changes that deterministic replay cannot reproduce.
    for(let i=0;i<100;i++)w.tick(1/20);
    t.choose();for(let i=0;i<40;i++)w.tick(1/20);
    t.transport().checkpoint();
    const current=t.st('tower-browser'),frozenStr=t.character().stats.str;
    current.stats.str=5;t.io(current);
    return {run:current.standaloneTower.session.run,cut:w.endless.resumeTick(),ticks:w.ticks,seed:w.seed,frozenStr,earned:current.endless.earned};
  });
  assert.ok(report.scoreCheckpoint.cut>=100);
  const minimap = page.locator('#minimap-toggle');
  assert.equal(await minimap.getAttribute('aria-expanded'),'true');
  await minimap.click();
  assert.equal(await page.locator('#minimap canvas').isVisible(),false);
  assert.equal(await page.evaluate(()=>localStorage.getItem('ro-survivors:battle-minimap-open')),null,
    'Folding the tower minimap leaves the regular minimap alone');
  await page.evaluate(()=>window.__towerTest.suspend());
  await page.locator('#npc-options button').last().click();
  // Use a cold scene for each dependency, preserving the same saved run.
  for (const [file, status] of [
    ["maps/endless/map.json", 503], ["maps/endless/walk.bin", 503],
    ["maps/endless/walk.bin", 200], ["sprites/lunatic.png", 503],
  ]) {
    await page.reload({waitUntil:"domcontentloaded"});
    await ready();
    let failed = false;
    await page.route("**/assets/" + file, route => {
      failed = true;
      return route.fulfill({status,body:"offline"});
    }, {times:1});
    await page.evaluate(()=>window.__towerTest.show());
    await page.locator('#tk-continue').click();
    await page.locator('#npc-dialog:not(.hidden) #npc-options button.primary').waitFor();
    assert.ok(failed, file);
    assert.equal(await page.locator('#loading').isVisible(), false);
    assert.equal(await page.evaluate(()=>window.__towerTest.store.info('tower-browser').suspended?.run), report.scoreCheckpoint.run);
    assert.equal(await page.evaluate(()=>!!window.__towerTest.world()), false);
  }
  await page.locator('#npc-options button.primary').click();
  await worldReady();
  assert.ok(await page.evaluate(()=>window.__towerTest.scene().sheetInfo("lunatic").loaded));
  await page.waitForFunction(()=>window.__towerTest.world()?.replayMoves===null);
  assert.equal(await minimap.getAttribute('aria-expanded'),'false','Tower resume keeps the minimap folded');
  report.resumed=await page.evaluate(()=>{
    const t=window.__towerTest,w=t.world();return {seed:w.seed,str:t.character().stats.str,ticks:w.ticks,earned:t.st('tower-browser').endless.earned,checkpoint:t.st('tower-browser').standaloneTower.session.checkpoint.ticks};
  });
  assert.equal(report.resumed.seed,report.scoreCheckpoint.seed);
  assert.deepEqual(await page.evaluate(()=>window.towerEntry), { stage: "endless", resumed: true });
  assert.equal(report.resumed.str,report.scoreCheckpoint.frozenStr);
  assert.equal(report.resumed.ticks,report.scoreCheckpoint.cut);
  assert.equal(report.resumed.checkpoint,report.scoreCheckpoint.cut);
  assert.equal(report.resumed.earned,report.scoreCheckpoint.earned);
  // Finish the restored skill choice and resume play before tapping the HUD.
  await page.evaluate(()=>window.__towerTest.choose());
  await page.locator('#btn-resume').click();
  await minimap.click();
  assert.equal(await page.locator('#minimap canvas').isVisible(),true);
  await page.evaluate(()=>{const t=window.__towerTest;t.settle(false,true);t.close();t.hideOver();});
  assert.equal(await page.evaluate(()=>window.__towerTest.store.info('tower-browser').suspended),null);

  await page.evaluate(()=>window.__towerTest.show());
  await page.locator('#tk-nav [data-tab="floors"]').click();await page.locator('#tk-floor').click();await worldReady();
  report.floorOne=await page.evaluate(async()=>{
    const t=window.__towerTest,w=t.world();t.choose();
    // Drive the existing spawn/scoring loop and kill generated monsters using
    // the normal kill handler. Floor-mode persistence does not replay combat.
    for(let tick=0;tick<2000&&w.endless.cleared<1;tick++){
      w.state='playing';w.tick(1/20);
      for(const enemy of [...w.enemies])if(!enemy.dead){enemy.hp=0;w.killEnemy(enemy);}
      if(tick%100===0)await new Promise(resolve=>setTimeout(resolve,0));
    }
    const saved=t.st('tower-browser');
    return {cleared:w.endless.cleared,progress:saved.endless,floors:saved.standaloneTower.floors};
  });
  assert.equal(report.floorOne.cleared,1);assert.equal(report.floorOne.progress.earned,1);
  assert.equal(report.floorOne.floors.next,2);assert.equal(report.floorOne.floors.cards.length,1);
  await page.evaluate(()=>{const t=window.__towerTest;t.choose();t.world().endless.failFloor('quota');t.settle(false,true);});
  assert.equal(await page.evaluate(()=>window.__towerTest.store.info('tower-browser').floors.next),2);
  await page.locator('#go-floor-next').click();await worldReady();
  report.floorRetry=await page.evaluate(()=>{const t=window.__towerTest,w=t.world();return {floor:w.endless.wave.n,build:w.endless.build,seed:w.seed,earned:t.st('tower-browser').endless.earned};});
  assert.equal(report.floorRetry.floor,2);assert.equal(report.floorRetry.build.length,1);
  assert.equal(report.floorRetry.seed,report.floorOne.floors.seed);
  assert.equal(report.floorRetry.earned,1);
  await page.evaluate(()=>{const t=window.__towerTest;t.settle(false,true);t.close();t.hideOver();t.show();});
  await page.locator('#tk-nav [data-tab="floors"]').click();await page.locator('#tk-floor-pick').click();await worldReady();
  assert.equal(await page.evaluate(()=>window.__towerTest.world().seed),report.floorOne.floors.seed);

  report.milestones=[];
  for(const [floor,name] of [[30,'Bronze Sentry'],[50,'Blood Savage'],[60,'Black Guard']]){
    const progress=await page.evaluate(floor=>window.__towerTest.clearThrough(floor),floor);
    assert.equal(progress.progress.progress.best,floor);
    await page.locator('#drop-reveal .dr-get').waitFor({state:'visible'});
    assert.equal(await page.locator('#drop-reveal .dr-name').innerText(),name);
    await page.screenshot({path:fileURLToPath(new URL(`tower-reward-${floor}.png`,results))});
    await page.locator('#drop-reveal .dr-get').click();
    await page.locator('#drop-reveal').waitFor({state:'hidden'});
    assert.equal(await page.evaluate(name=>window.__towerTest.e3(name),name),true);
    report.milestones.push({floor,name});
  }
  await page.locator('#gameover').waitFor({state:'visible',timeout:10000});
  report.completed=await page.evaluate(()=>{const t=window.__towerTest;return {info:t.store.info('tower-browser'),dyes:t.sC()};});
  assert.equal(report.completed.info.progress.best,60);
  assert.equal(report.completed.info.progress.earned,234);
  assert.equal(report.completed.info.floors.next,61);
  assert.equal(report.completed.dyes.includes('Shadow'),false);
  assert.equal(await page.evaluate(()=>window.__towerTest.e3('Shadow')),false);

  await page.evaluate(()=>{const t=window.__towerTest;t.close();t.hideOver();t.show();});
  await page.locator('#tk-nav [data-tab="ups"]').click();
  const before=await page.evaluate(()=>window.__towerTest.store.info('tower-browser').progress);
  await page.locator('[data-up="damage"]').click();
  await page.waitForFunction(()=>window.__towerTest.store.info('tower-browser').progress.ups.damage===1);
  const after=await page.evaluate(()=>window.__towerTest.store.info('tower-browser').progress);
  assert.equal(after.earned,before.earned);assert.ok(after.spent>before.spent);
  await page.evaluate(()=>{const t=window.__towerTest;t.Yo({...t.Pt(),kafra:1000});});
  await page.locator('#tk-reset').click();await page.locator('#npc-options .primary').click();
  await page.waitForFunction(()=>window.__towerTest.store.info('tower-browser').progress.spent===0);
  assert.equal(await page.evaluate(()=>window.__towerTest.Pt().kafra),500);
  const reset=await page.evaluate(async()=>{const t=window.__towerTest;const next=await t.resetFloors('tower-browser');return {next,progress:t.store.info('tower-browser').progress};});
  assert.equal(reset.next.floors.next,1);assert.equal(reset.progress.best,60);assert.equal(reset.progress.earned,234);
  report.upgrades={before,after,reset};
  await page.reload({waitUntil:'domcontentloaded'});await ready();
  report.persisted=await page.evaluate(()=>{const t=window.__towerTest;t.syncDyes();return {info:t.store.info('tower-browser'),dyes:t.sC()};});
  assert.equal(report.persisted.info.progress.best,60);assert.equal(report.persisted.info.floors.next,1);
  assert.deepEqual(report.persisted.dyes,['Bronze Sentry','Blood Savage','Black Guard']);

  for(const job of ['ninja','gunslinger','star_gladiator','soul_linker']){
    const awakened=job==='ninja'||job==='gunslinger';
    const options=awakened?{job}:{job:'taekwon',promotion:job};
    assert.equal(await openTower({...options,castle:true,mvps:1}),10,job);
    await page.locator('#tk-nav [data-tab="skills"]').click();
    assert.equal(await page.locator('#tk-detail .tk-slot').count(),5,job);
    if(awakened){
      for(let i=0;i<5;i++)await page.locator('#tk-detail .tk-tile[data-skill]:not(.on)').first().click();
      assert.equal(await page.locator('#tk-detail .tk-slot.on').count(),5,job);
    }
    await page.locator('#tk-nav [data-tab="floors"]').click();
    assert.equal(await page.locator('#tk-floor').isEnabled(),true,job);
    const floors=job==='gunslinger'||job==='soul_linker';
    if(floors)await page.locator('#tk-floor').click();
    else{
      await page.locator('#tk-nav [data-tab="tower"]').click();
      await page.locator('#tk-new').click();
      if(await page.locator('#npc-dialog').isVisible())await page.locator('#npc-options button').first().click();
    }
    await worldReady();
    assert.deepEqual(await page.evaluate(()=>{
      const t=window.__towerTest,w=t.world();
      return [t.character().job,!!w.look.awakened,w.maxSkills,!!w.endless.floors,w.endless.wave.n];
    }),[job,awakened,5,floors,1]);
    if(awakened)assert.equal(await page.evaluate(()=>window.__towerTest.world().slots.length),5,job);
    await page.evaluate(()=>{const t=window.__towerTest;t.settle(false,true);t.close();t.hideOver();});
  }
  report.pageErrors=errors;report.remoteTowerRequests=requests;
  await writeFile(new URL('standalone-tower-browser.json',results),JSON.stringify(report,null,2));
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
  console.log('Passed: tower entry for promoted and awakened jobs, frozen-build replay, one-use resume, floor retries, 60 supported floors, 30/50/60 dyes, upgrades/reset and persistent saves.');
}finally{await browser?.close();server.kill('SIGTERM');}
