import {drops,quality,slots,filters,tags,upgrades} from "./standalone-guild-war-rewards.js";

// Independent native run RNG per hand. Both peers reconstruct the same choices
// from the seat seed and prior picks. Only a hand index and a slot cross the wire.
function stream(seed,index){
  let a=2654435769,b=608135816,c=3084996962^(seed+Math.imul(index,0x9e3779b9)),d=1;
  function roll(){
    const result=(a+b+(++d))|0;
    a=b^(b>>>9);b=(c+(c<<3))|0;c=((c<<21|c>>>11)+result)|0;
    return (result>>>0)/4294967296;
  }
  for(let i=0;i<15;i++)roll();
  return roll;
}
function rarity(roll,discovery=0){
  const weights=quality.map(([weight],i)=>weight*(1+discovery/(1+discovery))**i);
  let n=roll()*weights.reduce((sum,w)=>sum+w,0);
  return Math.max(0,weights.findIndex(w=>(n-=w)<0));
}
export function chestHand(seed,index,kit,owned){
  const roll=stream(seed,index),available=[...slots],cards=[];
  const has=tag=>kit.some(id=>tags[id]?.includes(tag));
  const omit=new Set([...filters.dot,...tags[kit[0]]?.includes("melee")?[]:filters.melee,
    ...has("cast")?[]:filters.cast,
    ...has("physical")||has("hybrid")||kit.some(id=>["potion_pitcher","chemical_protection","enchant_poison","auto_guard"].includes(id))?[]:filters.str,
    ...has("magic")||has("hybrid")||kit.some(id=>["blessing","kaupe","kaahi","hindsight"].includes(id))?[]:filters.int]);
  while(cards.length<3&&available.length){
    const slot=available.splice(Math.floor(roll()*available.length),1)[0];
    const existing=owned[slot];
    const options=existing?[existing.item]:Object.keys(drops).filter(id=>drops[id].slot===slot&&!omit.has(id));
    if(!options.length)continue;
    const item=options[Math.floor(roll()*options.length)],def=drops[item];
    const q=rarity(roll,lootStats(owned).discovery??0);
    const value=def.range[0]+(def.range[1]-def.range[0])*q/4;
    cards.push({slot,item,quality:q,value:def.unit?Math.round(value):value,refine:existing?.vals.length??0});
  }
  return cards;
}
export function addChest(owned,card){
  (owned[card.slot]??={item:card.item,vals:[]}).vals.push(card.value);
}
export function lootStats(owned){
  const stats={};
  for(const {item,vals} of Object.values(owned)){
    const def=drops[item];
    const total=def.stack?1-vals.reduce((n,v)=>n*(1-v),1):vals.reduce((n,v)=>n+v,0);
    for(const [k,v] of Object.entries(def.stats))stats[k]=(stats[k]??0)+v*total;
  }
  return stats;
}

const increments={dmg:.2,cd:.06,area:.12,reach:.12,count:1,targets:1,duration:.25};
const limits={area:2,reach:2,count:10,targets:4,duration:4};
export function levelHand(seed,index,kit,levels){
  const roll=stream(seed^0x72b518ef,index),pool=[...kit],cards=[];
  while(cards.length<3&&pool.length){
    const id=pool.splice(Math.floor(roll()*pool.length),1)[0],prior=levels[id]??{};
    const options=upgrades[id].filter(k=>(prior[k]??0)<(limits[k]??Infinity));
    if(!options.length)continue;
    const aspect=options[Math.floor(roll()*options.length)],q=rarity(roll);
    const amount=["count","targets"].includes(aspect)?1+Number(q>=3)+Number(q>=4):increments[aspect]*quality[q][1];
    const room=(limits[aspect]??Infinity)-(prior[aspect]??0);
    cards.push({id,rank:(prior.rank??1)+1,isNew:false,rarity:q,upgrade:{aspect,rarity:q,amount:Math.min(room,amount)}});
  }
  return cards;
}
export function addLevel(levels,{id,rank,upgrade:{aspect,amount}}){
  const row=levels[id]??={};
  row[aspect]=(row[aspect]??0)+amount;
  row.rank=rank;
}
