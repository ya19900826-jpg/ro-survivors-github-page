import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createPartyServer} from '../server/party-server.mjs';
import {townRealtimeFixture} from './fixtures/town-realtime.mjs';

const root=new URL('../',import.meta.url),results=new URL('../test-results/captain/',import.meta.url);await mkdir(results,{recursive:true});
const battle=createPartyServer(),battleURL=await battle.listen(),bus=await townRealtimeFixture();
const server=spawn('python3',['serve_local.py','--no-browser','--port','0','--party-server',battleURL],{cwd:fileURLToPath(root)});
const url=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Server startup timeout')),10000);server.stdout.on('data',chunk=>{output+=chunk;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});server.once('error',reject);});
const main=await readFile(new URL('../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js',import.meta.url),'utf8');
const town=JSON.parse(await readFile(new URL('../ro-survivors-frontend-2026-12-02/standalone-town-config.json',import.meta.url),'utf8'));town.room+='-captain-'+crypto.randomUUID().slice(0,8);town.chatRelay.enabled=false;
const hook=`
const captainOriginalGearscore=hl;hl=character=>character.id===window.__captainSkipChar?100000:captainOriginalGearscore(character);
window.__captainTest={lobby:()=>ce,world:()=>W,character:()=>st(window.__captainCharacter),saved:()=>Ah(window.__captainCharacter),
  stages:()=>We.map((stage,index)=>({id:stage.id,story:stage.story,storyOnly:stage.storyOnly,index})),
  make(name,job='swordsman'){const c={...OI(job),id:crypto.randomUUID(),name,slot:0,job,look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:1,jobLevel:1};io(c);window.__captainCharacter=c.id;window.dispatchEvent(new Event('ro-local-save-imported'));},
  originalSelector(){OV(window.__captainCharacter);},
  soloOrder:()=>stageMenu.filter(s=>!s.season).map(s=>s.id),
  move(dx,dy){Af.get("stages")({kind:"move",dx,dy,focused:document.querySelector("#stg-list .sel")});},
  selectAfterReload(slot,mode){
    Gt.hide();
    const character=js().find(entry=>entry.slot===slot);
    window.__captainSkipChar=character.id;
    if(mode==='quick')return chooseStandaloneQuickTrip(character.id,()=>{},()=>{});
    if(mode==='locked')character.mvpsDefeated=[];
    if(mode==='late')character.lastExpeditionStage='pyramid';
    EG(character,()=>{});
  },
  near(){const npc=ce.npcs.find(value=>value.id==='captain');ce.player.x=npc.x+40;ce.player.y=npc.y+40;ce.movePath=null;},
  freeze(){W.god=true;W.spawn=()=>{};for(const weapon of W.weapons)weapon.timer=99999;},
  // End the unchanged story intro before simulating its settlement callback;
  // otherwise the narrative overlay intentionally owns pointer input.
  end(win){if(W.story){W.story.destroy();W.story=null;}W.events.onGameOver(win);},
  skipPrerequisite(stage){const current=st(window.__captainCharacter);current.jobLevel=50;current.mvpsDefeated=We.map(stage=>stage.mvp.id);io(current);window.__captainSkipChar=current.id;const c={...OI('swordsman'),id:crypto.randomUUID(),name:'已通關角色',slot:1,job:'swordsman',look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:20,jobLevel:15,stagesCleared:[stage]};io(c);},
  canSkip:stage=>P3(window.__captainCharacter,stage)
};`;
const report={errors:[]};let browser;
async function person(name,mobile=false){
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:900},locale:'zh-TW',isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});await context.grantPermissions(['local-network-access']);
  const page=await context.newPage();page.on('pageerror',error=>report.errors.push(error.message));
  await page.route('**/build/main-B5fPZH1M.js',route=>route.fulfill({contentType:'text/javascript',body:main+hook}));
  await page.route('**/vendor/supabase-client.js',route=>route.fulfill({contentType:'text/javascript',body:bus.vendorSource}));
  await page.route('**/standalone-town-config.json',route=>route.fulfill({json:town}));
  await page.route(url,async route=>{const response=await route.fetch(),headers={...response.headers()};headers['content-security-policy']=headers['content-security-policy'].replace("connect-src 'self'",`connect-src 'self' ${bus.address}`);await route.fulfill({response,headers});});
  await page.goto(url);await page.waitForFunction(()=>window.__captainTest&&!document.querySelector('#sp-play').disabled,null,{timeout:120000});
  await page.locator('#sp-play').click();await page.locator('#charselect:not(.hidden)').waitFor();await page.evaluate(name=>window.__captainTest.make(name),name);await page.locator('#btn-town').click();
  await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:60000});await page.locator('#loading').waitFor({state:'hidden'});await page.locator('[data-town-captain]').waitFor();
  return {page,context};
}
async function talk(person){
  await person.page.locator('[data-town-captain]').click();await person.page.locator('[data-captain-action="solo"]').waitFor({timeout:15000});
}
async function backToTown(person){await person.page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:60000});await person.page.locator('#loading').waitFor({state:'hidden'});}
async function selectProntera(person){await person.page.locator('#stages:not(.hidden)').waitFor();await person.page.locator('.stg-card[data-i="0"]').click();await person.page.locator('#stg-go').click();}
async function checkPages(page){
  const tabs=page.locator('#stg-pages button');
  const visible=page.locator('#stg-list .stg-card:visible');
  const selected=page.locator('#stg-list .sel:visible');
  const stages=await page.evaluate(()=>window.__captainTest.stages());
  const ids=()=>visible.evaluateAll((cards,stages)=>cards.map(card=>stages[card.dataset.i].id),stages);
  const current=async()=>stages[await selected.getAttribute('data-i')].id;
  assert.deepEqual(await tabs.allTextContents(),['第 1 章','第 2 章']);
  await page.locator('#stages .stages-window').evaluate(win=>Promise.all(win.getAnimations().map(a=>a.finished)));
  for(const tab of await tabs.all()){
    const box=await tab.boundingBox();
    assert.ok(box.width>=44&&box.height>=44&&box.x>=0&&box.x+box.width<=page.viewportSize().width,JSON.stringify(box));
  }
  const first=await ids();
  assert.equal(first.length,10);
  assert.equal(first.at(-1),'goblin_throne');
  await page.locator('#stg-list').evaluate(list=>list.scrollLeft=list.scrollWidth);
  await tabs.nth(1).tap();
  assert.equal(await tabs.nth(1).getAttribute('aria-current'),'page');
  assert.equal(await current(),'pyramid');
  assert.equal(await page.locator('#stg-list').evaluate(list=>list.scrollLeft),0);
  assert.equal(await page.locator('#stg-go').isDisabled(),true);
  assert.match(await page.locator('#stg-detail .stg-banner-text').innerText(),/金字塔/);
  const second=await ids();
  assert.deepEqual(second,['pyramid','orc_village','labyrinth','glast_heim','geffen_dungeon','clock_tower','biolab_b1','gl_knt01','gl_prison1']);
  assert.deepEqual([...first,...second],await page.evaluate(()=>window.__captainTest.soloOrder()));
  await visible.last().tap();
  assert.equal(await current(),'gl_prison1');
  await tabs.first().tap();
  assert.equal(await current(),'prontera');
  await tabs.nth(1).tap();
  assert.equal(await current(),'gl_prison1','remember the last card in the combined chapter');
  await visible.first().tap();
  await page.evaluate(()=>window.__captainTest.move(-1,0));
  assert.equal(await current(),'goblin_throne');
  await page.setViewportSize({width:568,height:320});
  assert.ok((await page.locator('#stg-detail').boundingBox()).height>=150);
  await page.waitForFunction(()=>{
    const list=document.getElementById('stg-list');
    const card=list.querySelector('.sel').getBoundingClientRect();
    const bounds=list.getBoundingClientRect();
    return card.top>=bounds.top&&card.bottom<=bounds.bottom;
  });
  await page.evaluate(()=>window.__captainTest.move(0,1));
  assert.equal(await current(),'pyramid');
  assert.equal(await selected.evaluate(card=>document.activeElement===card),true);
  await page.setViewportSize({width:390,height:844});
}
try{
  const chrome=process.env.CHROME_PATH??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:['--enable-unsafe-swiftshader','--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
  const a=await person('隊長測試甲'),b=await person('隊長測試乙',true);
  report.npcPositions=await Promise.all([a,b].map(person=>person.page.evaluate(()=>{const npc=window.__captainTest.lobby().npcs.find(value=>value.id==='captain');return{x:npc.x,y:npc.y};})));
  assert.deepEqual(report.npcPositions[0],report.npcPositions[1]);
  await talk(a);assert.equal(await a.page.locator('[data-captain-action="party"]').textContent(),'組隊');
  await a.page.screenshot({path:fileURLToPath(new URL('captain-menu-desktop.png',results)),animations:'disabled'});
  await a.page.locator('[data-captain-action="solo"]').click();await a.page.locator('#stages:not(.hidden)').waitFor();
  const catalog=await a.page.locator('.stg-card').evaluateAll(nodes=>nodes.map(node=>({index:node.dataset.i,locked:node.classList.contains('locked')})));
  assert.ok(catalog.some(stage=>stage.locked));
  await a.page.locator('.stg-card.locked').first().click();
  assert.equal(await a.page.locator('#stg-go').isDisabled(),true);
  await a.page.keyboard.press('Space');
  assert.equal(await a.page.locator('#stages').isVisible(),true);
  await a.page.locator('#stg-close').click();
  await a.page.evaluate(()=>window.__captainTest.originalSelector());
  assert.deepEqual(await a.page.locator('.stg-card').evaluateAll(nodes=>nodes.map(node=>({index:node.dataset.i,locked:node.classList.contains('locked')}))),catalog);await a.page.locator('#stg-close').click();report.sharedStageCatalogAndLocks=true;
  await talk(a);await a.page.locator('[data-captain-action="party"]').click();await a.page.locator('.standalone-party').waitFor();
  assert.equal(await a.page.locator('#npc-dialog .ro-title').textContent(),'組隊');
  await a.page.locator('[data-party-action="create"]').click();await a.page.locator('.party-members').waitFor();const code=await a.page.locator('#party-current-code').inputValue();
  await b.page.locator('#town-party').click();if(!await b.page.locator('.party-more').evaluate(node=>node.open))await b.page.locator('.party-more summary').click();await b.page.locator('#party-room-code').fill(code);await b.page.locator('[data-party-action="join"]').click();await b.page.locator('.party-members').waitFor();
  await a.page.locator('[data-party-action="ready"]').click();await a.page.locator('[data-party-action="close"]').click();
  await talk(a);await a.page.locator('[data-captain-action="solo"]').click();await a.page.locator('[data-captain-action="cancel-solo"]').waitFor();
  assert.equal(battle.rooms.get(code).members.size,2);await a.page.locator('[data-captain-action="cancel-solo"]').click();assert.equal(battle.rooms.get(code).members.size,2);
  await a.page.locator('[data-captain-action="solo"]').click();await a.page.locator('[data-captain-action="leave-solo"]').click();await a.page.locator('#stages:not(.hidden)').waitFor();
  await b.page.waitForFunction(()=>document.querySelectorAll('.party-members strong').length===1);assert.equal(battle.rooms.get(code).members.size,1);report.explicitLeaveAndKeptOtherMember=true;
  await a.page.keyboard.down('Space');
  await a.page.keyboard.down('Space');
  await a.page.keyboard.up('Space');
  assert.equal(await a.page.locator('#npc-dialog .diff').isVisible(),true,'holding Space must not confirm difficulty');
  assert.equal(await a.page.locator('[data-speed="2"]').count(),1);
  await a.page.locator('[data-speed="2"]').click();await a.page.locator('#npc-options button.primary').click();await a.page.waitForFunction(()=>window.__captainTest.world()?.southGateReturn,null,{timeout:60000});
  await a.page.evaluate(()=>window.__captainTest.freeze());assert.equal(await a.page.evaluate(()=>window.__captainTest.world().difficulty.pace),2);
  await a.page.keyboard.press('Escape');await a.page.locator('#pause:not(.hidden)').waitFor();assert.equal(await a.page.locator('#btn-quit').textContent(),'儲存並返回南門');await a.page.locator('#btn-quit').click();await backToTown(a);
  const saved=await a.page.evaluate(()=>window.__captainTest.saved());assert.ok(saved);report.soloDifficultyAndSaveReturn=true;
  await talk(a);await a.page.locator('[data-captain-action="solo"]').click();await selectProntera(a);await a.page.locator('#npc-options button').nth(1).click();
  await a.page.waitForFunction(()=>window.__captainTest.world()?.southGateReturn,null,{timeout:60000});assert.ok(await a.page.evaluate(time=>window.__captainTest.world().time>=time,saved.time));
  await a.page.locator('#loading').waitFor({state:'hidden'});
  await a.page.evaluate(()=>window.__captainTest.end(false));
  await a.page.locator('#gameover:not(.hidden)').waitFor();
  assert.equal(await a.page.locator('#btn-restart').textContent(),'返回南門');
  await a.page.keyboard.press('Space');
  assert.equal(await a.page.locator('#gameover').isVisible(),false);
  await backToTown(a);
  assert.equal(await a.page.evaluate(()=>window.__captainTest.saved()),null);report.resumeSettlementReturn=true;
  await b.page.locator('[data-party-action="leave"]').click();await b.page.locator('[data-party-action="close"]').click();
  await b.page.evaluate(()=>window.__captainTest.near());await b.page.waitForTimeout(100);await b.page.keyboard.press('Space');await b.page.locator('[data-captain-action="solo"]').waitFor();
  await b.page.screenshot({path:fileURLToPath(new URL('captain-menu-mobile.png',results)),animations:'disabled'});
  await b.page.setViewportSize({width:844,height:390});await b.page.screenshot({path:fileURLToPath(new URL('captain-menu-landscape.png',results)),animations:'disabled'});
  const dialog=await b.page.locator('#npc-dialog .ro-window').boundingBox();assert.ok(dialog.x>=0&&dialog.y>=0&&dialog.x+dialog.width<=844&&dialog.y+dialog.height<=390);report.touchAndSpaceInteraction=true;
  await b.page.setViewportSize({width:320,height:568});
  await b.page.locator('[data-captain-action="solo"]').tap();
  await checkPages(b.page);
  await b.page.locator('#stg-close').tap();
  report.mobileExpeditionPages=true;
  const story=await a.page.evaluate(()=>window.__captainTest.stages().find(stage=>stage.story||stage.storyOnly));
  const storyId=story.storyOnly?story.id:story.story;await a.page.evaluate(stage=>window.__captainTest.skipPrerequisite(stage),storyId);
  assert.equal(await a.page.evaluate(stage=>window.__captainTest.canSkip(stage),storyId),true);
  const before=await a.page.evaluate(()=>window.__captainTest.character());await talk(a);await a.page.locator('[data-captain-action="solo"]').click();
  const selected=a.page.locator('#stg-list .stg-card.sel:visible');
  assert.equal(await selected.getAttribute('data-i'),'0','new unlocks do not displace the last expedition');
  await a.page.locator(`.stg-card[data-i="${story.index}"]`).click();
  await a.page.keyboard.press('Space');
  assert.equal(await a.page.locator('#stages').isVisible(),true,'Space never plays or skips a required story');
  await a.page.locator('#stg-skip').click();await a.page.locator('#npc-options button.primary').click();
  await a.page.waitForTimeout(1200);
  if(await a.page.locator('#picker:not(.hidden)').isVisible())await a.page.keyboard.press('1');
  await a.page.waitForFunction(stage=>window.__captainTest.character().stagesCleared?.includes(stage),storyId);
  assert.equal(await a.page.evaluate(()=>!!document.querySelector('#south-gate-town')),true);const after=await a.page.evaluate(()=>window.__captainTest.character());
  assert.equal(after.level,before.level);assert.equal(after.exp,before.exp);report.storySkipSameRewardsNoExperience=true;
  await b.page.evaluate(stage=>window.__captainTest.skipPrerequisite(stage),storyId);await b.page.setViewportSize({width:390,height:844});
  await talk(b);await b.page.locator('[data-captain-action="solo"]').click();
  await b.page.locator('#stg-pages button').first().tap();
  await b.page.locator(`.stg-card[data-i="${story.index}"]`).click();
  await b.page.locator('#stg-story').click();await b.page.waitForFunction(()=>window.__captainTest.world()?.story&&window.__captainTest.world()?.southGateReturn,null,{timeout:60000});
  await b.page.evaluate(()=>window.__captainTest.end(false));await b.page.locator('#gameover:not(.hidden)').waitFor();await b.page.locator('#btn-restart').click();await backToTown(b);report.storyLaunchAndReturn=true;
  await a.page.locator('#town-exit').click();
  await a.page.locator('#btn-play').click();
  const plaza=async()=>{
    await a.page.waitForFunction(()=>window.__captainTest.lobby()?.map.name==='prontera_plaza');
    await a.page.locator('#loading').waitFor({state:'hidden'});
    await a.page.evaluate(()=>window.__captainTest.originalSelector());
  };
  await plaza();
  assert.equal(await selected.getAttribute('data-i'),'0','skipping a story did not start a battle');
  await a.page.locator('.stg-card[data-i="1"]').click();
  await a.page.keyboard.press('Space');
  await a.page.locator('#npc-dialog:not(.hidden) .diff').waitFor();
  await a.page.keyboard.press('Escape');
  await plaza();
  assert.equal(await selected.getAttribute('data-i'),'0','cancelled difficulty is not a played stage');
  await a.page.locator('.stg-card[data-i="1"]').click();
  await a.page.keyboard.press('Space');
  await a.page.locator('#npc-options button.primary').click();
  await a.page.waitForFunction(()=>window.__captainTest.world()?.stageId==='sewer');
  await a.page.locator('#loading').waitFor({state:'hidden'});
  await a.page.evaluate(()=>window.__captainTest.end(false));
  assert.equal(await a.page.locator('#btn-restart').textContent(),'返回角色');
  await a.page.keyboard.press('Space');
  await plaza();
  assert.equal(await selected.getAttribute('data-i'),'1','a lost battle still counts as the last expedition');
  report.spaceAndLastExpedition=true;

  await a.page.reload();
  await a.page.waitForFunction(()=>window.__captainTest&&!document.querySelector('#sp-play').disabled,null,{timeout:120000});
  const reopen=async(slot,mode)=>{
    await a.page.evaluate(([slot,mode])=>window.__captainTest.selectAfterReload(slot,mode),[slot,mode]);
    const index=await selected.getAttribute('data-i');
    await a.page.locator('#stg-close').click();
    return index;
  };
  assert.equal(await reopen(0,'late'),'10','open the page containing the last played expedition');
  assert.equal(await reopen(0),'1','remember the played stage after reload');
  assert.equal(await reopen(1),'0','another character keeps its own default');
  assert.equal(await reopen(0,'locked'),'0','ignore a stage locked again');
  assert.notEqual(await reopen(0,'quick'),'1','sewer is excluded from quick party');
  assert.equal(await reopen(0),'1','a filtered menu does not erase the remembered stage');
  report.expeditionPersistence=true;
  assert.deepEqual(report.errors,[]);report.ok=true;
}catch(error){report.ok=false;report.error=error.stack;console.error(error);report.debug=[];for(const [index,context]of (browser?.contexts()??[]).entries())for(const page of context.pages()){report.debug.push(await page.evaluate(()=>document.body.innerText.slice(-2500)).catch(()=>''));await page.screenshot({path:fileURLToPath(new URL(`failure-${index}.png`,results))}).catch(()=>{});}process.exitCode=1;}
finally{
  const closeBrowser=async()=>{
    if(!browser)return;
    await Promise.all(browser.contexts().map(context=>context.close()));
    await browser.close();
  };
  let timer;const closed=await Promise.race([closeBrowser().then(()=>true,()=>false),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),10000);})]);clearTimeout(timer);
  if(!closed)report.cleanupWarning='Browser transport teardown timed out after completed assertions';
  server.kill('SIGKILL');await battle.close();await bus.close();await writeFile(new URL('report.json',results),JSON.stringify(report,null,2));
}
process.stdout.write(JSON.stringify(report,null,2)+'\n',()=>process.exit(process.exitCode??0));
