// The browser supplies movement and cast intentions. Only the server computes
// combat results, spends cooldowns, updates HP and settles the standings.
import {createWarCombat,prepareCombat,combatProgress,gainPersonal,pickLoot,train} from "./guild-war-combat.mjs";
import {existsSync,readFileSync,writeFileSync,renameSync} from "node:fs";
import {validGuildPixels} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-emblem.js";
import {createHash,randomInt} from "node:crypto";
import {CENTER,HOUR,WAR_RESTART_MS,DEFENDER_PRIORITY_MS,CELL,HALL,WAR_MAP,WAR_PROTOCOL,WAR_GUARDIANS,WAR_MONSTERS,WAR_WEAPONS,warAppearance,warBuild,warStats,
  freshBuild,restoreWarAccessories,gearOptions,skillFits,equipWeapon,equipOffhand,warSkillSelection,warXpNext,guaranteedChests,chestLimit}
  from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";
import {PARTY_LIMIT,validatePartyProfile} from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";

import {defaults,validRules,currentSlot,nextSlot,castleAt,durationFor,openCommands} from "./guild-war-settings.mjs";
import {createWarCards} from "./guild-war-cards.mjs";
import {createGuildWarHistory} from "./guild-war-history.mjs";

// Same mask as the native map. The server never accepts a location in the
// disconnected city portion of the castle story or inside an obstacle.
const mapRoot=new URL("../ro-survivors-frontend-2026-12-02/assets/maps/"+WAR_MAP+"/",import.meta.url);
const walk=readFileSync(new URL("walk.bin",mapRoot));
const walkWidth=344;
export function allowedPoint(x,y) {
  return x>=HALL.x0 && x<=HALL.x1 && y>=HALL.y0 && y<=HALL.y1 &&
    walk[Math.floor(y/CELL)*walkWidth+Math.floor(x/CELL)]===1;
}
function moved(unit,x,y,limit) {
  if(!Number.isFinite(x)||!Number.isFinite(y)||!allowedPoint(x,y))return false;
  const d=Math.hypot(x-unit.x,y-unit.y);
  if(d>limit)return false;
  for(let f=8;f<d;f+=8){
    if(!allowedPoint(unit.x+(x-unit.x)*f/d,unit.y+(y-unit.y)*f/d))return false;
  }
  unit.x=x;unit.y=y;
  return true;
}
// In the south wings the foreground roof starts hiding players at row 78.
// Row 76 keeps the whole party and their HP bars visible in both corners.
const corners=[[53,18],[86,18],[53,76],[86,76]];
const gates=[[70,32],[70,63],[55,35],[85,35],[64,37],[76,37]].map(([x,y])=>({x:(x+.5)*CELL,y:(y+.5)*CELL}));
const kinds=Object.keys(WAR_MONSTERS);
// A previous deployment allowed unlearned skills. Keep the seat, point
// allocation and HP ratio. Only replace slots invalidated by the new rules.
function migrateSeat(p,catalog){
  const {job,gender}=p.look, old=p.build, next=freshBuild(job);
  next.skills=old.skills;
  next.talents=old.talents??{};
  next.spec=old.spec??null;
  next.advancedJob=old.advancedJob;
  next.secondarySpec=old.secondarySpec;
  next.cards=old.cards;
  next.accessory2Cards=old.accessory2Cards??[];
  const weapons=gearOptions(job,"weapon",gender);
  const preferred=[old.gear.weapon,next.gear.weapon,...weapons].find(w=>
    weapons.includes(w)&&next.skills.every(id=>skillFits(id,w)));
  equipWeapon(next,preferred,catalog);
  if(gearOptions(job,"offhand",gender,preferred).includes(old.gear.offhand)){
    equipOffhand(next,"offhand",old.gear.offhand,catalog);
    next.offhandCards=old.offhandCards??[];
  }
  for(const k of Object.keys(next.gear)){
    if(k!=="weapon"&&k!=="offhand"&&gearOptions(job,k,gender).includes(old.gear[k]))next.gear[k]=old.gear[k];
  }
  next.skills=warSkillSelection(job,next,gender).chosen;
  p.build=warBuild(job,next,gender,catalog);
  if(!p.build)throw Error("Invalid guild war seat");
}
function pose(a){
  const row=[a.id,a.x,a.y,Math.ceil(a.hp),a.face,a.respawn||0,a.life||0,a.attack||0,a.ready?1:0];
  if(a.respawn)row.push(a.deaths,a.respawnMs);
  return row;
}
const MAX_HIT=3000;
// Mirror the account service's award rates for display. Neither a ranking
// score nor a guild's spendable balance is an input to this calculation.
const meritRules=Object.freeze({capture:5,kill:1,winner:100});
function warMerit(captures,kills,won){
  return captures*meritRules.capture+kills*meritRules.kill+(won?meritRules.winner:0);
}

function captureFields(captures, openingOwner, holdBonus) {
  return {captures, openingOwner, score:captures+(holdBonus??0),
    ...(holdBonus===undefined?{}:{holdBonus})};
}

// Supply a holder only at the cutoff. The bonus belongs to the settled
// standings, never the live ledger, capture sequence or next opening count.
export function standings(rows,original,finalHolder,hold=defaults.hold) {
  return rows.map(row=>{
    const bonus=finalHolder===undefined ? undefined : row.id===finalHolder ? hold : 0;
    return {...row,...captureFields(row.captures,row.id===original,bonus)};
  }).sort((a,b)=>b.score-a.score || Number(b.openingOwner)-Number(a.openingOwner) ||
    b.kills-a.kills || a.reached-b.reached);
}

export function newRound(now,owner=null,previous=null,rules=defaults,start=Math.floor(now/HOUR)*HOUR) {
  // The opening credit is not a strike: the first real break still uses epoch 0.
  const rows=owner?[{...identity(owner),captures:rules.opening,kills:0,reached:0}]:[];
  return {start,end:start+rules.duration*60000,owner,holder:owner?.id??null,hp:rules.hp,sequence:0,restartAt:0,metalProtectedUntil:0,metalRegenAt:0,rows,previous,
    attackersEnterAt:owner?start+DEFENDER_PRIORITY_MS:0,level:1,exp:0};
}

function migrateCaptureCounts(round) {
  // v1 saved the active round as raw breaks. Its previous result, however,
  // was already ranked and marks that round's original owner with bonus.
  const incumbent=round.rows.find(row=>row.id===round.owner?.id);
  if(incumbent)incumbent.captures++;
  if(round.previous){
    round.previous.rows=round.previous.rows.map(({bonus,score,...row})=>{
      return {...row,...captureFields(score ?? row.captures + Number(bonus===1),bonus===1)};
    });
  }
}

export function creditCapture(round,row,at,rules=defaults) {
  if (round.holder===row.id || at<round.metalProtectedUntil) return false;
  row.captures++;
  row.reached=++round.sequence;
  round.holder=row.id;
  delete round.guardian;
  // The holder changes immediately, but combat continues until restartAt.
  round.hp=0;
  round.metalRegenAt=0;
  round.restartAt=at+WAR_RESTART_MS;
  round.attackersEnterAt=round.restartAt+DEFENDER_PRIORITY_MS;
  round.metalProtectedUntil=round.restartAt+rules.protection*1000;
  return true;
}

const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const living=p=>p.hp>0;
const crest=({emblem,pixels})=>({emblem,...(validGuildPixels(pixels)?{pixels}:{})});
const identity=g=>({id:g.id,name:g.name,...crest(g)});
// Explicit public allowlist. A scheduled shutdown has no playable hours.
function timetable({enabled,schedule,duration,startMinute,interval,days,rightMinute,rightDuration}){
  if(!enabled)return {enabled:false};
  const base={enabled,schedule,duration};
  if(schedule==="manual")return base;
  if(schedule==="repeat")return {...base,startMinute,interval};
  if(schedule==="weekly")return {...base,days,startMinute};
  return {...base,days,startMinute,rightMinute,rightDuration};
}
export function createGuildWar({now=Date.now,random=Math.random,file=null,owner=null,log=()=>{},initial=defaults,reportProgress,combatFactory=createWarCombat}={}) {
  if(!validRules(initial))throw Error("Invalid initial siege rules");
  let rules={...initial},cursor=0,activeId=0,queue=[],cancelledStart=null;
  let castles=null,played={};
  let round=newRound(now(),owner,null,rules),last=now(),lastSave=last,dirty=false,failed=false;
  // Research is permanent. Keep the incumbent's verified upgrade even if
  // every defender disconnects or the battle service restarts.
  const crystals=new Map();
  const metalMax=(base=rules.hp)=>crystals.get(round.holder)?.hp?Math.round(base*1.1):base;
  const regenPercent=()=>rules.regenPercent && rules.regenPercent+Number(!!crystals.get(round.holder)?.regen);
  // Merge verified ranks even if a delayed snapshot arrives out of order.
  // Only a fully upgraded crystal can stop polling for new research.
  function reinforce(guild,research){
    if(!guild||failed)return false;
    const old=crystals.get(guild);
    const hp=old?.hp||research?.crystal_hp===1;
    const regen=old?.regen||research?.crystal_regen===1;
    if((hp&&!old?.hp)||(regen&&!old?.regen)){
      const previous=metalMax();
      crystals.set(guild,{hp,regen});
      if(round.holder===guild&&hp&&!old?.hp)round.hp=round.hp/previous*metalMax();
      dirty=true;
    }
    return hp&&regen;
  }
  const cards=createWarCards();
  let seats=new Map(),serial=0,revision=0,events=[],mobSerial=0,nextSpawn=0;
  const players=new Map(),monsters=new Map(),budgets=new Map();
  // Keep the latest unsent totals per guild and battle in the private journal.
  // A later kill can replace an in-flight report without losing the new count.
  const progress=new Map();
  let sending=false;
  const reportKey=row=>row.start+":"+row.guild;
  const breaks=row=>row.captures-(row.id===round.owner?.id?rules.opening:0);
  function queueProgress(row,won){
    if(!reportProgress)return;
    const report={guild:row.id,start:round.start,kills:row.kills,captures:breaks(row)};
    if(won!==undefined){
      report.settled=true;
      report.winner=won;
    }
    progress.set(reportKey(report),report);
  }
  async function flushProgress(){
    if(!reportProgress||sending||failed||!progress.size)return;
    sending=true;
    try{
      for(const [key,report] of [...progress].slice(0,20)){
        try{
          await reportProgress(report);
          if(progress.get(key)===report){progress.delete(key);dirty=true;}
        }catch{
          // Retry at the back so one bad report cannot block other guilds.
          if(progress.get(key)===report){progress.delete(key);progress.set(key,report);}
          log("Guild war progress report failed. Retrying from the journal.");
          break;
        }
      }
    }finally{sending=false;}
  }
  let host=null;
  function targets(p,at){
    const list=[...monsters.values()];
    if(round.hp>0&&at>=round.metalProtectedUntil&&p.guild!==round.holder)list.push(CENTER);
    if(round.guardian&&round.guardian.guardianGuild!==p.guild)list.push(round.guardian);
    for(const q of players.values()){
      if(q.ready&&living(q)&&q.protect<=at&&q.guild!==p.guild)list.push(q);
    }
    return list;
  }
  const combat=combatFactory({players,targets,level:()=>round.level,random,record,strike});
  const eligible=p=>p?.ready&&!p.offline&&living(p)&&now()-p.lastPacket<=2200;
  const resuming=file&&existsSync(file);
  // Schedule edits save a full copy of the rules, including the default HP.
  // Mark new snapshots so an admin can deliberately set 142,000 again.
  let legacyDefaults=false;
  function upgradeMetalDefault(settings){
    if(legacyDefaults&&settings?.hp===142000){
      settings.hp=defaults.hp;
      dirty=true;
    }
  }
  if(resuming){
    // Fail closed rather than silently replacing a corrupt impact ledger.
    const saved=JSON.parse(readFileSync(file,"utf8"));
    // Pre-v3 journals used 18,000 HP and did not store the maximum. Preserve
    // the fraction left in the active siege, even across repeated restarts.
    const savedMax=saved.v===3?saved.maxMetal:18000;
    if(saved.control){
      const c=saved.control;
      if(!validRules(c.rules)||!Number.isSafeInteger(c.cursor)||c.cursor<0||!Number.isSafeInteger(c.activeId)||
        !Array.isArray(c.queue)||!c.queue.every(q=>validRules(q.rules)&&Number.isSafeInteger(q.id)&&
          (q.mode==="next"||q.mode==="at"&&Number.isSafeInteger(q.due))))throw Error("Invalid saved siege settings");
      ({rules,cursor,activeId,queue,cancelledStart}=c);
      legacyDefaults=c.defaultHp===undefined;
      upgradeMetalDefault(rules);
      for(const job of queue)upgradeMetalDefault(job.rules);
    }
    if(![1,2,3].includes(saved.v)||!Array.isArray(saved.round?.rows)||!Number.isSafeInteger(saved.round.start)||!Number.isSafeInteger(saved.round.end)||
       (saved.control ? (saved.round.idle ? saved.round.end!==0 : saved.round.end<=saved.round.start||saved.round.end>saved.round.start+24*HOUR)
        : saved.round.end!==saved.round.start+HOUR)||
       !Number.isSafeInteger(savedMax)||savedMax<=0||!Number.isFinite(saved.round.hp))throw Error("Invalid guild war journal");
    round=saved.round;
    for(const [id,value] of saved.crystals??[]){
      // Older journals stored the single unlocked upgrade by name.
      const flags=typeof value==="string"?{hp:value==="hp",regen:value==="regen"}:value;
      if(!id||typeof flags?.hp!=="boolean"||typeof flags.regen!=="boolean"||
         !(flags.hp||flags.regen)||crystals.has(id))throw Error("Invalid saved crystal upgrades");
      crystals.set(id,flags);
    }
    if(round.guardian && (round.guardian.guardianGuild!==round.holder ||
        !Object.hasOwn(WAR_GUARDIANS,round.guardian.kind) || !(round.guardian.hp>0) ||
        !allowedPoint(round.guardian.x,round.guardian.y)))throw Error("Invalid castle guardian");
    if(saved.castles){
      castles=saved.castles;
      played=saved.played??{};
      for(const side of ["left","right"]){
        const g=castles[side];
        if((g!==null&&(!g?.id||typeof g.name!=="string"||!Number.isInteger(g.emblem)))||
           (played[side]!=null&&!Number.isSafeInteger(played[side])))throw Error("Invalid castle ledger");
      }
    }
    if(round.castle && (!["left","right"].includes(round.castle)||!castles||!Number.isSafeInteger(round.battleDay)||
       round.owner?.id!==castles[round.castle]?.id))throw Error("Invalid active castle");
    for(const report of saved.progress??[])progress.set(reportKey(report),report);
    round.restartAt??=0;
    // Older journals have no entry deadline. Never restart a wait on recovery.
    round.attackersEnterAt??=round.holder?(round.restartAt||round.start)+DEFENDER_PRIORITY_MS:0;
    if(!Number.isSafeInteger(round.attackersEnterAt))throw Error("Invalid guild war entry time");
    round.metalProtectedUntil??=0;
    round.metalRegenAt??=0;
    if(!Number.isSafeInteger(round.metalRegenAt)||round.metalRegenAt<0)throw Error("Invalid metal regeneration time");
    // Older v3 journals can contain a ten-second victory countdown.
    const validHealth=round.restartAt
      ? round.hp===0&&round.restartAt>round.start&&round.restartAt<=round.end+10000&&
        round.metalProtectedUntil>=round.restartAt&&round.metalProtectedUntil<=round.restartAt+600000&&round.rows.some(r=>r.id===round.holder)
      : round.hp>0&&round.hp<=savedMax;
    if(!Number.isSafeInteger(round.restartAt)||!validHealth)throw Error("Invalid guild war journal");
    round.level??=1;
    round.exp??=0;
    mobSerial=saved.mobSerial??0;
    if(!Number.isSafeInteger(round.metalProtectedUntil)||!Number.isSafeInteger(round.level)||round.level<1||!Number.isSafeInteger(round.exp)||
       round.exp<0||round.exp>=warXpNext(round.level)||!Number.isSafeInteger(mobSerial)||mobSerial<0)
      throw Error("Invalid guild war progress");
    if(savedMax!==metalMax()){
      round.hp=round.hp/savedMax*metalMax();
      dirty=true;
    }
    // Old journals contain HP but no timestamp for the last hit.
    if(rules.regenPercent && round.hp>0&&round.hp<metalMax()&&!round.metalRegenAt){
      round.metalRegenAt=last+(rules.regenDelay+rules.regenInterval)*1000;
      dirty=true;
    }
    if(saved.v===1){
      migrateCaptureCounts(round);
      dirty=true;
    }
    cards.restore(saved.cardCatalog);
    seats=new Map(saved.seats);
    serial=saved.serial;
    for(const p of seats.values()){
      // Earlier journals only recorded the active seven-second countdown.
      p.deaths??=p.respawn?1:0;
      if(!Number.isSafeInteger(p.deaths)||p.deaths<0)throw Error("Invalid guild war death count");
      if(!Object.hasOwn(p.build.gear,"accessory2")){
        restoreWarAccessories(p.build);
        dirty=true;
      }
      const normalized=warBuild(p.look.job,p.build,p.look.gender,cards.active);
      if(normalized)p.build=normalized;
      else{
        migrateSeat(p,cards.active);
        dirty=true;
      }
      // A patch can change issued stats while the saved gear indices stay valid.
      // Recompute without granting another revive or healing a wounded seat.
      p.stats=warStats(p.look.job,p.build,cards.active);
      if(p.mhp!==p.stats.mhp){
        p.hp=p.hp/p.mhp*p.stats.mhp;
        p.mhp=p.stats.mhp;
        dirty=true;
      }
      p.ready=false;
      if(!p.waiting&&!allowedPoint(p.x,p.y))assignSpawnPoint(p);
    }
  }
  const history=createGuildWarHistory(file);
  const commands=openCommands(file);
  let archivedStart;
  // Publish the journal first. A crash between the two writes is repaired
  // on startup using the exact settled result, never a re-ranked replay.
  function archivePrevious() {
    if(round.previous && archivedStart!==round.previous.start){
      history.archive(round.previous);
      archivedStart=round.previous.start;
    }
  }
  try { archivePrevious(); } catch(error) { history.close(); throw error; }
  function save() {
    if(file) {
      const body=JSON.stringify({v:3,maxMetal:metalMax(),crystals:[...crystals],control:{defaultHp:defaults.hp,rules,cursor,activeId,queue,cancelledStart},round,seats:[...seats],serial,mobSerial,
        cardCatalog:cards.snapshot(),...(castles?{castles,played}:{}),...(progress.size?{progress:[...progress.values()]}:{})});
      writeFileSync(file+".tmp",body,{mode:0o600,flush:true});
      renameSync(file+".tmp",file);
    }
    archivePrevious();
    lastSave=now();
    dirty=failed=false;
  }
  function persist(){
    try{save();}catch(error){
      if(!failed)log("Guild war paused: "+error.message);
      failed=true;
    }
  }
  function record(kind,detail){
    // Monster kill credit now drives private progression, even on busy frames.
    if(events.length>=256&&!["capture","kill","revive","slain"].includes(kind))return;
    events.push({kind,...detail});
  }
  function rank(){
    const rows=standings(round.rows,round.owner?.id);
    if(reportProgress)for(const row of rows)row.merit=warMerit(breaks(row),row.kills,false);
    return rows;
  }
  // Publish at the scoring boundary. A status read can roll the round over
  // before the next socket tick, even with no fighters left in the room.
  const town = new Set();
  function subscribe(listener) {
    town.add(listener);
    return () => town.delete(listener);
  }
  function announce(kind, match, row) {
    if (failed || !town.size) return;
    const notice = {kind, start:match.start, sequence:match.sequence, guild:row?.name ?? null,
      ...(match.castle?{castle:match.castle}:{})};
    if (row) Object.assign(notice, {
      ...crest(row), kills:row.kills, ...captureFields(row.captures,row.id===match.owner?.id,row.holdBonus),
    });
    if(kind==="result" && row?.winnerMerit)notice.winnerMerit=row.winnerMerit;
    if(kind==="result" && match.holder && match.holder!==row?.id){
      const defender=match.rows.find(r=>r.id===match.holder);
      if(defender)notice.defender={name:defender.name,holdBonus:defender.holdBonus};
    }
    for (const send of town) send(notice);
  }
  function regenerateMetal(at){
    const next=round.metalRegenAt;
    if(!rules.regenPercent||!next||at<next||round.restartAt||at<round.metalProtectedUntil)return;
    // Advance from the scheduled time so late frames and restarts neither
    // skip a heal nor shift the next one.
    const ticks=1+Math.floor((at-next)/(rules.regenInterval*1000));
    round.hp=Math.min(metalMax(),round.hp+ticks*metalMax()*regenPercent()/100);
    round.metalRegenAt=round.hp===metalMax()?0:next+ticks*(rules.regenInterval*1000);
    dirty=true;
  }
  const battleEnded=at=>round.idle||at>=round.end||round.restartAt>0&&at>=round.restartAt;
  function clearBattle(at){
    cards.advance();
    players.clear();monsters.clear();seats.clear();events=[];budgets.clear();host=null;
    revision++;serial=0;mobSerial=0;nextSpawn=0;last=at;
  }
  // Keep the crest and opening credit attached to the flag even after a time
  // edit. A completed slot cannot be replayed later on the same Taipei day.
  const battleDay=at=>Math.floor((at+8*HOUR)/(24*HOUR));
  const alreadyPlayed=(slot,settings=rules,completed=played)=>slot!=null && settings.schedule==="dual" &&
    completed[castleAt(settings,slot)]===battleDay(slot);
  function nextOpening(at,settings=rules,completed=played){
    let slot=nextSlot(settings,at);
    while(alreadyPlayed(slot,settings,completed))slot=nextSlot(settings,slot+1);
    return slot;
  }
  function revisedEnd(old,settings,at,end){
    const duration=durationFor(settings,round.castle);
    if((settings.schedule==="dual")!==!!round.castle || durationFor(old,round.castle)===duration)return end;
    return Math.max(at,round.start+duration*60000);
  }
  function begin(at,owner,previous,{manual=false,earliest=at,midSlot=false}={}){
    if(rules.schedule==="dual"&&!castles){
      castles={left:owner&&identity(owner),right:owner&&identity(owner)};
    }
    const slot=manual?at:currentSlot(rules,at);
    const open=rules.enabled && slot!==null && !alreadyPlayed(slot) && (midSlot || slot>=earliest);
    const start=open ? Math.max(slot,earliest) : 0;
    const castle=open?castleAt(rules,slot):null;
    round=newRound(start,castle?castles[castle]:owner,previous,rules,start);
    for(const id of crystals.keys()){
      if(id!==round.holder && id!==castles?.left?.id && id!==castles?.right?.id)crystals.delete(id);
    }
    round.hp=metalMax();
    if(castle){round.castle=castle;round.battleDay=battleDay(slot);}
    if(!open){
      round.idle=true;round.end=0;round.rows=[];
      round.nextStart=nextOpening(Math.max(at,earliest));
    }else round.end=slot+durationFor(rules,castle)*60000;
    clearBattle(at);
  }
  function applyRules(job,at){
    const old=rules;
    rules=job.rules;activeId=job.id;revision++;
    if(!rules.enabled){
      if(!round.idle){
        cancelledStart=round.start;
        announce("cancel",round,null);
      }
      begin(at,round.owner,round.previous);
    }else if(round.idle){
      begin(at,round.owner,round.previous,{manual:rules.schedule==="manual",midSlot:true});
    }else{
      // Keep the same round ID, HP fraction, seats, cooldowns and death
      // deadlines. New protection and revive timers apply on the next event.
      if(old.hp!==rules.hp)round.hp=round.hp/metalMax(old.hp)*metalMax();
      const incumbent=round.rows.find(r=>r.id===round.owner?.id);
      if(incumbent)incumbent.captures+=rules.opening-old.opening;
      // Switching the schedule never reassigns a match already in progress.
      round.end=revisedEnd(old,rules,at,round.end);
      if(round.hp>0&&round.hp<metalMax()&&
        (old.regenDelay!==rules.regenDelay||old.regenInterval!==rules.regenInterval||old.regenPercent!==rules.regenPercent)){
        round.metalRegenAt=rules.regenPercent?at+(rules.regenDelay+rules.regenInterval)*1000:0;
      }
    }
    dirty=true;
  }
  function due(job){
    return job.mode==="next" ? (round.idle ? round.nextStart??Infinity : round.end) : job.due;
  }
  function order(){queue.sort((a,b)=>due(a)-due(b)||a.id-b.id);}
  function finish(at){
    const finished=round;
    const rows=standings(round.rows,round.owner?.id,round.holder,rules.hold);
    const top=rows[0];
    const winner=top && (top.score>0 || top.kills>(rows[1]?.kills??0) || top.openingOwner) ? identity(top) : null;
    // Award the declared winner after all tiebreaks. The final holder's
    // ranking bonus has already been applied and does not grant merit.
    if(reportProgress)for(const row of rows){
      const won=row.id===winner?.id;
      row.merit=warMerit(breaks(row),row.kills,won);
      if(won)row.winnerMerit=meritRules.winner;
      // Replace pending XP with final event counts and the winner flag.
      if(row.merit>0)queueProgress(row,won);
    }
    const result={start:round.start,end:round.end,winner,rows};
    if(finished.castle){
      result.castle=finished.castle;
      castles[finished.castle]=winner;
      played[finished.castle]=finished.battleDay;
    }
    // Always settle with the old scoring rules before installing a next-round
    // change, even when a scheduled job coincides with the exact cutoff.
    let switched=false;
    while(queue.length && due(queue[0])<=finished.end){
      const job=queue.shift();
      rules=job.rules;activeId=job.id;switched=true;
    }
    begin(at,winner,result,{earliest:finished.end,manual:switched&&rules.schedule==="manual"});
    persist();
    announce("result",{...finished,rows},winner ? top : null);
  }
  function boundary(at){
    if(failed){
      if(at-lastSave>1000){lastSave=at;persist();}
      if(failed)return;
    }
    // Advance in time order. Never synthesize battles in disabled windows.
    while(!failed){
      order();
      const job=queue[0], when=job?due(job):Infinity;
      if(round.idle){
        if(when<=at && when<=(round.nextStart??Infinity)){
          queue.shift();applyRules(job,when);persist();continue;
        }
        if(round.nextStart==null||round.nextStart>at)return;
        begin(Math.min(at,when),round.owner,round.previous,{earliest:round.nextStart});
        persist();continue;
      }
      if(when<=at && when<round.end){
        regenerateMetal(when);
        queue.shift();applyRules(job,when);persist();continue;
      }
      if(!battleEnded(at))return regenerateMetal(at);
      if(at<round.end){restartBattle();persist();return;}
      finish(when>round.end && when<=at ? round.end : at);
    }
  }
  function accept(change){
    cursor=change.id;
    if(change.mode==="cancel")queue=queue.filter(job=>job.id!==change.target);
    else if(change.mode==="now")applyRules(change,change.at);
    else queue.push({id:change.id,mode:change.mode,due:change.due??null,rules:change.rules});
    order();
    persist();
  }
  if(!resuming && initial!==defaults){
    begin(last,owner,null,{earliest:last-24*HOUR});
    dirty=true;
  }
  // A committed command survives a crash between the SQLite commit and
  // journal rename. No untrusted input is applied directly to the arena.
  for(const change of commands.since(cursor)){
    if(!validRules(change.rules)&&change.mode!=="cancel")throw Error("Corrupt war settings log");
    upgradeMetalDefault(change.rules);
    boundary(change.at);accept(change);
  }
  const version=()=>[cursor,activeId,round.start,!!round.idle,rules.hp].join("/");
  // Forecast the first playable slot without applying commands, changing the
  // ledger, or exposing the private command queue. A "next" command follows
  // the current cutoff (or next opening) even if another command moves it.
  function previewSchedule(){
    const scheduleChanges=[], completed={...played};
    let settings=rules,end=round.idle?null:round.end;
    if(round.castle)completed[round.castle]=round.battleDay;
    let nextStart=round.idle?round.nextStart:nextOpening(end,settings,completed);
    let nextCastle=castleAt(settings,nextStart);
    const pending=queue.slice();
    while(pending.length){
      const when=job=>job.mode==="next"?(end??nextStart??Infinity):job.due;
      pending.sort((a,b)=>when(a)-when(b)||a.id-b.id);
      const job=pending.shift(), at=when(job), old=settings;
      settings=job.rules;
      const change=timetable(settings);
      if(JSON.stringify(change)!==JSON.stringify(timetable(old)) ||
         (change.enabled && change.schedule==="manual" && end==null)){
        scheduleChanges.push({mode:job.mode,effectiveAt:Number.isFinite(at)?at:null,
          ...(!old.enabled && change.enabled?{reopens:true}:{}),...change});
      }
      if(!Number.isFinite(at) || (nextStart!=null && nextStart<at))continue;
      const settling=end===at;
      if(end!=null && end<=at)end=null;
      if(!settings.enabled){
        if(end!=null && round.castle)delete completed[round.castle];
        end=nextStart=nextCastle=null;
      }else if(end!=null){
        end=revisedEnd(old,settings,at,end);
        nextStart=nextOpening(end,settings,completed);
        nextCastle=castleAt(settings,nextStart);
      }else{
        const slot=settings.schedule==="manual"?at:currentSlot(settings,at);
        const opens=slot!=null && (!settling||slot===at) && !alreadyPlayed(slot,settings,completed);
        nextStart=opens?at:nextOpening(at,settings,completed);
        nextCastle=castleAt(settings,opens?slot:nextStart);
      }
    }
    return {nextStart,nextCastle,scheduleChanges};
  }
  function scheduleStatus(admin=false){
    const projected=!admin && queue.length ? previewSchedule():null;
    const nextStart=projected?projected.nextStart:round.idle?round.nextStart:nextOpening(round.end,rules,
      round.castle?{...played,[round.castle]:round.battleDay}:played);
    const info={nextStart};
    if(!admin)info.scheduleChanges=projected?.scheduleChanges??[];
    if(projected)info.nextCastle=projected.nextCastle;
    if(castles && (round.castle || rules.schedule==="dual")){
      info.castle=round.castle??null;
      if(!projected)info.nextCastle=castleAt(rules,nextStart);
      info.castles=admin?{left:castles.left?.name??null,right:castles.right?.name??null}:castles;
    }
    return info;
  }
  function manage(actor,request={}){
    const at=now();boundary(at);
    if(!actor)return {error:"denied"};
    if(failed)return {error:"unavailable"};
    if(request.mode!=="read"){
      if(request.version!==version())return {error:"changed"};
      const {mode,due:when,target,rules:settings}=request;
      if(mode==="now"&&!round.idle&&settings?.enabled===false&&request.confirmCancel!==round.start)
        return {error:"confirm_cancel"};
      let cmd;
      if(mode==="cancel"){
        if(!queue.some(q=>q.id===target))return {error:"changed"};
        cmd={mode,target};
      }else{
        if(!["now","at","next"].includes(mode)||!validRules(settings))return {error:"invalid"};
        if(mode==="at" && (!Number.isSafeInteger(when)||when<=at||when>at+366*24*HOUR||
            queue.some(job=>job.due===when)))return {error:"invalid_time"};
        if(mode==="next" && ((round.idle&&!round.nextStart)||queue.some(j=>j.mode==="next")))return {error:"no_next"};
        if(mode!=="now" && queue.length>=20)return {error:"full"};
        cmd={mode,rules:{...settings},due:mode==="at"?when:null};
      }
      accept(commands.record(actor,at,cmd,rules));
      boundary(at);
      if(failed)return {error:"unavailable"};
    }
    return {version:version(),activeId,rules,now:at,start:round.start,end:round.end,open:!round.idle,
      ...scheduleStatus(true),hp:round.hp,
      players:[...players.values()].filter(p=>!p.offline).length,owner:round.owner?.name??null,
      queue:queue.map(q=>({...q,effectiveAt:Number.isFinite(due(q))?due(q):null})),history:commands.recent()};
  }
  function status() {
    const at=now();boundary(at);
    return {protocol:WAR_PROTOCOL,now:at,start:round.start,end:round.end,owner:round.owner,holder:round.holder,
      open:!round.idle,attackersEnterAt:round.idle?0:round.attackersEnterAt,cancelledStart,...scheduleStatus(),rules:{...rules,hp:metalMax(),regenPercent:regenPercent()},holdPoints:rules.hold,
      ...(reportProgress?{meritRules}:{}),
      epoch:round.sequence,restartAt:round.restartAt,metalProtectedUntil:round.metalProtectedUntil,metal:round.hp,maxMetal:metalMax(),rows:rank(),previous:round.previous,paused:failed,
      level:round.level,exp:round.exp};
  }
  const drawCorner=()=>corners[Math.floor(random()*corners.length)];
  function assignSpawnPoint(p,[x,y]=drawCorner(),slot=0) {
    p.x=(x+.5+[0,-1,1][slot])*CELL;
    p.y=(y+.5)*CELL;
  }
  // A downed seat cannot move. Its last accepted position is also its
  // revival position, even if the player reconnects after the countdown.
  function beginLife(p,at) {
    p.hp=p.mhp;p.face=0;p.respawn=0;p.protect=at+2200;p.life=(p.life||0)+1;
    p.attack=0;p.lastMove=at;
    p.effects={};p.fields={};p.regenAt=at;p.regen5At=at+5000;
    dirty=true;
  }
  function prepare({user,profile:rawProfile,build:loadout},reconnect) {
    const clean=validatePartyProfile(rawProfile);
    const job=clean?.look.promotion??clean?.look.job;
    const build=clean&&warBuild(job,loadout,clean.look.gender,cards.active);
    if(!build)return {error:"build"};
    if(rawProfile.look.equip?.falcon===true)clean.look.equip.falcon=true;
    const look=warAppearance(job,clean.look,build.gear);
    const old=seats.get(user.seat);
    if(old&&old.guild!==user.guild)return {error:"switched"};
    // A fresh deployment can change equipment and talents after leaving.
    // An existing connection or an automatic resume must use its original kit.
    const changed=old&&JSON.stringify(old.build)!==JSON.stringify(build);
    if(old&&(old.look.job!==job||(changed&&(reconnect||(!old.offline&&players.has(old.id)))))){
      return {error:"locked",build:old.build,job:old.look.job};
    }
    return {user,clean,job,look,build,old,changed};
  }
  function castleOwners() {
    const flags=castles && (round.castle || rules.schedule==="dual")
      ? [castles.left,castles.right] : [round.owner];
    return new Map(flags.filter(Boolean).map(g=>[g.id,g]));
  }
  // The opening owner can share an object with the previous settlement.
  // Replace live records only, leaving every completed round untouched.
  function setEmblems({removals,emblems},requested=new Map()) {
    if(!Array.isArray(removals)||removals.some(d=>typeof d!=="string" || !/^[a-f0-9]{64}$/.test(d)))
      throw Error("Invalid removal feed");
    if(!removals.length && !requested.size)return;
    boundary(now());
    const current=castleOwners(),badges=new Map(),removed=new Set(removals);
    for(const [id,owner] of requested){
      const badge=emblems?.[id];
      if(badge!==null && (!Number.isInteger(badge?.emblem)||badge.emblem<0||badge.emblem>19||
          (badge.pixels!==null&&!validGuildPixels(badge.pixels))))throw Error("Invalid castle emblem");
      // A settlement, renewal or takedown during the request takes precedence.
      if(current.get(id)===owner)badges.set(id,badge===null?{emblem:owner.emblem}:crest(badge));
    }
    let changed=false;
    function repaint(row){
      if(!row)return row;
      const badge=badges.get(row.id)??row;
      let pixels=badge.pixels;
      if(pixels && removed.size && removed.has(createHash("sha256").update(row.id+"\x1f"+pixels).digest("hex")))
        pixels=undefined;
      if(row.emblem===badge.emblem && row.pixels===pixels)return row;
      changed=true;
      const {pixels:old,...clean}=row;
      return {...clean,emblem:badge.emblem,...(pixels?{pixels}:{})};
    }
    round.rows=round.rows.map(repaint);
    round.owner=repaint(round.owner);
    if(castles)for(const side of ["left","right"])castles[side]=repaint(castles[side]);
    if(changed){revision++;dirty=true;persist();}
  }
  function setEmblemRemovals(removals){setEmblems({removals});}
  function updateCastleEmblem(row){
    if(!castles)return;
    for(const side of ["left","right"]){
      if(castles[side]?.id===row.id)castles[side]=identity(row);
    }
  }
  // Guild names and artwork come from the redeemed pass, never a client profile.
  function refreshEmblem(user) {
    const row=round.rows.find(r=>r.id===user.guild);
    if(!row || failed || now()>=round.end)return;
    reinforce(user.guild,user.research);
    const badge=crest(user), name=user.name??row.name;
    if(row.name===name && row.emblem===badge.emblem && row.pixels===badge.pixels)return;
    delete row.pixels;
    Object.assign(row,badge,{name});
    // The previous winner is an immutable snapshot, even for a repeat owner.
    if(round.owner?.id===row.id)round.owner=identity(row);
    updateCastleEmblem(row);
    revision++;
    dirty=true;
  }
  function admit({user,clean,job,look,build,old,changed},at,corner,slot) {
    let row=round.rows.find(r=>r.id===user.guild);
    if(!row){
      row={id:user.guild,name:user.name,...crest(user),captures:0,kills:0,reached:0};
      round.rows.push(row);
      reinforce(user.guild,user.research);
      updateCastleEmblem(row);
    }else refreshEmblem(user);
    let p=old;
    if(!p||p.waiting) {
      const stats=warStats(job,build,cards.active);
      p={id:old?.id??++serial,life:old?.life??0,name:clean.name,guild:user.guild,build,stats,mhp:stats.mhp,
        deaths:old?.deaths??0,revive:stats.revives||0};
      beginLife(p,at);
      seats.set(user.seat,p);
    }else if(changed){
      // Keep the same life, damage ledger, respawn deadline and loot history.
      // Removing and re-equipping Osiris must not replenish its spent charge.
      p.rollKit??=[WAR_WEAPONS[p.build.gear.weapon].attack,...p.skills];
      const stats=warStats(job,build,cards.active);
      p.revivesUsed??=(p.stats.revives??0)-(p.revive??0);
      p.revive=Math.max(0,(stats.revives??0)-p.revivesUsed);
      if(p.mhp!==stats.mhp)p.hp=p.hp/p.mhp*stats.mhp;
      p.mhp=stats.mhp;
      p.stats=stats;
      p.build=build;
    }
    if(corner)assignSpawnPoint(p,corner,slot);
    if(p.rollSeed===undefined){
      p.rollSeed=randomInt(0x100000000);
      p.picks=[];
      p.gems={};
      p.boxes={};
    }
    // Display layers and eligible skills always follow the admitted equipment.
    p.look=look;
    p.skills=warSkillSelection(job,build,clean.look.gender).equipped;
    p.offline=0;p.ready=false;p.seq=0;p.lastPacket=at;p.lastMove=at;
    p.moveCredit=48;
    if(p.respawn && at>=p.respawn)beginLife(p,at);
    p.fields??={};p.food??={};p.extraGems??={};
    if(changed)p.fields={};
    prepareCombat(p,at,changed);
    players.set(p.id,p);revision++;
    dirty=true;
    // Chest eligibility depends on the original basic attack and skills.
    const rollKit=p.rollKit??[WAR_WEAPONS[build.gear.weapon].attack,...p.skills];
    return {id:p.id,spawn:pose(p),profile:{name:p.name,look:p.look},rollSeed:p.rollSeed,rollKit,picks:[...p.picks],progress:combatProgress(p)};
  }
  // The client sends pickup IDs, never an XP amount. A monster can contribute
  // to the whole battlefield once, and only its credited killer can collect it.
  function collect(id,ids,food=[]){
    const p=players.get(id);
    if(!p||p.offline||failed||battleEnded(now())||!Array.isArray(ids)||ids.length>64||
       !Array.isArray(food)||food.length>64)return false;
    if(p.ready&&living(p))for(const nid of food){
      if(!Number.isSafeInteger(nid)||nid>=0||!Object.hasOwn(p.food,nid))continue;
      delete p.food[nid];
      combat.potion(p);
      dirty=true;
    }
    const personal=p.bonus;
    for(const nid of ids){
      if(!Number.isSafeInteger(nid)||nid>=0||!Object.hasOwn(p.gems,nid))continue;
      gainPersonal(p,p.gems[nid]+(p.extraGems[nid]??0),round.level);
      delete p.extraGems[nid];
      round.exp+=p.gems[nid];
      delete p.gems[nid];
      dirty=true;
    }
    const before=round.level;
    while(round.exp>=warXpNext(round.level)){
      round.exp-=warXpNext(round.level);
      round.level++;
    }
    if(before!==round.level||personal!==p.bonus){
      for(const q of players.values()){
        const added=round.level-before+(p===q?p.bonus-personal:0);
        if(added)combat.heal(q,q.mhp*.3*added,"level");
      }
      persist();
    }
    return !failed;
  }
  function progression(id){
    const p=players.get(id);
    if(p)return combatProgress(p);
  }
  function upgrade(id,index,choice,deity){
    const p=players.get(id);
    if(!p||p.offline||failed||battleEnded(now()))return false;
    if(deity!==undefined){
      const basic=WAR_WEAPONS[p.build.gear.weapon].attack;
      if(round.level+p.bonus<20||deity!==basic&&!p.skills.includes(deity)||p.deity&&p.deity!==deity)return false;
      p.deity=deity;
    }else if(!train(p,round.level,index,choice))return false;
    dirty=true;
    return true;
  }
  function pickChest(id,index,choice,box){
    const p=players.get(id);
    if(!p||p.offline||failed||battleEnded(now())||!Number.isSafeInteger(index)||index<0||
       index>=chestLimit(round.level)||index>p.picks.length||!Number.isInteger(choice)||choice<0||choice>2)return null;
    if(index===p.picks.length){
      const paid=index>=guaranteedChests(round.level);
      if(paid&&(!Number.isSafeInteger(box)||!Object.hasOwn(p.boxes,box)))return null;
      if(Number.isSafeInteger(box))delete p.boxes[box];
      pickLoot(p,index,choice);
      p.picks.push(choice);
      persist();
    }
    return failed?null:p.picks[index];
  }
  // A party has a single admission boundary. Validate every seat before
  // touching the roster, the ranking or anyone's existing build.
  function joinParty(entries,start,reconnect=false){
    const at=now();boundary(at);
    if(round.idle)return {error:"closed"};
    if(failed)return {error:"unavailable"};
    if(start!==round.start)return {error:"ended"};
    if(round.restartAt)return {error:"restarting"};
    if(!entries.length||entries.length>PARTY_LIMIT||
       new Set(entries.map(e=>e.user.seat)).size!==entries.length)return {error:"party"};
    if(entries.some(e=>!e.user.seat||!e.user.guild||e.user.guild!==entries[0].user.guild))
      return {error:"party_guild"};
    // All members share a guild. The later deadline wins, including for parties.
    const reviveAt=Math.max(...entries.map(({user})=>seats.get(user.seat)?.respawn||0));
    const entryAt=entries[0].user.guild===round.holder?0:round.attackersEnterAt;
    const until=Math.max(reviveAt,entryAt);
    if(until>at)return {error:entryAt>reviveAt?"defender_priority":"respawning",retryAfterMs:until-at};
    const seatsToJoin=entries.map(entry=>prepare(entry,reconnect));
    for(const [index,seat] of seatsToJoin.entries()){
      if(seat.error)return {...seat,index};
    }
    const old=seatsToJoin[0].old;
    if(reconnect&&(!old||old.waiting))return {error:"restarted"};
    const resume=entries.length===1&&old&&!old.waiting&&(reconnect||old.respawn);
    const corner=resume?null:drawCorner();
    // Persist new builds and roll sequences together before welcoming any member.
    const needsSave=seatsToJoin.some(seat=>seat.changed||seat.old?.rollSeed===undefined);
    const joined=seatsToJoin.map((seat,i)=>admit(seat,at,corner,i));
    if(needsSave)persist();
    return failed?{error:"unavailable"}:{joined};
  }
  function join(user,profile,build,start,reconnect=false){
    const result=joinParty([{user,profile,build}],start,reconnect);
    return result.joined?.[0]??result;
  }
  function leave(id){
    const p=players.get(id);
    if(!p)return;
    p.offline=now()+5000;
  }
  // Only the socket service supplies user, from a freshly redeemed pass.
  function skillInfo(user){
    const result={};
    if(user.cast_skill)for(const key of ["recall","guardian"]){
      if(user.research?.[key])result[key]=!round.usedSkills?.some(u=>u.guild===user.guild&&u.skill===key);
    }
    return result;
  }
  function castSkill(user,skill){
    const at=now();
    boundary(at);
    if(round.idle||round.restartAt||failed)return "unavailable";
    const p=seats.get(user.seat);
    if(!p?.ready||p.offline||players.get(p.id)!==p||p.guild!==user.guild)return "denied";
    const skills=skillInfo(user);
    if(!Object.hasOwn(skills,skill))return "denied";
    if(!skills[skill])return "used";
    if(skill==="recall"){
      const down=[...players.values()].filter(q=>q.guild===p.guild&&q.ready&&!q.offline&&q.respawn>at);
      if(!down.length)return "empty";
      for(const member of down)beginLife(member,at);
      record("recall",{guild:p.guild,count:down.length});
    }else{
      if(round.holder!==p.guild)return "holder";
      const pool=Object.keys(WAR_GUARDIANS),kind=pool[Math.floor(random()*pool.length)];
      const {hp}=WAR_GUARDIANS[kind];
      round.guardian={id:-(++mobSerial),kind,guardianGuild:p.guild,hp,mhp:hp,
        x:CENTER.x,y:CENTER.y+64,face:0,attack:0,next:at+1000,pulse:at+5000,updated:at};
      record("guardian",{guild:p.guild,monster:kind});
      revision++;
    }
    (round.usedSkills??=[]).push({guild:p.guild,skill});
    persist();
    return failed?"unavailable":"ok";
  }
  // The host never controls the guardian. Its melee and shockwave share
  // the same enemy filter, including spawn protection and guild immunity.
  function defend(at){
    const mob=round.guardian;
    if(!mob)return;
    const def=WAR_GUARDIANS[mob.kind];
    const enemies=[...players.values()].filter(p=>p.ready&&!p.offline&&living(p)&&p.guild!==mob.guardianGuild&&
      p.protect<=at&&distance(p,CENTER)<=480);
    const nearest=enemies.sort((a,b)=>distance(a,mob)-distance(b,mob))[0];
    const goal=nearest??CENTER,d=distance(mob,goal);
    const step=Math.min(d,def.speed*clamp(at-mob.updated,0,250)/1000);
    mob.updated=at;
    if(d>62 && step>0){
      const dx=(goal.x-mob.x)*step/d,dy=(goal.y-mob.y)*step/d;
      if(moved(mob,mob.x+dx,mob.y+dy,step+.01))dirty=true;
    }
    if(!nearest)return;
    if(at>=mob.pulse && d<=190){
      mob.attack=at;mob.pulse=at+6000;mob.next=at+1250;
      record("pulse",{id:mob.id});
      for(const enemy of enemies)if(distance(mob,enemy)<=190){
        hurt(mob,enemy,def.damage,at);
        record("control",{to:enemy.id,slow:1,stun:0});
      }
      dirty=true;
    }else if(at>=mob.next && d<=76){
      mob.next=at+1250;mob.attack=at;
      hurt(mob,nearest,def.damage,at);
      dirty=true;
    }
  }
  function spawn(at) {
    if(at<nextSpawn||monsters.size>=Math.min(45,6+players.size*2))return;
    nextSpawn=at+850;
    const id=++mobSerial,kind=kinds[(id-1)%kinds.length],def=WAR_MONSTERS[kind];
    const gate=gates[(id+Math.floor(random()*gates.length))%gates.length];
    const elite=id%9===0;
    const mhp=elite?def.hp*2:def.hp;
    monsters.set(-id,{id:-id,kind,...gate,hp:mhp,mhp,elite,face:0,next:at+500,attack:0});
    revision++;
  }
  function hurt(from,target,damage,at,reflected=false,magic=false){
    if(!target?.ready||!living(target)||target.protect>at||target.guild===from.guild||target.guild===from.guardianGuild)return 0;
    const raw=from.id>0?damage*(rules.pvp/100):damage;
    if(!(raw>0))return 0;
    combat.sustain(target,at);
    const defended=combat.defend(target,raw,at,from,magic);
    const amount=Math.min(target.hp,defended);
    if(!Number.isFinite(amount)||amount<=0)return 0;
    record("hurt",{from:from.id,to:target.id,amount,life:target.life});
    target.hp-=amount;
    if(target.hp===0){
      const kaizel=target.effects.kaizel?.until>at?target.effects.kaizel.revive:0;
      target.effects={};target.fields={};
      if(target.revive>0||kaizel){
        if(!kaizel){
          target.revive--;target.revivesUsed=(target.revivesUsed??0)+1;
        }
        target.hp=target.mhp*(kaizel||1);target.protect=at+1000;
        target.life++;
        record("revive",{to:target.id});
      }else{
        target.deaths++;
        target.respawnMs=1000*Math.min(rules.respawnMax,rules.respawn+rules.respawnStep*(target.deaths-1));
        target.respawn=at+target.respawnMs;
        if(from.guild){
          const row=round.rows.find(r=>r.id===from.guild);
          row.kills++;
          queueProgress(row);
          record("kill",{by:from.name,victim:target.name});
        }
      }
      persist();
    }else if(!reflected)combat.reflect(target,from,amount,at);
    dirty=true;
    return amount;
  }
  function restartBattle(){
    round.restartAt=0;
    round.hp=metalMax();
    round.metalRegenAt=0;
    round.level=1;round.exp=0;
    // Any remaining death timer began after the capture, during live combat.
    for(const [key,{id,life,deaths,respawn,respawnMs,name,guild,look,build,stats,mhp}] of seats){
      seats.set(key,{id,life,deaths,respawn,respawnMs,name,guild,look,build,stats,mhp,hp:mhp,waiting:true});
    }
    players.clear();monsters.clear();budgets.clear();
    host=null;nextSpawn=0;events=[];revision++;
  }
  function strike(p,id,amount,at,reflected=false,magic=false){
    const guard=round.guardian;
    const target=id===0?CENTER:id>0?players.get(id):id===guard?.id?guard:monsters.get(id);
    if(guard && target===guard && guard.guardianGuild===p.guild)return;
    if(!target||!living(p)||!Number.isFinite(amount)||amount<=0||
       id===0&&(!round.hp||at<round.metalProtectedUntil||p.guild===round.holder)||
       id>0&&(target.guild===p.guild||!living(target)))return 0;
    // Limit burst damage across reconnects, separately per target so
    // real area hits on a crowd don't consume another target's allowance.
    const key=p.id+":"+id;
    const budget=budgets.get(key)??{at,credit:MAX_HIT};
    budget.credit=Math.min(MAX_HIT,budget.credit+Math.max(0,at-budget.at)*1.5);
    const dealt=Math.min(amount,budget.credit);
    budgets.set(key,{at,credit:budget.credit-dealt});
    if(!dealt)return 0;
    p.protect=0;dirty=true;
    if(id>0)return hurt(p,target,dealt,at,reflected,magic);
    if(id===0)regenerateMetal(at);
    const loss=Math.min(id===0?round.hp:target.hp,dealt);
    record("impact",{from:p.id,to:id,amount:loss});
    if(id===0){
      round.hp=Math.max(0,round.hp-dealt);
      if(round.hp>0){
        round.metalRegenAt=rules.regenPercent?at+(rules.regenDelay+rules.regenInterval)*1000:0;
      }else{
        const row=round.rows.find(r=>r.id===p.guild);
        if(round.guardian)revision++;
        creditCapture(round,row,at,rules);
        queueProgress(row);
        for(const seat of seats.values())if(seat.respawn)beginLife(seat,at);
        record("capture",{guild:row.name,by:p.name,captures:row.captures});
        persist();
        announce("capture",round,row);
      }
    }else{
      target.hp=Math.max(0,target.hp-dealt);
      if(target===guard){
        if(!target.hp){
          delete round.guardian;
          revision++;
          record("defeated",{monster:target.kind});
          persist();
        }
        return loss;
      }
      if(!target.hp){
        monsters.delete(id);revision++;
        p.gems[id]=WAR_MONSTERS[target.kind].exp*(target.elite?5:1);
        const chest=target.elite||random()<.0025;
        if(chest)p.boxes[id]=true;
        const food=target.elite||random()<.015||p.hp<p.mhp*.4&&at-(p.lastMeatAt??round.start)>45000;
        if(food){p.food[id]=true;p.lastMeatAt=at;}
        if(combat.extraGem(p,target))p.extraGems[id]=WAR_MONSTERS[target.kind].exp;
        record("slain",{id,by:p.id,...chest?{chest:true}:{},...food?{food:true}:{}});
        combat.monsterKill(p);
      }
    }
    return loss;
  }
  function hostReport(list,at){
    if(!Array.isArray(list)||list.length>45)return;
    for(const row of list){
      if(!Array.isArray(row))continue;
      const [id,x,y,face]=row,mob=monsters.get(id);
      if(!mob||mob.stunnedUntil>at||!moved(mob,x,y,120))continue;
      if(Number.isInteger(face))mob.face=face&7;
    }
  }
  // The elected host animates pursuit but cannot choose victims or suppress
  // contact damage by withholding a collision report.
  function melee(at){
    for(const mob of monsters.values()){
      if(mob.next>at||mob.stunnedUntil>at)continue;
      const def=WAR_MONSTERS[mob.kind];
      let target,range=def.radius+40;
      for(const q of players.values()){
        if(!q.ready||!living(q)||q.protect>at)continue;
        const d=distance(q,mob);
        if(d<=range){range=d;target=q;}
      }
      if(!target)continue;
      mob.next=at+1250;mob.attack=at;
      hurt(mob,target,def.damage*(mob.elite?1.5:1),at);
    }
  }
  function control(id,input){
    const at=now();
    if(queue.length && due(queue[0])<=at)boundary(at);
    const p=players.get(id);
    if(!p||p.offline||battleEnded(at)||failed||input?.t!=="native"||
       !Number.isSafeInteger(input.seq)||input.seq<=p.seq||input.life!==p.life)return;
    p.seq=input.seq;
    if(!p.ready){
      p.ready=true;
      p.regenAt=at;
      if(p.regen5At<=at)p.regen5At=at+5000;
      if(!p.entered){p.protect=at+2200;p.entered=true;}
      revision++;
    }
    p.lastPacket=at;
    if(!living(p))return;
    combat.sustain(p,at);
    p.moveCredit=Math.min(220,p.moveCredit+clamp(at-p.lastMove,0,500)*.55);p.lastMove=at;
    if(Number.isFinite(input.x)&&Number.isFinite(input.y)){
      const delta=Math.hypot(input.x-p.x,input.y-p.y);
      if(moved(p,input.x,input.y,p.moveCredit)){
        p.moveCredit-=delta;
        if(delta)p.movedAt=at;
      }
    }
    if(Number.isInteger(input.face))p.face=input.face&7;
    if(Array.isArray(input.actions)){
      for(const intent of input.actions.slice(0,8)){
        if(!intent||!living(p)||failed)continue;
        const {skill,target,life}=intent;
        if(target!=null){
          if(!Number.isSafeInteger(target))continue;
          if(target===0&&life!==round.sequence)continue;
          if(target>0&&players.get(target)?.life!==life)continue;
        }
        combat.cast(p,skill,target,at);
      }
    }
    if(id===host)hostReport(input.mobs,at);
    dirty=true;
    if(Array.isArray(input.actions)&&input.actions.length)return {at,cooldowns:{...p.cooldowns}};
  }
  function entities(){
    const all=[...players.values(),...monsters.values()];
    if(round.guardian)all.push(round.guardian);
    return all;
  }
  function tick() {
    const at=now();
    boundary(at);
    if(!failed){
      for(const p of players.values()){
        if(p.offline&&p.offline<=at){players.delete(p.id);revision++;continue;}
        // During the five-second disconnect grace period, leave the revival
        // to admit() so a late exit cannot turn it into a fresh corner spawn.
        if(!p.offline&&p.respawn&&at>=p.respawn)beginLife(p,at);
        if(!p.offline&&living(p)&&p.ready){
          const hp=p.hp;
          combat.step(p,at);
          if(hp!==p.hp)dirty=true;
        }
      }
      if(!eligible(players.get(host)))host=[...players.values()].find(eligible)?.id??null;
      if(host)spawn(at);
      melee(at);
      defend(at);
      if(at-last>=5000){
        for(const [key,budget] of budgets)if(at-budget.at>5000)budgets.delete(key);
        last=at;
      }
      if(dirty&&at-lastSave>=5000)persist();
    }
    const updates=events;events=[];
    return {start:round.start,at,end:round.end,maxMetal:metalMax(),holdPoints:rules.hold,idle:!!round.idle,host,epoch:round.sequence,restartAt:round.restartAt,metalProtectedUntil:round.metalProtectedUntil,hp:round.hp,holder:round.holder,revision,events:updates,
      level:round.level,exp:round.exp,entities:entities().map(pose),paused:failed};
  }
  function roster(){
    return entities().map(p=>p.id>0?
      {id:p.id,name:p.name,guild:p.guild,look:p.look,mhp:p.mhp}:{id:p.id,kind:p.kind,mhp:p.mhp,elite:p.elite,...(p.guardianGuild?{guardianGuild:p.guardianGuild}:{})});
  }
  return {join,joinParty,castSkill,skillInfo,reinforce,refreshEmblem,manage,castleOwners,setEmblems,setEmblemRemovals,leave,control,collect,pickChest,progression,upgrade,status,tick,save,roster,rank,subscribe,history,flushProgress,
    updateCards(data){
      if(cards.update(data,seats.size>0))dirty=true;
    },
    get cardIds(){return Object.keys(cards.active).map(Number);},
    get pendingCards(){return cards.pending;},
    close(){try{save();}finally{history.close();commands.close();}},
    get start(){return round.start;},get epoch(){return round.sequence;},
    // Existing sockets retain the ending battle until its five seconds elapse.
    get battleEpoch(){return round.sequence-(round.restartAt?1:0);}};
}
