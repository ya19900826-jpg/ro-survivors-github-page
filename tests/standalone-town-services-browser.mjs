import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createTownRoomService} from '../services/town-rooms/server.mjs';
import {townRealtimeFixture} from './fixtures/town-realtime.mjs';
import {TOWN_ARRIVAL,TOWN_GATE_DX} from '../ro-survivors-frontend-2026-12-02/standalone-town-services.js';

// Open and close each service panel without leaving the online south gate.
const root=new URL('../',import.meta.url),results=new URL('../test-results/town-services/',import.meta.url);await mkdir(results,{recursive:true});
const bus=await townRealtimeFixture();
const rooms=await createTownRoomService({passwordIterations:1000,messageInterval:0});
const roomsUrl=`ws://127.0.0.1:${(await rooms.listen()).port}/town-rooms/v1`;
const server=spawn('python3',['serve_local.py','--no-browser','--port','0','--rooms-url',roomsUrl],{cwd:fileURLToPath(root)});
const url=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Server startup timeout')),10000);server.stdout.on('data',chunk=>{output+=chunk;const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0]);}});server.once('error',reject);});
const main=await readFile(new URL('../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js',import.meta.url),'utf8');
const town=JSON.parse(await readFile(new URL('../ro-survivors-frontend-2026-12-02/standalone-town-config.json',import.meta.url),'utf8'));town.room+='-services-'+crypto.randomUUID().slice(0,8);town.chatRelay.enabled=false;
const hook=`
window.__servicesTest={lobby:()=>ce,world:()=>W,
  seedSmith(){
    const stash=Pt();
    for(const [uid,itemId,refine] of [['first',1105,0],['second',1105,0],['risky',2303,4]]){
      stash.inventory.push({...Lh(itemId,1),uid,quality:4,tier:3,ilvl:40,refine,affixes:[]});
    }
    stash.materials[Ut.phracon]=2;
    stash.materials[Ut.emveretarcon]=1;
    Yo(stash);
  },
  smithSave(){
    const {inventory,materials}=Pt();
    return [inventory.find(item=>item.uid==='second').refine,inventory.some(item=>item.uid==='risky'),
      materials[Ut.phracon]??0,materials[Ut.emveretarcon]??0];
  },
  smithGamepadRows:()=>xT(document.getElementById('smith-list')).map(row=>row.dataset.uid),
  freeze(){W.god=true;W.spawn=()=>{};for(const weapon of W.weapons)weapon.timer=99999;},
  end(win){if(W.story){W.story.destroy();W.story=null;}W.events.onGameOver(win);},
  make(name){const c={...OI('swordsman'),id:crypto.randomUUID(),name,slot:0,job:'swordsman',look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:1,jobLevel:1};
    const originalScore=hl;
    hl=character=>character.id===c.id&&this.gs!=null?this.gs:originalScore(character);
    io(c);window.dispatchEvent(new Event('ro-local-save-imported'));},
  // Stand at an arrival point: fx, fy from -0.5 to 0.5 across the arrival spread.
  arrive(fx,fy){
    const arrival=${JSON.stringify(TOWN_ARRIVAL)};
    ce.player.x=ce.center.x+(${TOWN_GATE_DX}+arrival.x+fx*arrival.spreadX)*ta;
    ce.player.y=ce.center.y+(arrival.y+fy*arrival.spreadY)*ta;
    ce.movePath=null;
  },
  middle(){const find=id=>ce.npcs.find(value=>value.id===id);return{x:(find('chronicle').x+find('captain').x)/2,y:find('stylist').y};},
  near(id){const npc=ce.npcs.find(value=>value.id===id),middle=this.middle().x;ce.player.x=npc.x+Math.sign(middle-npc.x)*96;ce.player.y=npc.y+64;ce.movePath=null;},
  npcs:()=>ce.npcs.map(npc=>({id:npc.id,x:npc.x,y:npc.y,label:npc.label.textContent}))
};`;
// The overlay each NPC opens and the control that closes it again.
const PANELS={
  postman:['#mailbox','#mb-close'],
  vendor:['#shop','#shop-close'],armory:['#npc-dialog','#npc-options button:last-child'],smith:['#smith','#smith-close'],
  jeweler:['#jeweler','#jw-close'],chronicle:['#chronicle','#chr-close'],petkeeper:['#petkeeper','#pk-close'],
  presets:['#presets','#ps-close'],stylist:['#stylist','#st-close'],librarian:['#wiki','#wk-close'],
  festival:['#festival','#festival-close'],event:['#special-dungeons','#sd-close'],
};
// The battle NPCs start their stage from here and their settlement comes back here.
const BATTLES={festival:['#festival','#festival-play'],event:['#special-dungeons','#sd-go']};
async function verifySmith(page){
  const rows=page.locator('#smith-list .cand'),go=page.locator('#smith-go');
  const save=()=>page.evaluate(()=>window.__servicesTest.smithSave());
  const order=()=>rows.evaluateAll(nodes=>nodes.map(node=>node.dataset.uid).filter(uid=>uid!=='risky'));
  assert.deepEqual(await order(),['first','second']);
  assert.deepEqual(await page.evaluate(()=>window.__servicesTest.smithGamepadRows()),await rows.evaluateAll(nodes=>nodes.map(node=>node.dataset.uid)));
  // Check node identity instead of wall time, which varies by test machine.
  const untouched=await page.locator('#smith-list [data-uid="first"]').elementHandle();
  await page.locator('#smith-list [data-uid="second"] .cand-info b').click();
  assert.equal(await page.locator('#smith-target').inputValue(),'4');
  assert.ok(await page.locator('#smith-auto').isEnabled());
  assert.ok(await untouched.evaluate(node=>node.isConnected),'selecting a piece keeps the list');
  await go.click();
  assert.ok(await untouched.evaluate(node=>node.isConnected),'refining keeps unrelated rows');
  assert.deepEqual(await order(),['second','first'],'higher GS moves the piece above its former tie');
  assert.match(await page.locator('#smith-list .sel .cand-info b').textContent(),/^\+1 /);
  assert.equal(await page.locator('#smith-list .sel .gs b').textContent(),await page.locator('#smith-detail .gs b').textContent());
  assert.deepEqual(await save(),[1,true,1,1]);
  await page.locator('#smith-filters [data-f="armor"] small').click();
  await go.click(); // The selected weapon is still in the detail panel.
  assert.deepEqual(await save(),[2,true,0,1]);
  assert.ok(await go.isDisabled());
  assert.ok(await page.locator('#smith-auto').isDisabled());
  await page.locator('#smith-list [data-uid="risky"]').click();
  await go.click();
  assert.deepEqual(await save(),[2,true,0,1],'confirmation must precede spending ore');
  await page.locator('#npc-options button.primary').evaluate(button=>{
    const random=Math.random;
    try{Math.random=()=>0.999;button.click();}finally{Math.random=random;}
  });
  assert.deepEqual(await save(),[2,false,0,0]);
  assert.ok(await page.locator('#smith-detail .ref-result.fail').isVisible());
  assert.ok(await page.locator('#smith-filters [data-f="armor"]').isDisabled());
  assert.ok(await page.locator('#smith-list .empty-note').isVisible());
  await page.locator('#smith-filters [data-f="all"]').click();
  assert.equal(await rows.count(),2);
  assert.match(await rows.first().locator('.cand-info b').textContent(),/^\+2 /);
}
const report={errors:[],opened:[]};let browser;
async function selectCharacter(options){
  const context=await browser.newContext({...options,serviceWorkers:'block'});await context.grantPermissions(['local-network-access']);
  const page=await context.newPage();page.on('pageerror',error=>report.errors.push(error.message));
  page.on('console',message=>{if(message.type()==='warning'&&message.text().includes('Sprite no extraído'))report.errors.push(message.text());});
  await page.route('**/build/main-B5fPZH1M.js',route=>route.fulfill({contentType:'text/javascript',body:main+hook}));
  await page.route('**/vendor/supabase-client.js',route=>route.fulfill({contentType:'text/javascript',body:bus.vendorSource}));
  await page.route('**/standalone-town-config.json',route=>route.fulfill({json:{...town,roomsUrl}}));
  await page.route(url,async route=>{const response=await route.fetch(),headers={...response.headers()};headers['content-security-policy']=headers['content-security-policy'].replace("connect-src 'self'",`connect-src 'self' ${bus.address}`);await route.fulfill({response,headers});});
  await page.goto(url);await page.waitForFunction(()=>window.__servicesTest&&!document.querySelector('#sp-play').disabled,null,{timeout:120000});
  await page.locator('#sp-play').click();await page.locator('#charselect:not(.hidden)').waitFor();await page.evaluate(()=>window.__servicesTest.make('南門服務測試'));
  return page;
}

async function checkChatControls(page,keyboard=0){
  const blocked=await page.evaluate(kb=>{
    const selectors=['#town-room-open','#town-character','#town-party','#town-exit','#town-quick','#town-quick-pvp','#chat-input','#chat-emote'];
    if(!kb)selectors.push('#chat-toggle','#lobby-prompt');
    if(innerHeight-kb>=250)selectors.push('#chat-tabs .general','#chat-tabs .whisper');
    if(!document.querySelector('#emote-panel').classList.contains('hidden'))selectors.push('#emote-panel .emote-cell');
    return selectors.filter(selector=>{
      const node=document.querySelector(selector),r=node?.getBoundingClientRect();
      return !r?.width||r.top<0||r.bottom>innerHeight-kb||!node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    });
  },keyboard);
  const {width,height}=page.viewportSize();
  assert.deepEqual(blocked,[],`controls must be tappable at ${width}×${height} with keyboard height ${keyboard}`);
}

async function verifyMobileChat(){
  const page=await selectCharacter({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  // Opening chat in the fountain plaza first leaves a top offset on the shared panel.
  await page.locator('#btn-play').tap();
  await page.locator('#lobby-town').waitFor();
  await page.locator('#loading').waitFor({state:'hidden'});
  await page.locator('#chat-toggle').tap();
  await page.locator('#lobby-chat').waitFor();
  await page.locator('#lobby-town').tap();
  await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:60000});
  await page.locator('#loading').waitFor({state:'hidden'});
  await page.evaluate(()=>window.__servicesTest.near('armory'));
  const prompt=page.locator('#lobby-prompt'),input=page.locator('#chat-input');
  await prompt.waitFor();
  await page.locator('#chat-toggle').tap();
  await page.evaluate(()=>{
    const chat=window.__servicesTest.lobby().chat;
    for(let i=0;i<8;i++)chat.system('聊天版面測試 '+i);
  });
  for(const [width,height,keyboard] of [[390,844,360],[320,568,260],[320,480,244],[568,320,192],[640,320,192],[667,375,219],[844,390,220]]){
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const chat=await page.locator('#lobby-chat').boundingBox(),talk=await prompt.boundingBox();
    assert.ok(chat.y+chat.height<=talk.y,'NPC talk prompt stays below the chat');
    await checkChatControls(page);
    await page.locator('#chat-emote').tap();
    await checkChatControls(page);
    await page.locator('#chat-emote').tap();
    await input.tap();
    await page.locator('#lobby-chat').evaluate((node,kb)=>node.style.setProperty('--kb',kb+'px'),keyboard);
    await checkChatControls(page,keyboard);
    await page.locator('#chat-emote').tap();
    await checkChatControls(page,keyboard);
    await page.locator('#chat-emote').tap();
    await input.blur();
    await page.locator('#lobby-chat').evaluate(node=>node.style.removeProperty('--kb'));
  }
  await page.setViewportSize({width:390,height:844});
  await input.fill('先去找武器商人');
  await prompt.tap();
  await page.locator('#npc-dialog:not(.hidden)').waitFor();
  assert.ok(await page.locator('#lobby-chat').isHidden());
  await page.locator('#npc-options button:last-child').tap();
  await input.waitFor();
  assert.equal(await input.inputValue(),'先去找武器商人','talking to an NPC preserves the draft');
  // The room controls must take priority over a previously expanded public chat.
  await page.locator('#town-room-open').tap();
  const form=page.locator('.town-room-form-overlay');
  await form.getByLabel('聊天室名稱',{exact:true}).fill('南門版面測試');
  assert.ok(await input.isHidden());
  await form.getByRole('button',{name:'開啟聊天室',exact:true}).tap();
  await page.locator('.town-room-panel').waitFor();
  assert.ok(await input.isHidden()&&await page.locator('#chat-toggle').isHidden());
  await page.locator('#town-room-settings').tap();
  await form.getByRole('button',{name:'取消',exact:true}).tap();
  assert.ok(await input.isHidden(),'room still owns input when settings close');
  await page.locator('#town-room-leave').tap();
  await input.waitFor();
  assert.equal(await input.inputValue(),'先去找武器商人','room actions preserve the public draft');
  await page.locator('#chat-toggle').tap();
  await prompt.tap();
  await page.locator('#npc-options button:last-child').tap();
  await page.locator('#chat-toggle').waitFor();
  assert.ok(await input.isHidden(),'closing an overlay keeps a collapsed chat collapsed');
  await page.evaluate(()=>window.__servicesTest.near('postman'));
  await page.waitForFunction(()=>window.__servicesTest.lobby().near?.id==='postman');
  await prompt.tap();
  await page.locator('#mailbox:not(.hidden)').waitFor();
  await page.locator('#mb-read .mb-body').waitFor();
  await page.locator('#mb-list .mb-row').last().tap();
  await page.screenshot({path:fileURLToPath(new URL('mail-mobile.png',results)),animations:'disabled'});
  await page.locator('#mb-close').tap();
  await prompt.waitFor();
  await page.context().close();
  report.mobileChat=true;
}
try{
  const chrome=process.env.CHROME_PATH??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:['--enable-unsafe-swiftshader','--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
  await verifyMobileChat();
  const page=await selectCharacter({viewport:{width:1280,height:900},locale:'zh-TW'});
  await page.locator('#btn-town').click();
  await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:60000});await page.locator('#loading').waitFor({state:'hidden'});
  await page.locator('[data-town-service]').first().waitFor();
  const kafraAlert=page.locator('[data-town-service="presets"] .npc-alert');
  await kafraAlert.locator('.emote-loop > span').waitFor();
  // No talk prompt at either corner of the arrival spread.
  for(const [name,fx,fy]of [['north-west',-0.5,-0.5],['south-east',0.5,0.5]]){
    await page.evaluate(([fx,fy])=>window.__servicesTest.arrive(fx,fy),[fx,fy]);await page.waitForTimeout(400);
    report[`prompt-${name}`]=await page.evaluate(()=>!!window.__servicesTest.lobby().near);
    assert.equal(report[`prompt-${name}`],false,`no talk prompt at the ${name} arrival corner`);
    await page.screenshot({path:fileURLToPath(new URL(`arrival-${name}.png`,results)),animations:'disabled'});
  }
  await page.evaluate(()=>window.__servicesTest.arrive(0,0));await page.waitForTimeout(300);
  report.npcs=await page.evaluate(()=>window.__servicesTest.npcs());
  assert.deepEqual(report.npcs.map(npc=>npc.id).sort(),['armory','captain','chronicle','event','festival','jeweler','librarian','petkeeper','postman','presets','smith','stylist','vendor','xmas']);
  // East and west arcs mirror each other across the gate path.
  const at=Object.fromEntries(report.npcs.map(npc=>[npc.id,npc])),axis=(at.chronicle.x+at.captain.x)/2;
  for(const [west,east]of [['chronicle','captain'],['petkeeper','smith'],['stylist','jeweler'],['presets','vendor'],['librarian','armory']]){
    assert.ok(Math.abs((axis-at[west].x)-(at[east].x-axis))<1&&Math.abs(at[west].y-at[east].y)<1,`${west} mirrors ${east}`);
  }
  assert.equal(await page.locator('#south-gate-town').getAttribute('data-players'),'1','NPCs are scenery, not players');
  await page.screenshot({path:fileURLToPath(new URL('south-gate-services.png',results)),animations:'disabled'});
  for(const [id,[panel,close]]of Object.entries(PANELS)){
    if(id==='smith')await page.evaluate(()=>window.__servicesTest.seedSmith());
    if(id==='postman'){
      // From the arrival point, follow the name label to the postman.
      await page.locator('[data-town-service="postman"] .npc-alert').waitFor();
    }else if(id==='event'){
      // Approach the dungeon from the gate path, past the festival host.
      await page.evaluate(([x,y])=>{
        const lobby=window.__servicesTest.lobby();
        lobby.player.x=x;lobby.player.y=y;lobby.movePath=null;
      },[axis,at.festival.y]);
      await page.waitForTimeout(300);
      await page.screenshot({path:fileURLToPath(new URL('south-gate-wall.png',results)),animations:'disabled'});
    }else{
      await page.evaluate(id=>window.__servicesTest.near(id),id);await page.waitForTimeout(150);
    }
    await page.locator(`[data-town-service="${id}"]`).click();
    await page.locator(`${panel}:not(.hidden)`).waitFor({timeout:20000});
    if(id==='postman'){
      assert.equal(await page.locator('#mb-support').count(),0,'guests see public notices only');
      assert.equal(await page.locator('#mailbox .ro-title').textContent(),'郵差');
      const rows=page.locator('#mb-list .mb-row'),alert=page.locator('[data-town-service="postman"] .npc-alert');
      await page.locator('#mb-read .mb-body').waitFor();
      assert.ok(await rows.count()>=2);
      assert.equal(await page.locator('#mb-list .mb-tag').count(),await rows.count()-1,'only the displayed letter is read');
      assert.ok(await alert.isVisible());
      assert.ok(await page.locator('#mb-claim').isHidden() && await page.locator('#mb-delete').isVisible());
      await page.screenshot({path:fileURLToPath(new URL('mail-unread.png',results)),animations:'disabled'});
      for(const row of (await rows.all()).slice(1))await row.click();
      assert.equal(await alert.count(),0);
      const deleted=await page.locator('#mb-list .sel').getAttribute('data-id');
      await page.locator('#mb-delete').click();
      await page.locator('#npc-options button:first-of-type').click();
      assert.ok(await page.locator(`#mb-list [data-id="${deleted}"]`).isVisible());
      await page.locator('#mb-delete').click();
      await page.locator('#npc-options button.primary').click();
      assert.equal(await page.locator(`#mb-list [data-id="${deleted}"]`).count(),0);
      report.deletedLetter=deleted;
    }
    if(id==='presets'){
      assert.equal(await kafraAlert.count(),0,'talking clears the alert before saving or loading');
      await page.locator("#ps-list [data-save='4']:enabled").click();
      await page.locator("#ps-list [data-load='4']:enabled").waitFor();
      assert.equal(await page.locator('#ps-list [data-save]').count(),5);
    }
    if(id==='armory')assert.ok((await page.locator('#npc-dialog .ro-title').textContent()).length>0);
    if(id==='smith')await verifySmith(page);
    await page.screenshot({path:fileURLToPath(new URL(`panel-${id}.png`,results)),animations:'disabled'});
    await page.locator(close).click();await page.locator(panel).waitFor({state:'hidden'});
    if(id==='postman'){
      assert.equal(await page.locator('[data-town-service="postman"] .npc-alert').count(),0);
      assert.equal(await page.evaluate(()=>window.__servicesTest.lobby().near?.id),'postman','the next talk prompt still targets the postman');
    }
    assert.equal(await page.evaluate(()=>!!document.querySelector('#south-gate-town[data-connection="online"]')),true,`${id} keeps the south gate open`);
    report.opened.push(id);
  }
  for(const [id,[panel,go]]of Object.entries(BATTLES)){
    await page.evaluate(id=>window.__servicesTest.near(id),id);await page.waitForTimeout(150);
    if(id==='festival'){
      await page.evaluate(()=>window.__servicesTest.gs=299);
      await page.locator('[data-town-service="festival"]').click();
      await page.locator(go).click();
      assert.match(await page.locator('#npc-dialog:not(.hidden) #npc-text').textContent(),/300.*299/);
      assert.equal(await page.locator('#npc-dialog .diff').count(),0);
      await page.locator('#npc-options button.primary').click();
      await page.evaluate(()=>window.__servicesTest.gs=300);
    }
    await page.locator(`[data-town-service="${id}"]`).click();await page.locator(`${panel}:not(.hidden)`).waitFor({timeout:20000});
    await page.locator(go).click();
    // Louyang asks for a difficulty first; the arena starts straight away.
    const started=page.waitForFunction(()=>window.__servicesTest.world()?.southGateReturn,null,{timeout:60000});
    const dialog=page.locator('#npc-dialog:not(.hidden) #npc-options button.primary');
    await Promise.race([started,dialog.waitFor({timeout:60000}).then(()=>dialog.click())]);
    await started;report[`${id}Stage`]=await page.evaluate(()=>window.__servicesTest.world().stage?.id??window.__servicesTest.world().stageId??null);
    if(id==='festival')assert.equal(report.festivalStage,'louyang','GS 300 can enter at level 1');
    await page.evaluate(()=>window.__servicesTest.freeze());await page.evaluate(()=>window.__servicesTest.end(false));
    await page.locator('#gameover:not(.hidden)').waitFor();assert.equal(await page.locator('#btn-restart').textContent(),'返回南門');
    await page.locator('#btn-restart').click();
    await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:60000});await page.locator('#loading').waitFor({state:'hidden'});
    await page.locator(`[data-town-service="${id}"]`).waitFor();report[`${id}Return`]=true;
    assert.equal(await kafraAlert.count(),0,'returning from battle keeps the notice dismissed');
  }
  // Returning from a battle preserves mail status. Check the next delivery
  // on this same visit without a game reload or a live mail server.
  await page.evaluate(()=>window.__servicesTest.near('postman'));
  await page.waitForFunction(()=>window.__servicesTest.lobby().near?.id==='postman');
  await page.locator('#lobby-prompt').click();
  await page.locator('#mb-read .mb-body').waitFor();
  assert.equal(await page.locator(`#mb-list [data-id="${report.deletedLetter}"]`).count(),0,'discarded letters stay deleted after returning from battle');
  assert.equal(await page.locator('#mb-list .mb-tag').count(),0);
  await page.keyboard.press('Escape');
  await page.locator('#mailbox').waitFor({state:'hidden'});
  const delivery={id:'fresh-notice',date:'2026-12-21',title:{en:'New <b>letter</b>'},body:{en:'<img src="bad">Hello'}};
  await page.route('**/mail.json',route=>route.fulfill({json:[delivery]}),{times:1});
  await page.locator('#lobby-prompt').click();
  await page.locator('#mb-list [data-id="fresh-notice"]').waitFor();
  assert.equal(await page.locator('#mb-read .mb-body').textContent(),delivery.body.en);
  assert.equal(await page.locator('#mb-read img').count(),0);
  await page.locator('#mb-close').click();
  await page.route('**/mail.json',route=>route.abort(),{times:1});
  await page.locator('#lobby-prompt').click();
  await page.locator('#mb-list [data-id="fresh-notice"]').waitFor();
  await page.locator('#mb-delete').click();
  await page.locator('#npc-options button.primary').click();
  await page.locator('#mb-list .empty-note').waitFor();
  assert.ok(await page.locator('#mb-delete').isHidden());
  await page.locator('#mb-close').click();
  // Keyboard: focus a name and press Enter to walk over and talk.
  await page.evaluate(()=>window.__servicesTest.near('librarian'));await page.waitForTimeout(150);
  await page.locator('[data-town-service="librarian"]').focus();await page.keyboard.press('Enter');await page.locator('#wiki:not(.hidden)').waitFor({timeout:20000});await page.locator('#wk-close').click();
  report.keyboard=true;
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(300);
  await page.screenshot({path:fileURLToPath(new URL('south-gate-services-mobile.png',results)),animations:'disabled'});
  await page.locator('#town-exit').click();await page.waitForFunction(()=>!document.querySelector('#south-gate-town'));
  await page.setViewportSize({width:1280,height:900});
  await page.locator('#btn-play').click();
  await page.waitForFunction(()=>window.__servicesTest.lobby()?.map.name==='prontera_plaza');
  assert.equal(await page.evaluate(()=>window.__servicesTest.npcs().some(npc=>npc.id==='postman')),false,'the postman left the fountain plaza');
  const plazaAlert=()=>page.evaluate(()=>window.__servicesTest.lobby().npcs.find(npc=>npc.id==='presets').label.querySelectorAll('.npc-alert').length);
  assert.equal(await plazaAlert(),0,'the fountain plaza shares the south gate dismissal');

  // Simulate a first visit through the fountain plaza, keeping the saved slots.
  const seenKey='ro-survivors.preset-kafra-seen.v1';
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),seenKey),'1');
  await page.evaluate(key=>localStorage.removeItem(key),seenKey);
  await page.reload();
  await page.locator('#sp-play').click({timeout:120000});
  await page.locator('#btn-play').click();
  await page.waitForFunction(()=>window.__servicesTest.lobby()?.map.name==='prontera_plaza');
  await page.evaluate(()=>window.__servicesTest.near('presets'));
  await page.waitForFunction(()=>window.__servicesTest.lobby().npcs.find(npc=>npc.id==='presets').label.querySelector('.npc-alert .emote-loop > span:not([hidden])'));
  await page.screenshot({path:fileURLToPath(new URL('plaza-presets.png',results)),animations:'disabled'});
  await page.waitForFunction(()=>window.__servicesTest.lobby().near?.id==='presets');
  await page.locator('#lobby-prompt').click();
  await page.locator('#presets:not(.hidden)').waitFor();
  assert.equal(await plazaAlert(),0,'talking in the fountain plaza clears its alert');
  await page.locator('#ps-close').click();
  assert.equal(await plazaAlert(),0,'closing the panel keeps the notice dismissed');
  await page.context().close();
  assert.deepEqual(report.errors,[]);report.ok=true;
}catch(error){report.ok=false;report.error=error.stack;console.error(error);for(const [index,context]of (browser?.contexts()??[]).entries())for(const page of context.pages())await page.screenshot({path:fileURLToPath(new URL(`failure-${index}.png`,results))}).catch(()=>{});process.exitCode=1;}
finally{
  let timer;const closed=await Promise.race([Promise.resolve(browser?.close()).then(()=>true,()=>false),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),10000);})]);clearTimeout(timer);
  if(!closed)report.cleanupWarning='Browser transport teardown timed out after completed assertions';
  server.kill('SIGKILL');await bus.close();await rooms.close();await writeFile(new URL('report.json',results),JSON.stringify(report,null,2));
}
process.stdout.write(JSON.stringify(report,null,2)+'\n',()=>process.exit(process.exitCode??0));
