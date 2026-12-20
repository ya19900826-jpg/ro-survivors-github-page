import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {createHash} from "node:crypto";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {createGuildWar,standings,newRound,creditCapture,allowedPoint} from "../server/guild-war.mjs";
import {warLoadout} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-loadout.js";
import {sniperTree} from "./fixtures/guild-war-sniper.mjs";
import {warNoticeText} from "../ro-survivors-frontend-2026-12-02/standalone-town-war-news.js";
import {warStanding} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-ranking.js";
import {freshBuild,warBuild,warStats,STANDARD,WAR_JOBS,WAR_CARDS,WAR_MONSTERS,WAR_WEAPONS,WAR_ACTIONS,WAR_TALENTS,warSkillPool,warSkillSelection,gearOptions,warSlots,skillFits,equipWeapon,equipOffhand,warCards,cardType,cardList,cardCapacity,validWarTalents,HOUR,METAL_HP,WAR_RESTART_MS,METAL_PROTECTION_MS,PVP_RATIO,WAR_PROTOCOL,CENTER,CELL} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";

const hero={name:"守衛",look:{job:"swordsman",gender:"m",equip:{weapon:1252}},cards:[4147],level:99};
const user=(id,guild=id)=>({seat:id,guild,name:guild,emblem:1});
const build=()=>({...freshBuild("swordsman"),skills:["bash","magnum","sword_dance","shield_bash"]});
const hitsToBreak=Math.ceil(METAL_HP/3000);
const baseHeal=METAL_HP/100;
const team=(id,captures,kills=0,reached=0)=>({id,name:id,emblem:1,captures,kills,reached});

test("each corner is walkable, connected to the metal and drawn only once per party",()=>{
  const reachable=new Set(),queue=[[CENTER.x+CELL/2,CENTER.y+CELL/2]];
  for(const [x,y] of queue){
    const key=x+","+y;
    if(!allowedPoint(x,y)||reachable.has(key))continue;
    reachable.add(key);
    queue.push([x+CELL,y],[x-CELL,y],[x,y+CELL],[x,y-CELL]);
  }
  let draws=0;
  const arena=createGuildWar({now:()=>1000,random:()=>((draws++%4)+.5)/4});
  const entries=["a","b","c"].map(id=>({user:user(id,"guild"),profile:hero,build:build()}));
  for(const [i,[left,top]] of [[true,true],[false,true],[true,false],[false,false]].entries()){
    const {joined}=arena.joinParty(entries,0);
    assert.equal(draws,i+1);
    assert.equal(new Set(joined.map(p=>p.spawn[1])).size,3);
    for(const {spawn:[,x,y]} of joined){
      assert.ok(reachable.has(x+","+y));
      assert.ok(left?x<56*CELL:x>84*CELL);
      assert.ok(top?y<21*CELL:y>75*CELL&&y<77*CELL);
      assert.ok(Math.hypot(x-joined[0].spawn[1],y-joined[0].spawn[2])<=CELL);
    }
  }
  const one=()=>arena.join(user("solo"),hero,build(),0);
  const first=one();
  arena.control(first.id,{t:"native",life:1,seq:1,x:first.spawn[1]+10,y:first.spawn[2]});
  arena.leave(first.id);
  assert.equal(arena.join(user("solo"),hero,build(),0,true).spawn[1],first.spawn[1]+10);
  assert.equal(draws,5);
  const second=one();
  assert.equal(draws,6);
  assert.ok(first.spawn[1]<56*CELL&&second.spawn[1]>84*CELL);
  assert.equal(second.id,first.id);
});

test("failed group admission neither moves current players nor locks anyone else's loadout",()=>{
  let draws=0;
  const arena=createGuildWar({now:()=>1000,random:()=>draws++/4});
  const a={user:user("a","one"),profile:hero,build:build()};
  const b={...a,user:user("b","one")};
  const c={...a,user:user("c","one")};
  const first=arena.join(a.user,hero,a.build,0);
  const attempt=other=>arena.joinParty([b,c,other],0);
  assert.equal(attempt({...a,user:user("x","two")}).error,"party_guild");
  assert.equal(attempt({...a,user:user("x",null)}).error,"party_guild");
  assert.equal(attempt(b).error,"party");
  assert.equal(attempt({...a,build:{}}).error,"build");
  assert.equal(attempt({...a,build:{...build(),cards:[4147]}}).error,"locked");
  assert.equal(draws,1);
  assert.deepEqual(arena.tick().entities,[first.spawn]);
  assert.equal(arena.join(b.user,hero,{...build(),cards:[4147]},0).id,2);
});

test("war loadout survives a fresh module and is isolated by membership and job",async()=>{
  const data=new Map(),storage=()=>({getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)});
  const loadout=warLoadout("one","swordsman",storage);
  const kit={...build(),cards:[4147,4146]};
  kit.gear.weapon=9;
  kit.talents={"swordsman.0.tempered":2};
  loadout.save(kit,0);
  const {warLoadout:afterReload}=await import("../ro-survivors-frontend-2026-12-02/standalone-guild-war-loadout.js?fresh");
  assert.deepEqual(afterReload("one","swordsman",storage).read(),{start:0,build:kit});
  assert.equal(afterReload("two","swordsman",storage).read(),null);
  assert.equal(afterReload("one","mage",storage).read(),null);
  const draft={...kit,skills:kit.skills.slice(0,2)};
  loadout.save(draft);
  assert.deepEqual(loadout.read(),{start:null,build:draft});
  assert.deepEqual(warBuild("swordsman",draft).skills,draft.skills);
  assert.equal(warSkillSelection("swordsman",draft).needsConfirmation,true);
  loadout.save(draft,123);
  assert.equal(loadout.read().start,123,"a confirmed partial kit is retained on reentry");
  const key=[...data.keys()][0];
  for(const bad of [{...kit,cards:[4147,4147]},{...kit,skills:["unknown"]},{...kit,level:20},{...kit,gear:{}}]){
    data.set(key,JSON.stringify({build:bad,start:0}));
    assert.equal(loadout.read(),null);
  }
  data.set(key,"{invalid");
  assert.equal(loadout.read(),null);
});

test("unavailable browser storage falls back to a copy in the current tab",()=>{
  const memory=()=>warLoadout("offline","swordsman",()=>{throw Error("storage blocked");});
  assert.equal(memory().read(),null);
  const kit=build();
  memory().save(kit,123);
  kit.skills.length=0;
  assert.deepEqual(memory().read(),{start:123,build:build()});
});

test("five guild war records keep independent builds without copying the round or changing the draft",async()=>{
  const data=new Map(),storage=()=>({getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)});
  const saved=warLoadout("one","hunter",storage,"m");
  const kit=freshBuild("hunter");
  kit.spec=0;
  kit.talents={"archer.0.owls_eye":5,"hunter.0.blitz":1};
  kit.skills=["double_strafe","arrow_shower","arrow_rain","fire_arrow","blitz_beat"];
  kit.cards=[4625,4291,4010];
  saved.save(kit,3600000);
  const before=saved.read();
  assert.ok(before?.start);
  for(let i=1;i<=5;i++){
    kit.talents["archer.0.owls_eye"]=i;
    saved.saveRecord(i,"  測試"+i+"  ",kit);
  }
  const {warLoadout:reload}=await import("../ro-survivors-frontend-2026-12-02/standalone-guild-war-loadout.js?records");
  const memory=reload("one","hunter",storage,"m");
  for(let i=1;i<=5;i++){
    const entry=memory.readRecord(i);
    assert.equal(entry.name,"測試"+i);
    assert.equal(entry.start,undefined);
    assert.deepEqual(entry.build,{...kit,talents:{...kit.talents,"archer.0.owls_eye":i}});
    entry.build.cards.length=0;
    assert.equal(memory.readRecord(i).build.cards.length,3);
  }
  assert.equal(reload("two","hunter",storage,"m").readRecord(1),null);
  assert.equal(reload("one","archer",storage,"m").readRecord(1),null);
  for(const i of [0,-1,1.5,6,"1"])assert.throws(()=>memory.saveRecord(i,"bad",kit),RangeError);
  assert.throws(()=>memory.saveRecord(1,"bad",{...kit,level:20}));
  assert.equal(memory.readRecord(1).name,"測試1");
  memory.saveRecord(2,"",freshBuild("hunter"));
  assert.equal(memory.readRecord(2).name,"配置 2");
  assert.equal(memory.readRecord(2).build.skills.length,0);
  memory.deleteRecord(5);
  assert.equal(memory.readRecord(5),null);
  assert.deepEqual(memory.read(),before);
  data.set([...data.keys()].find(k=>k.endsWith(".record.3")),"broken");
  assert.equal(memory.readRecord(3).invalid,true);
  assert.equal(memory.readRecord(4).name,"測試4");
  const blocked=warLoadout("one","hunter",()=>{throw Error("blocked");},"m");
  assert.throws(()=>blocked.saveRecord(1,"",kit),/儲存失敗/);
  assert.throws(()=>blocked.readRecord(1),/無法讀取/);
  assert.throws(()=>blocked.deleteRecord(1),/刪除失敗/);
});

test("castle sprites carry the same visible layers for self and peers without importing personal gear",()=>{
  const arena=createGuildWar({now:()=>1000});
  const job="hunter";
  const kit=freshBuild(job);
  kit.gear.weapon=1;
  kit.skills=WAR_JOBS[job].skills.slice(0,5);
  const look={job:"archer",promotion:job,gender:"m",hair:5,hairColor:7,cloth:2,advancedOutfit:true,
    peco:true,pet:"poring",equip:{headTop:5528,headMid:2201,headLow:2262,weapon:1718,shield:2102,
      offhand:1201,cart:2,falcon:true,armor:2303,cards:[4147]}};
  const visitor={name:"測試獵人",look,inventory:[{itemId:2303,refine:10}],talents:{},stats:{dex:99}};
  const joined=arena.join(user("seat"),visitor,kit,0);
  const expected={job,gender:"m",hair:5,hairColor:7,cloth:2,advancedOutfit:true,
    equip:{headTop:5528,headMid:2201,headLow:2262,weapon:1718,falcon:true}};
  assert.deepEqual(joined.profile.look,expected);
  assert.deepEqual(arena.roster()[0].look,expected);
  assert.equal(joined.spawn[3],warStats(job,kit).mhp);
  assert.deepEqual(kit.cards,[]);

  // Re-entering can change a costume. While present the new build stays locked.
  arena.leave(joined.id);
  const changed=arena.join(user("seat"),{...visitor,look:{...look,equip:{headTop:99999,weapon:1104,shield:99999}}},kit,0);
  assert.equal(changed.id,joined.id);
  assert.equal(changed.spawn[3],joined.spawn[3]);
  assert.deepEqual(changed.profile.look.equip,{weapon:1701});
  assert.deepEqual(arena.roster()[0].look,changed.profile.look);
  assert.equal(arena.join(user("seat"),visitor,{...kit,gear:{...kit.gear,armor:2}},0).error,"locked");
  assert.equal(arena.join(user("seat"),visitor,{...kit,gear:{...kit.gear,weapon:0}},0).error,"build");
});

test("hiding a shield suppresses its issued or cosmetic sprite without losing shield skills",()=>{
  const arena=createGuildWar({now:()=>1000});
  for(const [id,hideShield,shield] of [["shown","true",2103],["hidden",true,2103],["issued",true,undefined]]){
    const visitor={...hero,look:{...hero.look,hideShield,equip:{shield}}};
    const joined=arena.join(user(id),visitor,build(),0);
    assert.deepEqual(joined.profile.look.equip,hideShield===true?{weapon:1101}:{weapon:1101,shield});
    assert.equal(joined.spawn[3],warStats("swordsman",build()).mhp);
  }
});

test("riding and carts are display-only and restricted to their jobs",()=>{
  const arena=createGuildWar({now:()=>1000});
  for (const job of ["knight","crusader","merchant","blacksmith","alchemist","mage"]){
    const kit={...freshBuild(job),skills:WAR_JOBS[job].skills.slice(0,WAR_JOBS[job].limit)};
    const {profile,spawn}=arena.join(user(job),{name:"測試",look:{job,gender:"f",peco:true,equip:{cart:0,falcon:true}}},kit,0);
    assert.equal(!!profile.look.peco,["knight","crusader"].includes(job));
    assert.equal(profile.look.equip.cart,["merchant","blacksmith","alchemist"].includes(job)?0:undefined);
    assert.equal(profile.look.equip.falcon,undefined);
    assert.equal(spawn[3],warStats(job,kit).mhp);
  }
});

test("guild war uses the current Tower pools and all distinct monster cards, including MVPs",()=>{
  execFileSync(process.execPath,["scripts/build-guild-war-catalog.mjs","--check"]);
  for(const [job,def] of Object.entries(WAR_JOBS)){
    assert.ok(warBuild(job,{...freshBuild(job),skills:def.skills.slice(0,def.limit)}),job);
  }
  for(const id of Object.keys(WAR_CARDS)){
    const next={...build(),cards:[Number(id)]};
    assert.ok(warBuild("swordsman",next),id);
    assert.ok(Object.values(warStats("swordsman",next)).every(Number.isFinite));
  }
  for(const id of [4146,4147,4168,4128,4625,4318,4324])assert.ok(WAR_CARDS[id].mvp);
  // 147 before the 14 Snow Festival cards.
  assert.equal(Object.keys(WAR_CARDS).length,161);
});

test("Tower starts empty and each class can choose its innate skill in any slot",()=>{
  for(const [job,def] of Object.entries(WAR_JOBS)){
    const draft=freshBuild(job);
    assert.deepEqual(draft.skills,[]);
    assert.ok(warBuild(job,draft));
    assert.ok(warSkillSelection(job,draft).needsConfirmation);
    // Taekwon promotions have exactly five innate skills. Learn a sixth
    // before testing a kit with the starter removed.
    if(warSkillPool(job,draft).length===def.limit){
      const id=def.skills.map(key=>WAR_ACTIONS[key].talent).find(key=>key&&WAR_TALENTS[key].row===0);
      draft.spec=WAR_TALENTS[id].branch;
      draft.talents[id]=1;
    }
    const skills=warSkillPool(job,draft).filter(id=>id!==def.start).slice(0,def.limit);
    assert.equal(skills.length,def.limit,job);
    assert.deepEqual(warBuild(job,{...draft,skills})?.skills,skills,job);
    const reordered=[...skills.slice(1),def.start];
    assert.deepEqual(warBuild(job,{...draft,skills:reordered})?.skills,reordered,job);
    assert.equal(warBuild(job,{...draft,skills:[...skills,def.start]}),null);
  }
});

test("Tower start talents are fixed ahead of manual choices and cannot be bypassed",()=>{
  const talents={"swordsman.0.shout_weaken":5,"swordsman.0.shout_dread":2,
    "swordsman.2.hard_skin":2,"swordsman.2.endure_cd":3,"swordsman.2.endure_heal":1};
  const kit={...freshBuild("knight"),talents,skills:["bash","magnum","sword_dance"]};
  const plan=warSkillSelection("knight",kit);
  assert.deepEqual(plan.fixed,["demoralizing_shout","endure"]);
  assert.deepEqual(plan.equipped,[...plan.fixed,...kit.skills]);
  assert.equal(plan.needsConfirmation,false);
  assert.ok(warBuild("knight",kit));
  const full={...kit,skills:[...kit.skills,"provoke"]};
  assert.deepEqual(warSkillSelection("knight",full).chosen,kit.skills);
  assert.equal(warBuild("knight",full),null);
  assert.equal(warBuild("knight",{...kit,skills:["endure"]}),null);
  const empty={...kit,skills:[]};
  const arena=createGuildWar({now:()=>1000});
  const {id}=arena.join(user("k"),{name:"騎士",look:{job:"knight",gender:"f"}},empty,0);
  assert.ok(id);
  arena.control(id,{t:"native",life:1,seq:1,casts:[["endure",1,null],["bash",1,null]]});
  assert.deepEqual(arena.tick().events.filter(e=>e.kind==="cast").map(e=>e.cast[0]),["endure"]);
  const memory=warLoadout("prior","knight",()=>({getItem:()=>JSON.stringify({build:full,start:0,name:"舊配置",at:1})}));
  const restored=memory.read();
  assert.deepEqual(memory.readRecord(1).build,restored.build);
  assert.deepEqual(restored.build.skills,kit.skills);
  assert.deepEqual(warSkillSelection("knight",restored.build).equipped,plan.equipped);
});

test("Tower slots follow active equipment conditions and preserve talent-granted skills",()=>{
  const kit=freshBuild("swordsman");
  kit.talents={"swordsman.2.bulldozer":1};
  assert.deepEqual(warSkillSelection("swordsman",kit).fixed,["shield_bash"]);
  equipWeapon(kit,10);
  const without=warSkillSelection("swordsman",kit);
  assert.deepEqual(without.fixed,[]);
  assert.ok(!without.pool.includes("shield_bash"));
  equipWeapon(kit,0);
  assert.deepEqual(warSkillSelection("swordsman",kit).fixed,["shield_bash"]);
});

test("only native starter skills and learned, equippable nodes appear in war",()=>{
  const sword=freshBuild("swordsman");
  assert.ok(warSkillPool("swordsman",sword).includes("bash"));
  equipWeapon(sword,10);
  assert.ok(!warSkillPool("swordsman",sword).includes("shield_bash"));
  const hunter=freshBuild("hunter");
  const pool=()=>warSkillPool("hunter",hunter);
  assert.deepEqual(pool(),warSkillPool("archer",freshBuild("archer")));
  hunter.skills=[...pool().slice(0,4),"blitz_beat"];
  assert.equal(warBuild("hunter",hunter),null);
  hunter.spec=0;
  hunter.talents["hunter.0.hawk_eye"]=5;
  assert.ok(!pool().includes("blitz_beat"),"passives cannot unlock a different skill");
  hunter.talents["hunter.0.blitz"]=1;
  assert.ok(warBuild("hunter",hunter));
  assert.ok(pool().includes("blitz_beat"));
  assert.ok(!pool().includes("detecting"));
  assert.ok(!warSkillPool("ninja",freshBuild("ninja")).includes("mirror_image"));
});

test("each advanced route requires a point in the exact mastery and a valid specialization",()=>{
  let routes=0;
  const seen=new Set();
  for(const [job,def] of Object.entries(WAR_JOBS))for(const gender of job==="bard"?["m","f"]:["m"]){
    const ids=def.skills.filter(id=>id.startsWith("advanced_"));
    if(!ids.length)continue;
    routes++;
    let count=0;
    for(const id of ids){
      const talent=WAR_ACTIONS[id].talent,node=WAR_TALENTS[talent];
      assert.equal(node.job,job);
      assert.equal(node.advanced,true);
      assert.equal(node.max,5);
      const kit=freshBuild(job);
      kit.spec=node.branch;
      kit.skills=[...warSkillPool(job,kit,gender).slice(0,4),id];
      assert.equal(warBuild(job,kit,gender),null);
      kit.talents[talent]=1;
      if(node.gender&&node.gender!==gender){
        assert.equal(warBuild(job,kit,gender),null);
        assert.ok(!warSkillPool(job,kit,gender).includes(id));
        continue;
      }
      count++;seen.add(id);
      assert.deepEqual(warSkillPool(job,kit,gender).filter(key=>key.startsWith("advanced_")),[id]);
      assert.ok(warBuild(job,kit,gender),id);
      assert.equal(warBuild(job,{...kit,spec:(node.branch+1)%3},gender),null);
      const dual={...kit,advancedJob:def.advancements[gender],spec:(node.branch+1)%3,secondarySpec:node.branch};
      assert.ok(warBuild(job,dual,gender),id+" is valid in the second specialization");
      kit.talents[talent]=6;
      assert.equal(warBuild(job,kit,gender),null);
    }
    assert.equal(count,6,job);
  }
  assert.equal(routes,13);assert.equal(seen.size,73);
});

test("stale drafts lose unlearned skills and a previous server lock remains playable",t=>{
  const dir=mkdtempSync(join(tmpdir(),"ro-war-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const opts={now:()=>1000,file:join(dir,"war.json")};
  const profile={name:"獵人",look:{job:"hunter",gender:"m"}};
  const kit={...freshBuild("hunter"),cards:[4147],skills:WAR_JOBS.hunter.skills.slice(0,5)};
  let arena=createGuildWar(opts);
  const {id}=arena.join(user("a"),profile,kit,0);
  arena.save();
  const journal=JSON.parse(readFileSync(opts.file,"utf8"));
  const old=journal.seats[0][1].build;
  old.skills[4]="blitz_beat";
  const storage=()=>({getItem:()=>JSON.stringify({build:old,start:0})});
  const saved=warLoadout("old","hunter",storage,"m").read();
  assert.equal(saved.start,null);
  assert.deepEqual(saved.build.skills,kit.skills.slice(0,4));
  assert.deepEqual(saved.build.cards,kit.cards);
  writeFileSync(opts.file,JSON.stringify(journal));
  arena=createGuildWar(opts);
  assert.equal(arena.join(user("a"),profile,old,0).error,"build");
  assert.equal(arena.join(user("a"),profile,saved.build,0).id,id);
});

test("only a creator with the selected skill can emit caster-centered guild potion healing",()=>{
  const arena=createGuildWar({now:()=>1200});
  const role={name:"藥師",look:{job:"alchemist",gender:"f"}};
  const src="advanced_slim_pitcher";
  const kit={...freshBuild("alchemist"),spec:2,skills:[...WAR_JOBS.alchemist.skills.slice(0,4),src]};
  assert.equal(arena.join(user("a"),role,kit,0).error,"build");
  kit.talents[src+".mastery"]=1;
  const {id,spawn}=arena.join(user("a"),role,kit,0);
  const other=arena.join(user("b"),role,{...kit,skills:WAR_JOBS.alchemist.skills.slice(0,5)},0);
  const good={src,heal:120,area:[spawn[1]+50,spawn[2],220],guild:"b"};
  const send=(id,support)=>arena.control(id,{t:"native",seq:1,life:1,support});
  send(other.id,[good]);
  send(id,[good,{...good,area:null},{...good,area:[spawn[1],spawn[2],521]}]);
  const effects=arena.tick().events.filter(e=>e.kind==="support");
  assert.equal(effects.length,1);
  assert.equal(effects[0].guild,"a");
  assert.deepEqual(effects[0].effect,{src,heal:120,area:[spawn[1],spawn[2],220]});
});

test("no saved gear, card copies, temporary duplicates, invalid slots or injected skill stats",()=>{
  const validate=patch=>warBuild("swordsman",{...build(),...patch});
  for(const patch of [
    {cards:[4147,4147]},{cards:[4147,94147]},{cards:[94148]},{cards:[888888]},
    {cards:[4146,4128,4075]},{cards:[4060,4025,4147,4017,4019]},{cards:["4146"]},
    {inventory:[{itemId:1101}]},{equipped:{}},{gear:{...build().gear,weapon:1101}},
    {gear:{...build().gear,armor:-1}},{gear:{...build().gear,refine:7}},
    {skills:["bash","bash","bash","bash"]},{skills:["bash","magnum","provoke","endure","hp_recovery"]},
    {skills:["bash","magnum","endure","meteor_storm"]},{skills:["magnum","endure","shield_bash","firebolt"]},
  ])assert.equal(validate(patch),null,JSON.stringify(patch));
  assert.ok(validate({cards:[4147,4025,4146,4003,4006,4100,4004,4015,4010]}));
  assert.equal(validate({gear:{...build().gear,weapon:2}}),null);
  assert.equal(warStats("swordsman",validate({cards:[4146]})).mayaCounter,.1);
});

test("every offered weapon and armor set fits its job and the advertised card slots",()=>{
  for(const [job,def] of Object.entries(WAR_JOBS))for(const gender of ["m","f"]){
    for(const weapon of gearOptions(job,"weapon",gender)){
      const kit=freshBuild(job);
      equipWeapon(kit,weapon);
      kit.skills=def.skills.filter(id=>skillFits(id,weapon)).slice(0,def.limit);
      const slots=warSlots(kit.gear);
      assert.equal("shield" in kit.gear,!WAR_WEAPONS[weapon].twoHanded);
      assert.ok(WAR_WEAPONS[weapon].jobs.includes(job));
      for(const [key,[,count]] of Object.entries(slots)){
        const pool=Object.keys(WAR_CARDS).map(Number).filter(id=>WAR_CARDS[id].slot===cardType(key)&&!warCards(kit).includes(id));
        cardList(kit,key).push(...pool.slice(0,count));
        if(key!=="weapon")for(const index of gearOptions(job,key,gender))
          assert.ok(warBuild(job,{...kit,gear:{...kit.gear,[key]:index}},gender),job+" "+key);
      }
      assert.equal(warCards(kit).length,slots.shield?18:16);
      assert.deepEqual(warBuild(job,kit,gender)?.gear,kit.gear,job);
    }
  }
  const thief=freshBuild("thief");
  thief.cards=[4146,4147];
  equipWeapon(thief,1);
  assert.deepEqual(thief.cards,[4147]);
  equipWeapon(thief,3);
  assert.equal(thief.gear.shield,0);
  const bard={...freshBuild("bard"),skills:WAR_JOBS.bard.skills.slice(0,5)};
  equipWeapon(bard,15);
  assert.equal(warBuild("bard",bard,"f"),null);
  assert.ok(warBuild("bard",bard,"m"));
  const sword=build();
  equipWeapon(sword,10);
  assert.equal(warBuild("swordsman",sword),null,"shield bash needs a shield");
});

test("two accessories have independent socket limits, stats and persisted card ownership",t=>{
  const kit=freshBuild("assassin");
  equipWeapon(kit,3);
  equipOffhand(kit,"offhand",17);
  const slots=warSlots(kit.gear);
  assert.deepEqual(Object.fromEntries(Object.entries(slots).map(([k,v])=>[k,v[1]])),
    {weapon:4,offhand:4,headgear:2,armor:2,garment:2,shoes:2,accessory:2,accessory2:2});
  kit.cards=[4625,4291,4019,4023,4010,4033,4002,4007,4006,4009,4123,4100,4004,4021];
  kit.offhandCards=[4147,4025,4026,4030];
  kit.accessory2Cards=[4077,4093];
  const validate=patch=>warBuild("assassin",{...kit,...patch},"m");
  const checked=validate({});
  assert.equal(warCards(checked).length,20);
  assert.equal(warStats("assassin",kit).mhp-warStats("assassin",{...kit,accessory2Cards:[]}).mhp,WAR_CARDS[4093].stats.maxHp);
  for(const patch of [
    {accessory2Cards:[4004]},{accessory2Cards:[4077,4093,4015]},{accessory2Cards:[4010]},
    {accessory2Cards:null},{accessory2Cards:[],cards:[...kit.cards,4015]},
    {gear:{...kit.gear,accessory2:2}},{accessory2Cards:[],cards:[...kit.cards,4041]},
    {accessory2Cards:[],cards:[...kit.cards,4012]},{accessory2Cards:[],cards:[...kit.cards,4095]},
    {accessory2Cards:[],cards:[...kit.cards,4131]},
  ])assert.equal(validate(patch),null,JSON.stringify(patch));
  const data=new Map(),memory=warLoadout("dual-accessory","assassin",()=>({
    getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),
  }),"m");
  memory.saveRecord(1,"雙飾品",kit);
  assert.deepEqual(memory.readRecord(1).build,kit);
  const dir=mkdtempSync(join(tmpdir(),"ro-war-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const opts={now:()=>1000,file:join(dir,"war.json")};
  let arena=createGuildWar(opts);
  const profile={name:"雙飾品",look:{job:"assassin",gender:"m"}};
  const enter=(build,resume=false)=>arena.join(user("a"),profile,build,0,resume);
  const {id}=enter(kit);
  assert.ok(id);
  arena.save();
  arena=createGuildWar(opts);
  assert.equal(enter({...kit,accessory2Cards:[4021,4093],cards:kit.cards.map(id=>id===4021?4077:id)},true).error,"locked");
  assert.equal(enter(checked,true).id,id);
  arena.leave(id);
  equipOffhand(kit,"shield",1);
  kit.cards.push(4146,4128);
  assert.equal(warCards(kit).length,18);
  assert.equal(enter(kit).id,id);
  arena.leave(id);
  equipWeapon(kit,13);
  assert.equal(warCards(kit).length,16);
  assert.equal(enter(kit).id,id);
});

test("legacy drafts, records and server snapshots retain the first accessory and leave the new sockets empty",t=>{
  const dir=mkdtempSync(join(tmpdir(),"ro-war-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const opts={now:()=>1000,file:join(dir,"war.json")};
  const kit={...build(),cards:[4004,4021]};
  kit.gear.accessory=1;
  kit.gear.accessory2=0;
  const arena=createGuildWar(opts),{id}=arena.join(user("legacy"),hero,kit,0);
  arena.save();
  const journal=JSON.parse(readFileSync(opts.file,"utf8"));
  const old=journal.seats[0][1].build;
  delete old.gear.accessory2;
  delete old.accessory2Cards;
  const memory=warLoadout("legacy","swordsman",()=>({getItem:()=>JSON.stringify({build:old,start:0,name:"舊紀錄",at:1})}),"m");
  assert.deepEqual(memory.read(),{build:kit,start:0});
  assert.deepEqual(memory.readRecord(1).build,kit);
  assert.equal(warBuild("swordsman",old,"m"),null);
  writeFileSync(opts.file,JSON.stringify(journal));
  assert.equal(createGuildWar(opts).join(user("legacy"),hero,kit,0,true).id,id);
});

test("new siege weapons use native attack, defense and job restrictions, with one representative per type",()=>{
  for(const [jobs,expected] of [
    [["swordsman","knight","crusader"],[0,9,10,11,18,19,20]],
    [["merchant","blacksmith","alchemist"],[4,5,12,18,21]],
    [["mage","wizard"],[2,18]],[["sage"],[2,14,18]],
    [["archer","hunter"],[1,18]],[["thief"],[1,3,17]],
    [["assassin"],[3,13,17]],[["gunslinger"],[7,22,23]],
  ])for(const job of jobs)for(const gender of ["m","f"]){
    assert.deepEqual(gearOptions(job,"weapon",gender),expected,job);
  }
  assert.deepEqual(gearOptions("bard","weapon","m"),[1,15,18]);
  assert.deepEqual(gearOptions("bard","weapon","f"),[1,16,18]);
  for(const [index,atk,matk=0] of [[0,32],[10,43],[9,33],[11,44],[5,34],[12,45],[7,36],[22,39],[23,42],[2,12,31],[14,12,30],[13,40]]){
    const w=WAR_WEAPONS[index],job=w.jobs[0],kit=freshBuild(job);
    equipWeapon(kit,index);
    const stats=warStats(job,kit);
    assert.equal(stats.attack,100+atk,w.name);
    assert.equal(stats.matk??0,matk,w.name);
    assert.equal(stats.def,w.twoHanded?10:13,w.name);
    assert.ok(STANDARD.weapon[index][1].includes("攻擊 +"+atk));
    if(matk)assert.ok(STANDARD.weapon[index][1].includes("魔法攻擊 +"+matk));
  }
  for(const [slot,variants] of Object.entries(STANDARD)){
    if(slot!=="weapon")assert.equal(new Set(variants.map(row=>JSON.stringify(row[2]))).size,variants.length,slot);
  }
});

test("each added weapon gets its native attack and legal shield pairing on the battle server",()=>{
  for(const [job,index,attack] of [["hunter",18,"atk_dagger"],["wizard",18,"atk_dagger"],["swordsman",19,"atk_axe"],
    ["knight",20,"atk_blunt"],["merchant",21,"atk_sword"],["thief",17,"atk_sword"],["gunslinger",22,"atk_gun"],["gunslinger",23,"atk_gun"]]){
    const arena=createGuildWar({now:()=>1000});
    const profile={name:"測試",look:{job,gender:"f",equip:{shield:2103,offhand:1110}}};
    const kit=freshBuild(job);
    equipWeapon(kit,index);
    const {id,profile:admitted}=arena.join(user(job),profile,kit,0);
    const weapon=WAR_WEAPONS[index];
    assert.deepEqual(admitted.look.equip,{weapon:weapon.id,...weapon.twoHanded?{}:{shield:2103}});
    arena.control(id,{t:"native",life:1,seq:1,casts:[[attack,1,null],["atk_katar",1,null]]});
    assert.deepEqual(arena.tick().events.filter(e=>e.kind==="cast").map(e=>e.cast[0]),[attack]);
  }
});

test("assassins may mix daggers and one-handed swords, preserving both hands' cards and using the main attack",()=>{
  const kit=freshBuild("assassin"),profile={name:"雙刃",look:{job:"assassin",gender:"f"}};
  equipWeapon(kit,3);
  equipOffhand(kit,"offhand",3);
  kit.cards=[4291,4625];
  kit.offhandCards=[4025,4147];
  const arena=createGuildWar({now:()=>1500});
  for(const [main,side,attack] of [[3,3,150],[17,3,157],[17,17,164],[3,17,157]]){
    equipWeapon(kit,main);
    equipOffhand(kit,"offhand",side);
    const checked=warBuild("assassin",kit,"f");
    assert.deepEqual(checked.cards,[4291,4625]);
    assert.deepEqual(checked.offhandCards,[4025,4147]);
    assert.equal(warStats("assassin",checked).attack,attack);
    assert.equal(warStats("assassin",checked).def,10);
    const {id,profile:admitted}=arena.join(user("assassin"),profile,kit,0);
    assert.deepEqual(admitted.look.equip,{weapon:WAR_WEAPONS[main].id,offhand:WAR_WEAPONS[side].id});
    const basic=WAR_WEAPONS[main].attack;
    arena.control(id,{t:"native",life:1,seq:1,casts:[["atk_sword",1,null],["atk_dagger",1,null]]});
    assert.deepEqual(arena.tick().events.filter(e=>e.kind==="cast").map(e=>e.cast[0]),[basic]);
    arena.leave(id);
  }
  for(const offhand of [0,18,21,22])assert.equal(warBuild("assassin",{...kit,gear:{...kit.gear,offhand}},"f"),null);
});

test("assassins can equip a second dagger, keep four sockets per hand and trade only the offhand for a shield",()=>{
  const kit=freshBuild("assassin"), dagger=3;
  assert.equal(cardCapacity(warSlots(kit.gear)),16);
  equipWeapon(kit,dagger);
  kit.cards=[4146,4625,4291,4004,4021,4123,4006,4002,4010];
  assert.equal(cardCapacity(warSlots(kit.gear)),18);
  assert.equal(warStats("assassin",kit).mayaCounter,.1);
  equipOffhand(kit,"offhand",dagger);
  assert.equal(kit.gear.shield,undefined);
  assert.ok(!kit.cards.includes(4146));
  kit.offhandCards.push(4147,4025);
  assert.equal(cardCapacity(warSlots(kit.gear)),20);
  assert.equal(warCards(kit).length,10);
  const stats=warStats("assassin",kit);
  assert.equal(stats.attack,150);
  assert.equal(stats.mayaCounter,undefined);
  assert.equal(stats.areaMult,.32);
  assert.equal(stats.stunChance,.02);
  const map=new Map(),memory=warLoadout("two","assassin",()=>({
    getItem:key=>map.get(key),setItem:(key,value)=>map.set(key,value),
  }),"f");
  memory.save(kit,0);
  memory.saveRecord(1,"雙持",kit);
  assert.deepEqual(memory.readRecord(1).build,kit);
  assert.deepEqual(memory.read().build,kit);
  const stable=warBuild("assassin",kit,"f");
  assert.deepEqual(stable.offhandCards,[4025,4147]);
  assert.deepEqual(stable.cards.filter(id=>WAR_CARDS[id].slot==="weapon"),[4291,4625]);
  equipWeapon(kit,dagger);
  assert.deepEqual(kit.offhandCards,[4147,4025]);
  equipOffhand(kit,"shield",1);
  assert.equal(kit.gear.offhand,undefined);
  assert.equal(kit.offhandCards,undefined);
  assert.equal(warCards(kit).length,8);
  assert.equal(warStats("assassin",kit).attack,125);
  assert.ok(warBuild("assassin",kit,"f"));
  const restored=memory.read().build;
  equipWeapon(restored,13);
  assert.deepEqual(restored.gear,freshBuild("assassin").gear);
  assert.equal(restored.offhandCards,undefined);
  assert.deepEqual(restored.cards,kit.cards);
  assert.ok(warBuild("assassin",restored,"f"));
});

test("the battle service validates the offhand, both card pools and re-entry independently of the submitted look",()=>{
  const arena=createGuildWar({now:()=>1500});
  const profile={name:"雙短劍",look:{job:"thief",promotion:"assassin",gender:"m",equip:{offhand:1110,shield:2103}}};
  const kit={...freshBuild("assassin"),advancedJob:"assassin_cross"};
  equipWeapon(kit,3);
  const shield=structuredClone(kit);
  equipOffhand(kit,"offhand",3);
  kit.cards=[4625,4291];
  kit.offhandCards=[4147,4025];
  const enter=(patch={},reconnect=false)=>arena.join(user("dual"),profile,{...kit,...patch},0,reconnect);
  for(const patch of [
    {gear:{...kit.gear,shield:0}},{gear:{...kit.gear,weapon:13}},{gear:{...kit.gear,offhand:13}},
    {cards:[4625,4291,4147,4017,4019],offhandCards:[]},{cards:[4146]},{offhandCards:[4146]},
    {offhandCards:[4291]},{offhandCards:[4147,4147]},{offhandCards:[4147,4025,4625,4017,4019],cards:[]},
    {offhandCards:[-1]},{offhandCards:null},{offhandCards:"4147"},{...shield,offhandCards:[4147]},
  ])assert.equal(enter(patch).error,"build",JSON.stringify(patch));
  for(const job of Object.keys(WAR_JOBS)){
    const draft=freshBuild(job);
    for(const w of gearOptions(job,"weapon","m")){
      const expected=job==="assassin"&&[3,17].includes(w);
      assert.deepEqual(gearOptions(job,"offhand","m",w),expected?[3,17]:[]);
      equipWeapon(draft,w);
      equipOffhand(draft,"offhand",3);
      assert.equal(!!warBuild(job,draft,"m"),expected,job+" "+w);
    }
  }
  const first=enter();
  assert.deepEqual(first.profile.look.equip,{weapon:1201,offhand:1201});
  assert.deepEqual(arena.roster()[0].look.equip,first.profile.look.equip);
  arena.leave(first.id);
  assert.equal(enter({cards:[4625,4025],offhandCards:[4291,4147]},true).error,"locked");
  assert.equal(enter({offhandCards:[4025,4147]},true).id,first.id);
  arena.leave(first.id);
  const again=arena.join(user("dual"),profile,shield,0);
  assert.equal(again.id,first.id);
  assert.deepEqual(again.profile.look.equip,{weapon:1201,shield:2103});
});

test("a promoted hunter using a bow has no shield slot and cannot send cross-job attacks or gear",()=>{
  const profile={name:"獵人",look:{job:"archer",promotion:"hunter",gender:"m"}};
  const kit={...freshBuild("hunter"),skills:WAR_JOBS.hunter.skills.slice(0,5)};
  const arena=createGuildWar({now:()=>1234});
  const join=patch=>arena.join(user("archer"),profile,{...kit,...patch},0);
  assert.equal(kit.gear.weapon,1);
  for(const change of [{weapon:0,shield:0},{weapon:2,shield:1},{shield:0},{armor:0},{headgear:0},{shoes:0}])
    assert.equal(join({gear:{...kit.gear,...change}}).error,"build");
  assert.equal(join({cards:[4146]}).error,"build");
  const {id}=join({});
  assert.deepEqual(arena.roster()[0].look.equip,{weapon:1701});
  arena.control(id,{t:"native",life:1,seq:1,casts:[["atk_bow",1,null],["atk_sword",1,null]]});
  assert.deepEqual(arena.tick().events.filter(e=>e.kind==="cast").map(e=>e.cast[0]),["atk_bow"]);
});

test("advanced jobs share 100 points between two branches, independent of first job and the five skill slots",()=>{
  const kit={...freshBuild("hunter"),...sniperTree,
    skills:["advanced_falcon_assault","advanced_ankle_snare","blitz_beat","claymore_trap","double_strafe"]};
  const check=patch=>warBuild("hunter",{...kit,...patch},"m");
  assert.ok(check({}));
  assert.equal(Object.values(kit.talents).reduce((n,v)=>n+v,0),150);
  assert.deepEqual(warSkillSelection("hunter",check({}),"m").chosen,kit.skills);
  for(const patch of [
    {advancedJob:"creator"},{advancedJob:undefined},{spec:null},{secondarySpec:1},{secondarySpec:2},
    {secondarySpec:3},{secondarySpec:"0"},{secondarySpec:null},{skills:[...kit.skills,"arrow_shower"]},
    {talents:{...kit.talents,"hunter.0.blitz_count":2}},
    {talents:{...kit.talents,"archer.2.repel_dmg":2}},
    {talents:{"advanced_sharpshot.mastery":1},skills:[]},
    {talents:{"hunter.0.blitz_cd":1},skills:[]},
  ])assert.equal(check(patch),null,JSON.stringify(patch));
  assert.equal(warBuild("hunter",{...freshBuild("hunter"),spec:0,secondarySpec:1},"m"),null);
  const single=Object.fromEntries(Object.entries(kit.talents).filter(([id])=>WAR_TALENTS[id].branch===0));
  const over50={...freshBuild("hunter"),spec:0,talents:{...single,"hunter.0.blitz_count":2}};
  assert.equal(warBuild("hunter",over50,"m"),null);
  assert.ok(warBuild("hunter",{...over50,advancedJob:"sniper"},"m"));
  assert.equal(warBuild("archer",{...freshBuild("archer"),advancedJob:"sniper"},"m"),null);
  const bard={...freshBuild("bard"),advancedJob:"clown",spec:2,secondarySpec:1};
  assert.ok(warBuild("bard",bard,"m"));
  assert.equal(warBuild("bard",bard,"f"),null);
  assert.ok(warBuild("bard",{...bard,advancedJob:"gypsy"},"f"));
  const data=new Map(),memory=warLoadout("sniper","hunter",()=>({
    getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value),
  }),"m");
  memory.save(kit,0);
  memory.saveRecord(1,"雙專精",kit);
  assert.deepEqual(memory.read(),{build:kit,start:0});
  assert.deepEqual(memory.readRecord(1).build,kit);
});

test("native tree constraints, locked talents and HP survive a rejoin",()=>{
  const profile={name:"獵人",look:{job:"hunter",gender:"m"}};
  const talents={"archer.0.owls_eye":5,"hunter.0.hawk_eye":4,"hunter.0.blitz":1,"hunter.0.blitz_cd":1};
  const kit={...freshBuild("hunter"),skills:WAR_JOBS.hunter.skills.slice(0,5),talents,spec:0};
  const check=patch=>warBuild("hunter",{...kit,...patch});
  assert.ok(check({}));
  for(const spec of [1,null,-1,3,"0"])assert.equal(check({spec}),null);
  for(const patch of [{"hunter.0.blitz":0},{"hunter.0.blitz":2},{"hunter.0.blitz_dmg":1},
    {"hunter.0.hawk_eye":3},{"hunter.0.hawk_eye":1.1},{"hunter.0.detecting":1},
    {"mage.0.inner_heat":1},{"archer.0.ds_cd":1},{"archer.0.kiting":-1},{constructor:1}])
    assert.equal(check({talents:{...talents,...patch}}),null,JSON.stringify(patch));
  const excess={"archer.0.owls_eye":5,"archer.0.ds_dmg":5,"archer.0.bow_mastery":3,"archer.0.kiting":5,
    "archer.0.ds_cd":3,"archer.1.haste":5,"archer.1.arcane_dmg":5,"archer.1.pulse_area":3,
    "archer.1.live_flame":5,"archer.2.shower_dmg":5,"archer.2.rain_dmg":5,"archer.2.repel_dmg":1};
  assert.ok(validWarTalents("hunter",{...talents,...excess},0));
  assert.equal(validWarTalents("hunter",{...excess,"archer.2.repel_dmg":2},0),false);
  const arena=createGuildWar({now:()=>1234});
  const join=loadout=>arena.join(user("a"),profile,loadout,0);
  const {id}=join(kit);
  assert.ok(id);
  assert.equal(join({...kit,talents:Object.fromEntries(Object.entries(talents).reverse())}).id,id);
  assert.equal(join({...kit,talents:{}}).error,"locked");
  assert.equal(join({...kit,talents:{"hunter.0.blitz_cd":1}}).error,"build");
  const tank={...build(),talents:{"swordsman.2.hard_skin":5}};
  assert.equal(warStats("swordsman",tank).mhp,Math.round(warStats("swordsman",build()).mhp*1.15));
});

test("a journal from the previous protocol replaces incompatible gear without unlocking skills",t=>{
  const dir=mkdtempSync(join(tmpdir(),"ro-war-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const opts={now:()=>1000,file:join(dir,"war.json")};
  let arena=createGuildWar(opts);
  const {id}=arena.join(user("a"),hero,build(),0);
  arena.save();
  const journal=JSON.parse(readFileSync(opts.file,"utf8"));
  const saved=journal.seats[0][1];
  delete saved.build.talents;
  delete saved.build.spec;
  saved.build.gear.weapon=1;
  writeFileSync(opts.file,JSON.stringify(journal));
  arena=createGuildWar(opts);
  assert.equal(arena.join(user("a"),hero,build(),0).id,id);
  assert.equal(arena.join(user("a"),hero,{...build(),skills:[...build().skills].reverse()},0).error,"locked");
});

test("the castle ships the RO Emperium mesh and its matching texture",()=>{
  const base=new URL("../ro-survivors-frontend-2026-12-02/assets/props/emperium/",import.meta.url);
  const read=name=>readFileSync(new URL(name,base));
  const {sources,outputs}=JSON.parse(read("import-provenance.json"));
  const {models,textures}=JSON.parse(read("models.json"));
  assert.equal(models[0].file,"data/model/길드전/엠펠리움.rsm");
  assert.ok(sources.some(s=>s.file.endsWith("/"+models[0].file)));
  assert.ok(sources.some(s=>s.file.endsWith("/empelium_01.bmp")));
  const [mesh]=models[0].meshes;
  assert.equal(read("models.bin").length,mesh.count*5*Float32Array.BYTES_PER_ELEMENT);
  assert.equal(textures[mesh.tex],"empelium_01.png");
  assert.deepEqual(outputs.map(o=>o.file).sort(),["empelium_01.png","models.bin","models.json"]);
  for(const {file,sha256} of outputs)assert.equal(createHash("sha256").update(read(file)).digest("hex"),sha256,file);
});

test("the hour settles a last-second capture once and supersedes its countdown",()=>{
  let at=HOUR-hitsToBreak*2000-500;
  const arena=createGuildWar({now:()=>at,owner:team("城主",0)});
  const posted=[];
  const stop=arena.subscribe(value=>posted.push(value));
  const {id}=arena.join(user("private-seat","挑戰者"),hero,build(),0);
  for(let seq=1;seq<=hitsToBreak;seq++){
    at+=2000;
    arena.control(id,{t:"native",seq,life:1,hits:[[0,3000,0]]});
  }
  // A status read can cross the hour before the next frame or SSE heartbeat.
  assert.equal(arena.status().restartAt,HOUR+4500);
  at=HOUR;
  const next=arena.status();
  assert.equal(next.restartAt,0);
  assert.equal(next.metalProtectedUntil,0);
  assert.equal(next.metal,METAL_HP);
  assert.equal(next.previous.winner.id,"挑戰者");
  arena.tick();arena.status();
  assert.deepEqual(posted,[
    {kind:"capture",start:0,sequence:1,guild:"挑戰者",emblem:1,openingOwner:false,score:1,captures:1,kills:0},
    {kind:"result",start:0,sequence:1,guild:"挑戰者",emblem:1,openingOwner:false,score:6,holdBonus:5,captures:1,kills:0},
  ]);
  assert.match(warNoticeText(posted[0]).title,/挑戰者 攻佔/);
  assert.deepEqual(warNoticeText(posted[1]),{title:"挑戰者 佔領普隆德拉",detail:"攻佔 1 次 · 擊殺 0 人 · 守城 +5 · 結算 6 分"});
  assert.equal(warNoticeText(posted[0]).detail,"攻佔 1 次 · 擊殺 0 人");
  assert.equal(warNoticeText({...posted[0],emblem:-1}),null);
  stop();
  at+=HOUR;
  arena.tick();
  assert.equal(posted.length,2);
  const vacant=createGuildWar({now:()=>at});
  vacant.subscribe(value=>posted.push(value));
  at+=HOUR;
  vacant.tick();
  assert.match(warNoticeText(posted[2]).detail,/無城主/);
});

test("ranking never adds another capture and uses owner, kills, then earliest capture for ties",()=>{
  const a=team("a",3,0,7),b=team("b",3,10,5),c=team("c",3,9,4);
  assert.deepEqual(standings([b,c,a],"a").map(x=>x.id),["a","b","c"]);
  assert.equal(standings([b,c,a],"a")[0].captures,3);
  assert.equal(a.captures,3);
  assert.equal(standings([b,c,a],"other")[0].id,"b");
  c.kills=10;
  assert.equal(standings([b,c,a],"other")[0].id,"c");
  assert.equal(standings([b,c,team("d",4,0,8)],"a")[0].id,"d");
  const r=newRound(HOUR+500,a);
  assert.equal(r.holder,"a");
  assert.equal(r.rows[0].captures,1);
  assert.equal(r.sequence,0);
  assert.equal(creditCapture(r,r.rows[0],HOUR+500),false);
  r.rows.push(team("b",0));
  assert.equal(creditCapture(r,r.rows[1],HOUR+500),true);
  assert.equal(creditCapture(r,r.rows[0],HOUR+35499),false);
  assert.equal(creditCapture(r,r.rows[1],HOUR+35500),false);
  assert.equal(creditCapture(r,r.rows[0],HOUR+35500),true);
  assert.equal(creditCapture(r,r.rows[1],HOUR+70500),true);
  assert.deepEqual(r.rows.map(x=>[x.captures,x.reached]),[[2,2],[2,3]]);
  assert.equal(standings(r.rows,"a")[0].id,"a");
});

test("only the holder can enter in the first five seconds, including parties and reconnects",()=>{
  let at=HOUR;
  const arena=createGuildWar({now:()=>at,owner:team("home",0)});
  const party=guild=>arena.joinParty(["one","two"].map(id=>({
    user:user(guild+id,guild),profile:hero,build:build(),
  })),HOUR);
  assert.equal(arena.status().attackersEnterAt,HOUR+5000);
  const home=party("home");
  assert.equal(home.joined.length,2);
  assert.deepEqual(party("away"),{error:"defender_priority",retryAfterMs:5000});
  at+=4999;
  assert.deepEqual(arena.join(user("intruder","away"),hero,build(),HOUR,true),
    {error:"defender_priority",retryAfterMs:1});
  assert.equal(arena.join(user("homeone","home"),hero,build(),HOUR,true).id,home.joined[0].id);
  assert.equal(arena.roster().length,2);
  assert.deepEqual(arena.rank().map(row=>row.id),["home"]);
  at++;
  assert.equal(party("away").joined.length,2);
  const unowned=createGuildWar({now:()=>HOUR});
  assert.equal(unowned.status().attackersEnterAt,0);
  assert.ok(unowned.join(user("away"),hero,build(),HOUR).id);
});

test("opening credit, eleven alternating breaks and the hourly result all use one count",async()=>{
  let at=5000;
  const reports=[];
  const arena=createGuildWar({now:()=>at,owner:team("home",0),reportProgress:report=>reports.push(report)});
  const notices=[];
  arena.subscribe(notice=>notices.push(notice));
  arena.join(user("home"),hero,build(),0);
  arena.join(user("away"),hero,build(),0);
  const counts=rows=>Object.fromEntries(rows.map(row=>[row.id,row.captures]));
  assert.deepEqual(counts(arena.status().rows),{home:1,away:0});
  assert.equal(arena.status().epoch,0);
  assert.equal(arena.status().metal,METAL_HP);
  assert.deepEqual(notices,[]);
  await arena.flushProgress();
  assert.deepEqual(reports,[],"opening ownership does not award XP");
  let seq=0;
  for(let epoch=0;epoch<11;epoch++){
    if(epoch)at+=WAR_RESTART_MS+METAL_PROTECTION_MS;
    const {id,spawn}=arena.join(user(epoch%2===0?"away":"home"),hero,build(),0);
    for(let hit=0;hit<hitsToBreak;hit++){
      at+=2000;
      arena.control(id,{t:"native",seq:++seq,life:spawn[6],hits:[[0,3000,epoch]]});
    }
    const captures=1+Math.ceil(epoch/2);
    const event=arena.tick().events.find(e=>e.kind==="capture");
    assert.equal(event.captures,captures);
    assert.equal(notices[epoch].captures,captures);
    assert.equal(notices[epoch].openingOwner,epoch%2===1);
    assert.equal(warNoticeText(notices[epoch]).detail,"攻佔 "+captures+" 次 · 擊殺 0 人");
    await arena.flushProgress();
    assert.equal(reports.length,epoch+1);
    assert.deepEqual(reports[epoch],{start:0,guild:epoch%2?"home":"away",captures:1+Math.floor(epoch/2),kills:0});
  }
  assert.equal(arena.status().holder,"away");
  assert.deepEqual(counts(arena.rank()),{home:6,away:6});
  at=HOUR;
  const next=arena.status();
  assert.equal(next.previous.winner.id,"away");
  await arena.flushProgress();
  assert.equal(reports.filter(r=>!r.settled).length,11,"no extra live XP at settlement");
  assert.deepEqual(reports.slice(11),[
    {guild:"away",start:0,captures:6,kills:0,settled:true,winner:true},
    {guild:"home",start:0,captures:5,kills:0,settled:true,winner:false},
  ]);
  assert.deepEqual(next.previous.rows.map(r=>r.merit),[130,25],"only the winner gets the extra 100 merit");
  assert.equal(next.rows[0].merit,0);
  assert.deepEqual(counts(next.previous.rows),{home:6,away:6});
  assert.deepEqual(next.previous.rows.map(r=>[r.score,r.holdBonus]),[[11,5],[6,0]]);
  assert.deepEqual(counts(next.rows),{away:1});
  assert.equal(next.epoch,0);
  assert.equal(notices.length,12);
  assert.equal(notices.at(-1).kind,"result");
  assert.equal(notices.at(-1).captures,6);
  assert.equal(warNoticeText(notices.at(-1)).detail,"攻佔 6 次 · 擊殺 0 人 · 守城 +5 · 結算 11 分 · 城主戰功 +100");
});

test("a legacy journal credits the original guild once, including when the prior winner changed",t=>{
  const dir=mkdtempSync(join(tmpdir(),"war-counts-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,"war.json");
  let at=HOUR+1;
  const owner={id:"home",name:"home",emblem:1};
  const previous={start:0,end:HOUR,winner:owner,rows:[
    {...team("home",3,1,5),score:3,bonus:0},
    {...team("prior",1,4,2),score:2,bonus:1},
  ]};
  const round={start:HOUR,end:2*HOUR,owner,holder:"away",hp:12345,sequence:11,
    rows:[team("home",5,7,10),team("away",6,2,11)],previous};
  writeFileSync(file,JSON.stringify({v:1,round,seats:[],serial:0}));
  const opts={file,now:()=>at};
  for(let i=0;i<3;i++){
    const arena=createGuildWar(opts);
    const status=arena.status();
    assert.deepEqual(status.rows.map(r=>[r.id,r.captures,r.openingOwner]),[["home",6,true],["away",6,false]]);
    assert.deepEqual(status.previous.rows.map(r=>[r.id,r.captures,r.openingOwner]),[["home",3,false],["prior",2,true]]);
    assert.equal(status.holder,"away");
    assert.equal(status.metal,12345/18000*METAL_HP);
    assert.equal(status.epoch,11);
    assert.deepEqual(arena.tick().events,[]);
    arena.save();
    assert.equal(JSON.parse(readFileSync(file,"utf8")).v,3);
  }
  at=2*HOUR;
  const next=createGuildWar(opts).status();
  assert.equal(next.owner.id,"away");
  assert.deepEqual(next.previous.rows.map(r=>[r.captures,r.kills,r.score]),[[6,2,11],[6,7,6]]);
  assert.equal(next.rows[0].captures,1);
});

for(const v of [2,3])test("v"+v+" siege health converts once and the next capture restores the new maximum",t=>{
  const dir=mkdtempSync(join(tmpdir(),"war-metal-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,"war.json");
  let at=1;
  const opts={file,now:()=>at};
  const round={...newRound(at),hp:v===2?9000:18000};
  delete round.metalProtectedUntil;
  writeFileSync(file,JSON.stringify({v,...v===3?{maxMetal:36000}:{},round,seats:[],serial:0}));
  const migrated=createGuildWar(opts);
  assert.equal(migrated.status().metal,METAL_HP/2);
  assert.equal(migrated.status().maxMetal,182000);
  assert.equal(migrated.status().metalProtectedUntil,0);
  migrated.save();
  const arena=createGuildWar(opts);
  assert.equal(arena.status().metal,METAL_HP/2);
  const {id}=arena.join(user("away"),hero,build(),0);
  for(let seq=1;seq<=Math.ceil(METAL_HP/2/3000);seq++){
    at+=2000;
    arena.control(id,{t:"native",seq,life:1,hits:[[0,3000,0]]});
  }
  assert.equal(arena.status().holder,"away");
  assert.equal(arena.status().metal,0);
  at+=WAR_RESTART_MS;
  assert.equal(arena.status().metal,METAL_HP);
  assert.equal(createGuildWar(opts).status().metal,METAL_HP);
});

test("the Emperium waits 10s, heals 1% every 3s and caps at full even in an empty castle",()=>{
  let at=0;
  const arena=createGuildWar({now:()=>at,random:()=>0});
  const {id}=arena.join(user("a"),hero,build(),0);
  arena.control(id,{t:"native",life:1,seq:1,hits:[[0,3000,0]]});
  at=2000;
  arena.control(id,{t:"native",life:1,seq:2,hits:[[0,3000,0]]});
  arena.leave(id);
  for(const [elapsed,missing] of [[10000,6000],[12999,6000],[13000,6000-baseHeal],[15999,6000-baseHeal],
    [16000,6000-2*baseHeal],[21999,6000-3*baseHeal],[22000,0],[90000,0]]){
    at=2000+elapsed;
    assert.equal(arena.tick().hp,METAL_HP-missing,"elapsed "+elapsed);
    assert.equal(arena.status().metal,METAL_HP-missing,"reading status cannot duplicate a heal");
  }
  assert.equal(arena.roster().length,0);
});

test("only accepted damage restarts the shared timer, including hits between frames",()=>{
  let at=5000;
  const arena=createGuildWar({now:()=>at,random:()=>0,owner:team("home",0)});
  const hitBy=name=>{
    const {id}=arena.join(user(name),hero,build(),0);
    let seq=0;
    return (amount,epoch=0)=>arena.control(id,{t:"native",life:1,seq:++seq,hits:[[0,amount,epoch]]});
  };
  const a=hitBy("a"),b=hitBy("b"),defend=hitBy("home");
  a(3000);
  at=12999;
  b(2000);
  at=13000;
  assert.equal(arena.status().metal,METAL_HP-5000);
  at=25999;
  assert.equal(arena.status().metal,METAL_HP-5000+baseHeal);
  at=26000;
  a(2000);
  at=38000;
  defend(1000);b(1000,1);b(0);
  assert.equal(arena.tick().hp,METAL_HP-7000+baseHeal);
  at=39000;
  assert.equal(arena.status().metal,METAL_HP-7000+2*baseHeal);
  // No frame at the next deadline. Settle that pulse before the new hit.
  at=42001;
  b(2000);
  assert.equal(arena.tick().hp,METAL_HP-9000+3*baseHeal);
  at+=12999;
  assert.equal(arena.tick().hp,METAL_HP-9000+3*baseHeal);
  at++;
  assert.equal(arena.tick().hp,METAL_HP-9000+4*baseHeal);
});

test("metal recovery survives service restarts, then resets with the hour",t=>{
  const dir=mkdtempSync(join(tmpdir(),"war-regen-"));
  let at=0;
  const opts={now:()=>at,random:()=>0,file:join(dir,"war.json")};
  let arena=createGuildWar(opts);
  t.after(()=>{arena.close();rmSync(dir,{recursive:true,force:true});});
  const hit=()=>{
    const {id,spawn}=arena.join(user("a"),hero,build(),arena.start);
    arena.control(id,{t:"native",seq:1,life:spawn[6],hits:[[0,3000,0]]});
  };
  hit();
  at=2000;hit();
  at=14000;arena.close();
  arena=createGuildWar(opts);
  assert.equal(arena.status().metal,METAL_HP-6000);
  at=15000;
  assert.equal(arena.tick().hp,METAL_HP-6000+baseHeal);
  arena.close();
  at=21999;
  arena=createGuildWar(opts);
  assert.equal(arena.status().metal,METAL_HP-6000+3*baseHeal);
  at=24000;
  assert.equal(arena.tick().hp,METAL_HP);
  at=HOUR-1000;hit();
  at=HOUR;
  assert.equal(arena.tick().hp,METAL_HP);
  hit();
  at=HOUR+12000;
  assert.equal(arena.tick().hp,METAL_HP-3000);
});

test("a break closes admission for 5s, then defender priority overlaps metal protection across recovery",t=>{
  const dir=mkdtempSync(join(tmpdir(),"war-protection-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  let at=100;
  const options={file:join(dir,"war.json"),now:()=>at,random:()=>.2};
  let arena=createGuildWar(options);
  const enter=(id,reconnect=false)=>arena.join(user(id),hero,build(),0,reconnect);
  const hit=(seat,seq,epoch,damage=3000)=>arena.control(seat.id,{
    t:"native",seq,life:seat.spawn[6],hits:[[0,damage,epoch]],
  });
  const a=enter("a");
  assert.equal(arena.status().metalProtectedUntil,0);
  hit(a,1,0);
  assert.equal(arena.status().metal,METAL_HP-3000,"no delay on first entry");
  for(let i=2;i<=hitsToBreak;i++){
    at+=2000;hit(a,i,0);
  }
  const brokenAt=at;
  const deadline=brokenAt+35000;
  assert.equal(arena.status().restartAt,brokenAt+5000);
  assert.equal(arena.status().metalProtectedUntil,deadline);
  assert.equal(arena.tick().metalProtectedUntil,deadline);
  assert.equal(arena.status().holder,"a");
  assert.equal(arena.status().metal,0);
  assert.equal(enter("a",true).error,"restarting");
  assert.equal(enter("early").error,"restarting");
  assert.ok(arena.roster().length);
  arena.close();
  at=brokenAt+4999;
  arena=createGuildWar(options);
  assert.equal(arena.tick().hp,0);
  assert.equal(enter("early").error,"restarting");
  at++;
  assert.equal(arena.status().restartAt,0);
  assert.equal(arena.status().metalProtectedUntil-at,30000);
  assert.equal(arena.status().metal,METAL_HP);
  assert.equal(enter("a",true).error,"restarted");
  assert.equal(enter("a").id,a.id);
  assert.equal(arena.status().attackersEnterAt,brokenAt+10000);
  assert.deepEqual(enter("b"),{error:"defender_priority",retryAfterMs:5000});
  arena.close();
  at+=4999;
  arena=createGuildWar(options);
  assert.deepEqual(enter("b"),{error:"defender_priority",retryAfterMs:1});
  at++;
  const early=enter("b");
  assert.ok(early.id);
  hit(early,1,1);
  assert.equal(arena.status().metal,METAL_HP);
  arena.close();
  at=brokenAt+25000;
  arena=createGuildWar(options);
  const b=enter("b",true),late=enter("late"),defender=enter("a");
  assert.equal(arena.status().metalProtectedUntil-at,10000);
  hit(b,1,1);hit(late,1,1);
  at=deadline-1;
  hit(late,2,1);
  assert.equal(arena.status().metal,METAL_HP);
  at=deadline;
  hit(defender,1,1);hit(b,2,0);
  assert.equal(arena.status().metal,METAL_HP,"holder and old hits still rejected");
  hit(late,3,1);hit(b,3,1);
  assert.equal(arena.status().metal,METAL_HP-6000,"both attackers unlock on the same millisecond");
  hit(enter("new"),1,1);
  assert.equal(arena.status().metal,METAL_HP-9000,"a later join has no private wait");
  at=HOUR;
  assert.equal(arena.status().metalProtectedUntil,0);
  arena.close();
});

test("old and updated services give identical rankings and notices during rollout",()=>{
  const raw={kind:"result",guild:"守城旅團",emblem:5,start:0,sequence:11,captures:5,score:6,kills:7};
  const current={...raw,captures:6,openingOwner:true};
  assert.deepEqual(warStanding({...raw,bonus:1}),warStanding(current));
  assert.deepEqual(warNoticeText(raw),warNoticeText(current));
  assert.equal(warNoticeText(raw).detail,"攻佔 6 次 · 擊殺 7 人");
  assert.equal(warStanding({captures:2,openingOwner:true}).captures,2);
});

test("one shared metal, respawning monsters, rejoin, disk recovery and exact hourly rollover",t=>{
  const dir=mkdtempSync(join(tmpdir(),"ro-war-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  let at=HOUR+1000;
  const options={now:()=>at,random:()=>0,file:join(dir,"castle.json")};
  let arena=createGuildWar(options);
  const b=build();
  assert.equal(arena.status().end,2*HOUR);
  assert.equal(arena.join(user("a"),hero,b,0).error,"ended");
  const {id}=arena.join(user("a"),hero,b,HOUR);
  assert.ok(id);
  assert.deepEqual(arena.roster()[0].look.equip,{weapon:1101,shield:2101});
  assert.equal(arena.join(user("a","b"),hero,b,HOUR).error,"switched");
  assert.equal(arena.join(user("a"),hero,{...b,cards:[4147]},HOUR).error,"locked");
  let seq=0;
  const send=hits=>arena.control(id,{t:"native",seq:++seq,life:1,hits});
  send([]);
  at+=1000;
  let frame=arena.tick();
  assert.equal(frame.host,id);
  assert.ok(frame.entities.some(e=>e[0]<0));
  assert.equal(frame.hp,METAL_HP,"no simulated skills while native client is idle");
  send([[0,1000,0]]);
  assert.equal(arena.tick().hp,METAL_HP-1000);
  let captures=0;
  for(let i=0;i<Math.ceil(METAL_HP/1500);i++){
    at+=1000;
    send([[0,1500,0]]);
    frame=arena.tick();
    captures+=frame.events.filter(e=>e.kind==="capture").length;
    if(captures)assert.equal(frame.hp,0);
  }
  send([[0,1000,1]]);
  assert.equal(arena.tick().hp,0);
  at+=WAR_RESTART_MS;
  assert.equal(arena.tick().hp,METAL_HP);
  assert.equal(captures,1);
  assert.equal(arena.rank()[0].kills,0);
  assert.equal(arena.rank()[0].openingOwner,false);
  assert.equal(arena.status().holder,"a");
  arena.leave(id);arena.save();arena=createGuildWar(options);
  assert.equal(arena.status().holder,"a");
  assert.equal(arena.join(user("a"),hero,b,HOUR).id,id);
  at=2*HOUR-1;
  assert.equal(arena.status().start,HOUR);
  at++;
  const next=arena.status();
  assert.equal(next.previous.winner.id,"a");
  assert.equal(next.owner.id,"a");
  assert.equal(next.holder,"a");
  assert.deepEqual(next.rows.map(r=>[r.openingOwner,r.captures,r.kills]),[[true,1,0]]);
  assert.equal(arena.roster().length,0);
  at+=HOUR;
  assert.equal(createGuildWar(options).status().previous.winner.id,"a");
});

test("enemy players take 10% before defenses, allies are immune and only one kill is credited",()=>{
  let at=0;
  const arena=createGuildWar({now:()=>at,random:()=>.25});
  const b=build(); b.gear.shield=1;b.gear.armor=0;b.gear.shoes=1;
  const a=arena.join(user("a"),hero,b,0).id;
  const ally=arena.join(user("ally","a"),hero,b,0).id;
  const enemy=arena.join(user("b"),hero,b,0).id;
  const send=(id,seq,data={})=>arena.control(id,{t:"native",seq,life:1,...data});
  for(const id of [a,ally,enemy])send(id,1);
  at=2300;
  const attack={hits:[[ally,100,1],[enemy,100,1]]};
  send(a,2,attack);send(a,2,attack);
  const first=arena.tick().events.filter(e=>e.kind==="hurt");
  assert.equal(first.length,1);
  assert.equal(first[0].to,enemy);
  assert.equal(first[0].amount,10);
  const ack={receipts:[[first[0].id,4]]};
  send(ally,2,ack);
  send(enemy,2,ack);
  send(enemy,3,ack);
  const hp=()=>arena.tick().entities.find(e=>e[0]===enemy)[3];
  const remaining=warStats("swordsman",b).mhp-4;
  assert.equal(hp(),remaining);
  const damagePerHit=3000*PVP_RATIO;
  for(let i=0;i<Math.ceil(remaining/damagePerHit);i++){
    at+=2000;send(a,3+i,{hits:[[enemy,3000,1]]});
    at+=950;
    assert.equal(hp(),Math.max(0,remaining-(i+1)*damagePerHit),"unanswered hits still deal 10%");
  }
  assert.equal(arena.rank().find(r=>r.id==="a").kills,1);
  at+=7000;
  assert.equal(hp(),warStats("swordsman",b).mhp);
  assert.equal(arena.status().metal,METAL_HP);
});

test("monster attacks and hits against monsters and the Emperium keep full damage",()=>{
  let at=0;
  // Walk down the upper-left wing to the first monster's gate.
  const arena=createGuildWar({now:()=>at,random:()=>.2});
  const {id,spawn}=arena.join(user("a"),hero,build(),0);
  const send=(seq,data={})=>arena.control(id,{t:"native",seq,life:1,...data});
  send(1);
  at=1;
  const [mob,x,y,hp]=arena.tick().entities.find(e=>e[0]<0);
  const {kind}=arena.roster().find(p=>p.id===mob);
  for(let step=1;step<=3;step++){
    at=500*step;
    send(step+1,{x:spawn[1],y:spawn[2]+step*5*CELL});
  }
  at=2300;
  send(5,{mobs:[[mob,x,y,0,id]],hits:[[mob,100,0],[0,100,0]]});
  const frame=arena.tick();
  const hit=frame.events.find(e=>e.kind==="hurt"&&e.from===mob&&e.to===id);
  assert.equal(hit.amount,WAR_MONSTERS[kind].damage);
  assert.equal(frame.entities.find(e=>e[0]===mob)[3],hp-100);
  assert.equal(frame.hp,METAL_HP-100);
});

for(const mode of ["online","rejoin during countdown","rejoin after countdown","leave just before revival","Osiris card"]){
  test("revive at the exact death position: "+mode,()=>{
    let at=0;
    const arena=createGuildWar({now:()=>at,random:()=>0});
    const kit=build(),instant=mode==="Osiris card";
    if(instant)kit.cards.push(4144);
    const attacker=arena.join(user("a"),hero,build(),0);
    const join=()=>arena.join(user("b"),hero,kit,0);
    const {id,spawn}=join();
    const position=[spawn[1]+7.25,spawn[2]-4.5];
    const row=()=>arena.tick().entities.find(e=>e[0]===id);
    const move=(seq,x,y)=>arena.control(id,{t:"native",life:1,seq,x,y});
    move(1,...position);
    assert.deepEqual(row().slice(1,3),position);
    at=2300;
    for(let seq=1;seq<=Math.ceil(spawn[3]/(3000*PVP_RATIO));seq++){
      arena.control(attacker.id,{t:"native",life:1,seq,hits:[[id,3000,1]]});
      at+=900;
      const target=row();
      if(!target[3]||target[6]!==1)break;
      at+=1100;
    }
    const checkAlive=target=>{
      assert.deepEqual(target.slice(1,4),[...position,spawn[3]]);
      assert.equal(target[5],0);
      assert.equal(target[6],2);
    };
    if(instant){
      checkAlive(row());
      assert.equal(arena.rank().find(r=>r.id==="a").kills,0);
      const revived=arena.join(user("b"),hero,kit,0,true);
      lethalHits(arena,arena.join(user("a"),hero,build(),0),revived,ms=>at+=ms);
      assert.equal(row()[5],at+7000,"an instant card revive did not add a death");
      return;
    }
    const due=at+7000;
    assert.equal(row()[5],due);
    move(2,spawn[1],spawn[2]);
    if(mode==="leave just before revival"){
      at=due-1;
      arena.leave(id);
      at=due;
      arena.tick();
      checkAlive(join().spawn);
      return;
    }
    if(mode!=="online"){
      arena.leave(id);
      at+=5001;
      assert.equal(row(),undefined);
      if(mode==="rejoin after countdown"){
        at=due+100;
        checkAlive(join().spawn);
        return;
      }
      assert.deepEqual(join(),{error:"respawning",retryAfterMs:1999});
      at=due-1;
      assert.deepEqual(arena.join(user("b"),hero,kit,0,true),{error:"respawning",retryAfterMs:1});
      assert.equal(row(),undefined);
      at=due;
      checkAlive(join().spawn);
      return;
    }
    at=due-1;
    assert.deepEqual(row().slice(1,4),[...position,0]);
    at=due;
    checkAlive(row());
    move(3,spawn[1],spawn[2]);
    checkAlive(row());
  });
}

// Leave the last receipt overdue so either admission or the next tick settles it.
function lethalHits(arena,attacker,victim,advance,seq=0){
  const {id,spawn}=victim;
  arena.control(id,{t:"native",life:spawn[6],seq:1});
  advance(2200);
  for(let i=0;i<Math.ceil(spawn[3]/(3000*PVP_RATIO));i++){
    arena.control(attacker.id,{t:"native",life:attacker.spawn[6],seq:++seq,hits:[[id,3000,spawn[6]]]});
    advance(2000);
  }
  return seq;
}

test("leaving allows a new kit without refilling health or changing the job, guild or life",t=>{
  const dir=mkdtempSync(join(tmpdir(),"war-loadout-"));
  let at=0;
  const options={file:join(dir,"war.json"),now:()=>at,random:()=>0};
  let arena=createGuildWar(options);
  t.after(()=>{arena.close();rmSync(dir,{recursive:true,force:true});});
  const initial=build(),revised={...initial,skills:["bash"],cards:[4147],
    gear:{...initial.gear,headgear:1},talents:{"swordsman.2.hard_skin":5}};
  const enter=(kit,reconnect=false)=>arena.join(user("b"),hero,kit,0,reconnect);
  const a=arena.join(user("a"),hero,initial,0);
  const b=enter(initial);
  arena.control(b.id,{t:"native",life:1,seq:1});
  at=2500;
  arena.control(a.id,{t:"native",life:1,seq:1,hits:[[b.id,2000,1]]});
  at+=1000;
  const hp=arena.tick().entities.find(row=>row[0]===b.id)[3];
  assert.ok(hp>0&&hp<b.spawn[3]);
  assert.equal(enter(revised).error,"locked");
  arena.leave(b.id);
  assert.equal(enter(revised,true).error,"locked");
  assert.equal(enter({...revised,cards:[4147,4147]}).error,"build");
  assert.equal(arena.join(user("b","a"),hero,revised,0).error,"switched");
  assert.equal(arena.join(user("b"),{name:"獵人",look:{job:"hunter",gender:"m"}},freshBuild("hunter"),0).error,"locked");
  const next=enter(revised);
  assert.equal(next.id,b.id);
  assert.equal(next.spawn[6],b.spawn[6]);
  assert.equal(next.rollSeed,b.rollSeed);
  assert.deepEqual(next.rollKit,b.rollKit);
  const max=warStats("swordsman",revised).mhp;
  assert.notEqual(max,b.spawn[3]);
  assert.equal(arena.roster().find(row=>row.id===b.id).mhp,max);
  assert.equal(next.spawn[3],Math.ceil(hp/b.spawn[3]*max));
  assert.equal(enter(initial,true).error,"locked");
  arena.close();
  arena=createGuildWar(options);
  assert.equal(enter(initial,true).error,"locked");
  assert.equal(enter(revised,true).spawn[3],next.spawn[3]);
});

test("changing cards cannot refresh a spent revive or skip a death timer",()=>{
  let at=0;
  const arena=createGuildWar({now:()=>at,random:()=>0});
  const enter=cards=>arena.join(user("b"),hero,{...build(),cards},0);
  const hit=target=>lethalHits(arena,arena.join(user("a"),hero,build(),0),target,ms=>at+=ms);
  const first=enter([4144]);
  hit(first);
  arena.tick();
  arena.leave(first.id);
  const bare=enter([]);
  assert.equal(bare.spawn[6],2);
  arena.leave(bare.id);
  const equipped=enter([4144]);
  hit(equipped);
  arena.tick();
  arena.leave(equipped.id);
  assert.deepEqual(enter([]),{error:"respawning",retryAfterMs:7000});
  at+=7000;
  const alive=enter([]);
  assert.equal(alive.spawn[6],3);
  hit(alive);
  arena.tick();
  arena.leave(alive.id);
  assert.deepEqual(enter([4144]),{error:"respawning",retryAfterMs:10000});
});

test("war XP retries after restart without losing a kill while an older report is in flight",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"war-xp-"));
  let at=0;
  const options={file:join(dir,"war.json"),now:()=>at,random:()=>0};
  let arena=createGuildWar({...options,reportProgress:async()=>{throw Error("service offline");}});
  t.after(()=>{arena.close();rmSync(dir,{recursive:true,force:true});});
  const enter=id=>arena.join(user(id),hero,build(),0);
  const defeat=()=>{
    lethalHits(arena,enter("a"),enter("b"),ms=>at+=ms);
    arena.tick();
  };
  defeat();
  await arena.flushProgress();
  assert.ok(!("progress" in arena.status()));
  arena.close();
  const reports=[];
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  arena=createGuildWar({...options,reportProgress:async report=>{reports.push(report);await pending;}});
  const first=arena.flushProgress();
  at+=7000;
  defeat();
  release();
  await first;
  at=HOUR;
  arena.tick();
  await arena.flushProgress();
  await arena.flushProgress();
  assert.deepEqual(reports,[
    {guild:"a",start:0,captures:0,kills:1},
    {guild:"a",start:0,captures:0,kills:2,settled:true,winner:true},
  ]);
  assert.equal(arena.status().previous.rows.find(r=>r.id==="a").merit,102);
});

test("a failed merit settlement survives restart and cannot be replaced by the next round's progress",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"war-merit-"));
  let at=0;
  const options={file:join(dir,"war.json"),now:()=>at,random:()=>0};
  const reports=[];
  let arena=createGuildWar({...options,reportProgress:report=>{reports.push(report);throw Error("offline");}});
  t.after(()=>{arena.close();rmSync(dir,{recursive:true,force:true});});
  const defeat=()=>{
    const enter=(id,guild)=>arena.join(user(id,guild),hero,build(),arena.start);
    const attacker=enter("a","party"),target=enter("b","other");
    lethalHits(arena,attacker,target,ms=>at+=ms);
    arena.tick();
    arena.leave(attacker.id);
  };
  defeat();
  at=HOUR;
  arena.tick();
  await arena.flushProgress();
  arena.close();
  arena=createGuildWar({...options,reportProgress:report=>reports.push(report)});
  at+=5000;
  defeat();
  await arena.flushProgress();
  await arena.flushProgress();
  const settled={guild:"party",start:0,captures:0,kills:1,settled:true,winner:true};
  assert.deepEqual(reports,[settled,settled,{guild:"party",start:HOUR,captures:0,kills:1}]);
  assert.ok(!JSON.stringify(arena.status()).includes("settled"));
});

test("the sender reports actual captures for live XP and final merit via separate account RPCs",async t=>{
  const {guildWarFromEnv}=await import("../server/guild-war-socket.mjs");
  const dir=mkdtempSync(join(tmpdir(),"war-sender-"));
  const secret="1".repeat(64);
  const env={GUILD_WAR:"on",GUILD_WAR_FILE:join(dir,"war.json"),GUILD_WAR_XP_SECRET:secret,
    GUILD_WAR_SUPABASE_URL:"https://accounts.example",GUILD_WAR_PUBLIC_KEY:"sb_publishable_test"};
  const posts=[];
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    posts.push({url:url.href,body:JSON.parse(options.body),redirect:options.redirect});
    return Response.json("ok");
  });
  let at=HOUR+5000;
  t.mock.method(Date,"now",()=>at);
  const {arena}=guildWarFromEnv(env);
  t.after(()=>{arena.close();rmSync(dir,{recursive:true,force:true});});
  const {id}=arena.join(user("a"),hero,build(),HOUR);
  for(let seq=1;seq<=hitsToBreak;seq++){
    at+=2000;
    arena.control(id,{t:"native",life:1,seq,hits:[[0,3000,0]]});
  }
  assert.ok(!JSON.stringify([arena.tick(),arena.status(),arena.roster()]).includes(secret));
  assert.ok(!readFileSync(env.GUILD_WAR_FILE,"utf8").includes(secret));
  await arena.flushProgress();
  assert.deepEqual(posts,[{url:"https://accounts.example/rest/v1/rpc/ro_guild_war_progress",redirect:"error",
    body:{p_secret:secret,p_start:HOUR,p_guild:"a",p_captures:1,p_kills:0}}]);
  at=HOUR*2;
  arena.tick();
  await arena.flushProgress();
  assert.equal(posts.length,2);
  assert.deepEqual(posts[1],{...posts[0],body:{...posts[0].body,p_winner:true},
    url:"https://accounts.example/rest/v1/rpc/ro_guild_war_settle"});
});

test("hourly deaths increase the wait up to 30s and do not reset on exit or server restart",t=>{
  const dir=mkdtempSync(join(tmpdir(),"war-deaths-"));
  let at=0;
  const options={now:()=>at,random:()=>0,file:join(dir,"war.json")};
  let arena=createGuildWar(options);
  t.after(()=>{arena.close();rmSync(dir,{recursive:true,force:true});});
  const joinVictim=()=>arena.join(user("b"),hero,build(),arena.start);
  const ally={user:user("ally","b"),profile:hero,build:build()};
  const party=()=>arena.joinParty([ally,{...ally,user:user("b")}],arena.start);
  function defeat(victim){
    const attacker=arena.join(user("a"),hero,build(),arena.start);
    const {id}=victim;
    lethalHits(arena,attacker,victim,ms=>at+=ms);
    // Try entering between a lethal receipt expiring and the next server tick.
    const denied=joinVictim();
    const row=arena.tick().entities.find(e=>e[0]===id);
    assert.equal(row[3],0);
    assert.deepEqual(denied,{error:"respawning",retryAfterMs:row[5]-at});
    arena.leave(id);
    return row;
  }
  for(const [i,seconds] of [7,10,13,16,19,22,25,28,30,30].entries()){
    const row=defeat(joinVictim());
    assert.equal(row[9],i+1);
    assert.equal(row[5],at+seconds*1000);
    at+=5001;
    arena.tick();
    if(i===3){
      arena.close();
      arena=createGuildWar(options);
    }
    assert.deepEqual(party(),{error:"respawning",retryAfterMs:row[5]-at});
    assert.ok(!arena.roster().some(p=>p.id===row[0]));
    at=row[5]-1;
    assert.deepEqual(joinVictim(),{error:"respawning",retryAfterMs:1});
    at++;
  }
  assert.equal(party().joined.length,2);
  at=HOUR;
  arena.tick();
  assert.deepEqual(joinVictim(),{error:"defender_priority",retryAfterMs:5000});
  at+=5000;
  const first=defeat(joinVictim());
  assert.equal(first[9],1);
  assert.equal(first[5],at+7000);
});

test("a capture releases downed accounts immediately but keeps their hourly death count",()=>{
  let at=0;
  const arena=createGuildWar({now:()=>at,random:()=>0});
  const enter=id=>arena.join(user(id),hero,build(),0);
  const a=enter("a"),b=enter("b");
  let seq=0;
  const hit=(attacker,target,life)=>arena.control(attacker.id,{
    t:"native",life:attacker.spawn[6],seq:++seq,hits:[[target,3000,life]],
  });
  for(let i=1;i<hitsToBreak;i++){at+=2000;hit(a,0,0);}
  function defeat(attacker,victim){
    seq=lethalHits(arena,attacker,victim,ms=>at+=ms,seq);
    arena.tick();
    arena.leave(victim.id);
  }
  defeat(a,b);
  assert.deepEqual(enter("b"),{error:"respawning",retryAfterMs:7000});
  hit(a,0,0);
  assert.equal(arena.epoch,1);
  const revived=arena.tick().entities.find(row=>row[0]===b.id);
  assert.equal(revived[5],0);
  assert.equal(revived[3],b.spawn[3]);
  assert.equal(enter("b").error,"restarting");
  at+=5000;
  assert.deepEqual(enter("b"),{error:"defender_priority",retryAfterMs:5000});
  at+=5000;
  const returned=enter("b");
  assert.equal(returned.spawn[5],0);
  assert.equal(returned.spawn[3],b.spawn[3]);
  defeat(enter("a"),returned);
  assert.deepEqual(enter("b"),{error:"respawning",retryAfterMs:10000});
});

for(const deathDelay of [1000,4000])test(`combat after a capture preserves kills and overlaps a death at +${deathDelay}ms with defender priority`,()=>{
  let at=0,seq=0;
  const arena=createGuildWar({now:()=>at,random:()=>.2}); // First monster near both players.
  const enter=id=>arena.join(user(id),hero,build(),0);
  const a=enter("a"),b=enter("b");
  const strike=(...hits)=>arena.control(a.id,{t:"native",life:1,seq:++seq,hits});
  arena.control(b.id,{t:"native",life:1,seq:1});
  for(let i=1;i<hitsToBreak;i++){at+=2000;strike([0,3000,0]);}
  for(let i=1;i<Math.ceil(b.spawn[3]/(3000*PVP_RATIO));i++){
    at+=2000;strike([b.id,3000,1]);
  }
  at+=2000;
  strike([0,3000,0]);
  const deadline=at+5000;
  const mob=arena.tick().entities.find(row=>row[0]<0);
  at+=deathDelay-900;
  arena.control(b.id,{t:"native",life:1,seq:2,hits:[[0,3000,1]]});
  strike([mob[0],100,0],[b.id,3000,1]);
  at+=900;
  const frame=arena.tick();
  assert.equal(frame.hp,0);
  assert.equal(frame.epoch,1);
  assert.equal(frame.entities.find(row=>row[0]===mob[0])[3],mob[3]-100);
  assert.equal(frame.entities.find(row=>row[0]===b.id)[5],at+7000);
  assert.equal(arena.rank().find(row=>row.id==="a").kills,1);
  at=deadline;
  const party=()=>arena.joinParty(["b","ally"].map(id=>({user:user(id,"b"),profile:hero,build:build()})),0);
  // 3s left to revive means 5s total. 6s left means 6s total.
  const denied=deathDelay===1000?{error:"defender_priority",retryAfterMs:5000}:{error:"respawning",retryAfterMs:6000};
  assert.deepEqual(enter("b"),denied);
  assert.deepEqual(party(),denied);
  at+=denied.retryAfterMs-1;
  assert.deepEqual(party(),{error:denied.error,retryAfterMs:1});
  at++;
  const returned=enter("b");
  assert.ok(allowedPoint(returned.spawn[1],returned.spawn[2]));
  assert.equal(returned.spawn[3],b.spawn[3]);
});

test("one player gets the confirmed monster kill even in a full event frame",()=>{
  let now=1;
  const arena=createGuildWar({now:()=>now,random:()=>.2});
  const a=arena.join(user("a"),hero,build(),0);
  const b=arena.join(user("b"),hero,build(),0);
  const send=(p,seq,data={})=>arena.control(p.id,{t:"native",seq,life:1,...data});
  send(a,1);send(b,1);
  const monster=arena.tick().entities.find(row=>row[0]<0)[0];
  const hits=[[monster,3000,0]];
  send(a,2,{hits});
  assert.equal(arena.tick().events.some(e=>e.kind==="slain"),false);
  now+=1000;
  for(let i=0;i<32;i++)send(a,i+3,{casts:Array(8).fill(["bash",1,null])});
  send(b,2,{hits});send(b,2,{hits});send(a,35,{hits});
  const frame=arena.tick();
  assert.deepEqual(frame.events.filter(e=>e.kind==="slain"),[{kind:"slain",by:b.id,id:monster}]);
  assert.ok(!arena.roster().some(row=>row.id===monster));
  assert.ok(arena.rank().every(row=>!row.kills&&!row.captures));
  assert.ok(!arena.tick().events.length);
});

test("castle walk grid, host migration, stale captures and native monster reports",()=>{
  let now=1;
  const arena=createGuildWar({now:()=>now,random:()=>0});
  const a=arena.join(user("a"),hero,build(),0);
  const b=arena.join(user("b"),hero,build(),0);
  assert.ok(allowedPoint(CENTER.x,CENTER.y));
  assert.ok(!allowedPoint(0,0));
  const send=(p,seq,fields={})=>arena.control(p.id,{t:"native",seq,life:p.spawn[6],...fields});
  send(a,1,{x:0,y:0});send(b,1);
  const start=arena.tick(),m=start.entities.find(e=>e[0]<0);
  assert.equal(start.host,a.id);
  assert.equal(start.entities[0][1],a.spawn[1]);
  const mobs=[[m[0],m[1]+3,m[2],0,0]];
  send(b,2,{mobs});
  assert.equal(arena.tick().entities.find(e=>e[0]===m[0])[1],m[1]);
  send(a,2,{mobs});
  assert.equal(arena.tick().entities.find(e=>e[0]===m[0])[1],m[1]+3);
  let seq=2;
  for(let i=0;i<hitsToBreak;i++){
    assert.equal(arena.status().holder,null);
    now+=2000;send(a,++seq,{hits:[[0,3000,0]]});send(b,seq);
  }
  assert.equal(arena.status().holder,"a");
  now+=WAR_RESTART_MS;
  arena.tick();
  assert.equal(arena.roster().length,0);
  assert.equal(arena.tick().host,null);
  now+=30000;
  const returned=arena.join(user("b"),hero,build(),0);
  send(returned,++seq,{hits:[[0,1000,0]]});
  assert.equal(arena.status().metal,METAL_HP);
  send(returned,++seq,{hits:[[0,1000,1]]});
  assert.equal(arena.status().metal,METAL_HP-1000);
  assert.equal(arena.tick().host,b.id);
});

test("party sockets bind each live slot and reject mixed, incomplete or stale groups before admission",{timeout:12000},async t=>{
  const {createPartyServer}=await import("../server/party-server.mjs");
  const {openParty}=await import("../ro-survivors-frontend-2026-12-02/standalone-party-client.js");
  const {WebSocket}=await import("ws");
  const {randomUUID}=await import("node:crypto");
  const {on,once}=await import("node:events");
  let at=1000,clock=0;
  const arena=createGuildWar({now:()=>at,random:()=>.99});
  const passes=new Map(),clients=[];
  const app=createPartyServer({now:()=>at,rateNow:()=>clock,guildWar:{arena,redeem:key=>passes.get(key)}});
  const url=await app.listen();
  class LocalSocket extends WebSocket{constructor(address){super(address,{origin:"http://127.0.0.1"});}}
  t.after(async()=>{for(const client of clients)client.close();await app.close();});
  async function add(name){
    const client=await openParty({serverUrl:url,WebSocketImpl:LocalSocket,profile:{...hero,name},
      code:clients[0]?.room.code,storage:null});
    clients.push(client);
    const deadline=Date.now()+5000;
    while(clients.some(c=>!c.online||c.room.members.length!==clients.length||!c.warParty())){
      assert.ok(Date.now()<deadline,"all party members should be online");
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    return client;
  }
  async function queue(client,patch={}){
    const ws=new LocalSocket(url.replace("http:","ws:")+"/guild-war/socket");
    const packets=on(ws,"message");
    await once(ws,"open");
    const send=data=>ws.send(JSON.stringify({v:WAR_PROTOCOL,start:0,...data}));
    send({t:"party",party:{...client.warParty(),...patch}});
    return {
      read:async()=>JSON.parse((await packets.next()).value[0].toString()),
      join(member,kit=build()){
        const token=randomUUID();passes.set(token,member);
        send({t:"join",token,guild:"forged",profile:hero,build:kit});
      },
      close:()=>ws.close(),
    };
  }
  const a=await add("甲方"),b=await add("乙方");
  assert.ok(!JSON.stringify(a.room).includes(b.warParty().key));
  assert.equal((await (await queue(a,{mid:b.me})).read()).error,"party");
  const stale=await queue(a);
  assert.equal((await stale.read()).t,"waiting");
  const c=await add("丙方");
  assert.equal((await stale.read()).error,"party");
  assert.equal((await (await queue(a,{mids:[a.me,b.me]})).read()).error,"party");
  const one=await queue(a);
  assert.equal((await one.read()).count,1);
  const two=await queue(b);
  assert.equal((await one.read()).count,2);
  two.close();
  assert.match((await one.read()).error,/^party/);
  const slow=await queue(c);
  assert.equal((await slow.read()).t,"waiting");
  clock+=120001;
  assert.equal((await slow.read()).error,"party_timeout");
  assert.equal(app.rooms.get(a.room.code).warWaiting,false);
  assert.equal(arena.roster().length,0);
  const attempt=async(last,kit)=>{
    const x=await queue(a);
    assert.equal((await x.read()).t,"waiting");
    const y=await queue(b);
    assert.equal((await x.read()).count,2);assert.equal((await y.read()).count,2);
    const z=await queue(c);
    for(const socket of [x,y,z])assert.equal((await socket.read()).t,"authorize");
    x.join(user("x","same"));y.join(user("y","same"));z.join(last,kit);
    return Promise.all([x.read(),y.read(),z.read()]);
  };
  for(const other of [user("z","different"),null]){
    assert.deepEqual((await attempt(other)).map(p=>p.error),Array(3).fill("party_guild"));
    assert.equal(arena.roster().length,0);
  }
  assert.deepEqual((await attempt(user("x","same"))).map(p=>p.error),Array(3).fill("party"));
  assert.deepEqual((await attempt(user("z","same"),{})).map(p=>p.error),["party_cancelled","party_cancelled","build"]);
  assert.equal(arena.rank().length,0);
  const welcomes=await attempt(user("z","same"));
  assert.ok(welcomes.every(p=>p.t==="welcome"&&p.spawn[1]>84*CELL&&p.spawn[2]===76.5*CELL));
  for(const welcome of welcomes){
    assert.equal(welcome.level,1);
    assert.equal(welcome.exp,0);
    assert.ok(Number.isSafeInteger(welcome.rollSeed));
    assert.deepEqual(welcome.picks,[]);
  }
  assert.equal(new Set(welcomes.map(p=>p.me)).size,3);
  assert.deepEqual(arena.rank().map(row=>row.id),["same"]);
  const attacker=arena.join(user("enemy"),hero,build(),0);
  const victim=welcomes[1];
  lethalHits(arena,attacker,{id:victim.me,spawn:victim.spawn},ms=>at+=ms);
  arena.tick();
  at+=1300;
  for(const packet of await attempt(user("z","same"))){
    assert.deepEqual(packet,{t:"error",error:"respawning",retryAfterMs:5700,epoch:0});
  }
  assert.equal(app.rooms.get(a.room.code).warWaiting,false);
  const waiting=await queue(b);
  assert.equal((await waiting.read()).t,"waiting");
  at=HOUR;
  assert.equal((await waiting.read()).error,"ended");
  assert.equal(arena.roster().length,0);
});

test("WebP rosters reuse unchanged images and replace or remove them on a verified refresh",{timeout:10000},async t=>{
  const {createPartyServer}=await import("../server/party-server.mjs");
  const {WebSocket}=await import("ws");
  const {randomUUID}=await import("node:crypto");
  const {on,once}=await import("node:events");
  const pixels="webp:UklGRiQAAABXRUJQVlA4TBcAAAAvP8APAAdQlbK2pv8BICH8f69F9D/1AwA=";
  const next="webp:UklGRiQAAABXRUJQVlA4TBcAAAAvP8APEAfQvW61roEBICH8f69F9D/1AwA=";
  const arena=createGuildWar({now:()=>1});
  const app=createPartyServer({guildWar:{arena,redeem:()=>({...user("home"),pixels})}});
  t.after(()=>app.close());
  const ws=new WebSocket((await app.listen()).replace("http:","ws:")+"/guild-war/socket",{origin:"http://localhost:8214"});
  const stream=on(ws,"message",{signal:t.signal});
  const roster=async()=>{
    for(;;){
      const packet=JSON.parse((await stream.next()).value[0].toString());
      if(packet.t==="roster")return packet;
    }
  };
  await once(ws,"open");
  ws.send(JSON.stringify({t:"join",v:WAR_PROTOCOL,start:0,profile:hero,build:build(),token:randomUUID()}));
  assert.equal((await roster()).rows[0].pixels,pixels);
  arena.join({...user("another","home"),pixels},hero,build(),0);
  const same=await roster();
  assert.ok(same.reuseEmblems);
  assert.ok(!JSON.stringify(same).includes(pixels));
  arena.refreshEmblem({...user("home"),pixels:next});
  assert.equal((await roster()).rows[0].pixels,next);
  arena.refreshEmblem(user("home"));
  const cleared=await roster();
  assert.ok(!cleared.reuseEmblems && !cleared.rows[0].pixels);
});

test("both sides including the last hitter return to preparation, with stale reconnects fenced out",{timeout:10000},async t=>{
  const {createPartyServer}=await import("../server/party-server.mjs");
  const {WebSocket}=await import("ws");
  const {randomUUID}=await import("node:crypto");
  const {on,once}=await import("node:events");
  let at=1;
  const arena=createGuildWar({now:()=>at,owner:team("home",0),random:()=>0});
  const users=new Map();
  const app=createPartyServer({guildWar:{arena,redeem:token=>users.get(token)}});
  const url=(await app.listen()).replace("http:","ws:")+"/guild-war/socket";
  t.after(()=>app.close());
  async function open(name,extra={}){
    const token=randomUUID(),ws=new WebSocket(url,{origin:"http://localhost:8214"});
    users.set(token,user(name));
    const stream=on(ws,"message",{signal:t.signal});
    const send=packet=>ws.send(JSON.stringify(packet));
    const read=async type=>{
      for(;;){
        const packet=JSON.parse((await stream.next()).value[0].toString());
        if(packet.t===type||packet.t==="error")return packet;
      }
    };
    await once(ws,"open");
    send({t:"join",v:WAR_PROTOCOL,start:0,profile:hero,build:build(),token,...extra});
    return {send,read,info:await read("welcome")};
  }
  const home=await open("home");
  assert.equal(home.info.t,"welcome");
  assert.deepEqual((await open("away")).info,{t:"error",error:"defender_priority",retryAfterMs:4999});
  at=5000;
  const away=await open("away");
  assert.equal(away.info.t,"welcome");
  const enemy=arena.join(user("enemy"),hero,build(),0);
  lethalHits(arena,enemy,{id:home.info.me,spawn:home.info.spawn},ms=>at+=ms);
  arena.tick();
  for(const reconnect of [false,true]){
    const blocked=await open("home",{reconnect});
    assert.deepEqual(blocked.info,{t:"error",error:"respawning",retryAfterMs:7000,epoch:0});
  }
  for(let seq=1;seq<hitsToBreak;seq++){
    at+=2000;
    arena.control(away.info.me,{t:"native",seq,life:1,hits:[[0,3000,0]]});
  }
  const lastHit=METAL_HP-(hitsToBreak-1)*3000;
  assert.equal(arena.status().metal,lastHit);
  arena.tick();
  at+=2000;
  away.send({t:"native",seq:hitsToBreak,life:1,hits:[[0,lastHit,0],[0,3000,1]]});
  for(const peer of [home,away]){
    assert.deepEqual(await peer.read("captured"),{t:"captured",guild:"away",emblem:1,seconds:5});
  }
  const restartAt=at+5000;
  assert.equal(arena.status().metal,0);
  assert.equal((await open("late")).info.error,"restarting");
  // Both directions of the existing battle socket stay live after the break.
  at+=500;
  const x=away.info.spawn[1]+10;
  away.send({t:"native",seq:hitsToBreak+1,life:1,x,y:away.info.spawn[2],hits:[[0,3000,1],[home.info.me,1000,2]]});
  let frame;
  do{frame=await home.read("frame");}while(!frame.events.some(e=>e.kind==="hurt"&&e.to===home.info.me));
  assert.equal(frame.entities.find(row=>row[0]===away.info.me)[1],x);
  assert.equal(frame.restartAt,restartAt);
  at+=900;
  for(const peer of [home,away]){
    do{frame=await peer.read("frame");}while(frame.at!==at);
    assert.equal(frame.entities.find(row=>row[0]===home.info.me)[3],home.info.spawn[3]-100);
  }
  assert.equal(arena.rank().find(row=>row.id==="away").captures,1);
  at=restartAt-1;
  for(const peer of [home,away])assert.equal((await peer.read("captured")).seconds,1);
  assert.equal(arena.status().metal,0);
  at++;
  for(const peer of [home,away]){
    const reset=await peer.read("restart");
    assert.equal(reset.t,"restart");
    assert.equal(reset.metalProtectedUntil,at+30000);
    assert.equal(reset.attackersEnterAt,at+5000);
    assert.equal(reset.holder,"away");
    assert.equal(reset.epoch,1);
    assert.equal(reset.metal,METAL_HP);
    assert.ok(!("rollSeed" in reset||"picks" in reset));
  }
  assert.deepEqual(arena.roster(),[]);
  const stale=await open("home",{reconnect:true,epoch:0});
  assert.equal(stale.info.error,"restarted");
  assert.deepEqual((await open("home")).info,{t:"error",error:"defender_priority",retryAfterMs:5000});
  assert.deepEqual(arena.roster(),[]);
  at+=20000;
  const again=await open("home");
  assert.equal(again.info.metalProtectedUntil-at,10000);
  assert.equal(again.info.level,1);
  assert.deepEqual(again.info.picks,[]);
  assert.equal((await again.read("frame")).metalProtectedUntil,at+10000);
});

test("live socket uses redeemed membership, rejects forged damage and closes with the old round's winner",async t=>{
  const {createPartyServer}=await import("../server/party-server.mjs");
  const {WebSocket}=await import("ws");
  const {randomUUID}=await import("node:crypto");
  const {once}=await import("node:events");
  let at=HOUR-350;
  const arena=createGuildWar({now:()=>at,owner:team("castle",0)});
  const secret=randomUUID();
  const server=createPartyServer({guildWar:{arena,redeem:token=>token===secret?user("seat","castle"):null}});
  const url=await server.listen();
  t.after(()=>server.close());
  function open(token,buildData){
    const ws=new WebSocket(url.replace("http:","ws:")+"/guild-war/socket",{origin:"http://localhost:8214"});
    ws.once("open",()=>ws.send(JSON.stringify({t:"join",v:WAR_PROTOCOL,token,guild:"fake",start:0,profile:hero,build:buildData})));
    return ws;
  }
  const read=async ws=>JSON.parse((await once(ws,"message"))[0].toString());
  const invalid=open(randomUUID(),build());
  assert.equal((await read(invalid)).error,"membership");
  const bad=open(secret,{...build(),cards:[4146,4146]});
  assert.equal((await read(bad)).error,"build");
  const spoof=open(secret,build());
  const info=await read(spoof);
  assert.equal(info.rows.length,1);
  assert.equal(info.rows[0].name,"castle");
  assert.ok(!JSON.stringify(info).includes(secret));
  spoof.send(JSON.stringify({t:"damage",amount:1e15}));
  await once(spoof,"close");
  assert.equal(arena.status().metal,METAL_HP);
  const player=open(secret,build());
  const welcome=await read(player);
  assert.equal(info.me,welcome.me);
  const result=new Promise((resolve,reject)=>{
    player.on("message",data=>{
      const msg=JSON.parse(data);
      if(msg.t==="result")resolve(msg);
    });
    player.on("close",()=>reject(Error("No result")));
  });
  at=HOUR;
  const done=await result;
  assert.equal(done.winner.id,"castle");
  assert.equal(done.rows[0].openingOwner,true);
  assert.equal(done.rows[0].captures,1);
  const next=await (await fetch(url+"/guild-war")).json();
  assert.equal(next.start,HOUR);
  assert.equal(next.previous.winner.id,"castle");
  assert.equal(next.rows[0].captures,1);
});

test("native skill and support forwarding is bound to the locked selection and actual guild",()=>{
  const arena=createGuildWar({now:()=>13000,random:()=>0});
  const kit={...freshBuild("acolyte"),skills:["heal","holy_light","ruwach","blessing"]};
  const {id}=arena.join(user("priest","a"),{...hero,look:{job:"acolyte",gender:"f"}},kit,0);
  const skills=[["holy_light",1,null],["meteor_storm",1,null]];
  const support=[{src:"heal",heal:65,guild:"b"},{src:"sanctuary",heal:50}];
  const frame={t:"native",seq:1,life:1,casts:skills,support};
  arena.control(id,frame);
  arena.control(id,frame);
  const events=arena.tick().events;
  assert.deepEqual(events.filter(e=>e.kind==="cast").map(e=>e.cast),[skills[0]]);
  const buffs=events.filter(e=>e.kind==="support");
  assert.equal(buffs.length,1);
  assert.equal(buffs[0].guild,"a");
  assert.deepEqual(buffs[0].effect,{src:"heal",heal:65});
});

const commander=(seat,guild="home")=>({...user(seat,guild),cast_skill:true,research:{recall:1,guardian:1,crystal_hp:1}});
test("recall revives only downed guild members in the arena, once across all authorized seats",()=>{
  let at=0;
  const arena=createGuildWar({now:()=>at,random:()=>0});
  const enter=u=>arena.join(u,hero,build(),0);
  const officer=commander("officer"),leader=commander("leader");
  const p=enter(officer),q=enter(leader),attacker=enter(user("enemy"));
  arena.control(p.id,{t:"native",seq:1,life:1});
  assert.equal(arena.castSkill({...officer,cast_skill:false},"recall"),"denied");
  assert.equal(arena.castSkill({...officer,research:{}},"recall"),"denied");
  assert.equal(arena.castSkill(officer,"recall"),"empty");
  const absent=enter(user("offline","home"));
  const outsider=enter(user("outsider"));
  // Knock down four seats together so none auto-revive during the test.
  const victims=[p,q,absent,outsider];
  for(const v of victims)arena.control(v.id,{t:"native",seq:2,life:1});
  at=2300;
  for(let seq=1;seq<=Math.ceil(q.spawn[3]/(3000*PVP_RATIO));seq++){
    arena.control(attacker.id,{t:"native",seq,life:1,hits:victims.map(v=>[v.id,3000,1])});
    at+=2000;
  }
  arena.tick();
  arena.leave(absent.id);
  assert.equal(arena.castSkill(officer,"recall"),"ok");
  const state=arena.tick(),pose=v=>state.entities.find(e=>e[0]===v.id);
  assert.equal(state.events.find(e=>e.kind==="recall").count,2);
  for(const v of [p,q]){
    assert.deepEqual(pose(v).slice(1,4),v.spawn.slice(1,4));
    assert.deepEqual(pose(v).slice(5,7),[0,2]);
  }
  for(const v of [absent,outsider])assert.equal(pose(v)[3],0);
  assert.equal(arena.castSkill(leader,"recall"),"used");
  arena.leave(q.id);
  assert.equal(arena.castSkill(leader,"guardian"),"denied");
  arena.close();
});

for(const [label,ranks,max,percent,damaged,heal] of [
  ["hp",{crystal_hp:1},200200,1,193600,2002],
  ["regen",{crystal_regen:1},182000,2,176000,3640],
  ["hp and regen",{crystal_hp:1,crystal_regen:1},200200,2,193600,4004],
])
test("crystal "+label+" keeps its stats and healing timing across a restart",t=>{
  const dir=mkdtempSync(join(tmpdir(),"war-crystal-"));
  let at=0;
  const options={now:()=>at,random:()=>0,owner:team("home",0),file:join(dir,"war.json")};
  let arena=createGuildWar(options);
  t.after(()=>{arena.close();rmSync(dir,{recursive:true,force:true});});
  const attacker=user("away");
  at=arena.status().attackersEnterAt;
  const {id}=arena.join(attacker,hero,build(),0);
  const hit=seq=>arena.control(id,{t:"native",seq,life:1,hits:[[0,3000,0]]});
  hit(1);at+=2000;hit(2);
  assert.equal(arena.reinforce("home",true),false);
  arena.reinforce("home",ranks);
  arena.reinforce("home",ranks);
  assert.equal(arena.status().maxMetal,max);
  assert.equal(arena.status().rules.regenPercent,percent);
  const hp=arena.status().metal;
  assert.ok(Math.abs(hp-damaged)<.00001);
  at+=12999;
  assert.equal(arena.status().metal,hp);
  arena.close();
  arena=createGuildWar(options);
  at++;
  assert.equal(arena.status().metal,hp+heal);
  assert.equal(arena.tick().maxMetal,max);
  arena.join(attacker,hero,build(),0,true);
  for(let seq=1;seq<=Math.ceil(max/3000)&&!arena.status().restartAt;seq++){at+=2000;hit(seq);}
  assert.equal(arena.status().holder,"away");
  at+=WAR_RESTART_MS;
  assert.equal(arena.status().metal,METAL_HP);
  assert.equal(arena.status().rules.regenPercent,1);
});

test("a second crystal upgrade stacks with a saved upgrade and survives stale ranks",t=>{
  const dir=mkdtempSync(join(tmpdir(),"war-crystal-"));
  const file=join(dir,"war.json"),options={file,now:()=>0,owner:team("home",0)};
  let arena=createGuildWar(options);
  t.after(()=>{arena.close();rmSync(dir,{recursive:true,force:true});});
  arena.reinforce("home",{crystal_regen:1});
  arena.close();
  const journal=JSON.parse(readFileSync(file,"utf8"));
  journal.crystals=[["home","regen"]]; // Old single-upgrade journal.
  journal.round.hp=METAL_HP/2;
  writeFileSync(file,JSON.stringify(journal));
  arena=createGuildWar(options);
  assert.equal(arena.status().rules.regenPercent,2);
  assert.ok(arena.reinforce("home",{crystal_hp:1,crystal_regen:1}));
  arena.reinforce("home",{crystal_hp:0,crystal_regen:1});
  arena.reinforce("home",{crystal_hp:1,crystal_regen:0});
  assert.equal(arena.status().metal,100100);
  assert.equal(arena.status().rules.regenPercent,2);
});

test("a server-controlled MVP guards only the holder, with no friendly hits, control, or loot",t=>{
  const dir=mkdtempSync(join(tmpdir(),"war-guardian-"));
  let at=0;
  const file=join(dir,"arena.json"),options={file,owner:team("home",0),now:()=>at,random:()=>.5};
  let arena=createGuildWar(options);
  t.after(()=>{arena.close();rmSync(dir,{recursive:true,force:true});});
  const home=commander("leader"),away=commander("invader","away");
  const ready=u=>{
    const {id}=arena.join(u,hero,build(),0,true);
    arena.control(id,{t:"native",seq:1,life:1});
    return id;
  };
  at=arena.status().attackersEnterAt;
  for(const u of [home,away])arena.join(u,hero,build(),0);
  ready(home);ready(away);
  assert.equal(arena.castSkill(away,"guardian"),"holder");
  assert.equal(arena.castSkill(home,"guardian"),"ok");
  const guardian=arena.roster().find(e=>e.guardianGuild);
  assert.equal(guardian.kind,"osiris");
  arena.close();
  const journal=JSON.parse(readFileSync(file));
  // Put both reconnecting players in melee range, on the same tile.
  for(const [,seat] of journal.seats){seat.x=CENTER.x;seat.y=CENTER.y+64;}
  writeFileSync(file,JSON.stringify(journal));
  arena=createGuildWar(options);
  const ally=ready(home),foe=ready(away);
  assert.equal(arena.castSkill(home,"guardian"),"used");
  const mob=state=>state.entities.find(row=>row[0]===guardian.id);
  at+=2500;
  arena.control(ally,{t:"native",seq:2,life:1,hits:[[guardian.id,3000,0,1,2]]});
  const melee=arena.tick();
  assert.equal(mob(melee)[3],guardian.mhp);
  assert.deepEqual(melee.events.filter(e=>e.from===guardian.id).map(e=>e.to),[foe]);
  at+=2600;
  const pulse=arena.tick();
  assert.ok(pulse.events.some(e=>e.kind==="pulse"));
  assert.deepEqual(pulse.events.filter(e=>e.kind==="control"||e.kind==="hurt").map(e=>e.to),[foe,foe]);
  for(let seq=2;seq<20&&arena.roster().some(e=>e.guardianGuild);seq++){
    at+=2000;
    arena.control(foe,{t:"native",seq,life:1,hits:[[guardian.id,3000,0]]});
  }
  const slain=arena.tick();
  assert.equal(mob(slain),undefined);
  assert.ok(slain.events.some(e=>e.kind==="defeated"));
  assert.ok(!slain.events.some(e=>e.kind==="slain"));
  assert.equal(arena.castSkill(home,"guardian"),"used");
  at=HOUR;
  arena.tick();
  assert.equal(arena.skillInfo(home).guardian,true);
});

test("the socket refreshes skill permission at cast time and checks an offline castle owner's crystal",async t=>{
  const {createPartyServer}=await import("../server/party-server.mjs");
  const {WebSocket}=await import("ws");
  const {randomUUID}=await import("node:crypto");
  const {once}=await import("node:events");
  const arena=createGuildWar({now:()=>1000,owner:team("home",0)});
  const actor=commander("seat");
  actor.research.crystal_hp=0;
  const tickets=new Map();
  function issue(user){
    const token=randomUUID();
    tickets.set(token,user);
    return token;
  }
  let clock=0;
  const crystal=async guild=>guild==="home"?{crystal_hp:1,crystal_regen:clock>=30000?1:0}:null;
  const server=createPartyServer({rateNow:()=>clock,guildWar:{arena,crystal,redeem(token){
    const user=tickets.get(token);
    tickets.delete(token);
    return user;
  }}});
  const url=await server.listen();
  t.after(()=>server.close());
  for(let n=0;arena.status().maxMetal===METAL_HP&&n<50;n++)await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(arena.status().maxMetal,200200);
  assert.equal(arena.status().rules.regenPercent,1);
  clock+=30000;
  for(let n=0;arena.status().rules.regenPercent===1&&n<50;n++)await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(arena.status().rules.regenPercent,2);
  const ws=new WebSocket(url.replace("http:","ws:")+"/guild-war/socket",{origin:"http://localhost:8214"});
  await once(ws,"open");
  const send=packet=>ws.send(JSON.stringify(packet));
  async function read(type){
    for(;;){
      const packet=JSON.parse((await once(ws,"message"))[0]);
      if(packet.t===type||packet.t==="error")return packet;
    }
  }
  send({t:"join",v:WAR_PROTOCOL,start:0,profile:hero,build:build(),token:issue(actor)});
  const welcome=await read("welcome");
  assert.equal(welcome.skills.guardian,true);
  send({t:"native",seq:1,life:1});
  const cast=token=>send({t:"skill",skill:"guardian",token,cast_skill:true,research:{guardian:1}});
  // During testing the account service omits guardian, even for a leader.
  // An outdated client must not override that decision or spend the cast.
  cast(issue({...actor,research:{recall:1}}));
  const closed=await read("skills");
  assert.equal(closed.result,"denied");
  assert.deepEqual(closed.skills,{recall:true});
  assert.equal(arena.roster().some(m=>m.guardianGuild),false);
  cast(issue({...actor,cast_skill:false}));
  assert.equal((await read("skills")).result,"denied");
  assert.ok(!arena.roster().some(m=>m.guardianGuild));
  cast(issue(actor));
  assert.equal((await read("skills")).result,"ok");
  assert.ok(arena.roster().some(m=>m.guardianGuild==="home"));
  cast(issue(commander("someone-else")));
  assert.equal((await read("error")).error,"membership");
});

test("capturing removes the old guardian, applies the new holder's crystal and preserves each guild's casts",t=>{
  let at=0;
  const arena=createGuildWar({now:()=>at,random:()=>0,owner:team("home",0)});
  t.after(()=>arena.close());
  const home={...commander("defender"),research:{guardian:1,crystal_regen:1}},away=commander("invader","away");
  function enter(actor){
    const {id,spawn}=arena.join(actor,hero,build(),0);
    arena.control(id,{t:"native",seq:1,life:spawn[6]});
    return {id,life:spawn[6]};
  }
  function capture({id,life},epoch){
    const hits=Math.ceil(arena.status().maxMetal/3000);
    for(let i=0;i<hits;i++){
      at+=2000;
      arena.control(id,{t:"native",seq:i+2,life,hits:[[0,3000,epoch]]});
    }
    assert.ok(arena.status().restartAt);
    assert.equal(arena.roster().some(m=>m.guardianGuild),false);
    at+=WAR_RESTART_MS;
    arena.tick();
  }
  enter(home);
  at=arena.status().attackersEnterAt;
  const invader=enter(away);
  assert.equal(arena.status().maxMetal,METAL_HP);
  assert.equal(arena.castSkill(home,"guardian"),"ok");
  capture(invader,0);
  assert.equal(arena.status().metal,200200);
  assert.equal(arena.status().rules.regenPercent,1);
  enter(away);
  assert.equal(arena.castSkill(away,"guardian"),"ok");
  assert.equal(arena.join(home,hero,build(),0).error,"defender_priority");
  at=arena.status().attackersEnterAt;
  const defender=enter(home);
  at=arena.status().metalProtectedUntil;
  capture(defender,1);
  enter(home);
  assert.equal(arena.status().metal,METAL_HP);
  assert.equal(arena.status().rules.regenPercent,2);
  assert.equal(arena.castSkill(home,"guardian"),"used");
});
