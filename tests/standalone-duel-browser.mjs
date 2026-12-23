import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';
import {createPartyServer} from '../server/party-server.mjs';
import {townRealtimeFixture} from './fixtures/town-realtime.mjs';
const entryHidden=process.argv.includes('--entry-hidden');
const longName=process.argv.includes('--long-name'),combatFast=process.argv.includes('--combat-fast'),entryOnly=process.argv.includes('--entry-only')||entryHidden,invite=process.argv.includes('--invite')||entryHidden,bus=invite?await townRealtimeFixture():null;
const root=new URL('../',import.meta.url),results=new URL('../test-results/duel/',import.meta.url);await mkdir(results,{recursive:true});
const app=createPartyServer(),base=await app.listen();
const server=spawn('python3',['serve_local.py','--no-browser','--port','0','--party-server',base],{cwd:fileURLToPath(root)});
const url=await new Promise((resolve,reject)=>{let output='';server.stdout.on('data',d=>{output+=d;const m=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(m)resolve(m[0]);});server.once('error',reject);});
const main=await readFile(new URL('../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js',import.meta.url),'utf8');
const visibleProtocol=(await readFile(new URL('../ro-survivors-frontend-2026-12-02/standalone-duel-protocol.js',import.meta.url),'utf8')).replace('export const DUEL_UI_ENABLED=false;','export const DUEL_UI_ENABLED=true;');
const hook=`const duelGhostPlay=wU.prototype.play;wU.prototype.play=function(...args){window.__duelGhosts=(window.__duelGhosts??0)+1;return duelGhostPlay.apply(this,args);};Be.fpsCap=true;Be.fpsLimit=15;window.__duelTest={world:()=>W,lobby:()=>ce,pauseRender:()=>Es.ticker.stop(),resumeRender:()=>Es.ticker.start(),launch:()=>standalonePartyLaunch,snapshot:()=>JSON.stringify({characters:Tn(),pets:Ln(),perks:wa()}),make(index){const c={...OI(index?'mage':'swordsman'),id:crypto.randomUUID(),name:index&&${longName}?'WWWWWWWWWWWWWWWW':'決鬥測試'+index,slot:0,job:index?'mage':'swordsman',look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:60,jobLevel:50};io(c);rC(st(c.id));window.dispatchEvent(new Event('ro-local-save-imported'));}};`;
const fixture=`export async function createTownNetwork(o){queueMicrotask(()=>{o.onStatus('online');o.onCount(1);});return {online:true,sendMotion:async()=>true,sendLook:async()=>true,peer:()=>undefined,sendWhisper:async()=>({ok:false,reason:'missing'}),sendChat:async()=>({ok:true}),sendEmote:async()=>true,resync(){},async close(){}};}`;
const mainSource=combatFast?main.replace('skill:(cards,done)=>{','skill:(cards,done)=>{window.__duelChoose=()=>{game.choose(cards[0]);done();};').replace('chest:(cards,done)=>{','chest:(cards,done)=>{window.__duelChoose=()=>{game.chooseChest(cards[0]);done();};'):main;
const people=[],assets=new Map(),report={checks:[],errors:[]};let browser;
async function shot(page,name,size,force=false){if(combatFast&&!force)return;if(size)await page.setViewportSize(size);await page.waitForTimeout(250);await page.screenshot({path:fileURLToPath(new URL(name+'.png',results)),animations:'disabled'});}
const progress=page=>page.evaluate(()=>{const d=JSON.parse(sessionStorage.getItem('ro-survivors.duel-draft.v1'));return {skills:d?.skills??0,chests:d?.chests??0,ready:d?.ready??false,offer:d?.offer};});
async function choose(page,field){
 const before=(await progress(page))[field];
 for(let attempt=0;attempt<35;attempt++){await page.keyboard.press('1');await page.waitForTimeout(150);if((await progress(page))[field]===before+1)return;}
 throw Error('native choice did not advance '+field+' at '+before);
}
async function picks(page,field,to){if(combatFast){await page.evaluate(({field,to})=>{for(let i=0;i<21;i++){const d=JSON.parse(sessionStorage.getItem("ro-survivors.duel-draft.v1"));if(d[field]>=to)return;window.__duelChoose();}throw Error("native draft fixture exceeded twenty choices");},{field,to});return;}while((await progress(page))[field]<to)await choose(page,field);}
async function enter(page){await page.waitForFunction(()=>window.__duelTest&&!document.querySelector('#sp-play').disabled,null,{timeout:120000});await page.locator('#sp-play').click();await page.locator('#charselect:not(.hidden)').waitFor();await page.locator('#btn-town:not(:disabled)').click();}
try{
 const chrome=process.env.CHROME_PATH??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:['--enable-unsafe-swiftshader','--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
 for(let index=0;index<2;index++){
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'});await context.grantPermissions(['local-network-access']);const page=await context.newPage();page.on('console',m=>{if(m.type()==='error'&&/TypeError|ReferenceError|RangeError|SyntaxError/.test(m.text())){report.errors.push(m.text());console.error(m.text());}});page.on('pageerror',e=>{report.errors.push(e.stack);console.error(e.stack);});
  if(!entryHidden)await page.route('**/standalone-duel-protocol.js',r=>r.fulfill({contentType:'text/javascript',body:visibleProtocol}));
  await page.route('**/build/main-B5fPZH1M.js',r=>r.fulfill({contentType:'text/javascript',body:mainSource+hook}));if(!invite)await page.route('**/standalone-town-network.js',r=>r.fulfill({contentType:'text/javascript',body:fixture}));
  else{const town=JSON.parse(await readFile(new URL('../ro-survivors-frontend-2026-12-02/standalone-town-config.json',import.meta.url),'utf8'));town.room+='-direct-duel-'+process.pid;town.chatRelay={enabled:false};await page.route('**/standalone-town-config.json',r=>r.fulfill({json:town}));await page.route('**/vendor/supabase-client.js',r=>r.fulfill({contentType:'text/javascript',body:bus.vendorSource}));await page.route(url,async route=>{const response=await route.fetch(),headers={...response.headers()};headers['content-security-policy']=headers['content-security-policy'].replace("connect-src 'self'",`connect-src 'self' ${bus.address}`);await route.fulfill({response,headers});});}
  await page.route('**/assets/**',async route=>{const relative=decodeURIComponent(new URL(route.request().url()).pathname.split('/assets/')[1]??'');if(!relative||relative.split('/').includes('..'))return route.abort();try{if(!assets.has(relative))assets.set(relative,await readFile(new URL('../ro-survivors-frontend-2026-12-02/assets/'+relative,import.meta.url)));await route.fulfill({body:assets.get(relative),contentType:({png:'image/png',json:'application/json',mp3:'audio/mpeg',woff2:'font/woff2'})[relative.split('.').at(-1)]??'application/octet-stream'});}catch{await route.continue();}});
  await page.goto(url,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__duelTest&&!document.querySelector('#sp-play').disabled,null,{timeout:120000});await page.locator('#sp-play').click();await page.locator('#charselect:not(.hidden)').waitFor();await page.evaluate(i=>window.__duelTest.make(i),index);await page.locator('#btn-town').click();await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:30000});await page.locator('#loading').waitFor({state:'hidden',timeout:120000});if(!invite)await page.locator('#town-party').click();
  if(!invite){if(index===0)await page.locator('[data-party-action="create-duel"]').click();else{await page.locator('.party-more summary').click();await page.locator('#party-room-code').fill([...app.rooms.keys()][0]);await page.locator('[data-party-action="join"]').click();}
  await page.locator('.party-members').waitFor();}people.push({page,context,id:await page.evaluate(()=>window.__duelTest.lobby().myId),save:await page.evaluate(()=>window.__duelTest.snapshot())});console.log('Duel player',index+1,'joined');
 }
 const [a,b]=people;let room;
 if(entryHidden){
  for(const p of people)await p.page.locator('.town-player-name').filter({hasText:'決鬥測試'}).first().waitFor();
  for(const [label,size]of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}],['landscape',{width:844,height:390}]]){
   await a.page.setViewportSize(size);await a.page.evaluate(id=>window.__duelTest.lobby().openMenu({id}),b.id);
   assert.equal(await a.page.locator('[data-town-party="pvp-duel"]').count(),0);
   for(const action of ['invite','pvp'])assert.equal(await a.page.locator(`[data-town-party="${action}"]`).count(),1);
   await shot(a.page,'hidden-menu-'+label);await a.page.evaluate(()=>window.__duelTest.lobby().closeMenu());
   await a.page.locator('#town-party').click();assert.equal(await a.page.locator('[data-party-action="create-duel"]').count(),0);
   for(const action of ['create','create-pvp-1v1','create-pvp'])assert.equal(await a.page.locator(`[data-party-action="${action}"]`).count(),1);
   await shot(a.page,'hidden-selector-'+label);await a.page.locator('[data-party-action="close"]').click();
  }
  assert.equal(app.rooms.size,0);report.checks.push('production menus omit direct-duel creation and player invitation on desktop, portrait and landscape; co-op and the combined challenge remain');
 }else if(invite){
  for(const p of people)await p.page.locator('.town-player-name').filter({hasText:'決鬥測試'}).first().waitFor();
  for(const [label,size]of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}],['landscape',{width:844,height:390}]]){await a.page.setViewportSize(size);await a.page.evaluate(id=>window.__duelTest.lobby().openMenu({id}),b.id);await a.page.locator('[data-town-party="pvp-duel"]:not(:disabled)').waitFor();await shot(a.page,'menu-'+label);}
  await a.page.locator('[data-town-party="pvp-duel"]').click();await b.page.locator('[data-pvp-challenge="accept"]').waitFor();
  for(const [label,size]of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}],['landscape',{width:844,height:390}]])await shot(b.page,'invite-'+label,size);
  await a.page.setViewportSize({width:1280,height:900});await b.page.setViewportSize({width:1280,height:900});if(entryOnly){await b.page.locator('[data-pvp-challenge="decline"]').click();report.checks.push('duel and monster-transfer menu labels are distinct; declining the duel creates no room');assert.equal(app.rooms.size,0);}else{await b.page.locator('[data-pvp-challenge="accept"]').click();
  await a.page.waitForFunction(()=>window.__duelTest.world()?.pvp?.duel,null,{timeout:120000});room=[...app.rooms.values()][0];report.checks.push('clicking the selected town player sends a direct-duel invitation and accepting admits exactly those two players');}
 }else{
  room=[...app.rooms.values()][0];
  for(const [label,size]of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}],['landscape',{width:844,height:390}]])await shot(a.page,'room-'+label,size);
  await a.page.setViewportSize({width:1280,height:900});for(const p of people)await p.page.locator('[data-party-action="ready"]').click();await a.page.locator('[data-party-action="start"]:not(:disabled)').click();
 }
 if(!entryOnly){assert.equal(room.pvpRules,'duel');assert.equal(room.teamSize,1);
 for(const p of people)await p.page.waitForFunction(()=>window.__duelTest.world()?.pvp?.duel&&window.__duelTest.world()?.hand?.level?.length,null,{timeout:30000});
 console.log('Both duel drafts opened');
 assert.equal(room.pvp.view().startAt,null);for(const p of people)assert.equal(await p.page.locator('[data-duel-ready]').isDisabled(),true);
 await shot(a.page,'skill-desktop');await shot(a.page,'skill-mobile',{width:390,height:844});await shot(a.page,'skill-landscape',{width:844,height:390});await a.page.setViewportSize({width:1280,height:900});
 await Promise.all(people.map(p=>picks(p.page,'skills',5)));const savedOffer=(await progress(a.page)).offer;console.log('Both players chose five skills');
 await b.page.evaluate(()=>window.__duelTest.pauseRender());await a.page.bringToFront();await a.page.reload({waitUntil:'domcontentloaded'});await enter(a.page);await a.page.waitForFunction(()=>window.__duelTest.world()?.pvp?.duel&&window.__duelTest.world()?.hand?.level?.length,null,{timeout:120000});await b.page.evaluate(()=>window.__duelTest.resumeRender());assert.equal((await progress(a.page)).skills,5);assert.deepEqual((await progress(a.page)).offer,savedOffer);report.checks.push('refresh restores the original character, five completed choices and the same unselected offer');
 await Promise.all(people.map(p=>picks(p.page,'skills',20)));for(const p of people)assert.equal((await progress(p.page)).chests,0);assert.equal(room.pvp.view().startAt,null);
 await shot(a.page,'chest-desktop');await shot(a.page,'chest-mobile',{width:390,height:844});await shot(a.page,'chest-landscape',{width:844,height:390});await a.page.setViewportSize({width:1280,height:900});
 await Promise.all(people.map(p=>picks(p.page,'chests',20)));for(const p of people)await p.page.locator('[data-duel-ready]:not(:disabled)').waitFor();
 report.checks.push('both clients make exactly 20 native skill choices and 20 native chest choices; no automatic draft deadline, monsters or combat before ready');
 for(const [label,size]of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}],['landscape',{width:844,height:390}]])await shot(a.page,'ready-'+label,size);await a.page.setViewportSize({width:1280,height:900});
 await a.page.locator('[data-duel-ready]').click();await a.page.waitForTimeout(300);assert.equal(room.pvp.view().startAt,null);await b.page.locator('[data-duel-ready]').click();
 for(const p of people)await p.page.waitForFunction(()=>window.__duelTest.world()?.coop?.started,null,{timeout:20000});
 report.checks.push('one ready player cannot start; the server starts after both are ready and a three-second countdown');
 for(const p of people)assert.equal(await p.page.evaluate(()=>window.__duelTest.world().enemies.length),1,'the only target is the opposing character');
 await b.page.evaluate(()=>{const g=window.__duelTest.world();window.__duelDamage=g.damageEnemy;g.updateRunWeapons=()=>{};g.damageEnemy=()=>{};g.killEnemy=()=>{};g.updateEnemies=()=>{};});
 const before=room.pvp.view().players.find(p=>p.team===1).hp;
 await a.page.evaluate(()=>{const g=window.__duelTest.world(),e=g.enemies[0];g.player.x=e.x-35;g.player.y=e.y;});
 await a.page.waitForFunction(()=>{const g=window.__duelTest.world();return g.dmgLog.size>0;},null,{timeout:15000});
 for(let i=0;i<100&&room.pvp.view().players.find(p=>p.team===1).hp>=before;i++)await a.page.waitForTimeout(100);
 assert.ok(room.pvp.view().players.find(p=>p.team===1).hp<before);assert.ok(await b.page.evaluate(()=>window.__duelGhosts>0),'the opponent receives native skill visuals');report.checks.push('native automatic attacks and chosen skills hit the visible opposing character, replay native skill visuals and reduce shared server HP');
 await a.page.evaluate(()=>{const g=window.__duelTest.world();g.updateRunWeapons=()=>{};});
 if(combatFast){
  await a.page.evaluate(()=>{const g=window.__duelTest.world();g.damageEnemy=()=>{};g.killEnemy=()=>{};g.updateEnemies=()=>{};});
  for(const p of people)await p.page.evaluate(()=>{const g=window.__duelTest.world();g.updateRunWeapons=()=>{};g.buffs.clear();g.stats.flee=g.stats.armor=g.stats.damageReduction=g.stats.regen=g.stats.regen5=g.stats.regenStill=g.stats.regenMoving=0;g.stats.endureReflect=0;});
  await a.page.evaluate(()=>{const g=window.__duelTest.world(),e=g.enemies[0];g.player.x=e.x-20;g.player.y=e.y;});await a.page.waitForTimeout(250);
  if(longName){for(const [label,size]of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}],['landscape',{width:844,height:390}]]){await shot(a.page,'long-battle-'+label,size,true);const measure=await a.page.locator('#pvp-scoreboard [role="status"]').evaluate(el=>({text:el.textContent,client:el.clientWidth,scroll:el.scrollWidth}));assert.ok(measure.text.includes('WWWWWWWWWWWWWWWW'));assert.ok(measure.scroll<=measure.client+1,JSON.stringify({label,measure}));}await a.page.setViewportSize({width:1280,height:900});report.checks.push('a legal sixteen-character wide English name wraps inside desktop, portrait and landscape status panels');}
  await b.page.evaluate(()=>window.__duelTest.world().raiseBastion(1,30));
  for(let i=0;i<100&&!(room.pvp.view().players[1].shieldHp>0);i++)await a.page.waitForTimeout(20);
  const shield=room.pvp.view().players[1].shieldHp,hp=room.pvp.view().players[1].hp;assert.ok(shield>0);
  await shot(b.page,'shield-desktop',{width:1280,height:900},true);await shot(b.page,'shield-mobile',{width:390,height:844},true);await b.page.setViewportSize({width:1280,height:900});
  let n=room.pvp.view().players[0].seq+1000;await a.page.evaluate(seq=>window.__duelTest.launch().client.sendPvp({t:'duelHit',seq,damage:5,control:0,slow:0}),n);
  for(let i=0;i<100&&room.pvp.view().players[1].shieldHp>=shield;i++)await a.page.waitForTimeout(20);
  assert.ok(room.pvp.view().players[1].shieldHp<shield);assert.equal(room.pvp.view().players[1].hp,hp);assert.ok(await b.page.evaluate(()=>window.__duelTest.world().bastion.absorbed>0));
  await b.page.evaluate(()=>{const g=window.__duelTest.world();g.bastion.dome.dispose();g.bastion=null;g.stats.ext.meleeReflect=.5;});
  for(let i=0;i<100&&room.pvp.view().players[1].shieldHp>0;i++)await a.page.waitForTimeout(20);
  const ownHP=room.pvp.view().players[0].hp;n=room.pvp.view().players[0].seq+1000;await a.page.evaluate(seq=>window.__duelTest.launch().client.sendPvp({t:'duelHit',seq,damage:100,control:0,slow:0}),n);
  for(let i=0;i<100&&room.pvp.view().players[1].reactedTo!==n;i++)await a.page.waitForTimeout(20);
  assert.equal(room.pvp.view().players[1].reactedTo,n);assert.ok(room.pvp.view().players[0].hp<ownHP,'native High Orc reflection returns damage through the server');
  const damaged=room.pvp.view().players[1].hp;await b.page.evaluate(()=>window.__duelTest.world().healPlayer(8));
  for(let i=0;i<100&&room.pvp.view().players[1].hp<=damaged;i++)await a.page.waitForTimeout(20);
  assert.ok(Math.abs(room.pvp.view().players[1].hp-damaged-4)<.01,'native healing has one half-strength server receipt');
  // Phendark's card treats the opposing player as Demi-Human.
  const strike=async drain=>{
    const [enemy,own]=room.pvp.view().players.map(p=>p.hp);
    await b.page.evaluate(drain=>{
      const g=window.__duelTest.world();
      g.stats.lifesteal=0;g.stats.ext.hunterFlyChance=0;g.stats.ext.humanDrain=drain;
      window.__duelDamage(g.enemies[0],400,{src:'atk_sword'});
    },drain);
    for(let i=0;i<100&&room.pvp.view().players[0].hp>=enemy;i++)await a.page.waitForTimeout(20);
    // The heal follows the hit on the same socket. Allow it to arrive before comparing.
    await a.page.waitForTimeout(200);
    const [hit,healed]=room.pvp.view().players.map(p=>p.hp);
    return {hit:enemy-hit,healed:healed-own};
  };
  const plain=await strike(0),drained=await strike(.01);
  assert.ok(plain.hit>0&&drained.hit>0,JSON.stringify({plain,drained}));
  assert.equal(plain.healed,0);
  assert.ok(drained.healed>0,JSON.stringify({plain,drained}));
  report.checks.push('Phendark drains HP from a melee hit on the opposing player through the server');
  // The server applies the dragon cards, so the client only has to say which hits are magic.
  const handle=room.pvp.handle,magic=[];
  room.pvp.handle=(member,packet)=>{if(member.mid===room.pvp.view().players[1].mid&&packet.t==='duelHit')magic.push(packet.magic===true);return handle(member,packet);};
  await b.page.evaluate(()=>{const g=window.__duelTest.world();for(const src of ['firebolt','atk_sword'])window.__duelDamage(g.enemies[0],1,{src});});
  for(let i=0;i<100&&magic.length<2;i++)await a.page.waitForTimeout(20);
  room.pvp.handle=handle;
  assert.deepEqual(magic,[true,false]);
  report.checks.push('the client marks magic hits for the dragon cards');
  report.checks.push('native Bastion absorbs damage without losing HP, High Orc reflects once through the journal, and native Heal receives exactly one scaled acknowledgement');
 }

 await shot(a.page,'battle-desktop');await shot(a.page,'battle-mobile',{width:390,height:844});await shot(a.page,'battle-landscape',{width:844,height:390});
 assert.deepEqual(await Promise.all(people.map(p=>p.page.evaluate(()=>window.__duelTest.snapshot()))),people.map(p=>p.save));report.checks.push('all 40 choices and combat leave characters, pets and account perks unchanged');
 // Keep pending native area pulses from ending this controlled fixture during reload.
 await a.page.evaluate(()=>{const g=window.__duelTest.world();g.damageEnemy=()=>{};g.killEnemy=()=>{};g.updateEnemies=()=>{};});
 const hpBeforeReload=room.pvp.view().players[0].hp;
 await b.page.evaluate(()=>window.__duelTest.pauseRender());await a.page.reload({waitUntil:'domcontentloaded'});await enter(a.page);await a.page.waitForFunction(()=>window.__duelTest.world()?.coop?.started&&window.__duelTest.world().state==='playing',null,{timeout:30000});
 await b.page.evaluate(()=>window.__duelTest.resumeRender());assert.equal((await progress(a.page)).skills,20);assert.equal((await progress(a.page)).chests,20);assert.equal((await progress(a.page)).ready,true);assert.ok(room.pvp.view().players[0].hp<=hpBeforeReload+.01);assert.equal(await a.page.evaluate(()=>window.__duelTest.world().hand),null);
 report.checks.push('refresh during combat restores the complete locked build and server HP without another draft');
 for(let round=0;round<12&&!room.pvp.view().result;round++){const own=room.pvp.view().players[0];await a.page.evaluate(seq=>window.__duelTest.launch().client.sendPvp({t:'duelHit',seq,damage:1e9,control:0,slow:0}),own.seq+1000);await a.page.waitForTimeout(1100);}
 assert.equal(room.pvp.view().result?.winner,0);for(const p of people)await p.page.getByText('決鬥結算',{exact:true}).waitFor();
 await shot(a.page,'result-desktop',{width:1280,height:900});await shot(a.page,'result-mobile',{width:390,height:844});
 for(const p of people){await p.page.getByRole('button',{name:'返回南門',exact:true}).click();await p.page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:30000});}
 assert.deepEqual(await Promise.all(people.map(p=>p.page.evaluate(()=>window.__duelTest.snapshot()))),people.map(p=>p.save));report.checks.push('both clients receive the same defeat result, return to town and keep permanent saves unchanged');
 }
 assert.deepEqual(report.errors,[]);report.ok=true;
}catch(e){report.failure=e.stack;report.clients=await Promise.all(people.map(p=>p.page.evaluate(()=>{const g=window.__duelTest?.world();return {state:g?.state,hand:g?.hand,coop:g?.coop&&{me:g.coop.me,online:g.coop.link.online,started:g.coop.started},draft:sessionStorage.getItem('ro-survivors.duel-draft.v1'),picker:document.querySelector('#picker')?.className};}).catch(e=>({error:e.message}))));report.state=[...app.rooms.values()].map(r=>r.pvp?.view());console.error(e.stack);for(const [i,p]of people.entries())await p.page.screenshot({path:fileURLToPath(new URL('failure-'+i+'.png',results))}).catch(()=>{});process.exitCode=1;}
finally{await writeFile(new URL('report.json',results),JSON.stringify(report,null,2));await browser?.close();server.kill('SIGTERM');await app.close();await bus?.close();}
console.log(JSON.stringify(report,null,2));
