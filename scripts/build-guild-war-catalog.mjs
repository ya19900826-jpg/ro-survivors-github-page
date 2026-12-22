// Produce data only. The battle service must not execute the browser bundle.
import {writeFile, readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {advancedSkillsFor,registerAdvancedTalents} from "../ro-survivors-frontend-2026-12-02/standalone-advanced-skills.js";
import {glastAdvancement} from "../ro-survivors-frontend-2026-12-02/standalone-glast-heim-story.js";
const root = new URL("../ro-survivors-frontend-2026-12-02/", import.meta.url);
const target = new URL("standalone-guild-war-catalog.js",root);
globalThis.document={createElement:()=>({relList:{supports:()=>true},getContext:()=>({})}),addEventListener(){},querySelectorAll:()=>[]};
globalThis.window={addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})};
globalThis.localStorage={getItem(){},setItem(){}};
globalThis.location=new URL("http://localhost/");
const {c5:stages, cH:tile, bG:cards, bw:monsters, J:first,c:second, g:skills, d:talents, f2:pool, eI:slots,eJ:xpNext,
  bg:items, bS:costumes, bM:cartJobs, bV:itemJobs, bf:twoHanded, eM:basic, ct:starter, cy:caps, talentRowRequirement,
  equipmentBaseStats,offhandTypes} =
  await import(new URL("build/soul_linker-JI7_ZzFw.js",root));

const jobs={}, actions={}, sockets={}, mobs={}, nodes={};
const neutral = data => new Proxy(data,{get:(o,k)=>Object.hasOwn(o,k)?o[k]:0});
// Keep existing wire indices. For each class use the first legal representative
// of a weapon type, including non-starter items with broader class permissions.
const issued=new Set();
const weapons=[
  [1101,"長劍"],[1701,"弩弓"],[1601,"法杖"],[1201,"短劍"],[1501,"戰鎚"],
  [1301,"戰斧"],[1803,"拳套"],[13101,"手槍"],[13301,"風魔手裏劍"],
  [1402,"長槍"],[1117,"雙手劍"],[1452,"雙手長槍"],[1351,"雙手斧"],
  [1252,"拳刃"],[1550,"魔法書"],[1901,"樂器"],[1950,"長鞭"],
  [1110,"單手劍"],[1202,"短劍"],[1302,"戰斧"],[1502,"戰鎚"],
  [1104,"單手劍"],[13150,"步槍"],[13156,"霰彈槍"],
].map(([id,name])=>{
  const item=items[id], attack=basic(item.wtype);
  if(!skills[attack]||attack==="atk_fist")throw Error("Unknown attack for "+id);
  const jobs=itemJobs(item).filter(job=>{
    const key=[job,item.gender,item.wtype].join("/");
    if(issued.has(key))return false;
    issued.add(key);
    return true;
  });
  if(!jobs.length)throw Error("Redundant issued weapon "+id);
  const offhand=jobs.filter(job=>offhandTypes[job]?.includes(item.wtype));
  const {atk,matk}=equipmentBaseStats(item,1,0);
  return {id,name,attack,jobs,gender:item.gender,twoHanded:twoHanded(item)||undefined,
    offhand:offhand.length?offhand:undefined,atk:Math.round(atk),matk:Math.round(matk)};
});
const defense=Object.fromEntries(["headgear","shield","armor","garment","shoes"].map(slot=>
  [slot,equipmentBaseStats({slot:slot==="headgear"?"head_top":slot},1,0).def]));
// A new weapon family in the native registry must not silently disappear
// from siege play. Check both gender-specific performer pools as well.
const nativeWeapons=Object.values(items).filter(item=>item.slot==="weapon");
for(const {id:job} of [...first,...second])for(const gender of ["m","f"]){
  const fits=item=>!item.gender||item.gender===gender;
  const types=new Set(nativeWeapons.filter(w=>fits(w)&&itemJobs(w).includes(job)).map(w=>w.wtype));
  const available=weapons.filter(w=>fits(w)&&w.jobs.includes(job));
  for(const w of available)if(!types.delete(items[w.id].wtype))throw Error("Unexpected weapon "+job+" "+w.id);
  if(types.size)throw Error("Missing weapon types for "+job+" "+gender+": "+[...types].join(", "));
}
// Only renderable IDs cross the wire. A costume cannot change the issued
// weapon's type. Some head sprites are cosmetics with no combat item at all.
const {equipment,carts}=JSON.parse(await readFile(new URL("assets/manifest.json",root),"utf8"));
const skins=slot=>Object.values(costumes).filter(item=>item.slot===slot);
const visuals={
  headgear:Object.keys(equipment.headgear).map(Number),
  weapon:weapons.map(({id})=>skins("weapon").filter(item=>item.wtype===items[id].wtype).map(item=>item.id)),
  shield:skins("shield").map(item=>item.id),
  cartJobs:[...cartJobs],cartCount:carts.length,
};

const preferred={assassin:1252,monk:1803,taekwon:1803,star_gladiator:1803,sage:1550,priest:1601};
// The browser registers these after loading the main bundle. Read the same
// routes here, including the two different performer trees.
const advanced=new Map(),unlock=new Map();
for(const {id:job} of second){
  for(const gender of ["m","f"]){
    const hero={job,look:{gender}};
    hero.advancedJob=glastAdvancement(hero)?.id;
    for(const skill of advancedSkillsFor(hero)){
      advanced.set(skill.id,{...skill,gender:advanced.has(skill.id)?undefined:gender});
    }
  }
}
registerAdvancedTalents(talents,second,(_,zh)=>zh);
for(const t of Object.values(talents)){
  if(t.learn)unlock.set(t.learn,t.id);
  if(t.advanced){
    const skill=advanced.get(t.mod.skill);
    if(!skill||skill.branch!==t.branch)throw Error("Invalid advanced node "+t.id);
    unlock.set(skill.id,t.id);
    nodes[t.id]={job:t.job,branch:t.branch,row:t.row,max:t.maxRank,points:0,gender:skill.gender,advanced:true};
    continue;
  }
  // HP is shared with the preparation screen. Combat modifiers are compiled separately.
  const hp=[];
  for(let rank=1;rank<=t.maxRank;rank++){
    const stats=neutral({ext:neutral({})});
    t.stat?.(stats,rank);
    if(stats.maxHp||stats.maxHpPct)hp.push([stats.maxHp,stats.maxHpPct]);
  }
  if(hp.length&&(hp.length!==t.maxRank||t.weapons||t.needsShield))throw Error("Review HP talent "+t.id);
  if(t.start&&(!skills[t.start.skill]?.create||t.start.level!==1||t.weapons))throw Error("Review start talent "+t.id);
  nodes[t.id]={job:t.job,branch:t.branch,row:t.row,max:t.maxRank,
    start:t.start?.skill,startShield:t.start&&t.needsShield||undefined,
    points:talentRowRequirement(t.job,t.branch,t.row),req:t.req,req2:t.req2,path:t.path,hp:hp.length?hp:undefined};
}
const poolIds=new Set(stages.prt_castle.waves.flatMap(wave=>wave.pool));
poolIds.add("skel_soldier");
for (const id of poolIds) {
  const {hp,damage,speed,radius,exp}=monsters[id];
  mobs[id]={hp,damage,speed,radius,exp};
}
if(process.argv.includes("--check")){
  const {warXpNext}=await import(new URL("standalone-guild-war-rules.js",root));
  for(let level=1;level<=200;level++)if(warXpNext(level)!==xpNext(level))throw Error("Update the guild war XP curve");
}
if(tile!==64)throw Error("Update the throne-room walk grid for the new tile size.");
for(const job of [...first,...second]) {
  const learned=[...unlock].filter(([,id])=>nodes[id].job===job.id).map(([skill])=>skill);
  const ids=[...new Set([...pool(job.id).map(s=>s.id),...learned])];
  if(!ids.includes(job.start)) throw Error(job.id);
  const weapon=preferred[job.id]??(starter[job.id]??starter[job.base]).find(id=>items[id].slot==="weapon");
  if(!weapons.some(w=>w.id===weapon&&w.jobs.includes(job.id)))throw Error("Missing weapon for "+job.id);
  jobs[job.id]={base:job.base,points:caps[job.rank??1],weapon,start:job.start,limit:slots(job.rank),skills:ids};
  const route=gender=>glastAdvancement({job:job.id,look:{gender}})?.id;
  if(route("m"))Object.assign(jobs[job.id],{advancedPoints:caps[3],advancements:{m:route("m"),f:route("f")}});
  for(const id of ids){
    const talent=unlock.get(id),promoted=advanced.get(id);
    if(promoted){
      actions[id]={type:promoted.type,cd:promoted.cooldown,element:promoted.tags.at(-1),
        magic:promoted.tags.includes("magic")||undefined,melee:promoted.tags.includes("melee")||undefined,talent};
      continue;
    }
    const skill=skills[id], weapon=skill.create();
    let cd;
    try { cd=weapon.cooldown(); } catch { cd=weapon.cdBase; }
    actions[id]={type:skill.type,cd:Number(cd)||5,talent,
      element:weapon.element||"neutral",magic:skill.tags?.includes("magic")||undefined,
      melee:skill.tags?.includes("melee")||undefined,shield:skill.needsShield,
      weapons:skill.weapons&&weapons.filter(w=>skill.weapons.includes(items[w.id].wtype)).map(w=>w.id)};
  }
}
// The two prize variants are temporary/expired versions of the same Baphomet
// card. Only its ordinary form belongs in the permanent, one-of-each pool.
for(const c of Object.values(cards)){
  if([94147,94148].includes(c.id))continue;
  const s=neutral({ext:neutral({})});
  for(const b of c.bonuses)b.apply(s,1);
  const {ext,...base}=s;
  const stats={...base,...ext};
  if(!Object.values(stats).every(Number.isFinite))throw Error(String(c.id));
  sockets[c.id]={slot:c.compound,mvp:monsters[c.monster]?.boss==="mvp"||undefined,stats};
}
function table(name,values){
  return "export const "+name+" = {\n"+Object.entries(values).map(([key,row])=>"  "+JSON.stringify(key)+": "+JSON.stringify(row)+",").join("\n")+"\n};\n";
}
const body="// Generated by scripts/build-guild-war-catalog.mjs from the game registries.\n"+
  table("WAR_VISUALS",visuals)+
  table("WAR_JOBS",jobs)+table("WAR_WEAPONS",weapons)+table("WAR_DEFENSE",defense)+table("WAR_TALENTS",nodes)+
  table("WAR_ACTIONS",actions)+table("WAR_CARDS",sockets)+table("WAR_MONSTERS",mobs);
if(process.argv.includes("--check")){
  if(await readFile(target,"utf8")!==body)throw Error("Refresh "+ fileURLToPath(target));
} else await writeFile(target,body);
// Publish the same card definitions as data, without executable game code.
const {WAR_PROTOCOL}=await import(new URL("standalone-guild-war-rules.js",root));
const feed=new URL("standalone-guild-war-cards.json",root);
const json=JSON.stringify({schema:1,protocol:WAR_PROTOCOL,cards:sockets},null,2)+"\n";
if(process.argv.includes("--check")){
  if(await readFile(feed,"utf8")!==json)throw Error("Refresh "+fileURLToPath(feed));
}else await writeFile(feed,json);
console.log(Object.keys(jobs).length,"jobs,",Object.keys(actions).length,"skills,",Object.keys(sockets).length,"card types");

// Keep server-only combat coefficients out of the browser catalog.
const {combatData}=await import("./guild-war-combat-data.mjs");
const registry=await import(new URL("build/soul_linker-JI7_ZzFw.js",root));
const combat=combatData({skills,actions,advanced,weapons,talents,items,neutral,first,second,registry});
const header="// Generated by scripts/build-guild-war-catalog.mjs.\n";
for(const [path,source] of [
  ["../server/guild-war-data.mjs",table("profiles",combat.profiles)+table("modifiers",combat.modifiers)+table("classes",combat.jobs)],
  ["standalone-guild-war-rewards.js",Object.entries(combat.loot).map(([name,data])=>Array.isArray(data)?
    "export const "+name+" = "+JSON.stringify(data)+";\n":table(name,data)).join("")],
]){
  const file=new URL(path,root);
  if(process.argv.includes("--check")){
    if(await readFile(file,"utf8")!==header+source)throw Error("Refresh "+fileURLToPath(file));
  }else await writeFile(file,header+source);
}
