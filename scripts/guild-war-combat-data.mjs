// Compile native skill definitions into plain server data. Custom callbacks
// (e.g. a trap or a charge) need an explicit siege profile, never a value
// supplied by the player. Multiple strikes are resolved as one volley.
const custom={
  heal:12.6,cart_rush:40,vending:20,charge_attack:60,bowling_bash:46,shield_charge:42,
  volcano:12,deluge:12,abracadabra:70,blitz_beat:25,claymore_trap:65,sanctuary:8,
  venom_dust:12,back_stab:55,graffiti:15,demonstration:18,call_homunculus:17,
  summon_flora:20,warmth_sun:16,new_moon_kick:55,
};
const volleys={
  sword_dance:5,fire_wall:6,arrow_rain:4,zeny_rain:4,desperado:4,pierce:3,holy_cross:2,
  meteor_storm:4,fire_pillar:5,storm_gust:8,lord_of_vermilion:5,volcano:6,deluge:6,
  blitz_beat:3,sanctuary:16,magnus_exorcismus:6,chain_combo:3,sonic_blow:8,venom_dust:6,
  graffiti:5,axe_tornado:4,demonstration:5,call_homunculus:6,summon_flora:5,warmth_sun:6,
  advanced_spiral:5,advanced_shield_chain:5,advanced_gravity:4,advanced_napalm_vulcan:5,
  advanced_fog:4,advanced_falcon_assault:5,advanced_freezing_trap:2,advanced_marionette:2,
  advanced_moonlit:3,advanced_basilica:3,advanced_chain_crush:6,advanced_create_poison:3,
  advanced_cultivation:4,
};
const selfAreas={heal:140,sanctuary:130,aqua_benedicta:110,signum_crucis:135,sight:100,ruwach:115,
  call_spirits:105,call_homunculus:240,detecting:300,sandman:190,lullaby:220,lokis_veil:220,
  divest_weapon:180,venom_dust:140,volcano:150,deluge:150,warmth_sun:140,graffiti:140};
const range={charge_attack:420,bowling_bash:145,shield_charge:360,back_stab:300,new_moon_kick:180,
  blitz_beat:520,tracking:650,cart_rush:330,estun:420};
const multipliers={new_moon_kick:1.3,full_moon_kick:1.3,kunai:1.3,shuriken:1.3,lightning_strike:2,
  flaming_petals:2,tornado_kick:2.5,heel_drop:2.5,roundhouse:2.5,counter_kick:2.5};
const round=n=>Math.round(n*1e6)/1e6;
export function combatData({skills,actions,advanced,weapons,talents,items,neutral,first,second,registry}){
  const profiles={},modifiers={},upgrades={};
  for(const id of new Set([...weapons.map(w=>w.attack),...Object.keys(actions)])){
    const adv=advanced.get(id),skill=adv??skills[id],w=adv?null:skill.create(),cfg=w?.cfg??{};
    const read=key=>typeof cfg[key]==="function"?cfg[key](1):cfg[key];
    const {type,tags}=skill,basic=tags.includes("basic"),buff=type==="buff";
    const damage=adv?.damage??read("dmg")??custom[id]??(buff||type==="control"||adv?.healing?0:undefined);
    const cd=adv?.cooldown??w.cdBase??w.cooldown();
    const area=["aoe","zone","orbit","control"].includes(type);
    const self=!!(adv?.self||selfAreas[id]||(!adv&&area&&cfg.radius&&!cfg.range));
    const radius=area?(adv?.radius??selfAreas[id]??read("radius")??cfg.cellRadius??110):0;
    const reach=self?radius:adv?.range??range[id]??read("range")??(buff?0:600);
    const count=volleys[id]??read("count")??(cfg.tick?Math.ceil(read("duration")/cfg.tick):1);
    if(![damage,cd,reach,radius,count].every(Number.isFinite)||cd<=0)throw Error("Review war action "+id);
    const profile=profiles[id]={type,cd,damage:round(damage*(w?.dmgScale??1)*(multipliers[id]??1)),
      reach:round(reach),radius:round(radius),count,school:tags.includes("magic")?"magic":
        tags.includes("hybrid")?"hybrid":tags.includes("melee")?"melee":"ranged",
      basic:basic||undefined,self:self||undefined,cast:adv?.castTime||w?.castTime||undefined,
      duration:adv?.duration||undefined,element:actions[id]?.element??"neutral"};
    if(adv?.hpCostRatio){
      profile.hpCostRatio=adv.hpCostRatio;
      profile.damagePerHp=adv.damagePerHp;
    }
    if(adv&&buff){
      const effects={};
      adv.cast({game:{stats:{maxHp:1},healPlayer:ratio=>effects.heal=ratio,
        addBuff:(key,n)=>effects[key]=n,hidePlayer:()=>effects.hidden=1},show(){},
        buff:values=>Object.assign(effects,values),charge:(key,n)=>effects[key]=n});
      profile.effects=effects;
    }
    const options=adv?(buff?["cd","duration"]:["dmg","cd",...radius?["area"]:[]]):w.aspects();
    upgrades[id]=options.filter(k=>["dmg","cd","duration","reach","area","count","targets"].includes(k));
    if(!upgrades[id].length)upgrades[id]=["cd"];
  }
  for(const [id,t] of Object.entries(talents)){
    const rows=[];
    for(let rank=1;rank<=t.maxRank;rank++){
      const s=neutral({ext:neutral({})});
      t.stat?.(s,rank);
      const {ext,...stats}=s;
      const row=Object.fromEntries(Object.entries({...stats,...ext}).filter(([key,value])=>
        !["maxHp","maxHpPct","revives"].includes(key)&&Number.isFinite(value)&&value!==0));
      rows.push(row);
    }
    const stats=rows.some(row=>Object.keys(row).length)?rows:undefined;
    const per=t.mod?.per;
    if(stats||per&&Object.keys(per).length)modifiers[id]={stats,skill:t.mod?.skill,per,
      shield:t.needsShield||undefined,weapons:t.weapons&&weapons.filter(w=>t.weapons.includes(items[w.id].wtype)).map(w=>w.id)};
  }
  const jobs=Object.fromEntries([...first,...second].map(j=>[j.id,{armor:j.armor,hp:j.hp,rank:j.rank??1}]));
  const drops={};
  for(const item of Object.values(registry.dj)){
    const {slot,range,unit,stack}=item;
    const s=neutral({maxHp:1,ext:neutral({})});
    item.apply(s,range[0],1);
    const {ext,maxHp,...all}=s;
    if(maxHp!==1)all[item.id==="e_hp"?"flatHp":"hpRatio"]=maxHp-1;
    const stats=Object.fromEntries(Object.entries({...all,...ext}).map(([k,v])=>[k,round(v/range[0])]));
    drops[item.id]={slot,range,unit:unit||undefined,stack:stack||undefined,stats};
  }
  const loot={drops,upgrades,quality:registry.bs.map(q=>[q.weight,q.mult]),slots:registry.d7.map(q=>q.id).filter(id=>id!=="skill"),
    filters:registry.go, tags:Object.fromEntries(Object.entries(profiles).map(([id])=>[id,skills[id]?.tags??advanced.get(id).tags]))};
  return {profiles,modifiers,jobs,loot};
}
