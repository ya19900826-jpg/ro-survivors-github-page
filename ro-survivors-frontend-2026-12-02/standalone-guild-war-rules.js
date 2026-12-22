import {knightsHpFactor} from "./standalone-glast-heim.js";
import {towerSkillSelection} from "./standalone-tower-skills.js";
import {WAR_JOBS,WAR_CARDS,WAR_ACTIONS,WAR_MONSTERS,WAR_VISUALS,WAR_WEAPONS,WAR_DEFENSE,WAR_TALENTS} from "./standalone-guild-war-catalog.js";
export {WAR_JOBS,WAR_CARDS,WAR_ACTIONS,WAR_MONSTERS,WAR_WEAPONS,WAR_TALENTS};

export const HOUR = 3600000;
// prt_throne uses two 32-unit walk cells per terrain tile. Keep the
// battlefield inside the palace, separate from the exterior story map.
export const WAR_STAGE = "prt_castle";
export const WAR_MAP = "prt_throne";
export const CELL = 32;
export const CENTER = Object.freeze({id:0,x:70*CELL,y:50*CELL});
export const HALL = Object.freeze({x0:50*CELL,x1:90*CELL-1,y0:15*CELL,y1:100*CELL-1});
export const WAR_PROTOCOL = 11;
// Siege stats are independent of expedition difficulty and the shared loot pool.
export const WAR_GUARDIANS = Object.freeze({
  orc_hero:{name:"獸人英雄",hp:48000,damage:75,speed:96},
  osiris:{name:"俄塞里斯",hp:42000,damage:72,speed:112},
  baphomet:{name:"巴風特",hp:45000,damage:85,speed:90},
});
export const targetNid = id => id<0 ? -2*id : id*2+1;
export const METAL_HP = 182000;
export const METAL_REGEN = Object.freeze({delayMs:10000,intervalMs:3000,percent:1});
export const METAL_PROTECTION_MS = 30000;
export const WAR_RESTART_MS = 5000;
export const DEFENDER_PRIORITY_MS = 5000;
export const PVP_RATIO = 0.10;
export const RESPAWN = 7000;
export const warRespawnMs = (deaths=1) => Math.min(30000,RESPAWN+3000*Math.max(0,deaths-1));
export const MAX_PERSONAL_LEVELS=5;
export const MAX_EXTRA_CHESTS=2;
export const guaranteedChests=level=>Math.floor(level/5);
export const chestLimit=level=>guaranteedChests(level)+MAX_EXTRA_CHESTS;
// Same requirements as expedition gems. The catalog check compares the
// server-side curve with the native engine without importing it on the server.
export function warXpNext(level){
  const xp=6+level*7+level*level*.8;
  return Math.max(4,Math.ceil(xp*Math.min(1,.35+.65*(level-1)/24)));
}
export const SLOTS = {
  weapon:["武器",4],headgear:["頭飾",2],shield:["盾牌",2],armor:["鎧甲",2],
  garment:["披肩",2],shoes:["鞋子",2],accessory:["飾品一",2],accessory2:["飾品二",2],
};
const {shield,weapon,...otherSlots}=SLOTS;
const TWO_HANDED={weapon,...otherSlots};
const DUAL_WIELD={weapon:["主手",weapon[1]],offhand:["副手",weapon[1]],...otherSlots};
export const cardCapacity=slots=>Object.values(slots).reduce((n,[,count])=>n+count,0);
// A second piece of the same type must keep its own cards across sorting and re-entry.
export const cardType=slot=>slot==="offhand"?"weapon":slot==="accessory2"?"accessory":slot;
export const cardList=(build,slot)=>slot==="offhand"?build.offhandCards:slot==="accessory2"?build.accessory2Cards:build.cards;
export const warCards=build=>[...build.cards,...(build.accessory2Cards??[]),...(build.offhandCards??[])];
// Only call for persisted kits, never to repair an incomplete join packet.
export function restoreWarAccessories(build){
  if(build?.gear&&Object.hasOwn(build.gear,"accessory")&&!Object.hasOwn(build.gear,"accessory2")&&
     !Object.hasOwn(build,"accessory2Cards")){
    build.gear.accessory2=build.gear.accessory===0?1:0;
    build.accessory2Cards=[];
  }
}
// One source for the displayed bonuses and the actual equipment stats.
// Native base defense and flat armor are distinct in the battle engine.
const bonuses={
  power:["攻擊"],matk:["魔法攻擊"],def:["防禦"],armor:["護甲"],maxHp:["生命"],regen:["每秒恢復"],
  haste:["急速",true],critChance:["暴擊",true],damageReduction:["減傷",true],flee:["閃避",true],
  speedMult:["移速",true],damageMult:["傷害",true],areaMult:["範圍",true],
};
function issued(name,stats,hand){
  const effects=Object.entries(stats).map(([key,n])=>{
    const [label,percent]=bonuses[key];
    return label+" "+(n>0?"+":"")+(percent?Math.round(n*100)+"%":n);
  });
  return [name,[hand,...effects].filter(Boolean).join(" · "),stats];
}
function pieces(slot,entries){
  return entries.map(([name,stats])=>issued(name,{def:WAR_DEFENSE[slot],...stats}));
}
const accessories=[issued("雙獅徽章",{critChance:.08}),issued("星紋指環",{areaMult:.12})];
export const STANDARD = {
  weapon:Object.values(WAR_WEAPONS).map(({name,atk,matk,twoHanded})=>
    issued("制式"+name,matk?{power:atk,matk}:{power:atk},twoHanded?"雙手":"單手")),
  headgear:pieces("headgear",[["騎兵頭盔",{maxHp:80}],["戰術頭巾",{haste:.06}],
    ["斥候護額",{maxHp:80,critChance:.01}],["法術頭冠",{haste:.04,critChance:.02}]]),
  shield:pieces("shield",[["守衛圓盾",{damageReduction:.06}],["斥候小盾",{flee:.06}]]),
  armor:pieces("armor",[["守城重甲",{maxHp:180,speedMult:-.05}],["突擊輕甲",{damageMult:.07}],
    ["遊擊皮甲",{maxHp:120,speedMult:.01}],["守護法袍",{maxHp:120,damageReduction:.01}]]),
  garment:pieces("garment",[["守衛披風",{regen:4}],["風行斗篷",{speedMult:.08}]]),
  shoes:pieces("shoes",[["鋼鐵戰靴",{armor:5}],["追擊短靴",{speedMult:.07}],
    ["斥候長靴",{armor:5.4}],["施法長靴",{armor:5,speedMult:.01}]]),
  accessory:accessories,accessory2:accessories,
};
// This display equipment is only used to load sprite sheets. Never pass it
// to the combat loadout or grant the talents shown by a mount or falcon.
export function warAppearance(job, look, {weapon:weaponIndex,offhand}) {
  const {gender,hair,hairColor,cloth}=look;
  const source=look.equip ?? {};
  const issued=WAR_WEAPONS[weaponIndex];
  const equip={
    weapon:WAR_VISUALS.weapon[weaponIndex].includes(source.weapon) ? source.weapon : issued.id,
  };
  if(offhand!==undefined){
    equip.weapon=issued.id;
    equip.offhand=WAR_WEAPONS[offhand].id;
  }else if(!issued.twoHanded && look.hideShield!==true){
    equip.shield=WAR_VISUALS.shield.includes(source.shield) ? source.shield : 2101;
  }
  for(const slot of ["headTop","headMid","headLow"]) {
    if(WAR_VISUALS.headgear.includes(source[slot]))equip[slot]=source[slot];
  }
  if(WAR_VISUALS.cartJobs.includes(job) && Number.isInteger(source.cart) &&
      source.cart>=0 && source.cart<WAR_VISUALS.cartCount) equip.cart=source.cart;
  if(job==="hunter" && source.falcon===true)equip.falcon=true;
  const result={job,gender,hair,hairColor,cloth,equip};
  if(look.advancedOutfit===true)result.advancedOutfit=true;
  if((job==="knight" || job==="crusader") && look.peco===true)result.peco=true;
  return result;
}

// The same role-specific variant index is used for headgear, armor and boots.
// Variant 1 is the common alternative for each of these slots.
const HEAVY=0, SCOUT=2, CASTER=3;
function armorSet(job){
  const base=WAR_JOBS[job].base??job;
  if(["swordsman","merchant"].includes(base))return HEAVY;
  if(base==="mage"||["soul_linker","acolyte","priest"].includes(job))return CASTER;
  return SCOUT;
}
export function gearOptions(job,slot,gender,mainHand){
  if(slot==="offhand"){
    if(!WAR_WEAPONS[mainHand]?.offhand?.includes(job))return [];
    return gearOptions(job,"weapon",gender).filter(i=>WAR_WEAPONS[i].offhand?.includes(job));
  }
  if(slot==="weapon")return [...STANDARD.weapon.keys()].filter(i=>{
    const w=WAR_WEAPONS[i];
    return w.jobs.includes(job)&&(!w.gender||w.gender===gender);
  });
  if(["headgear","armor","shoes"].includes(slot))return [armorSet(job),1];
  return [...STANDARD[slot].keys()];
}
export function warSlots({weapon,offhand}){
  if(WAR_WEAPONS[weapon].twoHanded)return TWO_HANDED;
  return offhand!==undefined?DUAL_WIELD:SLOTS;
}
export function skillFits(id,weapon,offhand){
  const action=WAR_ACTIONS[id],w=WAR_WEAPONS[weapon];
  return !(action.shield&&(w.twoHanded||offhand!==undefined))&&(!action.weapons||action.weapons.includes(w.id));
}
export function equipOffhand(build,slot,index,catalog=WAR_CARDS){
  if(slot!=="shield"){
    delete build.gear.shield;
    build.cards=build.cards.filter(id=>catalog[id].slot!=="shield");
  }
  if(slot==="offhand"){
    build.gear.offhand=index;
    build.offhandCards??=[];
  }else{
    delete build.gear.offhand;
    delete build.offhandCards;
    if(slot==="shield")build.gear.shield=index;
  }
}
export function equipWeapon(build,weapon,catalog=WAR_CARDS){
  build.gear.weapon=weapon;
  if(WAR_WEAPONS[weapon].twoHanded)equipOffhand(build,null,undefined,catalog);
  else if(!WAR_WEAPONS[weapon].offhand||build.gear.offhand===undefined)equipOffhand(build,"shield",build.gear.shield??0,catalog);
}
export function freshBuild(job) {
  const def=WAR_JOBS[job], weapon=Object.values(WAR_WEAPONS).findIndex(w=>w.id===def.weapon);
  const gear={weapon};
  for(const slot of Object.keys(warSlots(gear)))if(slot!=="weapon")gear[slot]=gearOptions(job,slot)[0];
  if(gear.armor===SCOUT)Object.assign(gear,{headgear:1,armor:1,garment:1,shoes:1});
  if(gear.armor===CASTER)Object.assign(gear,{headgear:1,accessory:1});
  gear.accessory2=gear.accessory===0?1:0;
  return {skills:[],gear,cards:[],accessory2Cards:[],talents:{},spec:null};
}

// The game bundle stays out of the server. Use its exported branch thresholds,
// prerequisite ranks and mutually exclusive paths to check the final tree.
export function validWarTalents(job,talents,spec,gender,{advancedJob,secondarySpec}={}){
  const def=WAR_JOBS[job];
  if(!def||!talents||typeof talents!=="object"||Array.isArray(talents)||
     (spec!==null&&(!def.base||![0,1,2].includes(spec))))return false;
  if(advancedJob!=null&&(!["m","f"].includes(gender)||def.advancements?.[gender]!==advancedJob))return false;
  if(secondarySpec!=null&&(!advancedJob||spec===null||secondarySpec===spec||![0,1,2].includes(secondarySpec)))return false;
  const limit=advancedJob?def.advancedPoints:def.points;
  const totals={},paths=new Map(),entries=Object.entries(talents);
  for(const [id,rank] of entries){
    if(!Object.hasOwn(WAR_TALENTS,id))return false;
    const t=WAR_TALENTS[id];
    if((t.gender&&t.gender!==gender)||(t.job!==job&&t.job!==def.base)||
       (def.base&&t.job===job&&spec!==t.branch&&secondarySpec!==t.branch)||
       !Number.isInteger(rank)||rank<1||rank>t.max)return false;
    totals[t.job]=(totals[t.job]??0)+rank;
    if(totals[t.job]>(t.job===job?limit:WAR_JOBS[t.job].points))return false;
    for(const req of [t.req,t.req2])if(req&&talents[req]!==WAR_TALENTS[req].max)return false;
    if(t.path){
      const group=t.job+"."+t.branch+"."+t.path.slice(0,t.path.lastIndexOf("."));
      if(paths.has(group)&&paths.get(group)!==t.path)return false;
      paths.set(group,t.path);
    }
  }
  for(const [id] of entries){
    const t=WAR_TALENTS[id];
    let before=0;
    for(const [key,n] of entries){
      const a=WAR_TALENTS[key];
      if(a.job===t.job&&a.branch===t.branch&&a.row<t.row)before+=n;
    }
    if(before<t.points)return false;
  }
  return true;
}
// Ordinary starter-pool skills do not require a learn node. Every other
// spell needs its own learned node, including each advanced mastery.
export function warSkillPool(job,{gear,talents,spec,secondarySpec},gender){
  return WAR_JOBS[job].skills.filter(id=>{
    if(!skillFits(id,gear.weapon,gear.offhand))return false;
    const key=WAR_ACTIONS[id].talent;
    if(!key)return true;
    const node=WAR_TALENTS[key];
    return talents[key]>0&&(!node.gender||node.gender===gender)&&
      (!WAR_JOBS[node.job].base||spec===node.branch||secondarySpec===node.branch);
  });
}
export function warSkillSelection(job,build,gender){
  const starts=[];
  // Use the same canonical order as the server's locked talent map.
  for(const id of Object.keys(build.talents).sort()){
    const t=WAR_TALENTS[id];
    if(t.start&&build.talents[id]>0&&(!t.startShield||build.gear.shield!==undefined))starts.push(t.start);
  }
  return towerSkillSelection(warSkillPool(job,build,gender),starts,build.skills,WAR_JOBS[job].limit);
}
// Only manual choices cross the wire. The server always derives the fixed slots.
export function warDraft(job, input, gender, catalog=WAR_CARDS) {
  if (!Object.hasOwn(WAR_JOBS,job) || !input || Object.keys(input).some(k=>!["skills","gear","cards","offhandCards","accessory2Cards","talents","spec","advancedJob","secondarySpec"].includes(k))) return null;
  const {skills,gear,cards,offhandCards,accessory2Cards,talents,spec,advancedJob,secondarySpec}=input, def=WAR_JOBS[job];
  if(!validWarTalents(job,talents,spec,gender,input))return null;
  if(!gear||Array.isArray(gear)||!Number.isInteger(gear.weapon)||!WAR_WEAPONS[gear.weapon])return null;
  const slots=warSlots(gear);
  if(Object.keys(gear).length!==Object.keys(slots).length||
     Object.keys(slots).some(k=>!Object.hasOwn(gear,k)||!gearOptions(job,k,gender,gear.weapon).includes(gear[k])))return null;
  if (!Array.isArray(skills) || skills.length>def.limit ||
      warSkillSelection(job,input,gender).chosen.length!==skills.length) return null;
  if(!Array.isArray(cards)||cards.length>cardCapacity(slots))return null;
  for(const key of ["offhand","accessory2"]){
    const ids=cardList(input,key);
    if(!slots[key]){
      if(ids!==undefined)return null;
    }else if(!Array.isArray(ids)||ids.length>slots[key][1]||
      ids.some(id=>!Number.isSafeInteger(id)||catalog[id]?.slot!==cardType(key)))return null;
  }
  const all=warCards(input);
  if(all.length>cardCapacity(slots)||new Set(all).size!==all.length)return null;
  const counts={};
  for(const id of cards){
    if(!Number.isSafeInteger(id)||!Object.hasOwn(catalog,id))return null;
    const key=catalog[id].slot;
    counts[key]=(counts[key]??0)+1;
    if(!slots[key]||counts[key]>slots[key][1])return null;
  }
  return {skills:[...skills],gear:Object.fromEntries(Object.keys(slots).map(k=>[k,gear[k]])),
    cards:[...cards],accessory2Cards:[...accessory2Cards],...slots.offhand?{offhandCards:[...offhandCards]}:{},talents:Object.fromEntries(Object.entries(talents).sort()),spec,
    ...advancedJob?{advancedJob}:{},...secondarySpec!=null?{secondarySpec}:{}};
}
export function warBuild(job,input,gender,catalog=WAR_CARDS) {
  const build=warDraft(job,input,gender,catalog);
  if(!build)return null;
  build.cards.sort((a,b)=>a-b);
  build.offhandCards?.sort((a,b)=>a-b);
  build.accessory2Cards.sort((a,b)=>a-b);
  return build;
}
export function warStats(job,build,catalog=WAR_CARDS) {
  const s={};
  const add = values=>{for (const [key,n] of Object.entries(values)) s[key]=(s[key]??0)+n;};
  for (const [slot,variant] of Object.entries(build.gear)) add(STANDARD[slot==="offhand"?"weapon":slot][variant][2]);
  for (const id of warCards(build)) add(catalog[id].stats);
  if (s.rideword && ["acolyte","priest","monk"].includes(job)) add({int:1,armor:1});
  for(const [id,rank] of Object.entries(build.talents)){
    const hp=WAR_TALENTS[id].hp?.[rank-1];
    if(hp)add({maxHp:hp[0],maxHpPct:hp[1]});
  }
  const mhp=Math.round((1000+(s.maxHp??0)+12*(s.vit??0))*(1+(s.maxHpPct??0)+(s.alarmHp??0))*knightsHpFactor(s));
  return {...s,mhp,attack:100+(s.power??0)+2*(s.str??0)+2*(s.dex??0),
    speed:180*(1+(s.speedMult??0)+.01*(s.agi??0)),magic:1+(s.matk??0)/100+(s.timeholderMatk??0)+.02*(s.int??0),
    haste:1+(s.haste??0)+.01*(s.agi??0)};
}
