import {bossWindow,completeBossRules,initialBossRules,manualBoss,rateOf,strengthOf,tuningOf,validBossRules} from "./world-boss-settings.mjs";
import { logContributions, mergeContributions, recordContribution } from "./world-boss-contributions.mjs";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { createWorldBossHistory } from "./world-boss-history.mjs";
import {
  WORLD_BOSS_FIRST_POOL, WORLD_BOSS_POOL_SCALE, WORLD_BOSS_REPORT_SECS, WORLD_BOSS_DEFAULT_TIMES,
  WORLD_BOSS_DEFAULT_MINUTES, WORLD_BOSS_NOTICE_MINUTES, WORLD_BOSS_NOTICES, WORLD_BOSS_FEED_KEEP, WORLD_BOSS_FEED_SHOWN, WORLD_BOSS_LOW_SHARE, WORLD_BOSS_BURROW_BONUS,
  worldBossShare, worldBossPhase, worldBossPointLimit, worldBossWholePoints, worldBossWindow, nextWorldBossPool, WORLD_BOSS_CROWD_POINTS, WORLD_BOSS_FIRST_PART, WORLD_BOSS_MIN_PART, worldBossLastHitItem, mayaWorldGear, BOSS_MODES,
} from "../ro-survivors-frontend-2026-12-02/standalone-world-boss-protocol.js";

// A boss event: one shared pool of hunt points per scheduled hunt. The service
// runs two of them side by side, each with its own snapshot (BOSS_MODES in the
// protocol): the world boss (server/world-boss-arena.mjs shares its map) and the
// dungeon boss. Logs call them "shared boss" and, as before the split, "world boss".
// Players fight in the browser and report points; the service keeps the
// pool, the phase everyone sees, and each player's total. Like the rest of this
// service it trusts the client within plausibility limits; it is not anti-cheat.
//
// Players are keyed by "kind:id" ("anon:…" now, "account:…" once accounts exist;
// the HTTP layer decides which key a request may use). Limits are per player, not
// per run, so extra tabs do not add speed:
// - non-overlapping reports at the event rate, with no carryover;
// - one counting run at a time: a newer run takes over, the older one is "replaced".
//
// The event keeps a short feed of what happens in it: a player joins, someone
// makes the queen burrow, the pool enters a new phase or runs low, the last hit,
// the escape. Players see the others' entries while they fight.
//
// times: "always" for hourly starts at startMinute, or ["HH:MM", ...] in Taiwan time.
export function createWorldBoss({ now = Date.now, times = WORLD_BOSS_DEFAULT_TIMES, minutes = WORLD_BOSS_DEFAULT_MINUTES,
  firstPool = WORLD_BOSS_FIRST_POOL, file = null, log = () => {}, random = Math.random,
  mode = "dungeon", startMinute = BOSS_MODES[mode].startMinute } = {}) {
  const { rewards } = BOSS_MODES[mode], label = mode === "world" ? "shared boss" : "world boss";
  if (!Number.isInteger(startMinute) || startMinute < 0 || startMinute > 59) throw new RangeError("The start minute must be 0–59");
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 24 * 60) throw new RangeError("WORLD_BOSS_MINUTES must be 1–1440");
  let ctl={cursor:0,activeId:0,queue:[],history:[],rules:initialBossRules(times,minutes,firstPool,startMinute,mode),adaptive:firstPool,adaptivePart:WORLD_BOSS_FIRST_PART};
  // HP of the next hunt: the whole pool, or one hunter's part when it grows with them.
  const nextPool=()=>!ctl.rules.auto?ctl.rules.hp:ctl.rules.crowd?ctl.adaptivePart:ctl.adaptive;
  const windowAt = at => ctl.activeId ? bossWindow(at,ctl.rules) : worldBossWindow(at,{times,minutes,startMinute});
  // aliases: an anonymous key linked to an account key; requests under the old key count for the account.
  let pool = firstPool, event = null, dirty = false, noticed = null;
  // Announcements for the south gate stream (party-server.mjs): "soon" before an
  // event, "open" when it starts, and the feed entries in WORLD_BOSS_NOTICES.
  const listeners = new Set();
  const notify = (type, data) => { for (const listener of listeners) try { listener(type, data); } catch {} };
  const aliases = new Map();
  const resolve = key => aliases.get(key) ?? key;

  // Snapshot v3: { pool, aliases, event } with players as arrays. v1 (keyed by
  // pid) is read as anonymous keys. Before v3 the pool was on the old scale: the
  // next pool is multiplied by WORLD_BOSS_POOL_SCALE once (the open event keeps
  // its own). A broken file starts fresh.
  if (file) {
    try {
      const saved = JSON.parse(readFileSync(file, "utf8"));
      if (Number.isFinite(saved.pool) && saved.pool > 0) pool = (saved.v ?? 1) < 3 ? saved.pool * WORLD_BOSS_POOL_SCALE : saved.pool;
      if (saved.bossControl) {
        const c={adaptivePart:WORLD_BOSS_FIRST_PART,...saved.bossControl};
        const complete=(entry,...keys)=>({...entry,...Object.fromEntries(keys.filter(k=>entry[k]).map(k=>[k,completeBossRules(entry[k],mode)]))});
        Object.assign(c,complete(c,"rules"));
        if(Array.isArray(c.queue))c.queue=c.queue.map(job=>complete(job,"rules","prior"));
        if(Array.isArray(c.history))c.history=c.history.map(job=>complete(job,"rules","prior"));
        if((c.activeId && !validBossRules(c.rules))||!Array.isArray(c.queue)||!Array.isArray(c.history)||
           !c.queue.every(q=>validBossRules(q.rules)&&Number.isSafeInteger(q.due))||
           ![c.adaptive,c.adaptivePart].every(hp=>Number.isFinite(hp)&&hp>0))throw Error("Invalid boss settings");
        ctl=c.activeId?c:{...c,rules:ctl.rules};
      }else{
        ctl.adaptive=pool;
        ctl.rules.hp=Math.round(pool);
      }
      if ((saved.v ?? 1) < 3) dirty = true;
      for (const [from, to] of saved.aliases ?? []) aliases.set(from, to);
      if (saved.event?.id) event = { ...saved.event, players: new Map(saved.event.players.map(({ tokens, refilledAt, ...player }) => {
        const key = player.key ?? `anon:${player.pid}`;
        // Migrate legacy snapshots without carrying over any saved credit.
        if (tokens !== undefined || refilledAt !== undefined) dirty = true;
        const lastReportAt = player.lastReportAt ?? refilledAt ?? player.firstAt ?? saved.event.startsAt;
        return [key, { pooled: 0, active: null, ids: [key],
          ...player, key, lastReportAt, runs: new Map(player.runs ?? []) }];
      })) };
    } catch (error) {
      if(error.message==="Invalid boss settings")throw error;
      if (error.code !== "ENOENT") log(`${label} snapshot unreadable: ${error.message}`);
    }
  }
  // The live snapshot keeps only one event. Archive it on upgrade, including
  // a completed hunt from a server that did not yet keep history.
  let history;
  try { history = createWorldBossHistory(file); }
  catch (error) { log(`${label} history unavailable: ${error.message}`); }
  const pendingHistory = [];
  function saveSnapshot() {
    // Keep the original draw and its retry receipt safe even if archiving fails.
    if (file && dirty) {
      const snapshot = { v: 3, pool, ...(ctl.cursor?{bossControl:ctl}:{}), aliases: [...aliases],
        event: event && { ...event, players: [...event.players.values()].map(player => ({ ...player, runs: [...player.runs] })) } };
      writeFileSync(`${file}.tmp`, JSON.stringify(snapshot), {mode:0o600,flush:true});
      renameSync(`${file}.tmp`, file);
      dirty = false;
    }
  }
  function save() {
    saveSnapshot();
    while (pendingHistory.length) {
      const pending = pendingHistory[0];
      history.archive(pending.event, pending.ranked, pending.pool);
      pendingHistory.shift();
    }
  }
  function saveResult(ranked) {
    if (history) pendingHistory.push({ event, ranked, pool });
    try { save(); } catch (error) { log(`${label} save failed: ${error.message}`); }
  }
  if (event?.result && !event.cancelled) saveResult(ranking());

  function registerRun(key, run, eventId, at = now()) {
    tick(at);
    if (!history || !event || event.result || at < event.startsAt || (eventId && event.id !== eventId)) return false;
    try {
      history.join(event.id, resolve(key), run);
      return true;
    } catch (error) {
      log(`${label} tracking unavailable: ${error.message}`);
      return false;
    }
  }

  // Feed entries keep the player key so a view can mark one's own; views never show keys.
  function say(type, at, player = null, extra = {}) {
    event.feed ??= [];
    event.feedSeq = (event.feedSeq ?? 0) + 1;
    const entry = { id: event.feedSeq, at, type, ...player ? { key: player.key, name: player.name, job: player.job } : {}, ...extra };
    event.feed.push(entry);
    if (event.feed.length > WORLD_BOSS_FEED_KEEP) event.feed.splice(0, event.feed.length - WORLD_BOSS_FEED_KEEP);
    if (WORLD_BOSS_NOTICES.includes(type)) { const { key, ...shown } = entry; notify("feed", { event: event.id, ...shown }); }
  }

  function finish(result, at, player = null) {
    if (!event || event.result) return;
    event.result = result;
    event.endedAt = at;
    // Pin the pending change to the actual end if a hunt was shortened or
    // extended. An early victory still leaves the original reward window.
    for(const job of ctl.queue)if(job.mode==="next" && job.after===event.id)job.due=event.endsAt;
    // Freeze the final standings and the one counting run per player before
    // notifying listeners. These records are private to the event snapshot.
    const ranked = ranking();
    if (result === "defeated") event.rankWinners = ranked.slice(0, rewards.rankLimit)
      .map(({ key, active }, index) => ({ key, run: active, rank: index + 1 }));
    say(result, at, player, event.lastHit ? { reward: event.lastHit.reward } : {});
    const outcome = { result, minutes: (at - event.startsAt) / 6e4, share: worldBossShare(event.left, event.max), players: ranked.length, ...tuningOf(ctl.rules) };
    if (event.part) ctl.adaptivePart = nextWorldBossPool(event.part, { ...outcome, min: WORLD_BOSS_MIN_PART });
    else ctl.adaptive = nextWorldBossPool(event.max, outcome);
    pool=nextPool();
    dirty = true;
    // Persist before tick can replace a timed-out event with the next one.
    saveResult(ranked);
    log(`${label} ${event.id} ${result} left=${Math.round(event.left)}/${event.max} players=${event.players.size} next=${pool}`);
    // A failed diagnostic write must never invalidate a victory or its receipt.
    try { logContributions(event, ranked, file, log, mode); }
    catch (error) { log(`${label} ${event.id} contribution log failed: ${error.message}`); }
  }

  const active = () => !!event && !event.result;
  const version = () => [ctl.cursor,ctl.activeId,event?.id??"-",event?.result??"live"].join("/");
  const effective = job => job.mode==="next" && active() && job.after===event.id ? event.endsAt : job.due;
  const sortQueue = () => ctl.queue.sort((a,b)=>effective(a)-effective(b)||a.id-b.id);
  function openHunt(slot){
    event={...slot,max:pool,left:pool,...ctl.rules.crowd?{part:pool,parts:0}:{},result:null,endedAt:null,lastHit:null,
      players:new Map(),feed:[],feedSeq:0,low:false};
    dirty=true;
    log(`${label} ${event.id} opened pool=${pool}`);
    notify("open",{event:event.id,startsAt:event.startsAt,endsAt:event.endsAt,max:event.max});
  }
  function apply(job,at){
    const previous=ctl.rules;
    const rules=ctl.rules=job.rules;
    ctl.activeId=job.id;
    // Changing a timetable cannot open a partial hunt in a past time slot.
    ctl.since=at;
    dirty=true;
    pool=nextPool();
    if(!rules.enabled){
      if(active()){
        // The escaped wire result safely exits older solo and party clients.
        // Do not run finish(), archive, roll a reward or calibrate the pool.
        event={...event,result:"escaped",cancelled:true,endedAt:at,lastHit:null,
          players:new Map(),feed:[],feedSeq:0};
        notify("feed",{event:event.id,type:"cancelled",at});
      }
      return;
    }
    if(active()){
      // A switch between a whole pool and one per hunter waits for the next hunt.
      if(!rules.auto && !!event.part===rules.crowd){
        const max=rules.hp*(event.part?Math.max(1,event.parts):1);
        if(event.max!==max){
          event.left=Math.min(max,Math.max(1,Math.round(event.left/event.max*max)));
          event.max=max;
        }
        if(event.part)event.part=rules.hp;
      }
      if(rules.duration!==previous.duration)event.endsAt=Math.max(at,event.startsAt+rules.duration*60000);
    } else if(rules.schedule==="manual"){
      const slot=manualBoss(at,rules);
      // Never reuse the same minute's reward / leaderboard ID.
      if(slot.id!==event?.id)openHunt(slot);
    }
  }
  function nextSlot(at){
    const after=active()?Math.max(at,event.endsAt-1):at;
    return windowAt(after).next;
  }
  // Only publish the applicable clock fields. Neither the command journal
  // nor HP overrides belong in the player-facing schedule.
  function timetable({enabled,schedule,duration,days,times,interval,startMinute}){
    if(!enabled)return {enabled:false};
    const base={enabled,schedule,duration};
    if(schedule==="manual")return base;
    if(schedule==="weekly")return {...base,days,times:[...times].sort()};
    return {...base,interval,startMinute};
  }
  // Both the south gate and the dungeon must predict the same first playable
  // hunt. A timed closure can cancel a hunt before the old cutoff, and a
  // duration edit can move a pending "next" change to a different cutoff.
  function forecast(at,changes){
    let next=nextSlot(at);
    if(!ctl.queue.length)return next;
    let end=active()?event.endsAt:null, previous=ctl.rules;
    const pending=ctl.queue.slice();
    const when=job=>job.mode==="next" && end!=null && job.after===event?.id?end:job.due;
    while(pending.length){
      pending.sort((a,b)=>when(a)-when(b)||a.id-b.id);
      const job=pending.shift(),due=when(job),r=job.rules,old=previous;
      previous=r;
      if(changes){
        const slot=timetable(r);
        if(JSON.stringify(slot)!==JSON.stringify(timetable(old)) ||
            (r.enabled && r.schedule==="manual" && (end==null || due>=end))){
          changes.push({mode:job.mode,effectiveAt:due,...(!old.enabled&&r.enabled?{reopens:true}:{}),...slot});
        }
      }
      if(next && next.startsAt<due){
        if(!changes)break;
        continue;
      }
      if(!r.enabled){end=null;next=null;continue;}
      if(end!=null && end<=due)end=null;
      if(end!=null && r.duration!==old.duration)end=Math.max(due,event.startsAt+r.duration*60000);
      const earliest=end??due;
      if(r.schedule==="manual"){
        next=end==null?manualBoss(due,r):null;
      }else{
        const slots=bossWindow(earliest,r);
        next=slots.current?.startsAt===earliest?slots.current:slots.next;
      }
    }
    return next;
  }
  function tick(at=now()){
    // At an exact tie the old hunt settles first. Apply a scheduled close
    // before opening a new slot so there is no phantom hunt or reward.
    let changed=false;
    for(;;){
      sortQueue();
      const job=ctl.queue[0],due=job?effective(job):Infinity;
      if(active() && event.endsAt<=at && event.endsAt<=due){
        finish("escaped",event.endsAt);
        continue;
      }
      if(due>at)break;
      ctl.queue.shift();
      apply(job,due);
      changed=true;
    }
    const {current}=windowAt(at);
    if(current && !active() && current.startsAt>=(ctl.since??0) &&
       (!event || current.startsAt>event.startsAt && current.startsAt>=(event.endedAt??event.startsAt))){
      openHunt(current);
    }
    if(changed)save();
    const next=forecast(at);
    if(next && ctl.rules.enabled && !active() && next.startsAt-at<=WORLD_BOSS_NOTICE_MINUTES*60000 &&
        noticed!==next.id && next.id!==event?.id){
      noticed=next.id;
      notify("soon",{event:next.id,startsAt:next.startsAt});
    }
  }

  function manage(actor,request={}){
    if(!actor)return {error:"denied"};
    const at=now();
    tick(at);
    if(request.mode!=="read"){
      const {mode,target,due}=request,rules=completeBossRules(request.rules,null,ctl.rules);
      if(request.version!==version())return {error:"changed"};
      const before=ctl;
      const id=ctl.cursor+1;
      const entry={id,actor,at,mode,prior:ctl.rules};
      if(mode==="cancel"){
        if(!ctl.queue.some(q=>q.id===target))return {error:"changed"};
        entry.target=target;
        ctl={...ctl,queue:ctl.queue.filter(q=>q.id!==target)};
      }else{
        if(!["now","next","at"].includes(mode)||!validBossRules(rules))return {error:"invalid"};
        if(mode==="now" && !rules.enabled && active() && request.confirmCancel!==event.id)return {error:"confirm_cancel"};
        if(mode!=="now" && ctl.queue.length>=20)return {error:"full"};
        if(mode==="next" && (ctl.queue.some(q=>q.mode==="next") || (!active()&&!nextSlot(at))))return {error:"no_next"};
        const when=mode==="now"?at:mode==="at"?due:active()?event.endsAt:nextSlot(at).startsAt;
        if(mode!=="now" && (!Number.isSafeInteger(when) || when<=at || when>at+366*86400000 ||
           ctl.queue.some(q=>effective(q)===when)))return {error:"invalid_time"};
        if(rules.enabled && rules.schedule==="manual" && !active() && manualBoss(when,rules).id===event?.id)
          return {error:"same_minute"};
        entry.rules=structuredClone(rules);
        entry.due=when;
        if(mode==="next"&&active())entry.after=event.id;
        ctl={...ctl,queue:[...ctl.queue,entry]};
      }
      ctl.cursor=id;
      ctl.history=[entry,...ctl.history].slice(0,30);
      dirty=true;
      // Persist the intent before changing live HP or closing the hunt.
      // If the second write fails, the persisted job is replayed on restart.
      try { saveSnapshot(); }
      catch(error){ctl=before;dirty=true;log(`${label} settings save failed`);return {error:"unavailable"};}
      tick(at);
    }
    return {version:version(),now:at,open:active(),activeId:ctl.activeId,rules:ctl.rules,
      nextStart:forecast(at)?.startsAt??null,canQueueNext:active()||!!nextSlot(at),pool,adaptive:ctl.adaptive,adaptivePart:ctl.adaptivePart,
      event:event && {id:event.id,start:event.startsAt,end:event.endsAt,max:event.max,left:Math.round(event.left),
        players:ranking().length,result:event.cancelled?"cancelled":event.result},
      queue:ctl.queue.map(q=>({...q,effectiveAt:effective(q)})),history:ctl.history};
  }

  // listener(type, data) for "soon", "open" and "feed"; returns an unsubscribe.
  function subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }

  function ranking() {
    return [...event.players.values()].filter(player => player.points > 0).sort((a, b) => b.points - a.points || a.firstAt - b.firstAt);
  }

  function view(key = null, at = now()) {
    tick(at);
    const scheduleChanges=[],next=forecast(at,scheduleChanges);
    const base = { now: at, scheduleChanges, ...(ctl.rules.enabled?{timetable:timetable(ctl.rules)}:{disabled:true}),
      active: !!event && !event.result && at >= event.startsAt && at < event.endsAt, next: next?.startsAt ?? null };
    if (!event) return { ...base, event: null, me: null };
    const ranked = ranking(), share = worldBossShare(event.left, event.max);
    const own = key ? event.players.get(resolve(key)) : null;
    return { ...base,
      event: { id: event.id, ...(event.cancelled?{cancelled:true}:{}), startsAt: event.startsAt, endsAt: event.endsAt, max: event.max, left: Math.round(event.left),
        share, phase: worldBossPhase(share), strength: { attack: ctl.rules.attack / 100, size: ctl.rules.size / 100 }, result: event.result, endedAt: event.endedAt, lastHit: event.lastHit,
        players: ranked.length, top: ranked.slice(0, 10).map(({ name, job, points }) => ({ name, job, points: worldBossWholePoints(points) })),
        feed: (event.feed ?? []).slice(-WORLD_BOSS_FEED_SHOWN).map(({ key: who, ...entry }) =>
          key && who !== undefined ? { ...entry, mine: who === resolve(key) } : entry) },
      me: !key ? null : own ? { points: worldBossWholePoints(own.points), pooled: worldBossWholePoints(own.pooled), rank: ranked.indexOf(own) + 1 || null }
        : { points: 0, pooled: 0, rank: null } };
  }

  // A report: points since the run's last accepted report. Sequence numbers only
  // go up, so a retried report is acknowledged without being counted twice.
  // burrows: how many times the queen burrowed since the last report; it only
  // feeds the event's feed, and needs at least the burrow bonus in accepted points.
  function report({ key, name, job, run: runId, seq, points, rawDamage, burrows = 0, eventId }, at = now()) {
    tick(at);
    if (!event || at < event.startsAt || (eventId && event.id !== eventId))
      return { accepted: 0, pooled: 0, reason: "closed" };
    key = resolve(key);
    let player = event.players.get(key);
    let run = player?.runs.get(runId);
    // The browser has at most one outstanding batch. A replay must recover
    // its receipt (including a partial acceptance) without spending twice.
    const hit = event.winningReport;
    const won = hit && resolve(hit.key) === key && hit.run === runId && hit.seq === seq;
    if (won || (run?.seq === seq && run.lastAccepted != null && (event.result || player.active === runId))) {
      return { accepted: 0, pooled: 0, reason: "duplicate", previousAccepted: run?.lastAccepted,
        ...won ? { lastHitReward: event.lastHit.reward } : {} };
    }
    if (event.result) return { accepted: 0, pooled: 0, reason: "closed" };
    if (!player) {
      if (event.players.size >= 100000) return { accepted: 0, pooled: 0, reason: "full" };
      player = { key, ids: [key], name, job, points: 0, pooled: 0, firstAt: at,
        lastReportAt: event.startsAt, active: null, runs: new Map() };
      event.players.set(key, player);
      player.name = name; player.job = job;
      say("join", at, player);
    }
    player.name = name; player.job = job;
    if (!run) {
      if (player.runs.size >= 500) return { accepted: 0, pooled: 0, reason: "runs" };
      run = { seq: 0, points: 0 };
      player.runs.set(runId, run);
      player.active = runId;
    }
    if (player.active !== runId) return { accepted: 0, pooled: 0, reason: "replaced" };
    if (seq <= run.seq) return { accepted: 0, pooled: 0, reason: "duplicate" };
    run.seq = seq;
    dirty = true;
    // Idle clients only poll for status. Never credit more than the latest
    // report interval or reuse any part of a previous report across runs.
    const from = Math.max(player.lastReportAt, at - WORLD_BOSS_REPORT_SECS * 1000);
    const limit = worldBossPointLimit(from - event.startsAt, at - event.startsAt, rateOf(ctl.rules));
    player.lastReportAt = Math.max(player.lastReportAt, at);
    const accepted = Math.max(0, Math.min(points, limit));
    run.lastAccepted = accepted;
    // Every accepted point deals one damage. Only overkill counts toward rank alone.
    // A hunter's own part joins once they have proved to be one. The share left
    // stays the same, so a late arrival adds less and no phase turns back.
    if (event.part && !player.counted && player.points + accepted >= WORLD_BOSS_CROWD_POINTS) {
      player.counted = true;
      if (++event.parts > 1) { event.left += event.part * worldBossShare(event.left, event.max); event.max += event.part; }
    }
    const pooled = Math.min(accepted, event.left);
    const phase = worldBossPhase(worldBossShare(event.left, event.max));
    run.points += accepted; player.points += accepted; player.pooled += pooled; event.left -= pooled;
    recordContribution(player, { points, rawDamage, limit, accepted, pooled });
    const burrowed = accepted >= WORLD_BOSS_BURROW_BONUS ? burrows : 0;
    if (burrowed > 0) say("burrow", at, player, { count: burrowed });
    if (event.left <= 1e-6) {
      event.left = 0;
      event.lastHit = { name: player.name, job: player.job, reward: worldBossLastHitItem(random, rewards.lastHitCard) };
      event.winningReport = { key, run: runId, seq };
      finish("defeated", at, player);
    } else {
      const share = worldBossShare(event.left, event.max), next = worldBossPhase(share);
      if (next > phase) say("phase", at, player, { phase: next });
      if (!event.low && share <= WORLD_BOSS_LOW_SHARE) { event.low = true; say("low", at, player); }
    }
    return { accepted, pooled, reason: accepted < points ? "capped" : "ok",
      ...event.lastHit ? { lastHitReward: event.lastHit.reward } : {} };
  }

  // Keep check, draw and snapshot synchronous. Only retries of the original
  // settlement can recover its receipt. Public views never include it.
  function claimRankReward({ key, run, eventId, claimId }, at = now()) {
    tick(at);
    if (event?.result !== "defeated" || event.id !== eventId || !event.rankWinners)
      return { status: "ineligible" };
    const owner = resolve(key);
    const winners = event.rankWinners.filter(winner => resolve(winner.key) === owner);
    const winner = winners.find(entry => entry.run === run);
    if (!winner) return { status: "ineligible" };
    const claimed = winners.find(entry => entry.receipt);
    if (claimed) {
      if (winner !== claimed || claimed.receipt.claimId !== claimId) return { status: "claimed" };
      return { status: "replayed", receipt: { ...claimed.receipt } };
    }
    winner.receipt = { eventId, run, claimId, rank: winner.rank, id: mayaWorldGear(random) };
    dirty = true;
    // A pending archive write must not invalidate an already saved receipt.
    try { saveSnapshot(); } catch (error) {
      delete winner.receipt;
      log(`${label} rank claim save failed: ${error.message}`);
      return { status: "unavailable" };
    }
    return { status: "granted", receipt: { ...winner.receipt } };
  }

  // Accounts, later: once a player signs in, the browser's anonymous key is linked
  // to the account. The current event's entries merge, and the anonymous key keeps
  // counting for the account from then on.
  function link(fromKey, toKey) {
    if (fromKey === toKey || aliases.has(toKey)) return false;
    aliases.set(fromKey, toKey);
    for (const [from, to] of aliases) if (to === fromKey) aliases.set(from, toKey);
    const from = event?.players.get(fromKey);
    if (from) {
      event.players.delete(fromKey);
      const into = event.players.get(toKey);
      if (!into) event.players.set(toKey, { ...from, key: toKey, ids: [toKey, ...from.ids] });
      else {
        into.points += from.points; into.pooled += from.pooled; into.firstAt = Math.min(into.firstAt, from.firstAt);
        mergeContributions(into, from);
        into.ids = [...new Set([...into.ids, ...from.ids])];
        into.lastReportAt = Math.max(into.lastReportAt, from.lastReportAt);
        for (const [id, run] of from.runs) into.runs.set(id, run);
      }
    }
    dirty = true;
    return true;
  }

  return { mode, manage, view, report, claimRankReward, link, tick, save, subscribe, history, registerRun, get pool() { return pool; }, get strength() { return strengthOf(ctl.rules); } };
}
