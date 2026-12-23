// Combat is driven by the arena clock. Only an equipped action ID and an
// optional target are inputs. Positions, ranks, stats, procs and HP live here.
import {profiles,modifiers,classes} from "./guild-war-data.mjs";
import {WAR_WEAPONS,warXpNext,MAX_PERSONAL_LEVELS,targetNid} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";
import {chestHand,addChest,lootStats,levelHand,addLevel} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rolls.js";
import {magicWarded,wizardFireFactor} from "../ro-survivors-frontend-2026-12-02/standalone-abyss-lake.js";

const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const basic=p=>WAR_WEAPONS[p.build.gear.weapon].attack;
const kit=p=>[basic(p),...p.skills];
const alive=p=>p.ready&&!p.offline&&p.hp>0;
const sum=(out,src,scale=1)=>{
  for(const [k,v] of Object.entries(src??{}))out[k]=(out[k]??0)+v*scale;
};
const diminish=(value,start,end)=>value<=start?value:start+(value-start)/(1+(value-start)/(end-start));
const attr=v=>v<=50?v:50+20*(Math.sqrt(1+(v-50)/10)-1);
const power=(n,rank)=>(1+.045*(n/15.46)**2)*(rank===2?1.25:1);
function buff(p,key,at){
  let best=0;
  for(const b of Object.values(p.effects??{}))if(b.until>at&&b[key]>best)best=b[key];
  return best;
}
const put=(p,id,at,seconds,values)=>{(p.effects??={})[id]={...values,from:at,until:at+seconds*1000};};
function spend(p,id,key,at){
  const effect=p.effects[id];
  if(!(effect?.until>at&&effect[key]>0))return false;
  effect[key]--;
  return true;
}

// Rebuild derived state from the validated loadout and the server's pick log.
// Do not serialize derived tables or send private builds to other seats.
const stats=new WeakMap();
function rebuild(p){
  const s={...p.stats},mods={};
  const weapon=WAR_WEAPONS[p.build.gear.weapon].id;
  for(const [id,rank] of Object.entries(p.build.talents)){
    const t=modifiers[id];
    if(!t||(t.weapons&&!t.weapons.includes(weapon))||(t.shield&&p.build.gear.shield===undefined))continue;
    sum(s,t.stats?.[rank-1]);
    if(t.skill)sum(mods[t.skill]??={},t.per,rank);
  }
  const items=lootStats(p.loot);
  sum(s,items);
  const job=classes[p.look.job];
  const str=attr(30+(s.str??0)),dex=attr(30+(s.dex??0)),int=attr(30+(s.int??0));
  const agi=30+(s.agi??0),luk=30+(s.luk??0),vit=30+(s.vit??0);
  const atk=p.stats.attack,matk=(100+(s.matk??0)+3*int)*(1+(s.timeholderMatk??0));
  const ranged=atk+str+3*dex;
  const powers={melee:power(atk+3*str,job.rank)*(1+(s.powerMelee??0)),
    ranged:power(ranged,job.rank)*(1+(s.powerRanged??0)),
    magic:power(matk,job.rank)*(1+(s.powerMagic??0)),
    hybrid:power(ranged+matk,job.rank)*(1+(s.hybridDmg??0))};
  s.armor=(s.armor??0)+job.armor;
  s.regen=(s.regen??0)+vit*.1;
  s.flee=Math.min(.5,(s.flee??0)+agi*.002+luk*.001);
  s.critChance=(s.critChance??0)+.03+luk*.003;
  s.haste=Math.max(0,s.haste-1-.01*(p.stats.agi??0))+agi*(1/.6-1)/99;
  s.doubleChance=(s.doubleChance??0)+dex*.001+luk*.0005;
  s.potion=1+vit*.02+(s.potionMult??0);
  s.hpScale=(1+(items.hpRatio??0)+(items.flatHp??0)/job.hp)*(1+.02*vit)/(1+.02*(vit-(items.vit??0)));
  stats.set(p,{s,mods,powers,matk,dex});
}
export function prepareCombat(p,at,changed){
  p.cooldowns??={};
  p.effects??={};
  p.bonus??=0;p.personalXP??=0;
  if(changed){
    p.effects={};
    p.training=[];
    p.deity=null;
  }
  p.training??=[];
  p.loot={};p.levels={};
  for(const [i,pick] of p.picks.entries()){
    const card=chestHand(p.rollSeed,i,p.rollKit??kit(p),p.loot)[pick];
    if(card)addChest(p.loot,card);
  }
  for(const [i,pick] of p.training.entries()){
    const card=levelHand(p.rollSeed,i,kit(p),p.levels)[pick];
    if(card)addLevel(p.levels,card);
  }
  p.regenAt=at;
  if(!(p.regen5At>at))p.regen5At=at+5000;
  for(const [id,field] of Object.entries(p.fields)){
    if(field.until<=at)delete p.fields[id];
    else if(field.next<=at)field.next=at+field.tick;
  }
  rebuild(p);
}
export function combatProgress(p){
  return {bonus:p.bonus,personalXP:p.personalXP,training:[...p.training],deity:p.deity,
    kit:kit(p),cooldowns:{...p.cooldowns}};
}
export function gainPersonal(p,amount,level){
  if(p.bonus>=MAX_PERSONAL_LEVELS)return;
  const {s}=stats.get(p);
  p.personalXP+=amount*(1+(s.expMult??0));
  while(p.bonus<MAX_PERSONAL_LEVELS&&p.personalXP>=warXpNext(level+p.bonus)){
    p.personalXP-=warXpNext(level+p.bonus);
    p.bonus++;
  }
  if(p.bonus===MAX_PERSONAL_LEVELS)p.personalXP=0;
}
export function pickLoot(p,index,choice){
  addChest(p.loot,chestHand(p.rollSeed,index,p.rollKit??kit(p),p.loot)[choice]);
  rebuild(p);
}
export function train(p,level,index,choice){
  if(!Number.isSafeInteger(index)||index<0||index>=level+p.bonus-1||index>p.training.length||
      !Number.isInteger(choice)||choice<0||choice>2)return false;
  if(index<p.training.length)return p.training[index]===choice;
  const card=levelHand(p.rollSeed,index,kit(p),p.levels)[choice];
  if(!card)return false;
  addLevel(p.levels,card);p.training.push(choice);
  return true;
}
function skillMods(p,id,level){
  const up=p.levels[id]??{},m={...stats.get(p).mods[id]};
  sum(m,{...up,dmg:diminish(up.dmg??0,2,4),cd:diminish(up.cd??0,.5,1.2)});
  if(p.deity===id)m.dmg=(m.dmg??0)+.1*Math.max(0,Math.floor((level+p.bonus)/10)-1);
  return m;
}
function cooldown(p,a,m,at){
  const {s,dex}=stats.get(p);
  const haste=s.haste+(m.cd??0)+buff(p,"haste",at)/100;
  const cd=a.cd/(1+haste)/(a.basic?1+(s.basicAttackSpeed??0):1);
  const cast=(a.cast??0)*Math.max(0,1-dex/(a.radius?150:100))/(1+(s.castHaste??0)+(m.cast??0)+buff(p,"castHaste",at));
  return Math.ceil(1000*Math.max(.12,cd+cast));
}
function outgoing(p,id,a,m,target,level,at,random){
  const {s,powers}=stats.get(p);
  const strength=a.basic?Math.sqrt(powers[a.school]):powers[a.school];
  let scale=(1+(s.damageMult??0))*(1+.03*(level+p.bonus-1))*(1+(m.dmg??0));
  scale*=1+buff(p,"damage",at);
  scale*=1+buff(p,"blessing",at);
  if(p.hp<p.mhp*.4)scale*=1+(s.lowHpDamage??0);
  if(a.radius)scale*=1+(s.areaSkillDmg??0);
  scale*=wizardFireFactor(s,id);
  if(target.elite||target.guardianGuild)scale*=1+(s.bossEliteMult??0);
  if(target.guardianGuild)scale*=1+((a.school==="magic"?s.magicBossDamage:s.physicalBossDamage)??0);
  if(a.school==="ranged")scale*=1+(s.xmasRangedPhysicalDamage??0);
  if(target.id<0&&a.school!=="magic")scale*=1+(s.physicalMobDamage??0);
  if(target.kind?.startsWith("orc_"))scale*=1+(s.orcDamage??0);
  scale*=1+buff(target,"marked",at);
  scale*=1-buff(p,"weakened",at);
  const crit=random()<s.critChance+buff(p,"crit",at)+(id==="advanced_sharpshot" ? .15 : 0);
  if(crit)scale*=1.6+(s.critMult??0)+buff(p,"trueSight",at);
  const repeats=a.count+(a.type==="single"?0:(m.count??0))+(m.bolts??0);
  if(m.repeat)scale*=2;
  const damage=a.damage+(m.bonusDamage??0)+(id==="lokis_veil"?(s.veilDmg??0)*8:0);
  let total=damage*repeats*strength;
  if(a.basic&&(s.hindAlways||buff(p,"hindsight",at))&&random()<.3+(s.hindChance??0)){
    total+=24*powers.magic*(1+(s.hindDmg??0))*(s.hindTwice?2:1);
  }
  return Math.round(total*scale*(.9+random()*.2));
}

export function createWarCombat({players,targets,level,random,record,strike}){
  const hpScale=p=>stats.get(p).s.hpScale*(1+.005*(level()+p.bonus-1));
  function heal(p,value,src,from=p){
    if(!alive(p)||!Number.isFinite(value)||value<=0)return;
    const amount=Math.min(p.mhp-p.hp,value);
    if(amount<=0)return;
    p.hp+=amount;
    if(src!=="regen")record("heal",{from:from.id,to:p.id,amount,src});
  }
  function friends(p,range){
    return [...players.values()].filter(q=>alive(q)&&q.guild===p.guild&&dist(p,q)<=range);
  }
  function potion(p){
    heal(p,p.mhp*.15*stats.get(p).s.potion,"meat");
  }
  function monsterKill(p){
    const {s}=stats.get(p);
    heal(p,35*(1+(s.potionMult??0)),"monster");
    if(s.xmasCookieHeal){
      p.cookieKills=((p.cookieKills??0)+1)%25;
      if(!p.cookieKills)heal(p,p.mhp*s.xmasCookieHeal,"cookie");
    }
  }
  function extraGem(p,target){
    const {s}=stats.get(p);
    const chance=(s.extraGemChance??0)+(target.kind.startsWith("orc_")?s.orcArcherChance??0:0);
    return chance>0&&random()<chance;
  }
  function defend(p,raw,at,from,magic=false){
    const {s}=stats.get(p);
    const flee=1-(1-s.flee)*(1-buff(p,"flee",at));
    const miss=()=>{record("miss",{to:p.id});return 0;};
    if(buff(p,"immune",at)||buff(p,"hidden",at)||random()<flee)return miss();
    if(random()<buff(p,"autoguard",at)){
      if(s.guardHeal)heal(p,p.mhp*s.guardHeal,"auto_guard");
      return miss();
    }
    if(magic&&magicWarded(p,s,at,random,1000))return miss();
    if(s.mayaCounter&&random()<s.mayaCounter)return miss();
    for(const name of ["kaupe","mirror_image","safety_wall"]){
      if(!spend(p,name,"charges",at))continue;
      if(name==="safety_wall"&&s.wallHeal)heal(p,p.mhp*s.wallHeal,name);
      return miss();
    }
    const brace=buff(p,"brace",at);
    const cap=Math.max(.75,brace);
    const reduction=Math.min(cap,Math.min(.6,s.damageReduction??0)+buff(p,"reduction",at)+
      buff(p,"advancedWard",at)+brace+(from?.id<0?s.neutralResist??0:0)+(p.hp<.4*p.mhp?s.xmasLowHpGuard??0:0));
    if(from?.id<0)raw*=1-buff(from,"weakened",at);
    const loss=(raw-s.armor-buff(p,"armor",at))*(1-reduction)*80/(80+(s.def??0))*(magic?1-(s.magicResist??0):1);
    let damage=Math.max(1,Math.round(loss*(1+(s.extraDamageTaken??0))));
    if(s.clockGuard&&damage>=.2*p.mhp*hpScale(p)&&reduction<cap&&!(p.clockReadyAt>at)){
      damage=Math.max(1,Math.round(damage*(1-Math.min(s.clockGuard,(cap-reduction)/(1-reduction)))));
      p.clockReadyAt=at+8000;
    }
    if(s.guardUp&&!(p.guardReadyAt>at))damage=Math.max(1,Math.round(damage*(1-s.guardUp)));
    if(s.guardUp)p.guardReadyAt=at+3000;
    const taken=damage/hpScale(p);
    if(buff(p,"kaahi",at))heal(p,p.mhp*(.02+(s.kaahiHeal??0)),"kaahi");
    if(taken>=p.hp&&s.lastBreath&&!(p.lastBreathAt>at)){
      p.lastBreathAt=at+90000;
      heal(p,p.mhp,"last_breath");
      put(p,"last_breath",at,30,{damage:.35});
      return 0;
    }
    if(s.xmasHowl&&!(p.howlAt>at)&&p.hp>.3*p.mhp&&p.hp-taken<=.3*p.mhp&&taken<p.hp){
      p.howlAt=at+60000;
      put(p,"howl",at,2,{immune:1});
    }
    return taken;
  }
  function reflect(p,from,amount,at){
    const {s}=stats.get(p);
    const melee=dist(p,from)<=90;
    const ratio=buff(p,"advancedReject",at)+(s.reflect??0)+(melee?s.meleeReflect??0:0);
    if(ratio>0)strike(p,from.id,Math.max(1,amount*ratio),at,true);
    if(melee&&from.id<0&&!from.guardianGuild&&s.xmasIceGuard&&random()<s.xmasIceGuard){
      from.stunnedUntil=at+2000;
      record("control",{to:from.id,stun:2,slow:0});
    }
  }
  function sustain(p,at){
    if(!alive(p))return;
    const since=p.regenAt;
    if(at<=since)return;
    p.regenAt=at;
    const {s}=stats.get(p);
    const rate=s.regen+(at-(p.movedAt??0)<500?s.regenMoving??0:s.regenStill??0);
    let recovery=rate*(at-since)/1000/hpScale(p);
    for(const [id,b] of Object.entries(p.effects)){
      if(b.regen)recovery+=b.regen*Math.max(0,Math.min(at,b.until)-Math.max(since,b.from??since))/1000;
      if(b.until<=at)delete p.effects[id];
    }
    if(at>=p.regen5At){
      const steps=Math.floor((at-p.regen5At)/5000)+1;
      recovery+=steps*((s.regen5??0)/hpScale(p)+p.mhp*(s.regenPct5??0));
      p.regen5At+=steps*5000;
    }
    if(s.xmasGiftHeal){
      p.nextGift??=since+20000;
      if(at>=p.nextGift){
        recovery+=p.mhp*s.xmasGiftHeal;
        p.nextGift=at+20000;
      }
    }
    heal(p,recovery,"regen");
  }
  function support(p,id,a,m,at,radius){
    const {s,matk}=stats.get(p),duration=1+(m.duration??0);
    const give=(q,n)=>heal(q,n,id,p);
    const apply=(seconds,effects,q=p)=>put(q,id,at,seconds*duration,effects);
    if(a.effects){
      const {heal:ratio,regen,...values}=a.effects;
      if(ratio)give(p,p.mhp*ratio);
      if(regen)values.regen=p.mhp*regen;
      apply(a.duration,values);
      return;
    }
    switch(id){
      case "heal":for(const q of friends(p,520))give(q,13*(1+matk/150)/hpScale(q));break;
      case "advanced_slim_pitcher":
        for(const q of friends(p,radius))give(q,p.mhp*.12*Math.min(2,1+(m.dmg??0))*hpScale(p)/hpScale(q));
        break;
      case "potion_pitcher":{
        const q=friends(p,520).filter(q=>q.hp<=q.mhp*.8).sort((a,b)=>a.hp/a.mhp-b.hp/b.mhp)[0];
        if(!q)return false;
        give(q,p.mhp*(.18+(s.pitcherHeal??0))*s.potion*hpScale(p)/hpScale(q));
        apply(5,{regen:p.mhp*(s.pitcherRegen??0)},q);
        break;
      }
      case "endure":
        apply(8+(s.endureSecs??0),{reduction:Math.min(.5,.24+(s.endureReduction??0))});
        give(p,(p.mhp-p.hp)*(s.endureHeal??0));break;
      case "hp_recovery":if(p.hp>=p.mhp*.8)return false;apply(10,{regen:p.mhp*.01});break;
      case "enlarge_weight":if(p.hp>p.mhp*.2)return false;give(p,p.mhp*.2);apply(4,{brace:.8});break;
      case "blessing":for(const q of friends(p,520))apply(12,{blessing:.12,haste:s.blessHaste??0},q);break;
      case "sanctuary":case "aqua_benedicta":{
        const holy=id==="sanctuary",tick=holy?500:1000;
        const amount=holy?p.mhp*(.015+(s.sanctHeal??0))*.5*hpScale(p):6*(1+matk/150)*(1+(s.aquaHeal??0));
        p.fields[id]={x:p.x,y:p.y,radius,amount,next:at+tick,tick,until:at+(holy?8000:6000)*duration};
        break;
      }
      case "auto_guard":apply(12,{autoguard:.25+(s.guardCap??0)});break;
      case "mirror_image":apply(8,{charges:3});break;
      case "safety_wall":apply(6,{charges:3+(s.wallHits??0)});break;
      case "kaupe":apply(10,{charges:3+(s.kaupeCharges??0)});break;
      case "hindsight":apply(10,{hindsight:1});break;
      case "detecting":apply(6,{damage:s.detectDamage??0,crit:s.detectCrit??0});break;
      case "siegfried":apply(12,{reduction:.15+(s.siegPower??0)});give(p,p.mhp*(s.siegHeal??0));break;
      case "chemical_protection":apply(12,{armor:1,reduction:.12+(s.cpPower??0)});break;
      case "shadowstep":apply(4,{flee:.15,damage:s.stepDmg??0});break;
      case "hiding":case "cloaking":apply(3,{flee:.5});break;
      case "drum_battlefield":apply(12,{damage:.12+(s.drumPower??0),armor:1+(s.drumArmor??0)});break;
      case "spear_quicken":apply(12,{haste:25,crit:.04+(s.quickenCrit??0)});break;
      case "magnificat":apply(12,{haste:30+(s.magniPower??0),regen:p.mhp*(s.magniRegen??0)});break;
      case "fury":apply(10,{crit:.1+(s.furyCrit??0),haste:10+(s.furyHaste??0)});break;
      case "impositio":apply(12,{damage:.1+(s.impoPower??0)});break;
      case "weapon_perfection":apply(12,{damage:.15,haste:s.wpHaste??0});break;
      case "crazy_uproar":case "enchant_poison":apply(12,{damage:.15});break;
      case "concentration":apply(10,{crit:.05,haste:10});break;
      case "union":apply(15,{damage:.2+(s.unionPower??0),haste:20});break;
      case "kaahi":apply(15,{kaahi:1});break;
      case "kaizel":apply(30,{revive:.5+(s.kaizelHeal??0)});break;
    }
  }
  function cast(p,id,preferred,at){
    if(typeof id!=="string"||(id!==basic(p)&&!p.skills.includes(id)))return;
    const {s}=stats.get(p);
    const clone=s.allColdBolt&&(id==="firebolt"||id==="lightning");
    const effect=clone?"coldbolt":id;
    const a=profiles[effect],key=a.basic?"basic":id;
    if(p.cooldowns[key]>at||buff(p,"silence",at))return;
    if(id==="advanced_martyr"&&p.hp<=p.mhp*.35)return;
    const m=skillMods(p,id,level());
    const radius=Math.min(520,a.radius*(1+(s.areaMult??0)+(m.area??0)));
    const range=a.self?radius:Math.min(900,a.reach*(1+(s.reachMult??0)+(m.reach??0))+30);
    const enemies=a.type==="buff"||id==="advanced_slim_pitcher"?[]:targets(p,at);
    const eligible=enemies.filter(q=>dist(p,q)<=range).sort((x,y)=>dist(p,x)-dist(p,y));
    const primary=preferred==null||a.self?eligible[0]:eligible.find(q=>q.id===preferred);
    if(!primary&&!a.self&&a.type!=="buff")return;
    if(support(p,id,a,m,at,radius)===false)return;
    const delay=cooldown(p,a,m,at);
    p.cooldowns[key]=at+delay;
    p.attack=at;
    const center=a.self?p:primary;
    const single=a.type==="single";
    const extra=(m.targets??0)+(single?m.count??0:0)+Number(single&&spend(p,"advanced_zen","targets",at));
    if(a.damage>0&&!a.basic&&id!=="advanced_martyr"){
      m.repeat=spend(p,"advanced_double_casting","windWalk",at)||random()<s.doubleChance+(m.double??0);
    }
    const victims=radius?(a.self?eligible:enemies.filter(q=>dist(center,q)<=radius)):
      primary?[primary,...eligible.filter(q=>q!==primary).slice(0,extra)]:[];
    if(id==="detecting")victims.sort((x,y)=>(y.hp??0)-(x.hp??0)).splice(3+(m.count??0));
    if(id==="divest_weapon")victims.splice(2+(m.count??0));
    const shot=a.self?{r:radius}:primary?{e:victims.slice(0,12).map(q=>targetNid(q.id))}:null;
    record("cast",{from:p.id,cast:[effect,1,shot],delay});
    if(a.hpCostRatio){
      const spentHp=p.mhp*a.hpCostRatio;
      p.hp-=spentHp;
      m.bonusDamage=spentHp*a.damagePerHp;
    }
    for(const q of victims){
      if(!alive(p))break;
      const amount=outgoing(p,id,a,m,q,level(),at,random);
      if(amount>0){
        const dealt=strike(p,q.id,amount,at,false,a.school==="magic");
        // An evaded or blocked hit cannot also deliver an on-hit status.
        if(!dealt)continue;
        if(s.lifesteal)heal(p,dealt*s.lifesteal/hpScale(p),"lifesteal");
        if(s.hunterFlyChance&&random()<s.hunterFlyChance)heal(p,dealt*.1/hpScale(p),"hunter_fly");
        // Players and the orc raiders are Demi-Human. The Emperium, guardians and skeletons are not.
        if(s.humanDrain&&a.school==="melee"&&(q.id>0||q.kind?.startsWith("orc_")))heal(p,dealt*s.humanDrain/hpScale(p),"phendark");
        if(id==="advanced_soul_drain"&&q.hp<=0)heal(p,p.mhp*.03,id);
      }
      if(q.id===0||q.hp<=0)continue;
      if(id==="provoke")put(q,id,at,5,{marked:.2});
      if(id==="detecting")put(q,id,at,6,{marked:.2+(s.detectMark??0)});
      if(id==="demoralizing_shout")put(q,id,at,5,{weakened:.2});
      if(id==="lokis_veil")put(q,id,at,8,{weakened:.5});
      if(id==="divest_weapon")put(q,id,at,8+(s.divestTime??0),{weakened:.35+(s.divestWeak??0),marked:s.divestVuln??0});
      if(id==="benedictio")put(q,id,at,5,{marked:.15});
      if(id==="advanced_ganbantein")put(q,id,at,4,{marked:.12,weakened:.1});
      const stun=["frost_diver","frost_nova","sandman","lullaby","advanced_glacier_fist","advanced_spiral","advanced_hammer_fall","advanced_meteor_assault"].includes(id)||random()<(s.stunChance??0)?1:0;
      const slow=["decrease_agi","coldbolt","storm_gust","advanced_gravity","advanced_fog"].includes(effect)?1:0;
      if(stun||slow){
        if(q.id>0&&stun)put(q,"stun",at,stun,{silence:1});
        else if(q.id<0&&stun)q.stunnedUntil=at+stun*1000;
        record("control",{to:q.id,stun,slow});
      }
    }
  }
  function step(p,at){
    sustain(p,at);
    if(!alive(p))return;
    for(const [id,field] of Object.entries(p.fields)){
      if(field.next<=Math.min(at,field.until)){
        const ticks=1+Math.floor((Math.min(at,field.until)-field.next)/field.tick);
        field.next+=ticks*field.tick;
        for(const q of players.values())if(alive(q)&&p.guild===q.guild&&dist(field,q)<=field.radius)
          heal(q,field.amount*ticks/hpScale(q),id,p);
      }
      if(field.next>field.until)delete p.fields[id];
    }
  }
  return {cast,defend,reflect,heal,step,sustain,potion,extraGem,monsterKill};
}
