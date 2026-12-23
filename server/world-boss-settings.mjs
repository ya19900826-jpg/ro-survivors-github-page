import {BOSS_MODES,WORLD_BOSS_RATE,WORLD_BOSS_TUNING} from "../ro-survivors-frontend-2026-12-02/standalone-world-boss-protocol.js";
import {ARENA_PLAYERS_PER_TREMOR,ARENA_MAX_TREMORS} from "../ro-survivors-frontend-2026-12-02/standalone-world-boss-arena-protocol.js";

// How hard a boss is, next to its timetable and HP in the same set of rules.
// Percentages are whole numbers. Only the shared map (world-boss-arena.mjs)
// reads the last four: the dungeon boss casts in each player's own browser.
const strengthLimits={
  attack:[10,5000],        // her own damage, % of the original queen's
  size:[50,250],           // her body; at 250 she still stops within reach of her jaws
  casting:[50,200],        // how often she casts, %; past 200 her moves leave no gap
  spread:[1,100],          // one more tremor target for every this many fighters
  spreadMax:[1,20],        // tremor targets at most
  bar:[50,2000],           // thickness of the bar that makes her burrow, %
};
// How automatic HP follows from a hunt (nextWorldBossPool).
const tuningLimits={
  goal:[1,120],            // a hunt should last this many minutes
  grow:[0,300],            // HP added when she falls too soon, %
  shrink:[0,90],           // HP removed at most when it takes too long, %
};
// What one hunter can take off her in a second (worldBossPointLimit).
const rateLimits={
  rateFirst:[10,5000],     // points a second when the event opens
  rateMax:[10,5000],       // points a second from rateRamp on; never below rateFirst
  rateRamp:[1,120],        // minutes from one to the other
};
const limits={...strengthLimits,...tuningLimits,...rateLimits};
// crowd: the pool grows with the hunters, and hp is each hunter's part of it.
const extraKeys=[...Object.keys(limits),"crowd"];
function initialExtras(mode){
  const {attack,size}=BOSS_MODES[mode],{goal,grow,shrink}=WORLD_BOSS_TUNING;
  return {attack:attack*100,size:size*100,casting:100,spread:ARENA_PLAYERS_PER_TREMOR,spreadMax:ARENA_MAX_TREMORS,bar:100,
    goal,grow:grow*100,shrink:shrink*100,
    rateFirst:WORLD_BOSS_RATE.first,rateMax:WORLD_BOSS_RATE.max,rateRamp:WORLD_BOSS_RATE.ramp/60,crowd:false};
}
// Rules saved before these fields existed, or sent by an older dashboard,
// keep the values of base (by default the event's own).
export function completeBossRules(rules,mode,base=initialExtras(mode)){
  if(!rules || typeof rules!=="object")return rules;
  return {...Object.fromEntries(extraKeys.map(k=>[k,base[k]])),...rules};
}
// The same as multipliers, for the battle.
export function strengthOf(r){
  return {attack:r.attack/100,size:r.size/100,casting:r.casting/100,spread:r.spread,spreadMax:r.spreadMax,bar:r.bar/100,rate:r.rateMax};
}
export function rateOf(r){
  return {first:r.rateFirst,max:r.rateMax,ramp:r.rateRamp*60};
}
export function tuningOf(r){
  return {goal:r.goal,grow:r.grow/100,shrink:r.shrink/100};
}

// The hunt clock and event IDs must also work with existing Maya clients.
const minute=60000,day=86400000,taipei=8*3600000;
const stamp=at=>new Date(at).toISOString().slice(0,16).replace(/[-:T]/g,"");

export function initialBossRules(times,duration,pool,startMinute=0,mode="dungeon"){
  const interval=Math.max(60,duration);
  return {
    enabled:true,schedule:times==="always"?"repeat":"weekly",
    interval,startMinute:(480+startMinute)%interval,days:127,
    times:times==="always"?["12:00","20:00"]:[...new Set(times)].sort(),
    duration,auto:true,hp:pool,...initialExtras(mode),
  };
}
const number=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
function minutes(slot){return Number(slot.slice(0,2))*60+Number(slot.slice(3));}
export function validBossRules(r) {
  if(!r || Object.keys(r).length!==9+extraKeys.length || [r.enabled,r.auto,r.crowd].some(v=>typeof v!=="boolean") ||
    Object.entries(limits).some(([k,[min,max]])=>!number(r[k],min,max)) || r.rateFirst>r.rateMax ||
    !["repeat","weekly","manual"].includes(r.schedule) ||
    !number(r.duration,1,1440) || !number(r.interval,1,1440) || !number(r.startMinute,0,1439) ||
    !number(r.days,1,127) || !number(r.hp,1,1000000000) || !Array.isArray(r.times) ||
    r.times.length>24 || !r.times.every(v=>typeof v==="string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)))return false;
  if(r.schedule==="repeat")return r.duration<=r.interval && 1440%r.interval===0;
  if(r.schedule==="manual")return true;
  if(!r.times.length)return false;
  const slots=[];
  for(let weekday=0;weekday<7;weekday++)if(r.days&(1<<weekday)){
    for(const value of r.times)slots.push(weekday*1440+minutes(value));
  }
  slots.sort((a,b)=>a-b);
  return slots.every((start,i)=>(slots[i+1]??slots[0]+7*1440)-start>=r.duration);
}

export function bossWindow(at,r) {
  if(!r.enabled || r.schedule==="manual")return {current:null,next:null};
  const weekly=r.schedule==="weekly";
  function slot(start){
    return {id:weekly?stamp(start+taipei):"T"+stamp(start),startsAt:start,endsAt:start+r.duration*minute};
  }
  if(!weekly){
    const offset=r.startMinute*minute-taipei,step=r.interval*minute;
    const start=offset+Math.floor((at-offset)/step)*step;
    return {current:at<start+r.duration*minute?slot(start):null,next:slot(start+step)};
  }
  const today=Math.floor((at+taipei)/day);
  let current=null,next=null;
  for(let i=today-1;i<=today+7;i++){
    if(!(r.days&(1<<new Date(i*day).getUTCDay())))continue;
    for(const value of r.times){
      const start=i*day-taipei+minutes(value)*minute;
      if(start<=at && at<start+r.duration*minute)current=slot(start);
      if(start>at && (!next || start<next.startsAt))next=slot(start);
    }
  }
  return {current,next};
}

export function manualBoss(at,r) {
  return {id:"T"+stamp(at),startsAt:at,endsAt:at+r.duration*minute};
}
