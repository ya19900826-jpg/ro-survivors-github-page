import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createGuildWar} from "../server/guild-war.mjs";
import {defaults} from "../server/guild-war-settings.mjs";
import {sniperTree} from "./fixtures/guild-war-sniper.mjs";
import {WAR_CARDS, cardType, SLOTS, PVP_RATIO, METAL_HP, CENTER, CELL, freshBuild} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";
const save = page => page.evaluate(async () => {
  const {progressStorage} = await import("./save-storage.js");
  const {saveKey} = await import("./save-slots.js");
  return ["ro-survivors.characters.v1", "ro-survivors.account.v1"].map(key => progressStorage.getItem(saveKey(key)));
});
// Interleave equipment types and fill both independent accessory pools.
const fullSet=[4004,4021,4123,4006,4002,4075,4010,4100,4009,4007,4090,4033,4077,4093,4625,4291,4019,4023];
const secondWeapon=[4147,4025,4026,4030];

async function checkSockets(dialog,ids,capacity=18){
  const rows=await dialog.locator(".war-rack [data-equipment]").evaluateAll(nodes=>nodes.map(node=>({
    key:node.dataset.equipment,
    name:node.querySelector(".war-socket-gear b").textContent,
    cards:[...node.querySelectorAll("[data-equipped-card]")].map(c=>Number(c.dataset.equippedCard)),
    empty:node.querySelectorAll(".war-socket-empty").length,
  })));
  assert.equal(rows.reduce((total,row)=>total+row.cards.length+row.empty,0),capacity);
  assert.equal(rows.some(row=>row.key==="shield"),capacity===18);
  assert.deepEqual(rows.flatMap(row=>row.cards).sort(),[...ids].sort());
  assert.equal(rows.some(row=>row.key==="offhand"),capacity===20);
  assert.equal(rows.filter(row=>row.key.startsWith("accessory")).length,2);
  for(const row of rows){
    assert.ok(row.name);
    const type=cardType(row.key);
    assert.equal(row.cards.length+row.empty,SLOTS[type][1]);
    for(const id of row.cards)assert.equal(WAR_CARDS[id].slot,type);
  }
}

async function checkRanking(table, rows) {
  await table.waitFor();
  const rendered=await table.evaluate(node=>({
    custom:node.querySelectorAll(".guild-custom").length,
    columns:[...node.querySelectorAll("th")].map(cell=>cell.textContent),
    rows:[...node.tBodies[0].rows].map(tr=>[
      tr.cells[0].textContent.replace("👑","").trim(),
      !!tr.querySelector('.war-crown[aria-label="原城主"]'),
      tr.cells[1].textContent,tr.cells[2].textContent,
      tr.cells[3]?.firstChild.textContent??null,tr.querySelector(".war-points small")?.textContent??null,
    ]),
  }));
  const settled=rows.some(r=>r.holdBonus!=null);
  assert.equal(rendered.custom,rows.filter(r=>r.pixels).length);
  assert.deepEqual(rendered.columns,["公會","攻佔次數","擊殺",...settled?["結算分數"]:[]]);
  assert.deepEqual(rendered.rows,rows.map(r=>[r.name,r.openingOwner,String(r.captures),String(r.kills),
    settled?String(r.score):null,r.holdBonus?"守城 +5":null]));
}

async function checkWarCrests(a,b,war){
  const rival="#run-labels .war-rival b";
  for(const [page,guild,player] of [[a,"新月軍團","WarMage"],[b,"星光旅團","SameHero"]]){
    const label=page.locator(rival);
    const expected=page.locator(".war-list tbody tr").filter({hasText:guild}).locator(".guild-crest");
    const icon=label.locator(".guild-crest");
    await icon.waitFor();
    assert.equal(await icon.getAttribute("aria-label"),await expected.getAttribute("aria-label"));
    assert.equal(await label.textContent(),player,"rival nameplate text contains only the character name");
    assert.ok(await icon.evaluate((node,name)=>node.nextSibling?.textContent===name,player));
    assert.equal(await page.locator("#run-labels .war-name").count(),1);
    assert.equal(await page.locator("#hud-name .guild-crest").count(),0);
  }
  const home=war.arena.rank().find(row=>row.name==="星光旅團");
  war.arena.refreshEmblem({guild:home.id,emblem:home.emblem,pixels:war.pixels});
  const image=b.locator(rival+" > img.guild-custom");
  await image.waitFor({timeout:5000});
  assert.equal(await image.getAttribute("src"),"data:image/webp;base64,"+war.pixels.slice(5));
  await image.evaluate(img=>img.decode());
  assert.equal(await b.locator(rival).textContent(),"SameHero");
  assert.equal(await a.locator(rival+" > .guild-custom").count(),0);
  if(process.env.GUILD_SCREENSHOTS)await b.screenshot({path:process.env.GUILD_SCREENSHOTS+"/crests-mobile.png"});
  war.arena.refreshEmblem({guild:home.id,emblem:home.emblem});
  await b.locator(rival+' > svg[aria-label="緋紅王冠"]').waitFor({timeout:5000});
  assert.equal(await b.locator(rival).textContent(),"SameHero");
  console.log("Desktop and mobile nameplates tracked each guild's built-in and custom crests.");
}

// Seed resolved strikes to advance the isolated ledger to specific battle states.
// Advance only the disposable arena clock between hits, never the browser's.
function attack(war, target, epoch, hits, guild="other") {
  const {id} = war.arena.join(
    {seat:"attacker-"+guild, guild, name:guild==="other"?"遠征騎士團":"攻城旅團", emblem:5,pixels:war.pixels},
    {name:"騎士", look:{job:"swordsman", gender:"m"}},
    {...freshBuild("swordsman"), skills:["magnum","sword_dance","shield_bash","endure"]},
    war.arena.start);
  assert.ok(id);
  for (let seq=1; seq<=hits; seq++) {
    war.advance(2000);
    war.arena.resolve(id, {t:"native", seq, life:1, hits:[[target,3000,epoch]]});
  }
  war.arena.leave(id);
}

// Speed up a third player's farming on the isolated test server. Every XP
// credit still requires a real kill and an accepted pickup ID.
function farmTo(war,target){
  const arena=war.arena;
  const player=arena.join({seat:"farmer",guild:"other",name:"遠征騎士團",emblem:5},
    {name:"農夫",look:{job:"swordsman",gender:"m"}},
    {...freshBuild("swordsman"),skills:["magnum","sword_dance","shield_bash","endure"]},arena.start);
  assert.ok(player.id);
  // Walk the fixture player out of its random corner into range of all gates.
  const [,x,y]=player.spawn,dy=y<CENTER.y?5*CELL:-5*CELL;
  for(let seq=1;seq<=2;seq++){
    war.advance(500);
    arena.control(player.id,{t:"native",seq,life:player.spawn[6],x,y:y+seq*dy});
  }
  for(let seq=3;arena.status().level<target;seq++){
    assert.ok(seq<500,"expected shared XP from the fixture's monster kills");
    war.advance(2000);
    const hits=arena.roster().filter(r=>r.id<0).map(r=>[r.id,3000,0]);
    arena.resolve(player.id,{t:"native",seq,life:player.spawn[6],hits});
    const credits=arena.tick().events.filter(e=>e.kind==="slain"&&e.by===player.id).map(e=>e.id);
    if(credits.length)assert.ok(arena.collect(player.id,credits));
  }
  arena.leave(player.id);
  war.advance(5100);
  arena.tick();
}

async function verifyProgression(a,b,war){
  // Keep the shared room live. Isolate a single player's kills from incidental
  // attacks, and collect their drops only once the first elite has died.
  await Promise.all([a,b].map(page=>page.evaluate(()=>{
    const g=window.__warGame();
    g.god=true;
    g.updateRunWeapons=()=>{};
    g.updatePickups=()=>{};
  })));
  await a.waitForTimeout(550);
  const baseline=await a.evaluate(()=>window.__warGame().kills);
  await a.evaluate(()=>{
    const g=window.__warGame();
    g.autoPick=g.autoDeity=g.autoChest=true;
  });
  const killer=await b.evaluate(()=>window.__warGame().guildWar.me);
  const harvest=setInterval(()=>{
    const monsters=war.arena.roster().filter(e=>e.id<0).map(e=>[e.id,3000,0]);
    war.arena.blow(killer,monsters);
  },180);
  try{
    await b.waitForFunction(()=>{
      const drops=window.__warGame().pickups;
      return drops.some(p=>p.kind==="chest")&&drops.some(p=>p.kind==="meat")&&drops.some(p=>p.kind==="zeny"&&p.value>=30);
    },null,{timeout:45000});
  }finally{clearInterval(harvest);}
  const drops=await b.evaluate(()=>{
    const g=window.__warGame();
    return {kinds:g.pickups.map(p=>p.kind),kills:g.kills,hp:g.stats.maxHp,level:g.level};
  });
  assert.ok(drops.kills>0&&drops.kinds.some(k=>k.startsWith("gem_"))&&drops.kinds.includes("zeny"));
  assert.ok(drops.kinds.every(k=>/^(gem_(red|blue|yellow)|zeny|meat|magnet|chest)$/.test(k)));
  assert.equal(await a.evaluate(()=>window.__warGame().kills),baseline);
  console.log("Private, server-confirmed monster drops",drops.kills,[...new Set(drops.kinds)]);
  await b.evaluate(()=>{
    const g=window.__warGame();
    g.autoPick=false;
    // Make the first picker deterministic regardless of the drop locations.
    window.__tryChest=g.tryOpenChest;
    g.tryOpenChest=()=>{};
    delete g.updatePickups;
    g.vacuum(true);
  });
  const offer=async kind=>{
    await b.waitForFunction(k=>{
      const g=window.__warGame();
      return g.state==="levelup"&&!!g.hand?.[k]&&!document.querySelector("#picker").classList.contains("hidden");
    },kind,{timeout:20000});
    await b.waitForTimeout(1300);
    if(process.env.GUILD_SCREENSHOTS)await b.screenshot({path:process.env.GUILD_SCREENSHOTS+"/war-"+kind+".png"});
  };
  await offer("level");
  const picked=await b.evaluate(()=>{
    const g=window.__warGame(),id=g.hand.level[0].id;
    return {id,rank:g.skillLevel(id),level:g.level,hp:g.stats.maxHp,time:g.time};
  });
  assert.ok(picked.level>drops.level&&picked.hp>drops.hp);
  await b.keyboard.press("1");
  await b.waitForFunction(({id,rank,time})=>{
    const g=window.__warGame();
    return g.skillLevel(id)===rank+1&&g.time>time;
  },picked);
  await b.evaluate(()=>{
    const g=window.__warGame();
    if(g.hand?.level)document.querySelector("#pk-bar .pk-act").click();
    else g.autoPick=true;
  });
  await offer("chest");
  const base=war.arena.status().level;
  assert.ok(base>=5);
  await a.waitForFunction(level=>{
    const g=window.__warGame();
    return g.level===level&&g.chestsOpened===Math.floor(level/5)&&g.zeny===0;
  },base);
  assert.ok(await b.evaluate(level=>{
    const g=window.__warGame();
    return g.level===level+5&&g.openingCost===0&&g.openingChest.guaranteed;
  },base));
  // Accept all free draws, then collect a real personal chest with Zeny.
  const coins=await b.evaluate(()=>window.__warGame().zeny);
  for(let i=1;i<=Math.floor(base/5);i++){
    await b.waitForFunction(n=>window.__warGame().chestsOpened===n&&window.__warGame().hand?.chest,i);
    await b.waitForTimeout(950);
    await b.keyboard.press("1");
    await b.waitForFunction(n=>[...window.__warGame().runItems.slots.values()].reduce((s,r)=>s+r.vals.length,0)>=n,i);
  }
  assert.equal(await b.evaluate(()=>window.__warGame().zeny),coins);
  await b.evaluate(()=>{window.__warGame().tryOpenChest=window.__tryChest;});
  await offer("chest");
  const paid=await b.evaluate(()=>{
    const g=window.__warGame();
    // A second randomly dropped chest must not open before the pending
    // level and deity choices from this controlled pickup are tested.
    g.updatePickups=()=>{};
    window.__originalWarHand=g.hand;
    window.__warConnection.close();
    return [g.zeny,g.chestsOpened];
  });
  await b.waitForFunction(()=>window.__warGame()?.guildWar.waiting);
  await b.waitForFunction(()=>window.__warGame()?.guildWar.waiting===false,null,{timeout:15000});
  assert.ok(await b.evaluate(()=>window.__warGame().hand===window.__originalWarHand));
  assert.deepEqual(await b.evaluate(()=>[window.__warGame().zeny,window.__warGame().chestsOpened]),paid);
  console.log("Reconnect preserved the open, paid chest.");
  const item=await b.evaluate(()=>{
    const g=window.__warGame(),choice=g.hand.chest[0];
    if(!g.chestsOpened||!(g.openingCost>0))throw Error("Expected a paid chest");
    return {slot:choice.slot,item:choice.item};
  });
  farmTo(war,20);
  await b.waitForFunction(()=>window.__warGame().level===25);
  assert.ok(await b.evaluate(()=>window.__warGame().hand===window.__originalWarHand));
  await b.evaluate(()=>{window.__warGame().autoChest=true;});
  await b.keyboard.press("1");
  await b.waitForFunction(({slot,item})=>{
    const g=window.__warGame();
    return g.runItems.slots.get(slot)?.item===item&&g.skillDeityPending&&!g.hand&&g.state==="levelup";
  },item);
  await b.waitForTimeout(1400);
  if(process.env.GUILD_SCREENSHOTS){
    await b.locator("#announce.show").waitFor({state:"hidden"});
    await b.screenshot({path:process.env.GUILD_SCREENSHOTS+"/war-deity.png",animations:"disabled"});
  }
  await b.keyboard.press("1");
  await b.waitForFunction(()=>!!window.__warGame().runItems.skillDeity());
  assert.ok(await b.evaluate(()=>{
    const g=window.__warGame();
    return g.level>=20&&g.runItems.skillDeity().vals.length>0&&!g.pendingLevelUps;
  }));
  farmTo(war,30);
  await b.waitForFunction(()=>{
    const g=window.__warGame();
    return g.level===35&&g.chestsOpened===6&&g.state==="playing"&&
      g.runItems.skillDeity()?.vals.length===2&&!g.pendingLevelUps;
  });
  await a.waitForFunction(()=>window.__warGame().level===30&&window.__warGame().chestsOpened===6);
  for(const [page,bonus,label] of [[a,0,"desktop"],[b,5,"mobile"]]){
    await page.locator(".war-progress").filter({hasText:"戰場 Lv.30　個人 +"+bonus+"　寶箱 6/8"}).waitFor();
    assert.ok(await page.evaluate(()=>{
      const rect=id=>document.getElementById(id).getBoundingClientRect();
      const war=rect("guild-war-hud"),timer=rect("timer-box");
      return war.bottom<innerHeight&&war.right<=innerWidth&&
        (war.top>=timer.bottom||war.right<=timer.left||war.left>=timer.right);
    }),"battle progress does not cover time or Zeny");
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/balance-"+label+".png"});
  }
  console.log("Expedition upgrade, paid treasure, simultaneous XP and skill deity passed.");

  const progress=()=>b.evaluate(()=>{
    const g=window.__warGame();
    return [g.level,g.exp,g.zeny,g.stats.maxHp,g.slots.map(id=>g.skillLevel(id)),[...g.runItems.slots]];
  });
  await b.evaluate(()=>{
    const g=window.__warGame();
    g.god=false;
  });
  const beforeDeath=await progress();
  const source=await a.evaluate(()=>window.__warGame().guildWar.me);
  const victim=war.arena.tick().entities.find(q=>q[0]===killer);
  for(let i=0;i<Math.ceil(victim[3]/(3000*PVP_RATIO));i++){
    war.advance(2000);war.arena.blow(source,[[killer,3000,victim[6]]]);
  }
  await b.waitForFunction(()=>window.__warGame().player.dead,null,{timeout:5000});
  await b.locator("#guild-war-respawn").filter({hasText:"第 1 次陣亡"}).waitFor();
  await b.evaluate(()=>window.__warConnection.close());
  await b.waitForFunction(()=>!window.__warGame().player.dead,null,{timeout:15000});
  assert.deepEqual(await progress(),beforeDeath);
  console.log("Respawn preserved skill ranks, deity, treasure and unspent currency.");
  return b.evaluate(()=>[...window.__warGame().runItems.slots].filter(([slot])=>slot!=="skill"));
}

async function verifyHunter(page,screen){
  const current={id:"test-hunter",equipped:{},inventory:[],name:"獵鷹",job:"archer",promotion:"hunter",look:{gender:"m",hair:1,hairColor:0,cloth:0},spec:0,
    talents:{"archer.0.owls_eye":5,"archer.0.ds_dmg":5,"hunter.0.blitz":1,"hunter.0.hawk_eye":5,
      "hunter.0.blitz_cd":3,"hunter.0.plumage":5,"hunter.0.keen_eye":5,"hunter.0.blitz_count":2}};
  await page.evaluate(hero=>{window.__warFixture=hero;},current);
  await page.locator("#guild-war-open").click();
  const dialog=page.locator("#guild-war");
  const load=dialog.locator("[data-war-import]");
  const rank=id=>dialog.locator('[data-t="'+id+'"] .rank').textContent();
  const reset=dialog.locator("[data-war-reset]");
  await reset.waitFor();
  assert.ok(await load.isHidden(),"the character tree needs no manual import");
  await dialog.getByText(/已套用角色天賦/).waitFor();
  assert.equal(await dialog.locator(".talent-trees .tree-col:visible").count(),3);
  assert.equal(await rank("hunter.0.blitz_cd"),"3/3","open with the current specialization already applied");
  assert.equal(await dialog.locator("[data-spec]").count(),0);
  await screen(page,"hunter-initial");
  await reset.click();
  await dialog.getByText(/角色本身的配點不會改變/).waitFor();
  await screen(page,"hunter-reset-confirm");
  await dialog.locator(".npc-window").getByRole("button",{name:"取消"}).click();
  assert.equal(await rank("hunter.0.blitz_cd"),"3/3");
  await reset.click();
  await dialog.locator(".npc-window button.primary").click();
  assert.equal(await rank("hunter.0.blitz_cd"),"0/3");
  assert.ok(await load.isVisible());
  await screen(page,"hunter-reset");
  await dialog.locator('[data-war-tab="skills"]').click();
  await dialog.locator('[data-war-tab="talents"]').click();
  assert.equal(await rank("hunter.0.blitz"),"0/1","tab changes must not undo a war reset");
  await dialog.locator('[data-job="archer"]').click();
  assert.equal(await rank("archer.0.owls_eye"),"5/5","reset only affects the active job");
  await dialog.locator('[data-job="hunter"]').click();
  assert.deepEqual(await page.evaluate(()=>window.__warFixture),current);
  await dialog.locator("[data-war-spec-reset]").click();
  await dialog.locator(".npc-window button.primary").click();
  await dialog.locator(".tree-col [data-spec='1']").click();
  await dialog.locator(".npc-window button.primary").click();
  await dialog.locator('[data-t="hunter.1.claymore"]').click();
  assert.equal(await dialog.locator('[data-t="hunter.1.claymore"] .rank').textContent(),"1/1");
  await load.click();
  await dialog.getByText(/已套用角色天賦/).waitFor();
  assert.equal(await rank("hunter.0.blitz"),"1/1");
  assert.equal(await rank("hunter.1.claymore"),"0/1");
  await dialog.locator("[data-war-spec-reset]").click();
  await dialog.locator(".npc-window button.primary").click();
  assert.equal(await rank("hunter.0.blitz"),"0/1");
  assert.equal(await dialog.locator("[data-spec]").count(),3);
  await load.click();
  await dialog.locator('[data-job="archer"]').click();
  assert.equal(await rank("archer.0.owls_eye"),"5/5");
  await dialog.locator('[data-job="hunter"]').click();
  await dialog.locator('[data-t="hunter.0.blitz_cd"]').click({button:"right"});
  assert.equal(await rank("hunter.0.blitz_cd"),"2/3");
  assert.deepEqual(await page.evaluate(()=>window.__warFixture),current);
  await load.click();
  assert.equal(await rank("hunter.0.blitz_cd"),"3/3");
  await page.mouse.move(10,10);
  await screen(page,"hunter-talents");
  await dialog.locator('[data-job="archer"]').click();
  await screen(page,"archer-talents");
  await dialog.locator('[data-job="hunter"]').click();
  await page.setViewportSize({width:390,height:740});
  await screen(page,"hunter-mobile");
  await dialog.locator('[data-war-tab="skills"]').click();
  assert.equal(await dialog.locator('[data-skill="detecting"],[data-skill="claymore_trap"],[data-skill^="advanced_"]').count(),0);
  for(const id of ["double_strafe","arrow_shower","arrow_rain","fire_arrow","blitz_beat"])await dialog.locator('[data-skill="'+id+'"]').click();
  await dialog.getByRole("button",{name:"選擇裝備",exact:true}).click();
  assert.deepEqual(await dialog.locator('[data-slot="weapon"] b').allTextContents(),["制式弩弓","制式短劍"]);
  await dialog.locator('[data-slot="weapon"][data-variant="18"]').click();
  assert.equal(await dialog.locator('[data-slot="shield"]').count(),2);
  await dialog.locator('[data-slot="weapon"][data-variant="1"]').click();
  assert.equal(await dialog.locator('[data-slot="shield"]').count(),0);
  await page.setViewportSize({width:1280,height:900});
  await screen(page,"hunter-gear");
  await dialog.getByRole("button",{name:"選擇卡片",exact:true}).click();
  assert.equal(await dialog.locator('[data-card="4146"]').count(),0);
  await checkSockets(dialog,[],16);
  assert.match(await dialog.locator('[data-equipment="weapon"]').innerText(),/制式弩弓/);
  const bowCards=fullSet.filter(id=>WAR_CARDS[id].slot!=="shield");
  for(const id of bowCards)await dialog.locator('[data-card="'+id+'"]').click();
  await checkSockets(dialog,bowCards,16);
  await dialog.locator('[data-equipment="weapon"] .war-socket-gear').click();
  await dialog.getByRole("button",{name:"只看王卡"}).click();
  await screen(page,"hunter-cards");
  await page.setViewportSize({width:390,height:740});
  await dialog.locator(".war-back-to-gear").click();
  await screen(page,"hunter-cards-mobile");
  await dialog.locator('[data-equipped-card="4123"] .war-eject').click();
  await dialog.locator('[data-equipment="shoes"] .war-socket-empty').click();
  await dialog.getByRole("searchbox").fill("虎王");
  assert.equal(await dialog.locator("[data-card]:visible").count(),1);
  await dialog.locator('[data-card="4123"]').click();
  await dialog.locator('[data-equipment="shoes"] [data-equipped-card="4123"]').waitFor();
  const openRecords=()=>dialog.locator('[data-war-tab="records"]').click();
  const record=n=>dialog.locator('[data-war-record="'+n+'"]');
  const action=(n,name)=>record(n).getByRole("button",{name,exact:true}).click();
  const saveKit=async(n,name)=>{
    await action(n,"儲存目前配置");
    await record(n).getByLabel("配置名稱").fill(name);
    await action(n,"確認儲存");
  };
  await openRecords();
  assert.equal(await dialog.locator("[data-war-record]").count(),5);
  await saveKit(1,"鷹擊守城");
  await dialog.locator('[data-war-tab="gear"]').click();
  await dialog.locator('[data-slot="headgear"][data-variant="2"]').click();
  await dialog.locator('[data-war-tab="cards"]').click();
  await dialog.locator('[data-equipped-card="4123"] .war-eject').click();
  await openRecords();
  await saveKit(5,"攻城備用");
  await action(1,"覆寫");
  await action(1,"取消");
  assert.match(await record(1).innerText(),/鷹擊守城/);
  await screen(page,"war-records-mobile");
  await page.setViewportSize({width:1280,height:900});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  await screen(page,"war-records-desktop");
  await action(5,"覆寫");
  await record(5).getByLabel("配置名稱").fill("替換配置");
  await action(5,"確認覆寫");
  assert.match(await record(5).innerText(),/替換配置/);
  await action(5,"刪除");
  await action(5,"確認刪除");
  assert.match(await record(5).innerText(),/尚未儲存/);
  await dialog.locator('[data-war-tab="skills"]').click();
  await dialog.locator('.tk-tile[data-skill="arrow_rain"]').click();
  await dialog.locator('[data-war-tab="talents"]').click();
  await dialog.locator('[data-t="hunter.0.blitz_cd"]').click({button:"right"});
  assert.equal(await rank("hunter.0.blitz_cd"),"2/3");
  await dialog.locator(".ro-title button").click();
  await dialog.waitFor({state:"detached"});
  await page.locator("#guild-war-open").click();
  await dialog.locator('[data-war-tab="talents"]').click();
  assert.equal(await rank("hunter.0.blitz_cd"),"3/3","fresh visits start with character talents instead of an old draft");
  await reset.click();
  await dialog.locator(".npc-window button.primary").click();
  await openRecords();
  await action(1,"載入");
  await action(1,"確認載入");
  await dialog.locator(".war-summary").waitFor();
  assert.match(await dialog.locator(".war-summary").innerText(),/獵人 21 點/);
  assert.match(await dialog.locator('[data-equipment="headgear"]').innerText(),/戰術頭巾/);
  await checkSockets(dialog,bowCards,16);
  await dialog.locator('[data-war-tab="cards"]').click();
  for(const id of bowCards)await dialog.locator('[data-equipped-card="'+id+'"] .war-eject').click();
  await checkSockets(dialog,[],16);
  await dialog.locator("#war-enter").click();
  await page.locator("#guild-war-hud[data-hp]").waitFor({timeout:50000});
  assert.deepEqual(await page.evaluate(()=>{
    const hero=window.__warHero(),game=window.__warGame();
    return [hero.job,hero.spec,hero.talents,game.weaponBasic,game.look.equip];
  }),["hunter",0,current.talents,"atk_bow",{weapon:1701}]);
  assert.ok(await page.evaluate(()=>{
    const {mods}=window.__warGame().loadout;
    return mods.double_strafe.dmg>=.30&&mods.blitz_beat.cd>=.18;
  }),"Both trees modify the actual combat skills");
  await page.locator(".war-leave").click();
  await page.evaluate(()=>{window.__warFixture.talents={};delete window.__warFixture.spec;});
  await page.locator("#guild-war-open").click({timeout:50000});
  await dialog.locator("#war-enter").waitFor();
  assert.match(await dialog.locator(".war-summary").innerText(),/卡片\s+0 \/ 16/);
  assert.match(await dialog.locator(".war-summary").innerText(),/獵人 21 點/);
  await openRecords();
  assert.ok(await record(1).getByRole("button",{name:"載入",exact:true}).isEnabled());
  assert.match(await record(1).innerText(),/卡片 16\/16/);
  await action(1,"載入");
  await action(1,"確認載入");
  await checkSockets(dialog,bowCards,16);
  await dialog.locator('[data-war-tab="talents"]').click();
  assert.ok(await load.isEnabled());
  assert.ok(await reset.isEnabled());
  await dialog.locator('[data-t="hunter.0.blitz_cd"]').click({button:"right"});
  assert.equal(await rank("hunter.0.blitz_cd"),"2/3");
  await dialog.locator(".ro-title button").click();
  await dialog.waitFor({state:"detached"});

  // The same seat now brings the promoted character's entire two-branch tree.
  const advanced={...current,job:"hunter",promotion:undefined,...sniperTree};
  await page.evaluate(hero=>{window.__warFixture=hero;},advanced);
  await page.locator("#guild-war-open").click();
  const tab=key=>dialog.locator('[data-war-tab="'+key+'"]').click();
  await tab("talents");
  await dialog.getByText(/已套用角色天賦.*剩餘 0 點/).waitFor();
  assert.equal(await dialog.locator('[data-job="archer"] b').innerText(),"50/50");
  assert.equal(await dialog.locator('[data-job="hunter"] b').innerText(),"100/100");
  assert.equal(await rank("advanced_falcon_assault.mastery"),"5/5");
  assert.equal(await rank("advanced_ankle_snare.mastery"),"5/5");
  assert.equal(await dialog.locator(".tree-col.t0 .spec-tag").innerText(),"第二專精");
  await dialog.locator("[data-war-spec-reset]").click();
  await dialog.locator(".npc-window button.primary").click();
  assert.equal(await dialog.locator("[data-spec]").count(),3);
  for(const index of [0,1]){
    await dialog.locator('[data-spec="'+index+'"]').click();
    await dialog.locator(".npc-window button.primary").click();
  }
  assert.equal(await dialog.locator(".tree-col.t1 .spec-tag").innerText(),"第二專精");
  await load.click();
  await tab("skills");
  // Resetting the specs also dropped Blitz Beat from the manual selection.
  for(const skill of ["fire_arrow","arrow_rain","blitz_beat","advanced_ankle_snare","advanced_falcon_assault"]){
    await dialog.locator('.tk-tile[data-skill="'+skill+'"]').click();
  }
  assert.equal(await dialog.locator(".tk-slot.on").count(),5);
  await tab("gear");
  await dialog.locator('[data-slot="headgear"][data-variant="2"]').click();
  await tab("cards");
  await dialog.locator('[data-equipped-card="4123"] .war-eject').click();
  await openRecords();
  await saveKit(2,"神射手雙專精");
  await tab("talents");
  await reset.click();
  await dialog.locator(".npc-window button.primary").click();
  await openRecords();
  await action(2,"載入");
  await action(2,"確認載入");
  assert.match(await dialog.locator(".war-summary").innerText(),/獵人 100 點/);
  await checkSockets(dialog,bowCards.filter(id=>id!==4123),16);
  await dialog.locator("#war-enter").click();
  await page.locator("#guild-war-hud[data-hp]").waitFor({timeout:50000});
  assert.deepEqual(await page.evaluate(()=>{
    const hero=window.__warHero(),game=window.__warGame();
    return [hero.jobLevel,hero.spec,hero.secondarySpec,hero.talents,game.slots,!!game.stats.ext.advancedJob];
  }),[100,1,0,sniperTree.talents,["double_strafe","arrow_shower","blitz_beat","advanced_ankle_snare","advanced_falcon_assault"],false]);
  assert.deepEqual(await page.evaluate(()=>window.__warFixture),advanced);
  await page.locator(".war-leave").click();
  await page.locator("#guild-war-open").waitFor({timeout:50000});
  await page.evaluate(()=>{delete window.__warFixture;});
  console.log("Re-entered with 50 + 100 talent points, two specializations, revised skills, gear and cards.");
}

async function verifyDualWeapons(page,war,screen){
  war.nextHour();
  const character={id:"test-assassin",name:"雙刃",job:"assassin",advancedJob:"assassin_cross",
    equipped:{},inventory:[],look:{gender:"f",hair:1,hairColor:0,cloth:0},talents:{}};
  await page.evaluate(hero=>{window.__warFixture=hero;},character);
  await page.locator("#guild-war-open").click();
  const dialog=page.locator("#guild-war");
  const tab=key=>dialog.locator('[data-war-tab="'+key+'"]').click();
  const card=id=>dialog.locator('[data-card="'+id+'"]');
  const row=key=>dialog.locator('[data-equipment="'+key+'"]');
  await tab("skills");
  for(const id of ["envenom","sand_attack","hiding","throw_stone","poison_bomb"])
    await dialog.locator('[data-skill="'+id+'"]').click();
  await tab("gear");
  assert.equal(await dialog.locator('[data-slot="offhand"]').count(),0);
  await dialog.locator('[data-slot="weapon"][data-variant="3"]').click();
  await tab("cards");
  await card(4075).click();
  await tab("gear");
  await dialog.locator('[data-slot="offhand"][data-variant="3"]').click();
  assert.match(await dialog.locator('[data-slot="offhand"][aria-pressed=true]').innerText(),/武器卡 ×4/);
  assert.equal(await dialog.locator('[data-slot="accessory2"][aria-pressed=true] b').textContent(),"星紋指環");
  await dialog.locator('[data-slot="accessory2"][data-variant="0"]').click();
  await tab("cards");
  await row("accessory2").locator(".war-socket-gear").click();
  assert.match(await dialog.locator(".war-book-title").innerText(),/飾品二可用卡片/);
  await tab("gear");
  await dialog.locator('[data-slot="accessory2"][data-variant="1"]').click();
  await screen(page,"assassin-gear");
  await tab("cards");
  await checkSockets(dialog,[],20);
  assert.equal(await card(4075).count(),0);
  const main=fullSet.filter(id=>WAR_CARDS[id].slot!=="shield");
  for(const id of main)await card(id).click();
  await page.setViewportSize({width:390,height:740});
  await row("offhand").locator(".war-socket-gear").click();
  assert.equal(await dialog.getByLabel("卡片部位").inputValue(),"offhand");
  assert.ok(await card(4625).isDisabled());
  for(const id of secondWeapon)await card(id).click();
  await checkSockets(dialog,[...main,...secondWeapon],20);
  await screen(page,"assassin-mobile");
  await row("accessory2").locator(".war-socket-gear").click();
  assert.equal(await dialog.getByLabel("卡片部位").inputValue(),"accessory2");
  assert.ok(await card(4021).isDisabled(),"the other accessory already uses this card");
  await card(4093).click();
  await card(4093).click();
  assert.equal(await row("accessory2").locator('[data-equipped-card="4093"]').count(),1);
  assert.equal(await row("accessory").locator('[data-equipped-card="4021"]').count(),1);
  await screen(page,"assassin-accessories");
  await page.setViewportSize({width:1280,height:900});
  await dialog.locator("#war-enter").click();
  await page.locator("#guild-war-hud[data-hp]").waitFor({timeout:50000});
  const dualAttack=await page.evaluate(()=>window.__warGame().stats.atk);
  assert.deepEqual(await page.evaluate(()=>{
    const g=window.__warGame();
    return [g.weaponBasic,g.loadout.shield,g.look.equip,window.__warHero().pvpShield,g.stats.ext.timeholderMatk,Math.round(100*g.stats.areaMult)];
  }),["atk_dagger",false,{weapon:1201,offhand:1201},false,.15,132],"each hand's card bonus applies once");
  await page.locator(".war-leave").click();
  await page.locator("#guild-war-open").click({timeout:50000});
  await dialog.locator(".war-summary").waitFor();
  await checkSockets(dialog,[...main,...secondWeapon],20);
  assert.equal(await row("weapon").locator('[data-equipped-card="4625"]').count(),1);
  assert.equal(await row("offhand").locator('[data-equipped-card="4147"]').count(),1);
  await screen(page,"assassin-dual");
  const mainHand=index=>dialog.locator('[data-slot="weapon"][data-variant="'+index+'"]').click();
  const offHand=index=>dialog.locator('[data-slot="offhand"][data-variant="'+index+'"]').click();
  await tab("gear");
  await mainHand(17);
  assert.match(await dialog.locator(".war-bottom").innerText(),/單手劍＋短劍.*攻擊 \+57/);
  await offHand(17);
  assert.match(await dialog.locator(".war-bottom").innerText(),/雙持單手劍.*攻擊 \+64/);
  await screen(page,"assassin-swords");
  await tab("cards");
  await checkSockets(dialog,[...main,...secondWeapon],20);
  assert.match(await row("offhand").innerText(),/副手單手劍/);
  await dialog.locator("#war-enter").click();
  await page.locator("#guild-war-hud[data-hp]").waitFor({timeout:50000});
  assert.deepEqual(await page.evaluate(()=>{
    const g=window.__warGame();
    return [g.weaponBasic,g.look.equip,g.stats.atk,g.stats.def,Math.round(100*g.stats.areaMult)];
  }),["atk_sword",{weapon:1110,offhand:1110},dualAttack+14,10,132]);
  await page.locator(".war-leave").click();
  await page.locator("#guild-war-open").click({timeout:50000});
  await dialog.locator(".war-summary").waitFor();
  await checkSockets(dialog,[...main,...secondWeapon],20);
  assert.equal(await row("accessory2").locator('[data-equipped-card="4093"]').count(),1);
  await screen(page,"assassin-sword-summary");
  await tab("gear");
  await mainHand(3);
  assert.match(await dialog.locator(".war-bottom").innerText(),/短劍＋單手劍.*攻擊 \+57/);
  await dialog.locator('[data-slot="shield"]').first().click();
  await tab("cards");
  await checkSockets(dialog,main,18);
  await dialog.locator("#war-enter").click();
  await page.locator("#guild-war-hud[data-hp]").waitFor({timeout:50000});
  assert.deepEqual(await page.evaluate(()=>{
    const g=window.__warGame();
    return [g.loadout.shield,g.look.equip.offhand??null,g.stats.atk,g.stats.def,g.stats.ext.timeholderMatk,Math.round(100*g.stats.areaMult)];
  }),[true,null,dualAttack-25,13,.15,112],"switching to a shield removes only the offhand bonuses");
  await page.locator(".war-leave").click();
  await page.locator("#guild-war-open").click({timeout:50000});
  await dialog.locator(".war-summary").waitFor();
  await tab("gear");
  await dialog.locator('[data-slot="offhand"][data-variant="3"]').click();
  await dialog.locator('[data-slot="weapon"][data-variant="13"]').click();
  await tab("cards");
  await checkSockets(dialog,main,16);
  await dialog.locator(".ro-title button").click();
  await dialog.waitFor({state:"detached"});
  await page.evaluate(()=>{delete window.__warFixture;});
  console.log("Daggers, one-handed swords, mixed hands, 4+4 cards and two accessories, shield defense and katar swaps passed.");
}

async function verifyWarGuns(page,war,screen){
  war.nextHour();
  const character={id:"test-gunslinger",name:"槍手",job:"gunslinger",equipped:{},inventory:[],
    look:{gender:"m",hair:1,hairColor:0,cloth:0},talents:{}};
  await page.evaluate(hero=>{window.__warFixture=hero;},character);
  await page.locator("#guild-war-open").click();
  const dialog=page.locator("#guild-war"),tab=id=>dialog.locator('[data-war-tab="'+id+'"]').click();
  await tab("skills");
  for(const id of ["triple_action","rapid_shower","spread_attack","desperado"])
    await dialog.locator('[data-skill="'+id+'"]').click();
  await tab("gear");
  assert.deepEqual(await dialog.locator('[data-slot="weapon"] b').allTextContents(),["制式手槍","制式步槍","制式霰彈槍"]);
  for(const [index,atk] of [[7,36],[22,39],[23,42]]){
    await dialog.locator('[data-slot="weapon"][data-variant="'+index+'"]').click();
    assert.equal(await dialog.locator('[data-slot="shield"]').count(),0);
    assert.ok((await dialog.locator(".war-bottom").innerText()).includes("攻擊 +"+atk));
  }
  await screen(page,"gunslinger-gear");
  await tab("cards");
  await checkSockets(dialog,[],16);
  await dialog.locator("#war-enter").click();
  await page.locator("#guild-war-hud[data-hp]").waitFor({timeout:50000});
  assert.deepEqual(await page.evaluate(()=>{
    const g=window.__warGame();
    return [g.weaponBasic,g.look.equip,g.stats.def];
  }),["atk_gun",{weapon:13156},10]);
  await page.locator(".war-leave").click();
  await page.locator("#guild-war-open").waitFor({timeout:50000});
  await page.evaluate(()=>{delete window.__warFixture;});
  console.log("Three issued guns use native attack values, two-handed slots and the gun basic attack.");
}

// The healing fixture places both clients in one corner as guildmates.
async function verifyGuildPotion(a,b,war,screen){
  war.potionFixture=true;
  war.nextHour();
  const enter=async(page,job,skills)=>{
    const character={id:"fixture-"+job,equipped:{},inventory:[],name:"公會測試",job,look:{gender:"f",hair:1,hairColor:0,cloth:0},
      talents:job==="alchemist"?{"advanced_slim_pitcher.mastery":1,"alchemist.2.s1":1}:{},spec:job==="alchemist"?2:null};
    await page.evaluate(hero=>{window.__warFixture=hero;},character);
    await page.locator("#guild-war-open").click();
    const dialog=page.locator("#guild-war");
    const tab=key=>dialog.locator('[data-war-tab="'+key+'"]').click();
    const potion=dialog.locator('.tk-tile[data-skill="advanced_slim_pitcher"]');
    await tab("skills");
    assert.equal(await potion.count(),job==="alchemist"?1:0);
    if(job==="alchemist"){
      assert.equal(await dialog.locator('[data-skill="potion_pitcher"]').count(),1);
      await tab("talents");
      const node=dialog.locator('[data-t="advanced_slim_pitcher.mastery"]');
      assert.equal(await node.locator(".rank").textContent(),"1/5");
      await page.mouse.move(10,10);
      await screen(page,"creator-talents");
      await tab("skills");
      assert.equal(await dialog.locator('[data-skill="potion_pitcher"]').count(),1);
      assert.equal(await dialog.locator('[data-skill^="advanced_"]').count(),1);
      await potion.click();
      await tab("talents");
      await node.click({button:"right"});
      await tab("skills");
      assert.equal(await potion.count(),0);
      assert.equal(await dialog.locator('[data-skill][aria-pressed=true]').count(),0);
      await tab("talents");
      await node.click();
      await tab("skills");
      await potion.click();
    }
    for(const id of skills)await dialog.locator('[data-skill="'+id+'"]').click();
    if(job==="alchemist"){
      await potion.locator("img").evaluate(img=>img.decode());
      await screen(page,"creator-skills");
      await tab("gear");
      await dialog.locator('[data-slot="accessory"][data-variant="1"]').click();
    }
    await tab("cards");
    await dialog.locator("#war-enter").click();
    if(job==="archer"){
      await dialog.locator(".npc-window").getByText(/已選 3 \/ 4/).waitFor();
      await dialog.locator(".npc-window").getByRole("button",{name:"直接進場"}).click();
    }
    await page.locator("#guild-war-hud[data-hp]").waitFor({timeout:50000});
    if(job==="archer"){
      assert.deepEqual(await page.evaluate(()=>window.__warGame().slots),skills);
      assert.deepEqual(await page.evaluate(()=>window.__warGame().freshChoices()),[]);
    }
    return page.evaluate(()=>{
      const g=window.__warGame();
      g.god=true;
      g.updateRunWeapons=()=>{};
      g.updatePickups=()=>{};
      window.__warHeals=[];
      g.healPlayer=amount=>window.__warHeals.push(amount);
      return g.guildWar.me;
    });
  };
  // Cart Rush can move the caster 280 units before the first HUD frame.
  await enter(a,"alchemist",["mammonite","cart_revolution","zeny_rain","crazy_uproar"]);
  const target=await enter(b,"archer",["arrow_shower","arrow_rain","fire_arrow"]);
  await a.waitForFunction(()=>[...window.__warGame().guildWar.mates.values()].some(m=>m.avatar?.player));
  war.advance(3000);
  attack(war,target,1,Math.ceil(300/(3000*PVP_RATIO)));
  war.advance(1000);
  await b.waitForFunction(()=>window.__warGame().hp<window.__warGame().stats.maxHp-150);
  // A raw support claim no longer reaches a teammate, even with the right skill.
  const patient=await b.evaluate(()=>window.__warGame().hp);
  await a.evaluate(()=>window.__warGame().shareParty({src:"advanced_slim_pitcher",heal:9999,area:[0,0,500]}));
  await b.waitForTimeout(350);
  const before=await b.evaluate(()=>window.__warGame().hp);
  assert.ok(before-patient<10);
  await a.waitForFunction(id=>{
    const g=window.__warGame(),mate=g.guildWar.mates.get(id);
    return mate?.hp<mate?.mhp&&Math.hypot(g.player.x-mate.avatar.x,g.player.y-mate.avatar.y)<245;
  },target);
  const cast=await a.evaluate(()=>{
    const g=window.__warGame(),w=g.weapons.find(w=>w.id==="advanced_slim_pitcher");
    const mates=[...g.guildWar.mates].map(([id,m])=>[id,m.hp,m.mhp,!!m.avatar.player,m.avatar.x,m.avatar.y,Math.hypot(g.player.x-m.avatar.x,g.player.y-m.avatar.y)]);
    return {mates,position:[g.player.x,g.player.y],area:g.stats.areaMult*(1+w.mod(g).area)*220,selected:g.slots.includes(w.id),fired:w.release(g),max:g.stats.maxHp,mod:w.mod(g).dmg};
  });
  assert.ok(cast.selected&&cast.fired&&cast.mod>=.08,JSON.stringify(cast));
  await b.waitForFunction(hp=>window.__warGame().hp>hp+70,before);
  const after=await b.evaluate(()=>window.__warGame().hp);
  assert.ok(Math.abs(after-before-cast.max*.12*1.08)<10);
  assert.deepEqual(await b.evaluate(()=>window.__warHeals),[]);
  console.log("Server Slim Pitcher healed a nearby member",before,"->",after);
  await Promise.all([a,b].map(async page=>{
    await page.locator(".war-leave").click();
    await page.locator("#guild-war-open").waitFor({timeout:50000});
    await page.evaluate(()=>{delete window.__warFixture;});
  }));
  war.potionFixture=false;
}

async function verifyWarParty({a,b,alice,bob,guildDB,war,click,guild,screen}){
  war.nextHour();
  war.arena.status();
  for(const p of [a,b])await click(p,"關閉");
  await a.locator("#town-party").click();
  await a.locator('[data-party-action="create"]').click();
  const code=await a.locator("#party-current-code").inputValue();
  await a.locator('[data-party-action="close"]').click();
  await b.locator("#town-party").click();
  await b.locator(".party-more summary").click();
  await b.locator("#party-room-code").fill(code);
  await b.locator('[data-party-action="join"]').click();
  await b.locator("#party-current-code").waitFor({state:"attached"});
  await b.locator('[data-party-action="close"]').click();
  for(const p of [a,b]){
    await p.locator("#town-party-window .pw-member:not(.offline)").nth(1).waitFor({state:"attached"});
    await p.locator("#town-guild").click();
    await p.locator("#guild-war-open").click();
    await p.locator("#war-enter").filter({hasText:"組隊進場"}).waitFor();
  }
  await b.locator("#war-enter").click();
  await b.locator("#guild-war").getByText(/已準備 1\/2/).waitFor();
  assert.equal(war.arena.roster().length,0);
  await screen(b,"party-wait");
  await a.locator("#war-enter").click();
  for(const p of [a,b])await p.locator("#guild-war").getByText(/全員加入同一個公會/).waitFor();
  assert.equal(war.arena.roster().length,0);
  await screen(a,"party-denied");
  // Change the second player's actual membership, without changing the party.
  await b.locator("#guild-war .ro-title button").click();
  const snapshot=who=>guildDB.rpc("ro_guild_snapshot",who);
  function act(who,p_action,p_data){
    assert.equal(guildDB.rpc("ro_guild_action",who,{p_action,p_data}),"ok");
  }
  act(bob,"dissolve",{member_id:snapshot(bob).guild.member_id,value:"新月軍團"});
  act(alice,"invite",{member_id:snapshot(alice).guild.member_id,value:bob.handle});
  act(bob,"accept",{request:snapshot(bob).requests[0].id});
  await guild(b).getByText("星光旅團",{exact:true}).waitFor();
  await b.locator("#guild-war-open").click();
  const dialog=b.locator("#guild-war");
  await dialog.locator('[data-war-tab="skills"]').click();
  for(const id of ["coldbolt","lightning","soul_strike","napalm"])await dialog.locator('.tk-tiles [data-skill="'+id+'"]').click();
  await dialog.getByRole("button",{name:"選擇裝備",exact:true}).click();
  await dialog.getByRole("button",{name:"選擇卡片",exact:true}).click();
  await a.locator("#war-enter").click();
  await a.locator("#guild-war").getByText(/已準備 1\/2/).waitFor();
  await b.locator("#war-enter").click();
  for(const p of [a,b]){
    await p.locator("#guild-war-hud[data-hp]").waitFor({timeout:50000});
    await p.waitForFunction(()=>window.__warGame().guildWar.mates.size===1);
    const ally=p.locator("#run-labels .war-name:not(.war-rival) b");
    await ally.locator('.guild-crest[aria-label="緋紅王冠"]').waitFor({timeout:5000});
    assert.equal(await ally.textContent(),p===a?"WarMage":"SameHero","ally nameplate text contains only the character name");
  }
  const [[x,y],[u,v]]=await Promise.all([a,b].map(p=>p.evaluate(()=>{
    const {player}=window.__warGame();
    return [player.x,player.y];
  })));
  assert.ok((x<56*CELL||x>84*CELL)&&(y<21*CELL||y>75*CELL&&y<77*CELL));
  assert.equal(Math.hypot(x-u,y-v),CELL);
  if(process.env.GUILD_SCREENSHOTS)await a.screenshot({path:process.env.GUILD_SCREENSHOTS+"/party-entered.png"});
  // Keep the mobile picker open during capture. Neither it nor the countdown
  // should take control away from the player or block a voluntary exit.
  farmTo(war,5);
  for(const p of [a,b])await p.locator("#picker:not(.hidden)").waitFor();
  await a.evaluate(()=>{window.__warGame().autoChest=true;});
  await a.locator("#pk-bar .pk-act").click();
  await a.waitForFunction(()=>window.__warGame().state==="playing"&&window.__warGame().chestsOpened>=1);
  const banner="#guild-war-capture";
  attack(war,0,0,Math.ceil(METAL_HP/3000),"challenger");
  const captured=war.arena.status();
  assert.equal(captured.metal,0);
  assert.equal(captured.level,5);
  assert.ok(captured.restartAt-captured.now>4000&&captured.restartAt-captured.now<=5000);
  await Promise.all([a,b].map(async p=>{
    await p.locator(banner).waitFor();
    assert.match(await p.locator(banner).innerText(),/攻城旅團公會已佔領/);
    assert.match(await p.locator(banner).innerText(),/[1-5] 秒後返回戰前準備/);
    assert.ok(await p.locator(banner).evaluate(node=>{
      const rect=node.getBoundingClientRect();
      return !node.closest("dialog")&&getComputedStyle(node).pointerEvents==="none"&&
        rect.left>=0&&rect.right<=innerWidth&&rect.bottom<=innerHeight;
    }));
    assert.ok(await p.evaluate(()=>!window.__warGame().guildWar.waiting));
    assert.ok(await p.locator(".war-leave").isVisible());
    assert.ok(await p.locator(".war-focus").isDisabled());
    if(process.env.GUILD_SCREENSHOTS)
      await p.screenshot({path:process.env.GUILD_SCREENSHOTS+"/capture-countdown-"+(p===a?"desktop":"mobile")+".png"});
  }));
  assert.ok(await b.locator("#picker").isVisible());
  const key=x<CENTER.x?"ArrowRight":"ArrowLeft";
  const start=await a.evaluate(()=>window.__warGame().player.x);
  await a.keyboard.down(key);
  try{
    await a.waitForFunction(x=>Math.abs(window.__warGame().player.x-x)>8,start,{timeout:2000});
  }finally{await a.keyboard.up(key);}
  await b.locator(".war-leave").click({timeout:2000});
  await b.locator(banner).waitFor({state:"detached"});
  assert.ok(war.arena.status().restartAt>0,"voluntary exit precedes the restart");
  war.advance(5000);
  const restart=war.arena.status();
  assert.equal(restart.epoch,1);
  assert.equal(restart.holder,"challenger");
  assert.equal(restart.level,1);
  assert.equal(restart.metal,METAL_HP);
  await a.locator("#guild-war[open] .war-bottom").getByText(/戰場已重開/).waitFor({timeout:50000});
  await b.locator("#guild-war-open").click({timeout:50000});
  for(const p of [a,b]){
    assert.equal(await p.locator(banner).count(),0);
    await p.locator("#guild-war .war-phase").filter({hasText:/\d+ 秒後可攻擊華麗金屬/}).waitFor();
    assert.ok(await p.locator("#picker").isHidden());
    await p.locator("#war-enter").filter({hasText:"組隊進場"}).waitFor();
  }
  await screen(a,"metal-restart");
  await a.locator("#war-enter").click();
  await b.locator("#war-enter").click();
  for(const p of [a,b]){
    await p.locator(".war-focus:disabled").filter({hasText:"金屬無敵"}).waitFor({timeout:30000});
    assert.match(await p.locator(".war-metal-wait").innerText(),/\d+ 秒後可攻擊華麗金屬/);
    assert.ok(await p.evaluate(()=>{
      const hint=document.querySelector(".war-metal-wait span").getBoundingClientRect();
      const hp=document.querySelector("#boss-bar .bar")?.getBoundingClientRect();
      return hint.left>=0&&hint.right<=innerWidth&&hint.bottom<=innerHeight&&
        (!hp||hint.right<=hp.left||hint.top>=hp.bottom||hint.bottom<=hp.top);
    }),"the timer must fit on screen without covering the metal health bar");
    assert.deepEqual(await p.evaluate(()=>{
      const g=window.__warGame();
      return [g.level,g.zeny,g.chestsOpened,g.runItems.slots.size,g.enemies.some(e=>e.warId===0&&!e.dead)];
    }),[1,0,0,0,false]);
  }
  if(process.env.GUILD_SCREENSHOTS)for(const p of [a,b]){
    await p.mouse.move(10,10);
    await p.screenshot({path:process.env.GUILD_SCREENSHOTS+"/metal-protected-"+(p===a?"desktop":"mobile")+".png"});
  }
  war.advance(30000);
  for(const p of [a,b]){
    await p.locator(".war-focus:enabled").filter({hasText:"鎖定金屬"}).waitFor();
    assert.ok(await p.locator(".war-metal-wait").isHidden());
  }
  console.log("Capture returned the party to preparation, reset growth and protected the new Emperium.");
  const bothSeeMetal=hp=>Promise.all([a,b].map(p=>p.waitForFunction(expected=>
    Number(document.querySelector("#guild-war-hud")?.dataset.hp)===expected,hp,{timeout:5000})));
  attack(war,0,1,1);
  await bothSeeMetal(METAL_HP-3000);
  war.advance(13000);
  await bothSeeMetal(METAL_HP-3000+1820);
  war.advance(6000);
  await bothSeeMetal(METAL_HP);
  console.log("Both clients received the first Emperium heal and the full HP cap.");
  // The holder summons a guardian. Both opponents must be able to target
  // it, then lose the target as soon as the castle changes hands.
  const defender={seat:"sentinel",guild:"challenger",name:"攻城旅團",emblem:5,cast_skill:true,research:{guardian:1}};
  const guardSeat=war.arena.join(defender,{name:"守護者",look:{job:"swordsman",gender:"m"}},
    {...freshBuild("swordsman"),skills:["magnum","sword_dance","shield_bash","endure"]},war.arena.start);
  war.arena.control(guardSeat.id,{t:"native",seq:1,life:1});
  assert.equal(war.arena.castSkill(defender,"guardian"),"ok");
  for(const p of [a,b]){
    await p.waitForFunction(()=>window.__warGame().enemies.some(e=>e.guardianGuild==="challenger"));
    await p.locator(".war-mvp.war-rival").waitFor({state:"attached"});
  }
  // Both characters see the same break. The guild is paid once even
  // though both members leave before the cutoff.
  const baseline=snapshot(alice).guild.war_merit;
  assert.deepEqual(snapshot(bob).guild.war_merit,baseline);
  const me=await a.evaluate(()=>window.__warGame().guildWar.me);
  const life=war.arena.tick().entities.find(row=>row[0]===me)[6];
  for(let seq=1;seq<=Math.ceil(METAL_HP/3000);seq++){
    war.advance(2000);
    war.arena.resolve(me,{t:"native",seq:1000000+seq,life,hits:[[0,3000,1]]});
  }
  await Promise.all([a,b].map(async p=>{
    await p.locator("#guild-war-capture").waitFor();
    await p.locator(".war-mvp").waitFor({state:"detached"});
    await p.locator(".war-ranks").click();
    await p.locator(".war-list .war-merit").filter({hasText:"本場公會戰功 +5　結算城主另得 100 點"}).waitFor();
    await p.locator(".war-leave").click();
    await p.locator("#guild-war-open").waitFor({timeout:50000});
    await p.locator("#town-party-window .pw-member:not(.offline)").nth(1).waitFor({state:"attached"});
  }));
  war.nextHour();
  const completed=war.arena.status().previous;
  assert.equal(completed.winner.id,baseline.guild);
  const winner=completed.rows.find(r=>r.id===baseline.guild);
  assert.deepEqual([winner.score,winner.winnerMerit,winner.merit],[6,100,105]);
  await war.arena.flushProgress();
  const expected=baseline.available+105;
  for(const p of [a,b]){
    const entry=guild(p).locator(".guild-heading .guild-war-entry");
    await entry.getByText("可用戰功 "+expected,{exact:true}).waitFor();
    assert.equal(await entry.locator("small").innerText(),"累積戰功 "+(baseline.total+105));
    await screen(p,"merit-"+(p===a?"desktop":"mobile"));
    if(process.env.GUILD_SCREENSHOTS)await guild(p).locator(".guild-heading").screenshot({
      path:process.env.GUILD_SCREENSHOTS+"/merit-heading-"+(p===a?"desktop":"mobile")+".png"
    });
    await p.locator("#guild-war-open").click();
    await p.locator('[data-war-tab="score"]').click();
    const merit=p.locator("#guild-war .war-merit");
    await merit.filter({hasText:"本場 +0"}).waitFor();
    assert.ok((await merit.innerText()).includes("可用戰功 "+expected));
    await p.locator("#guild-war .ro-title button").click();
  }
  const member_id=snapshot(alice).guild.member_id;
  assert.equal(snapshot(alice).guild.research.guardian_open,false);
  assert.equal(guildDB.rpc("ro_guild_action",alice,{p_action:"research",p_data:{member_id,node:"guardian",rank:1}}),"research_closed");
  guildDB.enableTestGuardian();
  for(const node of ["guardian","crystal_hp","crystal_regen"])act(alice,"research",{member_id,node,rank:1});
  act(alice,"role",{member_id,rank:3,value:"會員",cast_skill:true});
  for(const p of [a,b]){
    await p.locator("#guild-war-open").click();
    await p.locator("#war-enter").click();
  }
  for(const p of [a,b]){
    await p.locator("#guild-war-hud[data-hp]").waitFor({timeout:50000});
    await p.locator(".war-ranks").click();
  }
  assert.equal(war.arena.status().maxMetal,200200);
  assert.equal(war.arena.status().rules.regenPercent,2);
  await b.locator(".war-skills [data-skill=guardian]:enabled").click();
  for(const p of [a,b]){
    await p.locator(".war-skills [data-skill=guardian]:disabled").waitFor();
    await p.locator(".war-guardian").filter({hasText:"守城"}).waitFor();
    await p.locator(".war-mvp:not(.war-rival)").waitFor({state:"attached"});
    assert.equal(await p.evaluate(()=>window.__warGame().enemies.some(e=>!!e.guardianGuild)),false);
    if(process.env.GUILD_SCREENSHOTS)await p.screenshot({path:process.env.GUILD_SCREENSHOTS+"/guardian-"+(p===a?"desktop":"mobile")+".png"});
  }
  assert.equal(war.arena.roster().filter(e=>e.guardianGuild===baseline.guild).length,1);
  for(const p of [a,b]){
    await p.locator(".war-leave").click();
    await p.locator("#guild-war-open").waitFor({timeout:50000});
  }
  console.log("Mixed guilds rejected, same-guild party entered adjacent cells and returned together.",[x,y],[u,v]);
}

async function checkWarAvailability(page,dialog,size,ownerId){
  const now=Date.parse("2026-12-18T18:00:00+08:00");
  const dual={...defaults,schedule:"dual",startMinute:1260,duration:30,rightMinute:1380,rightDuration:30};
  const arena=createGuildWar({now:()=>now,initial:dual,owner:{name:"星光旅團",id:ownerId,emblem:5}});
  const set=(rules,hours)=>{
    const version=arena.manage("tester",{mode:"read"}).version;
    const result=arena.manage("tester",{version,mode:hours?"at":"now",due:now+hours*3600000,rules});
    assert.ok(!result.error);
  };
  const intercept=route=>route.fulfill({json:arena.status()});
  const view=dialog.locator(".war-availability");
  const waitFor=label=>view.locator(".war-current").getByText(label,{exact:true}).waitFor({timeout:11000});
  const shot=async name=>{
    assert.ok(await view.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/status-"+name+"-"+size+".png"});
  };
  await waitFor("戰鬥中");
  await page.route("**/guild-war",intercept);
  try{
    const moved={...dual,startMinute:1290,rightMinute:1395};
    set(moved,1);
    set({...moved,enabled:false},6);
    await dialog.getByRole("button",{name:"更新戰況"}).click();
    await waitFor("等待開戰");
    assert.match(await view.locator(".war-current").innerText(),/左旗.*21:30/);
    assert.match(await view.innerText(),/19:00.*21:30.*23:15/);
    await view.locator("summary").click();
    assert.match(await view.innerText(),/關閉公會戰/);
    await shot("preview");
    set({...dual,enabled:false});
    await waitFor("已關閉");
    assert.doesNotMatch(await dialog.innerText(),/21:00|23:00/);
    assert.match(await dialog.innerText(),/恢復開放/);
    assert.match(await dialog.innerText(),/左旗.*星光旅團/);
    await shot("closed");
    for(const job of arena.manage("tester",{mode:"read"}).queue){
      const version=arena.manage("tester",{mode:"read"}).version;
      assert.ok(!arena.manage("tester",{version,mode:"cancel",target:job.id}).error);
    }
    await dialog.getByRole("button",{name:"更新戰況"}).click();
    await view.locator(".war-upcoming").waitFor({state:"hidden"});
    assert.doesNotMatch(await dialog.innerText(),/21:00|23:00|排程預告|整點時/);
    await dialog.locator('[data-war-tab="gear"]').click();
    set({...defaults,schedule:"manual",duration:30});
    await waitFor("戰鬥中");
    assert.equal(await dialog.locator('[data-war-tab="gear"]').getAttribute("aria-pressed"),"true");
    await dialog.locator('[data-war-tab="cards"]').click();
    const defender=size==="desktop";
    assert.match(await dialog.locator(".war-phase").innerText(),defender?/我方優先進場/:/守方優先進場/);
    const enter=dialog.locator("#war-enter");
    assert.equal(await enter.isEnabled(),defender);
    assert.match(await enter.innerText(),defender?/進入戰場/:/進場倒數 [1-5] 秒/);
    await shot("priority");
    await dialog.locator('[data-war-tab="score"]').click();
    assert.match(await dialog.innerText(),/進場與復活同時倒數/);
  }finally{
    await page.unroute("**/guild-war",intercept);
    arena.close();
  }
  await dialog.getByRole("button",{name:"更新戰況"}).click();
  await waitFor("戰鬥中");
  await dialog.locator(".war-round span").filter({hasText:/遠征騎士團/}).waitFor();
  assert.ok(await view.locator(".war-upcoming").isHidden());
}

async function checkWarCardSync(page,dialog,war){
  const ids=Object.keys(WAR_CARDS).map(Number);
  const archer=dialog.locator('[data-card="4187"]');
  const review=dialog.getByRole("dialog",{name:"確認公會戰卡片"});
  const enter=dialog.locator("#war-enter");
  let legacy=false;
  const intercept=route=>route.fulfill({json:{...war.arena.status(),...legacy?{}:{cardIds:ids}}});
  const refresh=async()=>{
    const response=page.waitForResponse(r=>r.url().endsWith("/guild-war"));
    await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    await response;
  };
  await page.route("**/guild-war",intercept);
  try{
    await refresh();
    await dialog.locator('[data-card="4187"]:enabled').waitFor();
    await dialog.getByLabel("卡片部位").selectOption("accessory2");
    await archer.click();
    await dialog.getByLabel("卡片部位").selectOption("");
    await dialog.locator('[data-card="4253"]').click();
    legacy=true;
    await refresh();
    await dialog.locator('[data-card="4169"]:disabled').waitFor();
    for(const id of [4133,4169,4303])assert.ok(await dialog.locator('[data-card="'+id+'"]').isDisabled());
    for(const id of [4136,4185])assert.ok(await dialog.locator('[data-card="'+id+'"]').isEnabled());
    assert.match(await archer.innerText(),/尚未開放/);
    assert.ok(await archer.isEnabled(),"a saved card must remain removable");
    await enter.click();
    await review.getByText(/尚未開放.*愛麗絲女僕.*幽靈弓箭手/).waitFor();
    if(process.env.GUILD_SCREENSHOTS)await dialog.screenshot({path:process.env.GUILD_SCREENSHOTS+"/war-card-review.png"});
    await review.getByRole("button",{name:"取消"}).click();
    await checkSockets(dialog,[4146,4147,4187,4253]);
    await enter.click();
    await review.getByRole("button",{name:"卸下卡片"}).click();
    await checkSockets(dialog,[4146,4147]);
    // Every card added since that list stays locked until the service reports its own.
    const source=readFileSync(new URL("../ro-survivors-frontend-2026-12-02/standalone-guild-war.js",import.meta.url),"utf8");
    const supported=source.match(/const legacyCards=new Set\(\[([\d,\s]+)\]\)/)[1].split(",").map(Number);
    assert.deepEqual((await dialog.locator("[data-card]:disabled").evaluateAll(all=>all.map(b=>+b.dataset.card))).sort((x,y)=>x-y),
      ids.filter(id=>!supported.includes(id)).sort((x,y)=>x-y));
    if(process.env.GUILD_SCREENSHOTS){
      const query=dialog.getByLabel("搜尋卡名或效果");
      await query.fill("幽靈");
      await dialog.screenshot({path:process.env.GUILD_SCREENSHOTS+"/war-card-availability.png"});
      await query.fill("");
    }
    legacy=false;
    await refresh();
    await dialog.locator('[data-card="4253"]:enabled').waitFor();
  }finally{
    await page.unroute("**/guild-war",intercept);
    await refresh();
  }
}

export async function verifyWar({a,b,alice,bob,guildDB,war,click,guild,screen}){
  assert.equal(guildDB.rpc("ro_guild_war_pass",bob),null);
  // The same castle crest is visible to a guild leader and a guildless visitor.
  for (const page of [a,b]) {
    await page.locator('#south-gate-town[data-castle-banners="owned"]').waitFor();
    assert.match(await page.locator(".town-minimap").getAttribute("aria-description"), /守城旅團/);
    const state = await page.evaluate(() => {
      const {world3d, player} = window.__warTown();
      const flags = world3d.scene.children.filter(m => m.name === "guild-banner-cloth");
      const textures = flags.map(m => m.material.uniforms.skin.value);
      const [r,g,b] = textures[0].image.getContext("2d").getImageData(57,50,1,1).data;
      window.__flagDisposals = 0;
      textures[0].addEventListener("dispose", () => window.__flagDisposals++);
      return {
        count: flags.length, textures: new Set(textures).size,
        green: g > r && g > b, flanking: flags[0].position.x < player.x && flags[1].position.x > player.x,
      };
    });
    assert.deepEqual(state, {count:2, textures:2, green:true, flanking:true});
  }
  // A guildless spectator must see different textures on the actual 3D cloth.
  const beforeFlags=war.arena.status();
  await b.route("**/guild-war",route=>route.fulfill({json:{...beforeFlags,
    castles:{left:beforeFlags.owner,right:{id:"east",name:"東城旅團",emblem:3}}}}),{times:1});
  await b.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  await b.locator('.town-minimap[aria-description*="右旗 東城旅團"]').waitFor({state:"attached",timeout:10000});
  assert.ok(await b.evaluate(()=>{
    const flags=window.__warTown().world3d.scene.children.filter(m=>m.name==="guild-banner-cloth");
    const [left,right]=flags.map(m=>m.material.uniforms.skin.value.image.toDataURL());
    return left!==right;
  }));
  if(process.env.GUILD_SCREENSHOTS)await b.screenshot({path:process.env.GUILD_SCREENSHOTS+"/dual.png"});
  await b.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  await b.locator('.town-minimap:not([aria-description*="東城旅團"])').waitFor({state:"attached",timeout:10000});
  attack(war,0,0,Math.ceil(METAL_HP/3000));
  await b.locator('.town-war-news[data-kind="capture"]').getByText("遠征騎士團 攻佔華麗金屬").waitFor({timeout:10000});
  await b.locator('.town-war-news[data-kind="capture"] .guild-custom').waitFor();
  assert.equal(await b.locator(".town-war-news span").textContent(),"攻佔 1 次 · 擊殺 0 人");
  if(process.env.GUILD_SCREENSHOTS)await b.screenshot({path:process.env.GUILD_SCREENSHOTS+"/capture.png"});
  war.nextHour();
  await b.locator('.town-war-news[data-kind="result"]').getByText("遠征騎士團 佔領普隆德拉").waitFor({timeout:10000});
  await b.locator('.town-war-news[data-kind="result"] .guild-custom').waitFor();
  assert.equal(await b.locator(".town-war-news strong").textContent(),"遠征騎士團 佔領普隆德拉");
  assert.equal(await b.locator(".town-war-news span").textContent(),"攻佔 1 次 · 擊殺 0 人 · 守城 +5 · 結算 6 分 · 城主戰功 +100");
  assert.equal(await b.locator("#chat-log").getByText(/遠征騎士團 攻佔華麗金屬/).count(),1);
  assert.equal(await b.locator("#chat-log").getByText(/遠征騎士團 佔領普隆德拉/).count(),1);
  if(process.env.GUILD_SCREENSHOTS)await b.screenshot({path:process.env.GUILD_SCREENSHOTS+"/result.png"});
  console.log("A guildless visitor received the capture and final owner on the public town stream.");
  const initialGuild=guildDB.rpc("ro_guild_snapshot",alice).guild;
  guildDB.reportProgress({guild:initialGuild.war_merit.guild,start:123,captures:155,kills:0});
  assert.equal(guildDB.rpc("ro_guild_action",alice,{p_action:"research",
    p_data:{member_id:initialGuild.member_id,node:"recall",rank:1}}),"ok");
  const pass=guildDB.rpc("ro_guild_war_pass",alice);
  assert.equal(guildDB.redeem(pass).name,"星光旅團");
  assert.equal(guildDB.redeem(pass),null);
  await b.locator("#town-guild").click();
  await click(b,"創會教學");
  await click(b,"完成並領取");
  await guild(b).getByPlaceholder(/公會名稱（/).fill("新月軍團");
  await click(b,"建立公會");
  await click(b,"確認創立");
  await guild(b).getByText("新月軍團",{exact:true}).waitFor();
  assert.equal(await a.evaluate(()=>window.__warDress(5528)),5528);
  assert.equal(await b.evaluate(()=>window.__warDress(2206)),2206);
  const frameErrors=[];
  for(const page of [a,b])page.on("console",msg=>{
    if(msg.text().startsWith("[frame]")||msg.text().includes("[guild war]"))frameErrors.push(msg.text());
  });
  const before=await Promise.all([save(a),save(b)]);
  async function prepare(page,size){
    const dialog=page.locator("#guild-war");
    await page.locator("#guild-war-open").click();
    await dialog.waitFor();
    await dialog.locator('[data-war-tab="score"]').click();
    const tables=dialog.locator(".war-ranking");
    const status=war.arena.status();
    await dialog.locator(".war-merit").filter({hasText:"可用戰功 0"}).waitFor();
    assert.match(await dialog.locator(".war-merit-summary").innerText(),/擊破華麗金屬 \+5，擊殺敵方玩家 \+1，結算城主 \+100/);
    const combatRules=dialog.getByText(/傷害、減傷、閃避、回血和技能冷卻由伺服器判定/);
    assert.match(await combatRules.innerText(),/重連都會保留剩餘冷卻時間/);
    if(process.env.GUILD_SCREENSHOTS){
      await combatRules.evaluate(node=>node.scrollIntoView({block:"center"}));
      await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/combat-rules-"+size+".png"});
    }
    await checkRanking(tables.nth(0),status.rows);
    assert.equal(status.maxMetal,182000);
    const maximum=dialog.locator(".war-defense span:last-child");
    assert.equal(await maximum.innerText(),"華麗金屬最大血量 182,000");
    await maximum.scrollIntoViewIfNeeded();
    assert.ok(await maximum.evaluate(node=>node.scrollWidth<=node.clientWidth));
    await checkRanking(tables.nth(1),status.previous.rows);
    assert.match(await dialog.innerText(),/整點時的守方另得 5 分/);
    assert.match(await dialog.innerText(),/來自敵方玩家的傷害降至原本的 10%/);
    assert.equal(await dialog.getByText(/總分|原城主加分/).count(),0);
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/standings-"+size+".png"});
    await checkWarAvailability(page,dialog,size,guildDB.rpc("ro_guild_snapshot",alice).guild.war_merit.guild);
    await dialog.getByRole("button",{name:"歷史戰績"}).click();
    await dialog.locator(".gh-choice").first().click();
    await dialog.locator(".gh-victor").getByText("遠征騎士團").waitFor();
    assert.equal(await dialog.locator(".gh-first").count(),1);
    assert.equal(await dialog.locator(".gh-original").count(),1);
    assert.equal(await dialog.locator(".gh-first .gh-hold").textContent(),"守城 +5");
    assert.equal(await dialog.locator(".gh-first td:last-child").evaluate(n=>n.firstChild.textContent),"6");
    assert.match(await dialog.locator(".gh-first").innerText(),/遠征騎士團/);
    assert.equal(await dialog.locator(".gh-table tbody tr").count(),2);
    assert.ok(await dialog.locator(".gh-records").evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/history-"+size+".png"});
    await dialog.getByRole("button",{name:"返回",exact:true}).click();
    await dialog.locator('[data-war-tab="talents"]').click();
    const desktop=size==="desktop";
    const talent=desktop?"swordsman.0.tempered":"mage.0.inner_heat";
    const node=dialog.locator('[data-t="'+talent+'"]');
    const reset=dialog.locator("[data-war-reset]");
    assert.ok(await reset.evaluate(el=>el.getBoundingClientRect().bottom<=el.closest("section").getBoundingClientRect().bottom+1));
    const columns=dialog.locator(".talent-trees .tree-col:visible");
    assert.equal(await columns.count(),desktop?3:1);
    const rank=()=>node.locator(".rank").textContent();
    if(desktop){
      const x=await columns.evaluateAll(cols=>cols.map(col=>col.getBoundingClientRect().x));
      assert.ok(x[0]<x[1]&&x[1]<x[2]);
      await node.hover();
      await dialog.locator(".tooltip:visible").waitFor();
      await node.click();
      assert.equal(await rank(),"1/3");
      await node.click({button:"right"});
      assert.equal(await rank(),"0/3");
      await node.click();
      await page.mouse.move(10,10);
    }else{
      await dialog.locator('.tree-tab[data-b="1"]').tap();
      assert.ok(await dialog.locator(".tree-col.t1").isVisible());
      await dialog.locator('.tree-tab[data-b="0"]').tap();
      await node.tap();
      const pop=dialog.locator(".talent-pop");
      assert.equal(await rank(),"0/5");
      await pop.locator('[data-d="1"]').tap();
      assert.equal(await rank(),"1/5");
      await pop.locator('[data-d="-1"]').tap();
      assert.equal(await rank(),"0/5");
      await pop.locator('[data-d="1"]').tap();
    }
    await screen(page,"war-talents-"+size);
    await dialog.locator("[data-war-reset]").click();
    await dialog.locator(".npc-window button.primary").click();
    assert.equal(await rank(),"0/"+(desktop?3:5));
    await node.click();
    if(!desktop)await dialog.locator('.talent-pop [data-d="1"]').tap();
    await dialog.getByRole("button",{name:"選擇技能",exact:true}).click();
    const tiles=dialog.locator(".tk-tiles"),slots=dialog.locator(".tk-slots");
    const tile=id=>tiles.locator('[data-skill="'+id+'"]');
    const tab=id=>dialog.locator('[data-war-tab="'+id+'"]').click();
    assert.equal(await slots.locator(".on").count(),0);
    assert.equal(await slots.locator(".tk-slot").count(),4);
    const starter=desktop?"bash":"firebolt";
    await tile(starter).click();
    assert.equal(await slots.locator(".on").count(),1);
    await slots.locator('[data-skill="'+starter+'"]').click();
    assert.equal(await slots.locator(".on").count(),0);
    await tab("cards");
    await dialog.locator("#war-enter").click();
    await dialog.locator(".npc-window").getByRole("button",{name:"選擇技能"}).click();
    const skills=desktop?["endure","magnum","sword_dance","shield_bash"]:["coldbolt","lightning","soul_strike","napalm"];
    for(const skill of skills)await tile(skill).click();
    assert.ok(await tile(starter).isDisabled());
    if(desktop){
      await tab("gear");
      await dialog.getByRole("button",{name:/制式雙手劍/}).click();
      assert.match(await dialog.locator(".war-bottom").innerText(),/攻擊 \+43.*防禦 \+10/);
      await screen(page,"swordsman-twohand");
      await tab("skills");
      assert.equal(await tile("shield_bash").count(),0);
      assert.equal(await slots.locator(".on").count(),3);
      await tab("gear");
      await dialog.getByRole("button",{name:/制式長劍/}).click();
      await tab("skills");
      await tile("shield_bash").click();
      await tab("talents");
      for(const id of ["endure_cd","endure_cd","endure_cd","hard_skin","hard_skin","endure_heal"])
        await dialog.locator('[data-t="swordsman.2.'+id+'"]').click();
      await tab("skills");
      assert.equal(await slots.locator(".fixed[data-fixed=endure]").count(),1);
      assert.equal(await slots.locator(".on").count(),4,"one copy of the fixed skill");
      await tiles.locator(".fixed[data-fixed=endure]").click();
      assert.equal(await slots.locator(".fixed").count(),1);
      await tab("talents");
      await dialog.locator('[data-t="swordsman.2.endure_heal"]').click({button:"right"});
      await tab("skills");
      assert.equal(await slots.locator(".on").count(),3);
      assert.ok(await tile("endure").isEnabled());
      await tab("talents");
      await dialog.locator('[data-t="swordsman.2.endure_heal"]').click();
      await tab("skills");
    }
    await dialog.locator(".tk-grow").evaluate(el=>el.scrollTop=0);
    await screen(page,"war-skills-"+size);
    await dialog.getByRole("button",{name:"選擇裝備",exact:true}).click();
    assert.equal(await dialog.locator('[data-slot="weapon"][data-variant="1"]').count(),0);
    assert.equal(await dialog.locator('[data-slot="weapon"][aria-pressed=true] b').textContent(),desktop?"制式長劍":"制式法杖");
    if(desktop)await dialog.getByRole("button",{name:/制式長槍/}).click();
    await screen(page,"war-gear-"+size);
    await dialog.getByRole("button",{name:"選擇卡片",exact:true}).click();
    assert.equal(await dialog.locator("[data-card]").count(),Object.keys(WAR_CARDS).length);
    await checkSockets(dialog,[]);
    await dialog.locator('[data-equipment="weapon"] .war-socket-empty').first().click();
    const filter=dialog.getByLabel("卡片部位");
    assert.equal(await filter.inputValue(),"weapon");
    assert.equal(await dialog.locator('[data-card="4146"]:visible').count(),0);
    await filter.selectOption("");
    await dialog.getByRole("button",{name:"只看王卡"}).click();
    const maya=dialog.locator('[data-card="4146"]');
    await maya.click();
    assert.equal(await maya.getAttribute("aria-pressed"),"true");
    await dialog.locator('[data-card="4128"]').click();
    await dialog.getByRole("button",{name:"只看王卡"}).click();
    await dialog.locator('[data-card="4075"]').click();
    await dialog.getByText(/盾牌插槽已滿/).waitFor();
    await dialog.locator('[data-equipment="shield"] [data-equipped-card="4128"] .war-eject').click();
    await dialog.locator('[data-equipment="shield"] [data-equipped-card="4146"] .war-eject').click();
    assert.equal(await maya.getAttribute("aria-pressed"),"false");
    if(!desktop)await dialog.locator(".war-browse-all").click();
    await maya.click();
    await dialog.locator('[data-card="4147"]').click();
    await checkSockets(dialog,[4146,4147]);
    if(!desktop)await dialog.locator(".war-back-to-gear").click();
    await dialog.locator(".war-rack").evaluate(node=>node.scrollTop=0);
    await screen(page,"war-cards-"+size);
    assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.querySelector("section").scrollWidth<=d.querySelector("section").clientWidth+1));
    if(desktop)await checkWarCardSync(page,dialog,war);
    await dialog.locator("#war-enter").click();
    await page.locator("#hud:not(.hidden) #guild-war-hud[data-hp]").waitFor({timeout:60000});
    assert.ok(await page.locator("#game-guild").isHidden());
    assert.ok(await dialog.isHidden());
    assert.ok(await page.locator("#stage canvas").count()>0);
    await page.locator("#skillbar [data-skill]").first().waitFor();
    const details=await page.evaluate(()=>{
      const g=window.__warGame();
      // Hold normal pickups until the controlled collection below.
      g.updatePickups=()=>{};
      return {map:g.map.name,slots:g.slots,world:!!g.world3d?.scene,weapon:g.weaponBasic,state:g.state};
    });
    assert.equal(details.map,"prt_throne");
    assert.equal(await page.evaluate(()=>window.__flagDisposals),1);
    assert.ok(details.world);
    const metal=await page.evaluate(()=>{
      const g=window.__warGame();
      const model=g.world3d.scene.getObjectByName("guild-war-emperium");
      const mesh=model.children[0];
      // The renderer parks the source image at 1x1 once it is on the GPU.
      const map=mesh.material.uniforms.map.value;
      return {x:model.position.x,z:model.position.z,scale:model.scale.toArray(),vertices:mesh.geometry.attributes.position.count,
        textured:map.userData.ready===true||map.image.width===256};
    });
    assert.deepEqual(metal,{x:CENTER.x,z:CENTER.y,scale:[2,2,2],vertices:414,textured:true});
    // Narrow screens use the status button in place of the boss bar.
    const health=desktop ? await page.locator("#boss-bar").textContent()
      : await page.locator(".war-ranks").getAttribute("title");
    assert.match(health,/華麗金屬.*\/ 182000/);
    assert.deepEqual(details.slots,skills);
    assert.equal(await page.locator("#battle-controls [data-battle-control=speed]:visible").count(),0);
    assert.equal(await page.locator("#battle-controls [data-battle-control]").count(),4);
    assert.ok(await page.evaluate(()=>window.__warGame().stats.ext.mayaCounter>0));
    assert.equal(details.weapon,desktop?"atk_spear":"atk_rod");
    const equip=await page.evaluate(()=>window.__warGame().look.equip);
    assert.equal(equip.headTop,size==="desktop"?5528:2206);
    assert.equal(equip.weapon,desktop?1402:1601,"incompatible bow skin is ignored");
    assert.equal(await page.evaluate(()=>window.__warGame().player.sprite.sheets.headgear.length),1);
    assert.ok(await page.evaluate(()=>window.__warPortraitMatches()));
    assert.equal(await page.locator("#guild-war canvas").count(),0);
    await page.waitForFunction(()=>window.__warGame()?.enemies.some(e=>e.warId<0&&e.sprite)&&
      window.__warGame().weapons.some(w=>w.casts>0),null,{timeout:25000});
    console.log(size,details);
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/entered-"+size+".png"});
  }
  await b.evaluate(()=>{
    window.WebSocket=class extends WebSocket{
      constructor(...args){
        super(...args);
        if(this.url.includes("/guild-war/socket"))window.__warConnection=this;
      }
    };
  });
  await prepare(a,"desktop");
  await prepare(b,"mobile");
  for(const [observer,hat] of [[a,2206],[b,5528]]){
    await observer.waitForFunction(expected=>[...window.__warPeers.values()].some(peer=>
      peer.look.equip.headTop===expected && peer.player?.sprite.sheets.headgear.length===1 &&
      peer.player.sprite.sprites.get("hg0")?.visible),hat,{timeout:15000});
  }
  console.log("Both players retained their town headgear in the HUD portrait, local and remote sprites.");
  for(const page of [a,b]){

    await page.locator(".war-ranks").click();
    await page.locator(".war-list").getByText(/新月軍團/).waitFor();
    await page.locator(".war-list").getByText(/星光旅團/).waitFor();
    await checkRanking(page.locator(".war-list .war-ranking"),war.arena.rank());
    assert.match(await page.locator(".war-list").innerText(),/守方另得 5 分，尚未計入/);
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/hud-"+(page===a?"desktop":"mobile")+".png"});
    await page.locator(".war-ranks").click();
    await page.locator(".war-focus").click();
  }
  // Do not interrupt the other player's longer walk from a corner with the
  // keyboard movement test as soon as the first player can damage the metal.
  await Promise.all([a,b].map(p=>p.waitForFunction(({x,y})=>{
    const {player}=window.__warGame();
    return Math.hypot(player.x-x,player.y-y)<160;
  },CENTER,{timeout:30000})));
  await Promise.all([a,b].map(p=>p.waitForFunction(max=>Number(document.querySelector("#guild-war-hud")?.dataset.hp)<max,METAL_HP,{timeout:20000})));
  assert.ok(war.arena.status().metal<METAL_HP);
  await a.waitForFunction(max=>Number(document.querySelector("#guild-war-hud")?.dataset.hp)<max-1300,METAL_HP,{timeout:20000});
  for(const [page,label] of [[a,"desktop"],[b,"mobile"]]){
    await page.locator("#run-labels .war-rival").first().waitFor();
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/native-"+label+".png"});
  }
  await checkWarCrests(a,b,war);
  const me=await a.evaluate(()=>window.__warGame().guildWar.me);
  const maxHp=war.arena.roster().find(p=>p.id===me).mhp;
  attack(war,me,1,Math.ceil(maxHp/(3000*PVP_RATIO)));
  // The lethal hit starts the server countdown immediately.
  war.advance(1000);
  const countdown=a.locator("#guild-war-respawn");
  await countdown.waitFor({timeout:5000});
  const peer=await b.evaluate(()=>window.__warGame().guildWar.me);
  const downState=await a.evaluate(id=>{
    const g=window.__warGame(), target=g.enemies.find(e=>e.warId===id);
    return {id,time:g.time,x:target.x,y:target.y,position:[g.player.x,g.player.y]};
  },peer);
  await b.keyboard.down("ArrowLeft");
  try {
    await a.waitForFunction(({id,time,x,y})=>{
      const g=window.__warGame(), target=g.enemies.find(e=>e.warId===id);
      return g.player.dead && g.time>time+.6 && target && Math.hypot(target.x-x,target.y-y)>10;
    },downState,{timeout:4000});
  } finally { await b.keyboard.up("ArrowLeft"); }
  await a.locator("#guild-war-respawn b").filter({hasText:/[1-5]/}).waitFor({timeout:5000});
  if(process.env.GUILD_SCREENSHOTS)await a.screenshot({path:process.env.GUILD_SCREENSHOTS+"/death.png"});
  await a.locator(".war-ranks").click();
  const recall=a.locator(".war-skills [data-skill=recall]");
  await recall.click();
  await a.locator(".war-skills [data-skill=recall]:disabled").waitFor();
  await a.locator(".war-ranks").click();
  await countdown.waitFor({state:"hidden",timeout:10000});
  assert.ok(await a.evaluate(()=>!window.__warGame().player.dead && window.__warGame().hp>0));
  const pos=await a.evaluate(()=>[window.__warGame().player.x,window.__warGame().player.y]);
  assert.deepEqual(pos,downState.position,"the player revives where the countdown began");
  await a.keyboard.down("ArrowRight");
  await a.waitForFunction(([x,y])=>Math.hypot(window.__warGame().player.x-x,window.__warGame().player.y-y)>8,pos);
  await a.keyboard.up("ArrowRight");
  const rolls=await verifyProgression(a,b,war);
  // Die again and leave. The same account must wait in town for the remainder
  // of the ten seconds, without restarting the clock on each dialog visit.
  // Let the client resume and the 2.2s spawn protection expire.
  const revivedAt=await b.evaluate(()=>window.__warGame().time);
  await b.waitForFunction(t=>window.__warGame().time>t+2.4,revivedAt);
  const peerPose=()=>war.arena.tick().entities.find(row=>row[0]===peer);
  const pose=peerPose();
  assert.equal(pose[8],1,"revived client should be ready");
  const peerHP=war.arena.roster().find(p=>p.id===peer).mhp;
  attack(war,peer,pose[6],Math.ceil(peerHP/(3000*PVP_RATIO)));
  war.advance(1000);
  assert.equal(peerPose()[9],2,"server has recorded the second death");
  const secondDeath=b.locator("#guild-war-respawn").filter({hasText:"第 2 次陣亡"});
  await secondDeath.waitFor({timeout:5000});
  assert.match(await secondDeath.innerText(),/復活倒數\s*(9|10)\s*秒/);
  await b.waitForFunction(()=>getComputedStyle(document.getElementById("announce")).opacity==="0",null,{timeout:1000});
  if(process.env.GUILD_SCREENSHOTS)await b.screenshot({path:process.env.GUILD_SCREENSHOTS+"/second-death.png"});
  await b.keyboard.press("Escape");
  await b.locator("#pause:not(.hidden) #btn-quit").click();
  await b.locator("#guild-war-open").waitFor({timeout:50000});
  await b.locator("#guild-war-open").click();
  const entry=b.locator("#war-enter");
  await entry.filter({hasText:/復活倒數 \d+ 秒/}).waitFor({timeout:5000});
  assert.ok(await entry.isDisabled());
  if(process.env.GUILD_SCREENSHOTS)await b.screenshot({path:process.env.GUILD_SCREENSHOTS+"/respawn-entry.png"});
  await entry.filter({hasText:"進入戰場"}).waitFor({timeout:11000});
  assert.ok(await entry.isEnabled());
  await b.locator('#guild-war [data-war-tab="skills"]').click();
  for(const id of ["coldbolt","firebolt"])await b.locator('#guild-war .tk-tile[data-skill="'+id+'"]').click();
  await b.locator("#guild-war .ro-title button").click();
  console.log("Disconnect preserved progression. Second death locked entry until the ten-second deadline.");
  // The saved kit and one-click entry must not wait for the status response.
  let release,requests=0;
  const held=new Promise(resolve=>{release=resolve;});
  const slowStatus=async route=>{requests++;await held;await route.continue();};
  await b.route("**/guild-war",slowStatus);
  try{
    await b.locator("#guild-war-open").click();
    await b.locator("#guild-war .war-summary").waitFor();
    assert.equal(await b.locator("#guild-war [data-card]").count(),0);
    assert.match(await b.locator("#guild-war .war-summary").innerText(),/制式法杖/);
    if(process.env.GUILD_SCREENSHOTS)await b.screenshot({path:process.env.GUILD_SCREENSHOTS+"/war-return-mobile.png"});
    await b.locator("#war-enter").click();
  }finally{release();}
  await b.locator("#guild-war-hud[data-hp]").waitFor({timeout:50000});
  await b.unroute("**/guild-war",slowStatus);
  assert.deepEqual(await b.evaluate(()=>window.__warGame().slots),["lightning","soul_strike","napalm","firebolt"]);
  assert.equal(requests,1,"opening and joining share the same pending status lookup");
  assert.equal(war.arena.roster().filter(r=>r.id>0).length,2);
  await b.locator("#picker:not(.hidden)").waitFor();
  assert.deepEqual(await b.evaluate(()=>{
    const g=window.__warGame();
    g.god=true;g.updateRunWeapons=()=>{};g.updatePickups=()=>{};
    return [g.level,g.guildWar.growth.bonus,g.zeny,g.pendingLevelUps];
  }),[35,5,0,34]);
  await b.evaluate(()=>{
    const g=window.__warGame();
    g.autoDeity=true;
    document.querySelector("#pk-bar .pk-act").click();
  });
  await b.waitForFunction(()=>window.__warGame().chestsOpened===6&&window.__warGame().state==="playing");
  assert.deepEqual(await b.evaluate(()=>[...window.__warGame().runItems.slots].filter(([slot])=>slot!=="skill")),rolls);
  await b.locator(".war-ranks").click();
  await b.locator(".war-progress-details").filter({hasText:"保底 6 箱"}).waitFor();
  if(process.env.GUILD_SCREENSHOTS)await b.screenshot({path:process.env.GUILD_SCREENSHOTS+"/catch-up.png"});
  await b.locator(".war-ranks").click();
  console.log("Server retained verified personal levels and six chest results after a kit change.");
  await b.evaluate(()=>{const g=window.__warGame();g.autoPick=false;});
  farmTo(war,31);
  await b.locator("#picker:not(.hidden)").waitFor();
  war.nextHour();
  for(const page of [a,b]){
    await page.locator("#guild-war").getByText(/整點結算/).waitFor({timeout:50000});
    await page.locator("#guild-war .war-merit").filter({hasText:"本場 +"}).waitFor();
    await page.locator("#guild-war").getByText(/成為城主，額外獲得 100 點公會戰功/).waitFor();
    await checkRanking(page.locator("#guild-war .war-ranking"),war.arena.status().previous.rows);
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/settled-"+(page===a?"desktop":"mobile")+".png"});
    await page.locator("#guild-war").getByRole("button",{name:"歷史戰績"}).click();
    await page.locator("#guild-war .gh-choice").nth(1).click();
    await page.locator("#guild-war .gh-victor").getByText("遠征騎士團").waitFor();
    await page.locator("#guild-war").getByRole("button",{name:"返回",exact:true}).click();
    await page.locator("#guild-war").getByRole("button",{name:"下一場"}).click();
    if(page===a){
      // This character has no personal talents. Its previous war-only Endure
      // grant must be gone, with the other three manual skills left intact.
      await page.locator('#guild-war [data-war-tab="skills"]').click();
      assert.equal(await page.locator("#guild-war .tk-slot.fixed").count(),0);
      assert.equal(await page.locator("#guild-war .tk-slot.on").count(),3);
      await page.locator('#guild-war .tk-tiles [data-skill="endure"]').click();
      await page.locator('#guild-war [data-war-tab="score"]').click();
      await page.getByRole("button",{name:"返回準備"}).click();
    }
    await page.locator("#guild-war .war-summary").waitFor();
    await checkSockets(page.locator("#guild-war"),[4146,4147]);
    await page.locator('[data-war-tab="skills"]').click();
    const selected=()=>page.locator('#guild-war [data-skill][aria-pressed="true"]');
    assert.equal(await selected().count(),4);
    assert.equal(await page.locator("#guild-war .tk-slot.on").count(),4);
    assert.equal(await page.locator("#guild-war .tk-slot.fixed").count(),0);
    assert.ok(await selected().first().isEnabled());
    await page.locator('[data-war-tab="cards"]').click();
    assert.equal(await page.locator('#guild-war [data-card][aria-pressed="true"]').count(),2);
    if(page===b)await page.locator(".war-browse-all").click();
    await page.locator('#guild-war [data-card="4146"]').click();
    await page.locator('#guild-war [data-card="4147"]').click();
    for(const id of fullSet)await page.locator('[data-card="'+id+'"]').click();
    await checkSockets(page.locator("#guild-war"),fullSet);
    if(page===b)await page.locator(".war-back-to-gear").click();
    await page.locator('[data-equipment="weapon"] .war-socket-gear').click();
    assert.deepEqual(await page.locator('[data-card]:visible').evaluateAll(nodes=>nodes.slice(0,2).map(node=>Number(node.dataset.card))),[4625,4291]);
    if(page===b){
      if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/war-library-mobile.png"});
      await page.locator(".war-back-to-gear").click();
    }
    await page.locator("#guild-war .war-rack").evaluate(node=>node.scrollTop=0);
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/war-equipped-"+(page===a?"desktop":"mobile")+".png"});
    await page.locator("#guild-war .ro-title button").click();
    await page.locator("#guild-war").waitFor({state:"detached"});
    await page.locator("#guild-war-open").click();
    await page.locator("#guild-war .war-summary").waitFor();
    await checkSockets(page.locator("#guild-war"),fullSet);
    assert.equal(await page.locator("#guild-war [data-card]").count(),0);
    await page.locator("#guild-war .war-round span").filter({hasText:/原城主/}).waitFor();
    assert.ok(await page.locator("#guild-war section").evaluate(node=>node.scrollWidth<=node.clientWidth+1));
    if(process.env.GUILD_SCREENSHOTS)await page.screenshot({path:process.env.GUILD_SCREENSHOTS+"/war-kit-"+(page===a?"desktop":"mobile")+".png"});
    await page.locator("#guild-war .ro-title button").click();
    await page.locator("#guild-war").waitFor({state:"detached"});
    assert.ok(await guild(page).isVisible());
    assert.equal(await page.locator("#guild-war-hud").count(),0);
    assert.equal(await page.locator("#run-labels .war-name, #hud-name .guild-crest").count(),0);
    assert.ok(await page.locator("#picker").isHidden());
  }
  await verifyHunter(a,screen);
  await verifyDualWeapons(a,war,screen);
  await verifyWarGuns(a,war,screen);
  await verifyGuildPotion(a,b,war,screen);
  await verifyWarParty({a,b,alice,bob,guildDB,war,click,guild,screen});
  assert.deepEqual(await Promise.all([save(a),save(b)]),before);
  assert.deepEqual(frameErrors,[]);
  console.log("Native castle, HUD, shared objective, reentry, hourly settlement and unchanged saves passed.");
}
