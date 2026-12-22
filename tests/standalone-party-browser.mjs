import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";
import {createPartyServer} from "../server/party-server.mjs";
import {runPartyHealingChecks} from "./fixtures/party-healing-checks.mjs";
import {runPartyMirrorChecks} from "./fixtures/party-mirror-checks.mjs";
import {createTownChatRelay} from "../server/town-chat-relay.mjs";
import {createChatIdentity} from "../ro-survivors-frontend-2026-12-02/standalone-town-chat-protocol.js";
import {createLegacyChatProbe,runPartyPublicChatChecks} from "./fixtures/party-public-chat-checks.mjs";
import {townRealtimeFixture} from "./fixtures/town-realtime.mjs";
import {PARTY_VERSION,PARTY_STAGES} from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";

const root=new URL("../",import.meta.url),results=new URL("../test-results/party/",import.meta.url);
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
const gemRoll="ge() < chance ? E(M) : 0";
assert.equal(main.split(gemRoll).length-1,1);
const instrumented=main.replace(gemRoll,"(window.__roExtraGemRoll??ge()) < chance ? E(M) : 0");
const town=JSON.parse(await readFile(new URL("../ro-survivors-frontend-2026-12-02/standalone-town-config.json",import.meta.url),"utf8"));town.room+="-party-test-"+crypto.randomUUID().slice(0,8);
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
// Bound the rendering budget of each real client on shared CI workers.
Be.fpsCap=true;Be.fpsLimit=15;
window.__partyTest={
 petBonuses:F5,
 stageId:index=>We[index].id,
 frameLimit:()=>Es.ticker.maxFPS,
 lobby:()=>ce,world:()=>W,launch:()=>standalonePartyLaunch,jobs:()=>[...Wt,...za].map(job=>job.id),mvpDuration:()=>tb,lootCatalog:()=>({card:Number(Object.keys(Zt)[0]),egg:Number(Object.keys(B5)[0])}),
 character:()=>st(window.__partyCharacter),
 equipStemWorms(count){
   const c=st(window.__partyCharacter);
   c.cards[4224]=count;
   for(const [slot,id] of [["acc1",2609],["acc2",2608]]){
     const item={...Lh(id,ig(id,4)),quality:4,tier:3,refine:0,affixes:[]};
     c.inventory.push(item);
     c.equipped[slot]=item.uid;
     for(let i=0;i<item.cards.length&&count>0;i++,count--){
       const error=vb(c,item.uid,i,4224);
       if(error)throw Error(error);
     }
   }
   W.loadout=yg(c);W.recomputeStats();
 },
 make(name,job){const c={...OI(job),id:crypto.randomUUID(),name,slot:0,job,look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:1,jobLevel:1};io(c);window.__partyCharacter=c.id;window.dispatchEvent(new Event('ro-local-save-imported'));},
 auto(){W.autoPick=true;W.autoChest=true;},
 choose(){const choice=W.hand?.level?.[0];if(choice){rf();W.choose(choice);}},
 end(win){W.events.onGameOver(win);}
};`;
const feedSource=await readFile(new URL("../ro-survivors-frontend-2026-12-02/standalone-town-chat-feed.js",import.meta.url),"utf8");
const participants=[];
const assetCache=new Map();
const report={liveTown,fixtureFPS:15,errors:[],packetKinds:{},battleDestinations:[],sharedReceipts:[]};let browser;
async function person(name,job,mobile=false,invitation=null){
  const loadingAt=performance.now();
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:900},isMobile:mobile,hasTouch:mobile,serviceWorkers:"block"});
  if(townBus)await context.grantPermissions(["local-network-access"]);
  let personRef;
  const page=await context.newPage();
  page.on("console",message=>{if(message.type()==="error"&&!/Content Security Policy|Service Worker|service worker:|Failed to load resource/.test(message.text()))console.error(name,message.text().slice(0,500));});
  page.on("pageerror",error=>{report.errors.push(error.message);console.error(name,error.stack);});
  page.on("websocket",socket=>socket.on("framesent",frame=>{try{const packet=JSON.parse(frame.payload);if(packet.t==="loot")report.sharedReceipts.push(packet.d);if(packet.t==="run"){report.packetKinds[packet.d.k]=(report.packetKinds[packet.d.k]??0)+1;if(!report.battleDestinations.includes(socket.url()))report.battleDestinations.push(socket.url());}}catch{}}).on("framereceived",frame=>{try{const raw=JSON.parse(frame.payload),message=Array.isArray(raw)?raw[4]?.payload:raw.payload;if(personRef?.inBattle&&message?.kind==='motion'&&message.payload?.seq>=9000)personRef.receivedTownMotion++;}catch{}}));
  await page.addInitScript(()=>{window.__partyErrors=[];Object.defineProperty(navigator,"share",{value:undefined});Object.defineProperty(navigator,"clipboard",{value:{writeText:async value=>{window.__copiedPartyInvite=value;}}});});
  await page.route("**/build/main-B5fPZH1M.js",r=>r.fulfill({contentType:"text/javascript",body:instrumented+hook}));
  await page.route("**/standalone-party-client.js",r=>r.fulfill({contentType:"text/javascript",body:clientSource.replace('case "error": onError(message.error);break;','case "error": window.__partyErrors.push(message.error);onError(message.error);break;').replace('const ws=new WebSocketImpl(socketURL.href);socket=ws;','const ws=new WebSocketImpl(socketURL.href);socket=ws;window.__partyTestSocket=ws;').replace('function connect(){','function connect(){if(window.__holdPartyReconnect)return;')}));
  await page.route("**/standalone-town-chat-feed.js",r=>r.fulfill({contentType:"text/javascript",body:feedSource.replace("staleMs=30000","staleMs=3000")}));
  await page.route("**/standalone-town-config.json",r=>r.fulfill({json:town}));
  if(townBus)await page.route("**/vendor/supabase-client.js",r=>r.fulfill({contentType:"text/javascript",body:townBus.vendorSource}));

  // Routing disables HTTP caching. Reuse exact repository asset bytes across
  // clients; the standalone suite still checks static HTTP/offline delivery.
  await page.route("**/assets/**",async route=>{
    const relative=decodeURIComponent(new URL(route.request().url()).pathname.split('/assets/')[1]??'');
    if(!relative||relative.split('/').includes('..'))return route.abort();
    const asset=new URL('../ro-survivors-frontend-2026-12-02/assets/'+relative,import.meta.url);
    const contentType={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',json:'application/json',mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',woff2:'font/woff2'}[relative.split('.').at(-1)]??'application/octet-stream';
    try{if(!assetCache.has(asset.href))assetCache.set(asset.href,await readFile(asset));}
    catch{return route.continue();}
    await route.fulfill({body:assetCache.get(asset.href),contentType});
  });

  if(townBus)await page.route(url,async route=>{const response=await route.fetch();const headers={...response.headers()};headers['content-security-policy']=headers['content-security-policy'].replace("connect-src 'self'",`connect-src 'self' ${townBus.address}`);await route.fulfill({response,headers});});
  await page.goto(invitation??url,{waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>window.__partyTest&&!document.querySelector("#sp-play").disabled,null,{timeout:120000});
  await page.locator("#sp-play").click();await page.locator("#charselect:not(.hidden)").waitFor();
  await page.evaluate(({name,job})=>window.__partyTest.make(name,job),{name,job});if(invitation)assert.equal(await page.locator(".party-invite-hint").isVisible(),true);await page.locator("#btn-town").click();
  await page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:20000});
  await page.locator("#loading").waitFor({state:"hidden",timeout:120000});await page.locator("#town-party").waitFor();
  await page.waitForFunction(()=>Math.abs(window.__partyTest.frameLimit()-15)<0.1);
  const person={page,context,name,job,inBattle:false,receivedTownMotion:0};participants.push(person);
  personRef=person;
  console.log(`${name}: town ready (${Math.round(performance.now()-loadingAt)} ms)`);return person;
}
async function openPartyUI(person){if(!await person.page.locator(".standalone-party").isVisible())await person.page.locator("#town-party").click();await person.page.locator(".standalone-party").waitFor();}
async function hostOf(people){for(const person of people)if(await person.page.evaluate(()=>window.__partyTest.world().coop.isHost))return person;throw Error("No active host");}
try{
  const chrome=process.env.CHROME_PATH??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser=await chromium.launch({...(existsSync(chrome)?{executablePath:chrome}:{}),headless:true,args:["--enable-unsafe-swiftshader",...(townBus?["--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets"]:[]),"--disable-background-timer-throttling","--disable-renderer-backgrounding","--disable-backgrounding-occluded-windows"]});
  const a=await person("三人測試甲","swordsman");
  let directB=null;
  if(directInvites){
    directB=await person("三人測試乙","mage");
    for(const person of [a,directB])await person.page.waitForFunction(()=>document.querySelectorAll('.town-player-name').length===1&&[...window.__partyTest.lobby().others.values()].every(other=>!!other.player));
    // No room yet: clicking a player creates one and sends a private invite.
    await a.page.locator('.town-player-name').click();
    const first = a.page.locator("#player-menu button").first();
    assert.equal(await first.textContent(),"加入好友");
    assert.ok(await first.isDisabled(),"Guest players can invite to a party but cannot send friend requests");
    await a.page.locator('[data-town-party="whisper"]').click();
    assert.ok((await a.page.locator('#chat-input').inputValue()).includes(directB.name));
    await a.page.locator('.town-player-name').click();await a.page.locator('[data-town-party="invite"]').click();
    await directB.page.locator('#town-party-invitation:not([hidden])').waitFor();
    await directB.page.screenshot({path:fileURLToPath(new URL('party-direct-invite-desktop.png',results)),animations:'disabled'});
    for(const [label,size]of [['mobile',{width:390,height:844}],['landscape',{width:844,height:390}]]){
      await directB.page.setViewportSize(size);const box=await directB.page.locator('#town-party-invitation').boundingBox();
      assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=size.width+1&&box.y+box.height<=size.height+1);
      await directB.page.screenshot({path:fileURLToPath(new URL(`party-direct-invite-${label}.png`,results)),animations:'disabled'});
    }
    await directB.page.setViewportSize({width:1280,height:900});
    const invitation = directB.page.locator('#town-party-invitation');
    assert.ok(await invitation.getByRole("button",{name:"接受並入隊"}).isEnabled());
    assert.ok(await invitation.getByRole("button",{name:"拒絕"}).isEnabled());
    await directB.page.locator('[data-town-party="decline"]').press('Enter');
    await invitation.waitFor({state:"hidden"});
    assert.ok(await directB.page.locator('#town-party-window').isHidden());
    await directB.page.getByText(/已拒絕 三人測試甲 的組隊邀請/).first().waitFor();
    await a.page.getByText(/三人測試乙 已拒絕邀請/).first().waitFor();
    // A repeated click is throttled; a later invitation can be accepted.
    await a.page.waitForTimeout(10100);
    await a.page.locator('.town-player-name').click();await a.page.locator('[data-town-party="invite"]').click();
    await directB.page.locator('#town-party-invitation:not([hidden])').waitFor();
    await directB.page.locator('[data-town-party="accept"]').dblclick();
    await directB.page.locator('.party-members').waitFor();
    report.directInviteAccepted=true;report.directInviteDeclined=true;
  }
  report.jobCatalog=await a.page.evaluate(()=>window.__partyTest.jobs());
  await openPartyUI(a);if(!directInvites)await a.page.locator('[data-party-action="create"]').click();await a.page.locator(".party-members").waitFor();
  // The link and room code are folded under 其他加入方式, closed by default.
  assert.equal(await a.page.locator('.party-more').evaluate(node=>node.open),false);
  assert.equal(await a.page.locator('#party-invite-link').isVisible(),false);
  await a.page.locator('.party-more summary').click();await a.page.locator('#party-invite-link').waitFor();
  await a.page.screenshot({path:fileURLToPath(new URL("party-other-join.png",results)),animations:"disabled"});
  await a.page.locator('.party-more summary').click();await a.page.locator('#party-invite-link').waitFor({state:'hidden'});
  const code=await a.page.locator("#party-current-code").inputValue();report.roomCode=code;
  await a.page.locator('[data-party-action="share"]').click();
  const invitation=await a.page.evaluate(()=>window.__copiedPartyInvite);assert.equal(new URL(invitation).hash,`#party=${code}`);
  const b=directB??await person("三人測試乙","mage",false,invitation),c=await person("三人測試丙","acolyte",true,invitation),people=[a,b,c];
  for(const person of [b,c])assert.equal(new URL(person.page.url()).hash,"");report.invitationLink=true;
  await a.page.screenshot({path:fileURLToPath(new URL("party-room-empty.png",results)),animations:"disabled"});
  await a.page.locator('[data-party-action="close"]').click();
  for(const person of directInvites?[c]:[b,c]){
    await openPartyUI(person);
    if(person===(directInvites?c:b)){
      await person.page.locator("#party-room-code").fill(code==="ZZZZZZ"?"YYYYYY":"ZZZZZZ");await person.page.locator('[data-party-action="join"]').click();
      await person.page.getByRole("alert").waitFor();await person.page.screenshot({path:fileURLToPath(new URL("party-room-error.png",results)),animations:"disabled"});
    }
    if(await person.page.locator('.party-more').count()&&!await person.page.locator('.party-more').evaluate(node=>node.open))await person.page.locator('.party-more summary').click();
    await person.page.locator("#party-room-code").fill(code);await person.page.locator('[data-party-action="join"]').click();await person.page.locator(".party-members").waitFor();
    assert.equal(await person.page.locator('.party-more').evaluate(node=>node.open),false,"section folds again after joining");
  }
  report.invalidRoomRecovery=true;
  const fourth=await fetch(battleURL+`/rooms/${code}/join`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({v:PARTY_VERSION,profile:{name:"第四人",look:{job:"archer",gender:"m",equip:{}}}})});
  assert.equal(fourth.status,409);assert.equal((await fourth.json()).error,"full");report.fourthRejected=true;
  if(directInvites){assert.ok(!JSON.stringify(townBus.packets.filter(p=>p.event==="whisper")).includes(code));report.invitesEncrypted=true;}
  const observer=await person("南門測試丁","swordsman");
  // Without an invitation, joining by room code stays folded under 其他加入方式.
  await openPartyUI(observer);
  assert.equal(await observer.page.locator('.party-more').evaluate(node=>node.open),false);
  assert.equal(await observer.page.locator('[data-party-action="join"]').count(),0,"join by code stays folded");
  await observer.page.locator('.party-more summary').click();await observer.page.locator('#party-room-code').waitFor();
  assert.equal(await observer.page.evaluate(()=>document.activeElement?.tagName),'SUMMARY');
  await observer.page.locator('[data-party-action="join"]').waitFor();
  await observer.page.screenshot({path:fileURLToPath(new URL("party-join-by-code.png",results)),animations:"disabled"});
  await observer.page.locator('[data-party-action="close"]').click();
  const legacyClient=townBus?townBus.clientFactory():(await import('@supabase/supabase-js')).createClient(town.supabaseUrl,town.publishableKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const legacyPose=await observer.page.evaluate(()=>({x:window.__partyTest.lobby().player.x,y:window.__partyTest.lobby().player.y}));
  legacyProbe=await createLegacyChatProbe(legacyClient,town.room,legacyPose);
  await c.page.screenshot({path:fileURLToPath(new URL("party-room-mobile.png",results)),animations:"disabled"});
  await openPartyUI(a);await a.page.screenshot({path:fileURLToPath(new URL("party-room-desktop.png",results)),animations:"disabled"});
  // The leader reuses the native stage picker, limited to party expeditions.
  assert.equal(await b.page.locator('[data-party-action="trip"]').count(),0);
  await a.page.locator('[data-party-action="trip"]').click();await a.page.locator('#stages:not(.hidden)').waitFor();
  const availableStages=await a.page.locator('#stg-list .stg-card').evaluateAll(cards=>cards.map(card=>window.__partyTest.stageId(card.dataset.i)));
  assert.deepEqual(availableStages.sort(),[...PARTY_STAGES].sort());
  const lockedStages=await a.page.locator('#stg-list .stg-card.locked').evaluateAll(cards=>cards.map(card=>window.__partyTest.stageId(card.dataset.i)));
  for(const stage of ["glast_heim","geffen_dungeon","gl_knt01"])assert.ok(lockedStages.includes(stage),stage+" needs progress on a new character");
  assert.doesNotMatch(await a.page.locator('#stg-list .stg-card[data-i="11"]').getAttribute('class'),/\bsoon\b/,'Orc Village is no longer coming soon');
  assert.doesNotMatch(await a.page.locator('#stg-list .stg-card[data-i="12"]').getAttribute('class'),/\bsoon\b/,'Labyrinth Forest is no longer coming soon');
  await a.page.screenshot({path:fileURLToPath(new URL("party-stage-picker.png",results)),animations:"disabled"});
  await a.page.locator('#stg-close').click();await a.page.locator('.standalone-party .party-trip').waitFor();
  await a.page.locator('[data-party-action="trip"]').click();await a.page.locator('#stg-list .stg-card[data-i="0"]').click();await a.page.locator('#stg-go').click();
  await a.page.locator('#npc-dialog .diff').waitFor();
  // The leader picks the battle speed for the whole party, like the solo dialog.
  assert.deepEqual(await a.page.locator('#npc-dialog .diff [data-speed]').evaluateAll(nodes=>nodes.map(node=>node.dataset.speed)),["1","2","3"]);
  await a.page.locator('#npc-dialog .diff [data-speed="2"]').click();
  assert.equal(await a.page.locator('#npc-dialog .diff [data-speed].active').getAttribute('data-speed'),"2");
  await a.page.screenshot({path:fileURLToPath(new URL("party-difficulty.png",results)),animations:"disabled"});
  await a.page.locator('#npc-options button.primary').click();await a.page.locator('.standalone-party .party-trip').waitFor();
  report.leaderTripPicker=true;
  for(const person of people){
    if(!await person.page.locator('[data-party-action="ready"]').isVisible())await openPartyUI(person);
    await person.page.waitForFunction(()=>/x2/.test(document.querySelector('.standalone-party .party-trip-text')?.textContent??""),null,{timeout:15000});
    if(person!==c)await person.page.locator('[data-party-action="ready"]').click();
  }
  report.partySpeedShownToMembers=true;
  // The third player readies from the party window's own chip, without the menu.
  {
    if(await c.page.locator('[data-party-action="close"]').isVisible())await c.page.locator('[data-party-action="close"]').click();
    const chip=c.page.locator('#town-party-window .pw-member.is-me [data-party-window="ready"]');
    await c.page.waitForFunction(()=>{const node=document.querySelector('#town-party-window .pw-member.is-me [data-party-window="ready"]');return node&&!node.disabled;});
    assert.equal(await c.page.locator('#town-party-window [data-party-window="ready"]').count(),1,"only your own chip is a button");
    assert.equal(await chip.getAttribute('aria-pressed'),'false');assert.equal((await chip.textContent()).trim(),'準備');
    await chip.click();
    await c.page.waitForFunction(()=>document.querySelector('#town-party-window .pw-member.is-me [data-party-window="ready"]')?.getAttribute('aria-pressed')==='true');
    await c.page.screenshot({path:fileURLToPath(new URL("party-window-ready-chip.png",results)),animations:"disabled"});
    await chip.click();
    await c.page.waitForFunction(()=>document.querySelector('#town-party-window .pw-member.is-me [data-party-window="ready"]')?.getAttribute('aria-pressed')==='false');
    await chip.click();
    await c.page.waitForFunction(()=>document.querySelector('#town-party-window .pw-member.is-me [data-party-window="ready"]')?.getAttribute('aria-pressed')==='true');
    report.partyWindowReady=true;
  }
  await a.page.waitForFunction(()=>!document.querySelector('[data-party-action="start"]').disabled);
  // Classic south-gate party window: roster, leader, jobs and readiness; collapsible and remembered.
  for(const person of people){
    const panel=person.page.locator('#town-party-window');await panel.waitFor();
    await person.page.waitForFunction(()=>document.querySelectorAll('#town-party-window .pw-state[data-state="ready"]').length===3);
    assert.equal(await panel.locator('.pw-heading').textContent(),'組隊 3/3');
    assert.deepEqual(await panel.locator('.pw-name').evaluateAll(nodes=>nodes.map(node=>node.firstChild.textContent)),people.map(p=>p.name));
    assert.equal(await panel.locator('.pw-member').first().locator('.pw-leader').getAttribute('aria-label'),'隊長');
    assert.equal(await panel.locator('.pw-member.is-me .pw-name').evaluate(node=>node.firstChild.textContent),person.name);
    assert.ok((await panel.locator('.pw-job').allTextContents()).every(text=>text.trim().length>0));
    assert.match(await panel.locator('.pw-trip').textContent(),/^目的地：/);
    if(await person.page.locator('[data-party-action="close"]').isVisible())await person.page.locator('[data-party-action="close"]').click();
    const size=person.page.viewportSize(),box=await panel.boundingBox();
    assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=size.width+1&&box.y+box.height<=size.height+1);
    if(size.width>600)assert.ok(box.x+box.width>size.width*0.6&&box.y+box.height>size.height*0.6,"party window sits bottom right");
    else{
      // Phones dock it under the minimap so the bottom row stays free for the NPC prompt.
      const map=await person.page.locator('.town-minimap').boundingBox();
      assert.ok(box.x+box.width>size.width*0.9&&box.y>=map.y+map.height,"phone party window sits under the minimap");
      const prompt=await person.page.evaluate(()=>{const node=document.getElementById('lobby-prompt'),was=node.className,text=node.innerHTML;node.textContent='與圖書館員交談';node.classList.remove('hidden');const r=node.getBoundingClientRect();node.className=was;node.innerHTML=text;return {x:r.x,y:r.y,width:r.width,height:r.height};});
      assert.ok(box.y+box.height<=prompt.y||box.x>=prompt.x+prompt.width,"phone party window clears the NPC talk prompt");
    }
  }
  // Lobby team chat must use the room socket, never the general chat relay.
  const teamLine="南門組隊限定";
  await a.page.locator("#chat-tabs .general").click();
  await a.page.locator("#chat-input").fill(teamLine);
  await a.page.locator("#chat-input").press("Control+Enter");
  await b.page.locator("#chat-tabs .party.new").click();
  await b.page.locator("#chat-log .party").filter({hasText:teamLine}).waitFor();
  assert.equal(await a.page.locator("#chat-tabs .general.on").count(),1);
  await a.page.locator("#chat-tabs .party").click();
  await a.page.locator("#chat-log .party.self").filter({hasText:teamLine}).waitFor();
  await b.page.locator("#chat-input").fill("只有隊友收到");
  await b.page.locator("#chat-input").press("Enter");
  await a.page.locator("#chat-log .party").filter({hasText:"只有隊友收到"}).waitFor();
  for(const p of [a.page,b.page]) {
    await p.locator("#chat-tabs .general").click();
    await p.locator("#chat-input").blur();
    assert.equal(await p.locator("#chat-log").getByText(teamLine,{exact:false}).count(),0);
  }
  assert.equal(await observer.page.locator("#chat-tabs .party").count(),0);
  assert.ok(!JSON.stringify(townBus?.packets??[]).includes(teamLine));
  report.southGateTeamChat=true;
  await a.page.screenshot({path:fileURLToPath(new URL("party-window-desktop.png",results)),animations:"disabled"});
  await c.page.screenshot({path:fileURLToPath(new URL("party-window-mobile.png",results)),animations:"disabled"});
  const toggle=a.page.locator('#town-party-window .pw-toggle');
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  const townPose=await a.page.evaluate(()=>({x:window.__partyTest.lobby().player.x,y:window.__partyTest.lobby().player.y}));
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  assert.equal(await a.page.locator('#town-party-window .pw-body').isHidden(),true);
  assert.equal(await a.page.locator('#town-party-window .pw-heading').textContent(),'組隊 3/3・準備 3/3');
  assert.deepEqual(await a.page.evaluate(()=>JSON.parse(localStorage.getItem('ro-survivors.party-window.v1'))),{collapsed:true});
  await a.page.screenshot({path:fileURLToPath(new URL("party-window-collapsed.png",results)),animations:"disabled"});
  await a.page.waitForTimeout(300);
  const townPoseAfter=await a.page.evaluate(()=>({x:window.__partyTest.lobby().player.x,y:window.__partyTest.lobby().player.y}));
  assert.deepEqual(townPoseAfter,townPose,"clicking the window does not walk the character");
  await toggle.press('Enter');assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  await a.page.locator('[data-party-window="open"]').click();await a.page.locator('.standalone-party').waitFor();
  // Mobile portrait, short and landscape: with chat closed or open the window stays
  // inside the viewport, clear of chat and the top-right controls, and its whole
  // roster and party-menu button stay reachable (the body scrolls when space is short).
  {
    const apart=(p,q)=>!p||!q||p.x+p.width<=q.x+0.5||q.x+q.width<=p.x+0.5||p.y+p.height<=q.y+0.5||q.y+q.height<=p.y+0.5;
    const visible=async selector=>{const node=c.page.locator(selector);return await node.isVisible()?await node.boundingBox():null;};
    for(const [label,size]of [['portrait',{width:390,height:844}],['short',{width:568,height:320}],['landscape',{width:844,height:390}]]){
      await c.page.setViewportSize(size);
      for(const chatOpen of [false,true]){
        if(chatOpen!==await c.page.locator('#lobby-chat:not(.collapsed)').isVisible())await c.page.locator('#chat-toggle').click();
        await c.page.waitForTimeout(150);
        const win=await visible('#town-party-window'),where=`${label} chat ${chatOpen?'open':'closed'}`;
        assert.ok(win.x>=0&&win.y>=0&&win.x+win.width<=size.width+1&&win.y+win.height<=size.height+1,`party window inside viewport (${where})`);
        if(chatOpen)assert.ok(apart(await visible('#lobby-chat'),win),`chat and party window do not overlap (${where})`);
        for(const control of ['.town-heading','.town-actions','.town-minimap'])assert.ok(apart(await visible(control),win),`${control} and party window do not overlap (${where})`);
        for(const target of ['#town-party-window .pw-toggle','#town-party-window .pw-member:last-child','[data-party-window="open"]']){
          await c.page.locator(target).scrollIntoViewIfNeeded();
          const reachable=await c.page.locator(target).evaluate(node=>{const r=node.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return r.bottom<=innerHeight+1&&r.top>=-1&&!!hit&&node.contains(hit);});
          assert.ok(reachable,`${target} reachable (${where})`);
        }
        await c.page.screenshot({path:fileURLToPath(new URL(`party-window-${label}${chatOpen?'-chat':''}.png`,results)),animations:"disabled"});
      }
    }
    await c.page.setViewportSize({width:390,height:844});
    if(await c.page.locator('#lobby-chat:not(.collapsed)').isVisible())await c.page.locator('#chat-toggle').click();
    await c.page.locator('#lobby-chat.collapsed').waitFor({state:'attached'});
  }
  // 退出 takes two taps: the first only arms it (and disarms after a moment), the second leaves.
  {
    const o=observer.page;
    await openPartyUI(observer);await o.locator('[data-party-action="create"]').click();await o.locator('.party-members').waitFor();
    await o.locator('[data-party-action="close"]').click();
    await o.locator("#chat-tabs .party").click();
    await o.locator("#chat-input").fill("離隊時清除");
    const leave=o.locator('#town-party-window [data-party-window="leave"]');await leave.waitFor();
    assert.equal((await leave.textContent()).trim(),'退出');
    await leave.click();assert.equal((await leave.textContent()).trim(),'確定退出？');
    assert.equal(await o.locator('#town-party-window').isVisible(),true,"first tap does not leave");
    await o.screenshot({path:fileURLToPath(new URL("party-window-leave-armed.png",results)),animations:"disabled"});
    await o.waitForFunction(()=>document.querySelector('#town-party-window [data-party-window="leave"]').textContent==='退出',null,{timeout:6000});
    await leave.click();await leave.click();
    await o.locator('#town-party-window').waitFor({state:'hidden'});
    assert.equal((await o.locator('#town-party').textContent()).trim(),'組隊');
    assert.equal(await o.locator("#chat-tabs .party").count(),0);
    assert.equal(await o.locator("#chat-input").inputValue(),"");
    report.partyWindowLeave=true;
  }
  report.partyWindow=true;
  await observer.page.locator('#town-count').filter({hasText:'在線 5 / 南門 5 人'}).waitFor();
  await a.page.locator('[data-party-action="start"]').click();
  for(const person of people){await person.page.waitForFunction(()=>window.__partyTest.world()?.coop,null,{timeout:60000});await person.page.evaluate(()=>window.__partyTest.auto());}
  for(const person of people)await person.page.waitForFunction(()=>{const w=window.__partyTest.world();return w?.coop?.started&&w.coop.mates.size===2&&[...w.coop.mates.values()].every(m=>m.avatar.player);},null,{timeout:60000});
  report.threePlayersInCombat=true;console.log("Three real game clients entered the shared battle");
  for(const person of people){
    assert.equal(await person.page.locator('#town-party-window').count(),0,"party window stays in the south gate");
    assert.equal(await person.page.locator('[data-battle-control="speed"]').count(),0);
    assert.equal(await person.page.locator('[data-battle-control="compact"]').count(),0);
    assert.equal(await person.page.locator('[data-battle-control="autoPick"]').count(),1);
    assert.equal(await person.page.locator('[data-battle-control="autoChest"]').count(),1);
    assert.equal(await person.page.evaluate(()=>window.__partyTest.world().coop.rollUi===null),true);
    if(await person.page.locator('#chat-toggle').isVisible())await person.page.locator('#chat-toggle').click();
    await person.page.locator('#hud #lobby-chat').waitFor();
    assert.equal(await person.page.locator('#chat-tabs .chat-tab').count(),2);
    assert.equal(await person.page.locator('#chat-tabs .party.on').count(),1);
    assert.equal(await person.page.evaluate(()=>window.__partyTest.world().difficulty.pace),2,"every member runs at the leader's speed");
  }
  await a.page.evaluate(()=>window.dispatchEvent(new Event('ro-pause')));
  assert.equal(await a.page.locator('#btn-quit').textContent(),'離開戰鬥並返回南門');await a.page.locator('#btn-resume').click();
  const input=a.page.locator('#chat-input');await input.focus();
  await input.dispatchEvent('compositionstart');await input.fill('尚在輸入');await input.dispatchEvent('submit');
  await a.page.locator('#chat-form').dispatchEvent('submit');await a.page.waitForTimeout(100);
  assert.equal(await b.page.getByText('尚在輸入',{exact:true}).count(),0);
  await input.dispatchEvent('compositionend');await input.fill('三人隊伍聊天驗證');await input.press('Enter');
  for(const person of people)await person.page.locator('#chat-log .chat-line').filter({hasText:'三人隊伍聊天驗證'}).first().waitFor();
  assert.equal(await a.page.locator('#chat-log .chat-line').filter({hasText:'三人隊伍聊天驗證'}).count(),1);
  report.partySpeedAndSkipAbsent=true;report.nativeTownChat=true;
  report.partyChatUsesBattleService=true;
  await observer.page.locator('#town-count').filter({hasText:'在線 5 / 南門 2 人'}).waitFor();
  await runPartyPublicChatChecks({people,observer,legacy:legacyProbe,report,results,
    stopRelay:async()=>chatRelay.close(),startRelay:async()=>{chatRelay=await createTownChatRelay(relayOptions);}});
  for(const person of people)await person.page.evaluate(()=>{const w=window.__partyTest.world();w.spawn=()=>{};for(const weapon of w.weapons)weapon.timer=99999;});
  await runPartyHealingChecks(people,report);
  await runPartyMirrorChecks(people,hostOf,report);
  // Weapons are off and an MVP is spawned next, so on a slow runner the boss and
  // leftover mobs can wipe the party before the level-up step. Stay invulnerable
  // until the rescue check deliberately downs one player.
  for(const person of people)await person.page.evaluate(()=>{window.__partyTest.world().god=true;});
  let host=await hostOf(people);
  const bossId=await host.page.evaluate(()=>{const w=window.__partyTest.world(),id=w.script.bosses.at(-1).id;w.mvpUntil=w.time+window.__partyTest.mvpDuration();w.spawnBoss(id,w.player.x+320,w.player.y+160);return id;});
  await host.page.waitForFunction(id=>window.__partyTest.world().enemies.some(e=>e.def.id===id&&e.nid),bossId);
  const boss=await host.page.evaluate(id=>{const e=window.__partyTest.world().enemies.find(e=>e.def.id===id&&!e.dead);return{nid:e.nid,hp:e.hp};},bossId);
  for(const person of people)await person.page.waitForFunction(nid=>window.__partyTest.world().enemies.some(e=>e.nid===nid),boss.nid);
  const hitter=people.find(person=>person!==host);
  await hitter.page.evaluate(nid=>{const w=window.__partyTest.world();w.damageEnemy(w.enemies.find(e=>e.nid===nid),10,{final:true,part:"party regression",bossTaken:true});},boss.nid);
  for(const person of people)await person.page.waitForFunction(({nid,hp})=>window.__partyTest.world().enemies.some(e=>e.nid===nid&&e.hp<hp),boss);
  report.sharedMonstersAndReplicaDamage=true;
  const moverId=await a.page.evaluate(()=>window.__partyTest.world().coop.me),before=await a.page.evaluate(()=>window.__partyTest.world().player.x);
  await a.page.keyboard.down("ArrowRight");await a.page.waitForTimeout(350);await a.page.keyboard.up("ArrowRight");
  const pose=await a.page.evaluate(()=>({x:window.__partyTest.world().player.x,y:window.__partyTest.world().player.y}));assert.ok(Math.abs(pose.x-before)>20);
  for(const person of [b,c])await person.page.waitForFunction(({id,pose})=>{const mate=window.__partyTest.world().coop.mates.get(id);return mate&&Math.hypot(mate.avatar.x-pose.x,mate.avatar.y-pose.y)<8;},{id:moverId,pose});
  report.sharedMovement=true;
  report.mobileBattleGeometry=await c.page.evaluate(()=>{
    const rect=id=>{const r=document.getElementById(id).getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom};};
    const input=document.querySelector("#chat-input"),style=getComputedStyle(input);
    return{chat:rect("lobby-chat"),skills:rect("skillbar"),inputHeight:input.getBoundingClientRect().height,focusRule:[...document.styleSheets].filter(s=>s.href?.endsWith("standalone-party.css")).some(s=>[...s.cssRules].some(r=>r.selectorText?.includes(":focus-visible")))};
  });
  assert.ok(report.mobileBattleGeometry.chat.bottom<=report.mobileBattleGeometry.skills.y,"chat must clear the skill bar");
  assert.ok(report.mobileBattleGeometry.inputHeight>=42);
  assert.equal(report.mobileBattleGeometry.focusRule,true);
  // The native touch layout pins an open or typing chat under the top HUD and
  // re-pins it on resize; in battle it must stay above the skill bar instead.
  const chatBelowHud=async(label)=>{
    const {chat,skills,toggle,hud}=await c.page.evaluate(()=>{const rect=id=>{const r=document.getElementById(id).getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom};};return{chat:rect("lobby-chat"),skills:rect("skillbar"),toggle:rect("chat-toggle"),hud:rect("basic-info")};});
    assert.ok(chat.bottom<=skills.y,`chat clears the skill bar (${label})`);
    assert.ok(chat.y>hud.bottom,`chat stays below the top HUD (${label})`);
    assert.ok(toggle.x>=chat.x && toggle.right<=chat.right && Math.abs(toggle.y-chat.y)<2 && toggle.bottom<=chat.bottom,
      `the collapse control sits in the chat header (${label})`);
    const team=await c.page.locator('#run-party').boundingBox(), timer=await c.page.locator('#timer-box').boundingBox();
    assert.ok(team.y>=timer.y+timer.height, 'party members must not cover the clock');
  };
  assert.equal(await c.page.evaluate(()=>document.documentElement.classList.contains("touch")),true,"mobile client uses the touch layout");
  await c.page.locator('#chat-input').focus();await c.page.waitForTimeout(50);
  assert.equal(await c.page.locator('#lobby-chat.typing.open').count(),1);
  await chatBelowHud("typing");
  await c.page.locator('#chat-input').blur();
  await c.page.locator('#chat-toggle').click();await c.page.locator('#lobby-chat.collapsed').waitFor({state:'attached'});
  const collapsed=await c.page.evaluate(()=>({toggle:document.getElementById("chat-toggle").getBoundingClientRect().toJSON(),skills:document.getElementById("skillbar").getBoundingClientRect().toJSON()}));
  const items=await c.page.locator('#runitems').boundingBox();
  assert.ok(collapsed.toggle.x<=16 && collapsed.toggle.bottom<=items.y && items.y<=collapsed.skills.y,"collapsed chat toggle stays above both bars on the left");
  await c.page.locator('#chat-toggle').click();await c.page.locator('#lobby-chat:not(.collapsed)').waitFor();
  await c.page.evaluate(()=>window.dispatchEvent(new Event("resize")));await c.page.waitForTimeout(50);
  await chatBelowHud("reopened");
  const desktopChat=await a.page.evaluate(()=>({chat:document.getElementById("lobby-chat").getBoundingClientRect().toJSON(),height:innerHeight}));
  assert.ok(desktopChat.height-desktopChat.chat.bottom<=24,"desktop party chat stays at the bottom left");
  await a.page.screenshot({path:fileURLToPath(new URL("party-combat-desktop.png",results)),animations:"disabled"});
  await c.page.screenshot({path:fileURLToPath(new URL("party-combat-mobile.png",results)),animations:"disabled"});
  for(const [label,size] of [['landscape',{width:844,height:390}],['tablet',{width:768,height:1024}]]){
    await c.page.setViewportSize(size);await c.page.waitForTimeout(200);
    const box=await c.page.locator('#lobby-chat').boundingBox(),skills=await c.page.locator('#skillbar').boundingBox();
    assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=size.width&&box.y+box.height<=size.height);
    assert.ok(box.x+box.width<=skills.x||box.x>=skills.x+skills.width||box.y+box.height<=skills.y);
    if(label==='landscape')assert.ok(box.x<size.width/2&&box.x+box.width<=skills.x,'landscape chat sits bottom left, beside the skill bar');
    const toggle=await c.page.locator('#chat-toggle').boundingBox();
    if(label==='landscape'){
      assert.ok(toggle.x>=box.x&&toggle.x+toggle.width<=box.x+box.width&&Math.abs(toggle.y-box.y)<2,'collapse control stays in phone chat header');
    }else{
      assert.ok(toggle.x<=16&&toggle.x+toggle.width<=skills.x&&toggle.y+toggle.height>skills.y&&(toggle.x+toggle.width<=box.x||toggle.y>=box.y+box.height),'tablet keeps its bottom-left toggle');
    }
    await c.page.screenshot({path:fileURLToPath(new URL(`party-combat-${label}.png`,results)),animations:'disabled'});
  }
  await c.page.setViewportSize({width:390,height:844});
  // Remove fixture threats through the real host kill path before testing rescue.
  host=await hostOf(people);await host.page.evaluate(()=>{const w=window.__partyTest.world();for(const e of [...w.enemies])if(!e.dead){e.hp=0;w.killEnemy(e);}for(const p of w.pickups)p.dead=true;});
  for(const person of people)await person.page.evaluate(()=>{window.__partyTest.world().autoPick=false;});
  await host.page.evaluate(()=>{const w=window.__partyTest.world();w.gainExp((w.expNext-w.exp+0.1)/w.coop.expMult(w.stats.expMult));});
  for(const person of people)await person.page.waitForFunction(()=>window.__partyTest.world().state==="levelup");
  // Choosing never pauses a party battle: the picker's own clock keeps running,
  // and whoever has already picked keeps fighting without waiting for the rest.
  for(const person of people){const before=await person.page.evaluate(()=>window.__partyTest.world().time);await person.page.waitForFunction(t=>window.__partyTest.world().time>t+0.2,before);}
  // The picker is a compact row that leaves the fight visible and only its buttons take input.
  const pickerLayout=page=>page.evaluate(()=>{
    const cards=[...document.querySelectorAll("#pk-cards .pk-card")].map(card=>card.getBoundingClientRect()),first=cards[0];
    const tops=cards.map(card=>card.top);
    return{count:cards.length,centre:(Math.min(...cards.map(card=>card.left))+Math.max(...cards.map(card=>card.right)))/2-innerWidth/2,rows:Math.max(...tops)-Math.min(...tops)<first.height/2?1:2,top:Math.min(...cards.map(card=>card.top)),bottom:Math.max(...cards.map(card=>card.bottom)),
      backdrop:getComputedStyle(document.getElementById("picker")).pointerEvents,card:{x:first.x+first.width/2,y:first.y+first.height/2},x:window.__partyTest.world().player.x};
  });
  await a.page.waitForTimeout(1800);
  const desktopPicker=await pickerLayout(a.page),phonePicker=await pickerLayout(c.page);
  await a.page.screenshot({path:fileURLToPath(new URL("party-picker-desktop.png",results)),animations:"disabled"});
  await c.page.screenshot({path:fileURLToPath(new URL("party-picker-mobile.png",results)),animations:"disabled"});
  report.pickerLayouts={desktop:desktopPicker,phone:phonePicker};
  assert.equal(await c.page.locator("#pk-timer").evaluate(el=>getComputedStyle(el,"::after").content),'" (可按數字鍵選取)"');
  for(const layout of [desktopPicker,phonePicker]){assert.ok(layout.count>=1);assert.equal(layout.rows,1);assert.equal(layout.backdrop,"none");}
  for(const layout of [desktopPicker,phonePicker])assert.ok(Math.abs(layout.centre)<12,"the card row is centred");
  assert.ok(desktopPicker.top>390,"desktop cards sit below the player's head");
  assert.ok(phonePicker.bottom<844/2,"phone cards sit above the player");
  // A keyboard picks with number keys; whoever has picked keeps fighting without waiting for the rest.
  await a.page.keyboard.press("1");
  await a.page.waitForFunction(()=>window.__partyTest.world().state==="playing");
  await a.page.waitForTimeout(300);
  assert.equal(await a.page.evaluate(()=>window.__partyTest.world().state),"playing");
  assert.equal(await a.page.locator("#party-wait:not(.hidden)").count(),0);
  for(const person of [b,c])assert.equal(await person.page.evaluate(()=>window.__partyTest.world().state),"levelup");
  report.levelChoicesKeepBattleRunning=true;
  // While still choosing, a desktop player moves with the keyboard and with mouse hold-to-move.
  const bX=()=>b.page.evaluate(()=>window.__partyTest.world().player.x);
  let beforeMove=await bX();
  await b.page.keyboard.down("ArrowRight");await b.page.waitForTimeout(350);await b.page.keyboard.up("ArrowRight");
  assert.ok(await bX()-beforeMove>20,"keyboard moves while choosing");
  const ground={x:1100,y:450};
  assert.equal(await b.page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.tagName,ground),"CANVAS");
  beforeMove=await bX();
  await b.page.mouse.move(ground.x,ground.y);await b.page.mouse.down();await b.page.waitForTimeout(600);await b.page.mouse.up();
  assert.ok(await bX()-beforeMove>20,"mouse hold-to-move works while choosing");
  assert.equal(await b.page.evaluate(()=>window.__partyTest.world().state),"levelup");
  report.movesWhileChoosing=true;
  // On a phone one finger keeps steering with the floating joystick while another taps a card.
  const stick={x:60,y:500,id:0};
  assert.equal(await c.page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.tagName,stick),"CANVAS");
  const touch=await c.page.context().newCDPSession(c.page);
  await touch.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[stick]});
  for(let step=1;step<=6;step++){await touch.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{...stick,x:stick.x+step*12}]});await c.page.waitForTimeout(40);}
  const held={...stick,x:stick.x+72};
  await c.page.waitForFunction(x=>window.__partyTest.world().player.x>x+20,phonePicker.x);
  assert.equal(await c.page.evaluate(()=>window.__partyTest.world().state),"levelup");
  await touch.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[held,{x:phonePicker.card.x,y:phonePicker.card.y,id:1}]});
  await c.page.waitForTimeout(60);
  await touch.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[held]});
  await c.page.waitForFunction(()=>window.__partyTest.world().state==="playing");
  await touch.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  report.secondFingerPicksWhileSteering=true;
  await b.page.evaluate(()=>window.__partyTest.choose());await b.page.waitForTimeout(100);
  for(const person of people)await person.page.waitForFunction(()=>window.__partyTest.world().state==="playing");
  report.coordinatedLevelChoices=true;
  for(const person of people)await person.page.evaluate(()=>{const w=window.__partyTest.world();w.hp=Math.max(1,w.stats.maxHp/2);});
  const beforeHealing=await Promise.all(people.map(person=>person.page.evaluate(()=>window.__partyTest.world().hp)));
  await host.page.evaluate(()=>window.__partyTest.world().collect({kind:'meat',value:10}));
  for(const [index,person] of people.entries())await person.page.waitForFunction(before=>window.__partyTest.world().hp>before,beforeHealing[index]);
  report.sharedHealingPickup=true;
  await c.page.evaluate(()=>{const w=window.__partyTest.world();w.god=false;w.pickShieldUntil=0;w.hurtPlayer(w.stats.maxHp*10,undefined,true);});
  await c.page.waitForFunction(()=>window.__partyTest.world().player.dead);
  const down=await c.page.evaluate(()=>({x:window.__partyTest.world().player.x,y:window.__partyTest.world().player.y}));
  for(const person of [a,b])await person.page.evaluate(pos=>{const w=window.__partyTest.world();w.player.x=pos.x;w.player.y=pos.y;},down);
  await c.page.waitForFunction(()=>{const w=window.__partyTest.world();return !w.player.dead&&w.hp>0;},null,{timeout:12000});report.revive=true;
  // Transport and loot checks must not race new combat deaths or the skills
  // learned above. Keep the real networking and shared-monster paths active.
  for(const person of people)await person.page.evaluate(()=>{
    const w=window.__partyTest.world();w.god=true;
    if(w.player.dead)w.revivePlayer(1);
    w.hp=w.stats.maxHp;
    for(const weapon of w.weapons)weapon.timer=99999;
  });
  host=await hostOf(people);const previousHost=host,others=people.filter(person=>person!==host);
  // Five cards split 0/1/4. No single player's bonus equals the shared 1/6.
  const cards=[0,1,4];
  await Promise.all([host,...others].map((person,i)=>person.page.evaluate(n=>window.__partyTest.equipStemWorms(n),cards[i])));
  async function checkStemWormDrops(person){
    await person.page.waitForFunction(()=>{
      const w=window.__partyTest.world(),mates=[...w.coop.mates.values()];
      return w.coop.isHost&&w.coop.players()===3&&
        mates.reduce((sum,m)=>sum+m.stemWormPct,Math.round(w.stats.extraGemChance*100))===50;
    });
    const gems=await person.page.evaluate(()=>{
      const w=window.__partyTest.world();
      try{
        return [.1666,.1667].map(roll=>{
          const enemy=w.spawnEnemy("poring",1,false,{x:w.player.x+100,y:w.player.y});
          enemy.gemMult=3; // Both gems retain a positive value after sharing.
          const start=w.pickups.length;
          window.__roExtraGemRoll=roll;
          w.forceKill(enemy);
          const drops=w.pickups.slice(start);
          for(const drop of drops)drop.dead=true;
          return drops.filter(p=>p.kind.startsWith("gem_")).length;
        });
      }finally{delete window.__roExtraGemRoll;}
    });
    assert.deepEqual(gems,[2,1]);
    return gems;
  }
  report.stemWormDrops=[await checkStemWormDrops(host)];
  // Close the real transport before the offline toggle, so browser-specific TCP
  // timeout behavior cannot postpone server observation past the assertion.
  await previousHost.page.evaluate(()=>new Promise(resolve=>{const ws=window.__partyTestSocket;ws.addEventListener("close",resolve,{once:true});ws.close(4000,"fixture network loss");}));
  await previousHost.context.setOffline(true);
  await previousHost.page.waitForFunction(()=>window.__partyTest.world().state==="partywait");
  await Promise.any(others.map(person=>person.page.waitForFunction(()=>window.__partyTest.world().coop.isHost,null,{timeout:15000})));
  await previousHost.context.setOffline(false);
  await previousHost.page.waitForFunction(()=>{const w=window.__partyTest.world();return w.standaloneParty.client.online&&w.coop.mates.size===2&&!w.coop.isHost&&w.state==="playing";},null,{timeout:20000});
  report.hostHandoffAndReconnect=true;console.log("Host handoff and original-slot reconnect passed");
  report.stemWormDrops.push(await checkStemWormDrops(await hostOf(people)));
  // A host whose tab goes to the background hands the battle to a foreground
  // teammate while keeping its connection, then stays a replica on return.
  host=await hostOf(people);const awayHost=host;
  const setHidden=hidden=>awayHost.page.evaluate(hidden=>{
    for(const [key,value] of [["visibilityState",hidden?"hidden":"visible"],["hidden",hidden]])Object.defineProperty(document,key,{configurable:true,get:()=>value});
    document.dispatchEvent(new Event("visibilitychange"));
  },hidden);
  // Deaths remembered from earlier hosts must not hide what the new host spawns:
  // the new host numbers past every death it saw, and everyone forgets them on a handoff.
  await awayHost.page.evaluate(()=>{const dead=window.__partyTest.world().netDead;for(let nid=1;nid<=20000;nid++)dead.add(nid);});
  for(const person of people.filter(person=>person!==awayHost))await person.page.evaluate(()=>window.__partyTest.world().netDead.add(50000));
  await setHidden(true);
  const awayTaker=await Promise.any(people.filter(person=>person!==awayHost).map(person=>person.page.waitForFunction(()=>window.__partyTest.world().coop.isHost,null,{timeout:10000}).then(()=>person)));
  await awayHost.page.waitForFunction(()=>{const w=window.__partyTest.world();return !w.coop.isHost&&w.standaloneParty.client.online;});
  await setHidden(false);
  report.stemWormDrops.push(await checkStemWormDrops(awayTaker));
  await awayTaker.page.evaluate(()=>{
    const w=window.__partyTest.world(),before=new Set(w.enemies),id=w.script.bosses[0].id;
    w.spawnBoss(id,w.player.x+240,w.player.y);
    // Discarded actors can remain in the array until the next simulation tick.
    window.__partyAwayBoss=w.enemies.find(enemy=>!before.has(enemy)&&enemy.def.id===id);
    if(!window.__partyAwayBoss)throw Error('The handoff fixture did not create a new boss');
  });
  const awayBoss=await awayTaker.page.waitForFunction(()=>{const enemy=window.__partyAwayBoss;return enemy&&!enemy.dead&&!enemy.removed&&enemy.nid;}).then(handle=>handle.jsonValue());
  await awayTaker.page.evaluate(()=>{delete window.__partyAwayBoss;});
  report.backgroundBossNid=awayBoss;
  assert.ok(awayBoss>50000,`the new host numbers past the deaths it saw (boss nid ${awayBoss})`);
  for(const person of people.filter(person=>person!==awayTaker))await person.page.waitForFunction(nid=>window.__partyTest.world().enemies.some(e=>e.nid===nid&&!e.dead&&!e.removed),awayBoss,{timeout:10000});
  assert.equal(await awayHost.page.evaluate(()=>window.__partyTest.world().coop.isHost),false,"a returning player does not take the battle back");
  for(const person of people.filter(person=>person!==awayTaker))assert.equal(await person.page.evaluate(()=>window.__partyTest.world().coop.isHost),false);
  await awayTaker.page.evaluate(()=>{const w=window.__partyTest.world();for(const e of [...w.enemies])if(!e.dead){e.hp=0;w.killEnemy(e);}});
  report.backgroundHostHandoff=true;console.log("Background host handoff passed");
  host=await hostOf(people);
  const inventories=await Promise.all(people.map(person=>person.page.evaluate(()=>window.__partyTest.character().inventory.length)));
  // Catalog bindings are module-scoped; expose only the two fixture IDs through the existing test hook.
  const lootCatalog=await host.page.evaluate(()=>window.__partyTest.lootCatalog());
  await c.page.locator('#minimap-toggle').tap();
  assert.equal(await c.page.locator('#minimap canvas').isVisible(),false);
  assert.equal(await a.page.locator('#minimap canvas').isVisible(),true,"Minimap visibility is local to each player");
  for(const [kind,id] of [['loot',1101],['card',lootCatalog.card],['egg',lootCatalog.egg]]){
    await host.page.evaluate(({kind,id})=>window.__partyTest.world().coop.lootRoll(kind,id,0),{kind,id});
    // Shared drops land in the top-right feed without pausing anyone.
    for(const person of people){
      await person.page.locator('#party-loot-feed .party-loot').first().waitFor();
      assert.equal(await person.page.locator('#drop-reveal:not(.hidden)').count(),0);
      assert.equal(await person.page.evaluate(()=>window.__partyTest.world().state),'playing');
      assert.equal(await person.page.evaluate(()=>window.__partyTest.world().coop.busy),false);
    }
  }
  for(const person of people)assert.equal(await person.page.locator('#party-loot-feed .party-loot').count(),3);
  const lootTop=await c.page.locator('#party-loot-feed').evaluate(feed=>feed.getBoundingClientRect().top);
  assert.ok(lootTop>=await c.page.locator('#timer-box').evaluate(timer=>timer.getBoundingClientRect().bottom));
  await c.page.locator('#minimap-toggle').tap();
  assert.ok(await c.page.locator('#party-loot-feed').evaluate((feed,y)=>feed.getBoundingClientRect().top>y,lootTop));
  report.sharedLootCornerFeed=true;
  const receipt=report.sharedReceipts.find(item=>item.kind==='loot');
  await host.page.evaluate(loot=>window.__partyTest.world().coop.link.shareLoot(loot),receipt);await host.page.waitForTimeout(150);
  for(const person of people){const counts=await person.page.evaluate(()=>{const w=window.__partyTest.world();return[w.runLoot.filter(x=>x.id===1101).length,w.runCards.length,w.runEggs.length];});assert.deepEqual(counts,[1,1,1]);}
  report.everyPlayerGetsEveryDrop=true;report.sharedLootReplayOnce=true;
  await host.page.evaluate(()=>window.__partyTest.end(true));
  for(const person of people)await person.page.locator("#gameover:not(.hidden)").waitFor();
  for(const person of people)await person.page.evaluate(()=>{const w=window.__partyTest.world();w.coop.onData(w.coop.host,{k:"over",win:true});});
  for(const [index,person]of people.entries()){
    const saved=await person.page.evaluate(()=>window.__partyTest.character());
    assert.equal(saved.record.runs,1,"settlement is applied once");assert.equal(saved.inventory.length,inventories[index]+1);
    assert.deepEqual(await person.page.evaluate(()=>window.__partyErrors),[]);
  }
  report.localSettlementOnce=true;
  for(const person of people){await person.page.locator("#btn-restart").click();await person.page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:60000});}
  for(const person of people){
    assert.equal(await person.page.locator('#lobby-ui #lobby-chat').count(),1);
    assert.equal(await person.page.locator('#chat-log .chat-line').filter({hasText:'三人隊伍聊天驗證'}).count(),0);
    assert.equal(await person.page.locator('.standalone-party').isVisible(),false);
  }
  for(const person of people){if(!await person.page.locator('#chat-tabs .general').isVisible())await person.page.locator('#chat-toggle').click();await person.page.locator('#chat-tabs .general').click();await person.page.locator('#chat-log .chat-line.general').filter({hasText:'出團公開發話驗證'}).waitFor();}
  report.publicChatHistoryOnReturn=true;
  await observer.page.locator('#town-count').filter({hasText:'在線 5 / 南門 5 人'}).waitFor();
  report.returnToTown=true;
  // The team survives the battle: same three members back in the lobby, nobody ready,
  // the leader still leads and can take everyone out again.
  for(const person of people){
    await person.page.waitForFunction(()=>document.querySelector('#town-party-window .pw-heading')?.textContent==='組隊 3/3'&&document.querySelectorAll('#town-party-window .pw-state[data-state="ready"]').length===0,null,{timeout:15000});
    assert.deepEqual(await person.page.locator('#town-party-window .pw-name').evaluateAll(nodes=>nodes.map(node=>node.firstChild.textContent)),people.map(p=>p.name));
    await person.page.locator('#chat-log .chat-line').filter({hasText:'隊伍仍保留'}).first().waitFor({state:'attached'});
  }
  // Reloading the page keeps the party slot: the leader comes back as the same
  // member through the saved session, still leading, instead of joining again.
  const savedSlot=()=>a.page.evaluate(()=>JSON.parse(sessionStorage.getItem("ro-party-session")??"null")?.mid);
  const leaderSlot=await savedSlot();assert.equal(typeof leaderSlot,"number");
  await a.page.reload({waitUntil:"domcontentloaded"});
  await a.page.waitForFunction(()=>window.__partyTest&&!document.querySelector("#sp-play").disabled,null,{timeout:120000});
  await a.page.locator("#sp-play").click();await a.page.locator("#charselect:not(.hidden)").waitFor();
  await a.page.evaluate(({name,job})=>window.__partyTest.make(name,job),{name:a.name,job:a.job});await a.page.locator("#btn-town").click();
  await a.page.locator('#south-gate-town[data-connection="online"]').waitFor({timeout:20000});await a.page.locator("#loading").waitFor({state:"hidden",timeout:120000});
  for(const person of people)await person.page.waitForFunction(()=>document.querySelector('#town-party-window .pw-heading')?.textContent==='組隊 3/3',null,{timeout:20000});
  assert.equal(await savedSlot(),leaderSlot,"the reloaded page reuses its slot");
  report.reloadKeepsPartySlot=true;console.log("Reload keeps the party slot passed");
  for(const person of people){await openPartyUI(person);await person.page.waitForFunction(()=>{const b=document.querySelector('[data-party-action="ready"]');return b&&!b.disabled;});await person.page.locator('[data-party-action="ready"]').click();}
  await a.page.waitForFunction(()=>!document.querySelector('[data-party-action="start"]')?.disabled);
  await a.page.locator('[data-party-action="start"]').click();
  for(const person of people)await person.page.waitForFunction(()=>{const w=window.__partyTest.world();return w?.coop?.started&&w.coop.mates.size===2&&w.state!=="over";},null,{timeout:60000});
  // Combat and damage were verified above. Keep this second run alive while
  // slow asset reloads exercise party recovery and plaza navigation.
  for(const person of people)await person.page.evaluate(()=>{window.__partyTest.world().god=true;});
  report.teamKeptAfterBattle=true;
  // The original characters have no cards in the second run.
  for(const person of people)await person.page.waitForFunction(()=>{
    const w=window.__partyTest.world();
    return !w.stats.ext.stemWormChance&&w.coop.players()===3&&[...w.coop.mates.values()].every(m=>m.stemWormPct===0);
  });
  report.stemWormReset=true;
  // A member who drops and reloads mid-battle goes straight back into the
  // running battle from the south gate, instead of waiting there for a start.
  // Choosing level-up cards still counts as an active cooperative battle.
  const dropped=people.find(person=>person!==a);
  await dropped.page.reload({waitUntil:"domcontentloaded"});
  for(const person of people.filter(person=>person!==dropped))await person.page.waitForFunction(()=>window.__partyTest.world().coop.mates.size===1,null,{timeout:20000});
  await dropped.page.waitForFunction(()=>window.__partyTest&&!document.querySelector("#sp-play").disabled,null,{timeout:120000});
  await dropped.page.locator("#sp-play").click();await dropped.page.locator("#charselect:not(.hidden)").waitFor();
  await dropped.page.evaluate(({name,job})=>window.__partyTest.make(name,job),{name:dropped.name,job:dropped.job});await dropped.page.locator("#btn-town").click();
  await dropped.page.waitForFunction(()=>{const w=window.__partyTest.world();return w?.standaloneParty&&w.coop?.started&&w.coop.mates.size===2&&["playing","levelup"].includes(w.state);},null,{timeout:60000});
  for(const person of people)await person.page.waitForFunction(()=>{const w=window.__partyTest.world();return w.coop.mates.size===2&&w.state!=="over";},null,{timeout:20000});
  assert.equal(await dropped.page.locator("#south-gate-town").isVisible().catch(()=>false),false,"the battle replaces the south gate");
  report.reloadRejoinsRunningBattle=true;console.log("Reload rejoins the running battle passed");
  // Going to the central plaza after the reload instead: the plaza offers the
  // battle that is still running, and accepting it goes back through the south gate.
  await dropped.page.reload({waitUntil:"domcontentloaded"});
  for(const person of people.filter(person=>person!==dropped))await person.page.waitForFunction(()=>window.__partyTest.world().coop.mates.size===1,null,{timeout:20000});
  await dropped.page.waitForFunction(()=>window.__partyTest&&!document.querySelector("#sp-play").disabled,null,{timeout:120000});
  await dropped.page.locator("#sp-play").click();await dropped.page.locator("#charselect:not(.hidden)").waitFor();
  await dropped.page.evaluate(({name,job})=>window.__partyTest.make(name,job),{name:dropped.name,job:dropped.job});await dropped.page.locator("#btn-play").click();
  await dropped.page.locator("#npc-dialog:not(.hidden) #npc-name",{hasText:"組隊戰鬥"}).waitFor({timeout:120000});
  await dropped.page.locator("#npc-options button",{hasText:"回到戰鬥"}).click();
  await dropped.page.waitForFunction(()=>{const w=window.__partyTest.world();return w?.standaloneParty&&w.coop?.started&&w.coop.mates.size===2&&["playing","levelup"].includes(w.state);},null,{timeout:60000});
  for(const person of people)await person.page.waitForFunction(()=>{const w=window.__partyTest.world();return w.coop.mates.size===2&&w.state!=="over";},null,{timeout:20000});
  report.plazaOffersRunningBattle=true;console.log("Central plaza offers the running battle passed");
  assert.deepEqual(report.battleDestinations,[battleURL.replace(/^http/,"ws")+"/socket"]);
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
