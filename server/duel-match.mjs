import {DUEL_PICKS,DUEL_SECONDS,duelComplete,duelNumber,duelDamage,validDuelCast} from "../ro-survivors-frontend-2026-12-02/standalone-duel-protocol.js";
import {magicWarded} from "../ro-survivors-frontend-2026-12-02/standalone-abyss-lake.js";

// Older clients do not send these, so a missing value means no such card.
const magicStats=["magicResist","magicWardChance","spellBreakChance"];

// Native clients calculate skill hits; this journal owns both HP totals,
// preparation, receipts and the outcome. It is not an anti-cheat simulation.
export function createDuelMatch(room,{now,send,broadcast,live,random=Math.random}){
  const players=[...room.members.values()].map(m=>({mid:m.mid,team:m.team,hp:0,mhp:1,skills:0,chests:0,ready:false,seq:0,x:0,y:0,f:0,def:0,mdef:0,armor:0,reduction:0,magicResist:0,magicWardChance:0,spellBreakChance:0,controlUntil:0,immuneUntil:0,slowUntil:0,at:now()}));
  let startAt=null,result=null,cancelled=null,updatedAt=now(),lastPublish=-Infinity;
  const locked=()=>startAt!==null&&now()>=startAt;
  const view=()=>({duel:true,startAt,serverNow:now(),duration:DUEL_SECONDS,result,cancelled,players:players.map(p=>({...p,online:live(room.members.get(p.mid)),preparing:!!room.members.get(p.mid)?.preparing})),teams:[0,1].map(team=>{const p=players.find(p=>p.team===team);return {team,kills:0,survivors:p.hp>0?1:0,players:[{mid:p.mid,hp:p.hp,mhp:p.mhp,down:p.hp<=0,online:live(room.members.get(p.mid))}],waves:[]};})});
  function publish(){broadcast(room,{t:"pvp",d:view()});lastPublish=now();}
  function settle(reason){
    if(result||cancelled)return;
    const a=players.find(p=>p.team===0),b=players.find(p=>p.team===1),difference=a.hp/a.mhp-b.hp/b.mhp;
    result={winner:Math.abs(difference)<1e-6?null:difference>0?0:1,reason,duel:true,teams:[a,b].map(p=>({survivors:p.hp>0?1:0,kills:0,hp:p.hp,mhp:p.mhp}))};room.phase="finished";publish();
  }
  function tick(){
    if(result||cancelled)return;
    if(players.some(p=>!room.members.has(p.mid))){
      if(locked()){for(const p of players)if(!room.members.has(p.mid))p.hp=0;settle("leave");}
      else{cancelled="有玩家離開，決鬥已取消。";room.phase="finished";publish();}
      return;
    }
    if(startAt===null){
      if(now()-updatedAt>900000){cancelled="決鬥準備逾時，請返回南門重新邀請。";room.phase="finished";publish();return;}
      if(players.every(p=>p.ready&&duelComplete(p)&&room.members.get(p.mid).running&&live(room.members.get(p.mid))&&!room.members.get(p.mid).preparing)){startAt=now()+3000;publish();}
    }else if(!locked()&&players.some(p=>!p.ready||!live(room.members.get(p.mid))||room.members.get(p.mid).preparing)){startAt=null;publish();}
    if(locked()){
      if(players.some(p=>!live(room.members.get(p.mid))&&now()-(room.members.get(p.mid).disconnectedAt??p.at)>25000)){for(const p of players)if(!live(room.members.get(p.mid)))p.hp=0;settle("disconnect");return;}
      if(now()>=startAt+DUEL_SECONDS*1000){settle("time");return;}
      if(players.some(p=>p.hp<=0)){settle("elimination");return;}
    }
    if(now()-lastPublish>=1000)publish();
  }
  function handle(member,packet){
    tick();if(result||cancelled||!member.running)return;
    const p=players.find(p=>p.mid===member.mid),other=players.find(p=>p.mid!==member.mid);
    if(packet.t==="duelBuild"&&!locked()){
      if(!Number.isInteger(packet.skills)||!Number.isInteger(packet.chests)||packet.skills<p.skills||packet.chests<p.chests||packet.skills>DUEL_PICKS||packet.chests>DUEL_PICKS||packet.chests>0&&packet.skills!==DUEL_PICKS||typeof packet.ready!=="boolean"||packet.ready&&!duelComplete(packet)||!duelNumber(packet.mhp)||packet.mhp<1)return;
      const stats=packet.stats??{};if(![stats.def,stats.mdef,stats.armor,stats.reduction].every(n=>duelNumber(n)))return;
      const magic=Object.fromEntries(magicStats.map(k=>[k,stats[k]??0]));if(!Object.values(magic).every(n=>duelNumber(n,1)))return;
      if(p.ready&&(packet.skills!==p.skills||packet.chests!==p.chests||packet.mhp!==p.mhp||["def","mdef","armor","reduction"].some(k=>stats[k]!==p[k])||magicStats.some(k=>magic[k]!==p[k])))return;
      const changed=p.skills!==packet.skills||p.chests!==packet.chests||p.ready!==packet.ready;
      Object.assign(p,{skills:packet.skills,chests:packet.chests,ready:packet.ready,mhp:packet.mhp,hp:packet.mhp,def:stats.def,mdef:stats.mdef,armor:stats.armor,reduction:Math.min(.75,stats.reduction),...magic});if(changed)updatedAt=now();p.at=now();publish();tick();return;
    }
    if(packet.t==="duelFrame"){
      if(![packet.x,packet.y].every(n=>duelNumber(n,30000))||!Number.isInteger(packet.f)||packet.f<0||packet.f>7)return;
      if(packet.ward!==undefined&&(!packet.ward||typeof packet.ward.immune!=="boolean"||![packet.ward.armor,packet.ward.reduction,packet.ward.flee??0].every(n=>duelNumber(n))))return;
      const shield=packet.ward?.shield;
      if(shield!==undefined&&shield!==null&&(!Number.isSafeInteger(shield.id)||shield.id<1||!duelNumber(shield.hp)))return;
      const age=Math.max(.05,(now()-p.at)/1000),distance=Math.hypot(packet.x-p.x,packet.y-p.y);
      if(locked()&&p.x&&distance>Math.min(3000,age*2500+150))return;
      Object.assign(p,{x:packet.x,y:packet.y,f:packet.f,at:now()});
      if(packet.ward)p.ward={immune:packet.ward.immune,armor:packet.ward.armor,reduction:Math.min(.75,packet.ward.reduction),flee:Math.min(.5,packet.ward.flee??0),until:now()+500};
      if(shield===null)p.shieldHp=0;
      else if(shield&&shield.id>(p.shieldId??0)){p.shieldId=shield.id;p.shieldHp=Math.min(shield.hp,p.mhp*10);}
      send(room.members.get(other.mid),{t:"duelFrame",d:{mid:p.mid,x:p.x,y:p.y,f:p.f,serverNow:now()}});return;
    }
    if(!locked()||!p.ready||!other.ready||!live(room.members.get(other.mid))||p.hp<=0)return;
    if(packet.t==="duelCast"){if(p.controlUntil<=now()&&validDuelCast(packet.cast))send(room.members.get(other.mid),{t:"duelCast",d:packet.cast});return;}
    if(!Number.isSafeInteger(packet.seq)||packet.seq<1||packet.seq<=p.seq)return;
    if(packet.t==="duelHit"){
      const reaction=packet.reactionTo!==undefined;
      if(reaction&&(!Number.isSafeInteger(packet.reactionTo)||packet.reactionTo!==p.lastIncoming||packet.reactionTo===p.reactedTo||now()-p.lastIncomingAt>1000))return;
      if(!duelNumber(packet.damage,1e12)||!duelNumber(packet.control,30)||!duelNumber(packet.slow,30)||packet.magic!==undefined&&typeof packet.magic!=="boolean"||packet.weak!==undefined&&(!packet.weak||!duelNumber(packet.weak.value,1)||!duelNumber(packet.weak.seconds,30))||Math.hypot(p.x-other.x,p.y-other.y)>2500||p.controlUntil>now()&&!reaction)return;
      p.seq=packet.seq;
      const bucket=Math.floor(now()/1000);if(other.damageBucket!==bucket){other.damageBucket=bucket;other.damageTaken=0;}
      const defense=other.ward?.until>now()?{...other,...other.ward}:other,raw=packet.damage*(p.weakUntil>now()?1-p.weak:1);
      // Accumulate evasion deterministically so short duels get the stated rate.
      if(raw>0)other.dodge=(other.dodge??0)+(defense.flee??0);
      const missed=raw>0&&(other.dodge??0)>=1;if(missed)other.dodge--;
      const magic=packet.magic===true,warded=magic&&raw>0&&!missed&&!defense.immune&&magicWarded(other,other,now(),random,1000);
      const hit=missed||warded?0:Math.min(duelDamage(raw,defense,magic),Math.max(0,other.mhp*.5-other.damageTaken)),absorbed=Math.min(hit,other.shieldHp??0),damage=hit-absorbed;
      other.shieldHp=Math.max(0,(other.shieldHp??0)-absorbed);other.damageTaken+=hit;other.hp=Math.max(0,other.hp-damage);
      if(reaction)p.reactedTo=packet.reactionTo;
      if(damage>0&&!reaction){other.lastIncoming=p.seq;other.lastIncomingAt=now();}
      if(!defense.immune&&!missed&&!warded){
        if(packet.control>0&&now()>=other.immuneUntil){other.controlUntil=now()+Math.min(.6,packet.control)*1000;other.immuneUntil=other.controlUntil+2500;}
        if(packet.slow>0)other.slowUntil=Math.max(other.slowUntil,now()+Math.min(2,packet.slow)*1000);
        if(packet.weak?.seconds>0){other.weak=Math.min(.5,packet.weak.value);other.weakUntil=now()+Math.min(2,packet.weak.seconds)*1000;}
      }
      broadcast(room,{t:"duelImpact",d:{from:p.mid,to:other.mid,seq:p.seq,damage,absorbed,shieldHp:other.shieldHp,missed,warded,reaction,hp:other.hp,mhp:other.mhp,controlUntil:other.controlUntil,slowUntil:other.slowUntil,serverNow:now()}});publish();tick();
    }else if(packet.t==="duelHeal"){
      if(!duelNumber(packet.amount,1e12))return;p.seq=packet.seq;
      const bucket=Math.floor(now()/1000);if(p.healBucket!==bucket){p.healBucket=bucket;p.healed=0;}
      const amount=Math.min(packet.amount*.5,Math.max(0,p.mhp*.25-p.healed),p.mhp-p.hp);p.healed+=amount;p.hp+=amount;
      broadcast(room,{t:"duelHealAck",d:{to:p.mid,seq:p.seq,amount,hp:p.hp,mhp:p.mhp}});publish();
    }
  }
  return {view,tick,publish,handle,welcome(member){send(member,{t:"pvp",d:view()});},prepare(member,preparing,editing=preparing){if(locked()||result||cancelled)return false;member.preparing=preparing;member.editing=preparing&&editing;if(preparing)startAt=null;publish();return true;}};
}
