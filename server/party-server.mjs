import {serveGuildWarRecords} from "./guild-war-records.mjs";
import {guildWarFromEnv,mountGuildWar} from "./guild-war-socket.mjs";
import {createDuelMatch} from "./duel-match.mjs";
import {DUEL_CAPABILITY,isDuel} from "../ro-survivors-frontend-2026-12-02/standalone-duel-protocol.js";
import http from "node:http";
import {readFileSync} from "node:fs";
import {createPvpMatch} from "./pvp-match.mjs";
import {createPvpQueue} from "./pvp-queue.mjs";
import {PVP_LIMIT,PVP_TRIP,PVP_TEAM_SIZES,PVP_RULES,PVP_RULES_VERSION,PVP_CAPABILITY,pvpRules,pvpTeamSize,pvpRoomLimit} from "../ro-survivors-frontend-2026-12-02/standalone-pvp-protocol.js";
import {partyClientAddress} from "./party-address.mjs";
import { createWorldBossArena, mountWorldBossArena } from "./world-boss-arena.mjs";
import { ARENA_CAP } from "../ro-survivors-frontend-2026-12-02/standalone-world-boss-arena-protocol.js";
import {createWorldBoss} from "./world-boss.mjs";
import {validWorldBossRequest,validWorldBossRankClaim,WORLD_BOSS_STREAM_SECS} from "../ro-survivors-frontend-2026-12-02/standalone-world-boss-protocol.js";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { WebSocketServer, WebSocket } from "ws";
import { isRaidStage, partyRoomLimit, partyRoomMinimum, PARTY_VERSION, PARTY_LIMIT, PARTY_MAX_PACKET, PARTY_DEFAULT_TRIP, PARTY_HOST_MESSAGES, PARTY_TO_HOST, PARTY_WORLD_BOSS_STAGE, PARTY_SHARED_BOSS_STAGE, partyDecider,
  validatePartyProfile, validatePartyTrip, validateBattleData, validateSharedPartyLoot, validRoomCode, partyText } from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";

// An allowed origin is exact ("https://ro.example.com") or wildcards only its
// leftmost DNS label ("https://*.github.io" matches each user's Pages site, not
// github.io itself or deeper subdomains).
export function partyOriginMatcher(entries) {
  const label = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
  const exact = new Set(), patterns = [];
  for (const entry of entries) {
    const match = /^(https?):\/\/(\*\.)?((?:[a-z0-9-]+\.)*[a-z0-9-]+)(:\d{1,5})?$/i.exec(entry);
    if (!match || (match[2] && !match[3].includes("."))) throw new Error(`Invalid ALLOWED_ORIGINS entry: ${entry}`);
    const scheme = match[1].toLowerCase(), host = match[3].toLowerCase(), port = match[4] ?? "";
    if (!match[2]) { exact.add(`${scheme}://${host}${port}`); continue; }
    patterns.push(new RegExp(`^${scheme}://${label}\\.${host.replace(/[.-]/g, "\\$&")}${port}$`));
  }
  return origin => typeof origin === "string" && (exact.has(origin.toLowerCase()) || patterns.some(pattern => pattern.test(origin.toLowerCase())));
}

// Close codes the browser client may recover from by reconnecting with its
// token. 1008 stays for sessions that are really over (expired, bad hello).
export const PARTY_CLOSE = Object.freeze({replaced:4001,slow:4002,rate:4003});

// Which world boss player key a request may use. Anonymous browser ids only for
// now; an account login will verify its token here and return "account:<id>".
export const anonymousWorldBossIdentity = ask => ask.kind==="anon" ? `anon:${ask.id}` : null;

// World boss announcements for the south gate: a server-sent event stream. Each
// connection gets the public state when it opens, then "notice" events as they
// happen and "state" when the pool changed (at most every WORLD_BOSS_STREAM_SECS).
export const WORLD_BOSS_STREAM_LIMIT = 5000, WORLD_BOSS_STREAM_PER_IP = 12;
const historyEventId = /^T?\d{12}$/;
const historyRunId = /^[A-Za-z0-9_-]{8,40}$/;
let recordsPage;
const streamState = view => view && JSON.stringify({now:view.now,active:view.active,next:view.next,
  disabled:view.disabled,change:view.scheduleChanges?.[0],
  event:view.event&&(({top,feed,...event})=>event)(view.event)});

export function createPartyServer({guildWar=null,worldBoss=null,sharedBoss=null,sharedBossArena=null,worldBossIdentity=anonymousWorldBossIdentity,trustedProxies=[],origins=[],allowLocal=true,maxRooms=32,reconnectMs=30000,runReconnectMs=180000,closeGraceMs=3000,roomLifetimeMs=6*60*60*1000,now=Date.now,rateNow=now,log=()=>{}}={}) {
  if(!Number.isInteger(maxRooms)||maxRooms<1||maxRooms>1024)throw new RangeError("MAX_ROOMS must be an integer between 1 and 1024");
  if(!allowLocal&&!origins.length)throw new Error("ALLOWED_ORIGINS is required in production");
  const rooms = new Map(), limits = new Map(), redirects = new Map(), cancelledQuick = new Map(), listed = partyOriginMatcher(origins);
  const townStreams = new Map();
  const clientAddress = partyClientAddress(trustedProxies,log);
  const allowedOrigin = origin => listed(origin) || allowLocal && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin ?? "");
  const opaque = () => randomBytes(24).toString("base64url");
  // A battle holds a dropped member's slot longer: coming back from a reload
  // means loading the game, picking the character and walking to the south gate.
  const graceOf = (room,member) => room.phase==="running" || member?.hunting || room.quickQueue&&member?.everConnected ? Math.max(reconnectMs,runReconnectMs) : reconnectMs;
  const sameToken = (a,b) => typeof a === "string" && typeof b === "string" && /^[A-Za-z0-9_-]{32}$/.test(b) && a.length === b.length && timingSafeEqual(Buffer.from(a),Buffer.from(b));
  const errors = { unauthorized:401, bad_request:400, missing:404, full:409, started:409, name_taken:409, capacity:503, rate:429, upgrade_required:426, quick_cancelled:409 };
  const fail = code => { throw Object.assign(Error(code),{code}); };
  const live = member => member?.ws?.readyState === WebSocket.OPEN;
  function send(member, message) {
    if (!live(member)) return false;
    if (member.ws.bufferedAmount > PARTY_MAX_PACKET * 2) { member.ws.close(PARTY_CLOSE.slow,"slow connection"); return false; }
    member.ws.send(JSON.stringify(message));return true;
  }
  const memberView = member => ({mid:member.mid,name:member.profile.name,look:member.profile.look,...member.team!==undefined?{team:member.team}:{}});
  const hostFor = (room,member) => room.mode==="pvp" ? room.hosts[member.team] : room.host;
  const teammates = (room,member) => [...room.members.values()].filter(other=>room.mode!=="pvp"||other.team===member.team);
  const teamBroadcast = (room,member,message,except=0) => {for(const other of teammates(room,member))if(other.mid!==except)send(other,message);};
  function handoff(room,member){
    if(room.mode!=="pvp")return false;
    const next=nextHost(room,member.team);
    if(room.hosts[member.team]===member.mid&&next){handHost(room,next);}
    return true;
  }
  const view = room => ({id:room.monitorId,v:room.version,code:room.code,phase:room.phase,leader:room.leader,host:room.host,
    trip:room.trip,run:room.run,...room.warWaiting?{warWaiting:true}:{},...room.quickQueue?{quickQueue:room.quickQueue}:{},...room.quick?{quick:true}:{},...room.mode==="pvp"?{mode:"pvp",pvpRulesVersion:PVP_RULES_VERSION,pvpRules:pvpRules(room),teamSize:pvpTeamSize(room),hosts:room.hosts,pvp:room.pvp?.view()}: {},members:[...room.members.values()].map(member => ({...memberView(member),online:live(member),ready:member.ready,...member.hunting?{hunting:true}:{},
      ...isRaidStage(room.trip.stage) && member.raidTank && (member.ready || room.phase==="running") ? {raidTank:true} : {}}))});
  const broadcast = (room,message,except=0) => {for(const member of room.members.values())if(member.mid!==except)send(member,message);};
  const announce = room => broadcast(room,{t:"room",room:view(room)});
  const active = room => [...room.members.values()].filter(member => member.running && live(member));
  function battleCount() {
    let count=0;
    // A lobby is already counted at the gate. Finished rooms and reserved
    // reconnect slots can outlive a battle, so membership alone isn't enough.
    for(const room of rooms.values())if(room.phase==="running")count+=active(room).length;
    return count;
  }
  // Send a snapshot immediately, then only changes and a 25-second heartbeat.
  // A slow reader must not accumulate queued updates indefinitely.
  function sendTownEvent(response, payload) {
    if (response.write(payload)) return true;
    townStreams.delete(response);
    response.destroy();
    return false;
  }
  function sendBattleCount(response,count) {
    if (sendTownEvent(response,`event: battle-count\ndata: ${count}\n\n`)) townStreams.set(response,count);
  }
  const unsubscribeWar = guildWar?.arena.subscribe(notice => {
    const payload = `event: guild-war\ndata: ${JSON.stringify(notice)}\n\n`;
    for (const response of townStreams.keys()) sendTownEvent(response, payload);
  });
  // A hidden tab stops its frame loop, so the battle host must be a member whose
  // game is in the foreground whenever one is available.
  const nextHost = (room,team=null) => { const list=active(room).filter(member=>team===null||member.team===team); return list.find(member => !member.away) ?? list[0]; };
  function handHost(room, member, why, except=0) {
    const message={t:"runHost",mid:member.mid,...why?{why}:{}};
    if(room.mode==="pvp"){room.hosts[member.team]=member.mid;teamBroadcast(room,member,message,except);room.pvp?.welcome(member);}
    else{room.host=member.mid;broadcast(room,message,except);}
  }
  // Hand the battle to a foreground teammate while the host's tab is in the
  // background. A returning player does not take it back, so the battle
  // changes hands only when the current host stops simulating.
  function rebalance(room, except=0) {
    if (room.phase!=="running") return;
    if(room.mode==="pvp"){
      for(const team of [0,1]){
        const host=room.members.get(room.hosts[team]);
        if(host?.running&&live(host)&&host.away){const next=active(room).find(m=>m.team===team&&!m.away);if(next)handHost(room,next,"away",except);}
      }
      return;
    }
    const host=room.members.get(room.host);
    if (!host?.running || !live(host) || !host.away) return;
    const next=active(room).find(member => !member.away);
    if (next) handHost(room,next,"away",except);
  }
  function limited(key, amount, maximum, windowMs) {
    const time=rateNow(), old=limits.get(key);
    const entry=old && time-old.at<windowMs ? old : {at:time,count:0};
    entry.count+=amount;limits.set(key,entry);
    return entry.count>maximum ? entry.at+windowMs-time : 0;
  }
  function credentials(room, member) { return {v:room.version,code:room.code,mid:member.mid,token:member.token,room:view(room)}; }
  function add(room, profile) {
    if (room.phase!=="lobby") fail("started");
    if (room.members.size>=partyRoomLimit(room)) fail("full");
    if ([...room.members.values()].some(member=>member.profile.name.toLowerCase()===profile.name.toLowerCase())) fail("name_taken");
    const member={mid:room.nextMid++,profile,token:opaque(),ws:null,ready:false,running:false,away:false,disconnectedAt:now(),lastSeenAt:now()};
    if(room.mode==="pvp")member.team=[0,1].find(team=>[...room.members.values()].filter(m=>m.team===team).length<pvpTeamSize(room));
    room.members.set(member.mid,member);return member;
  }
  function remove(room, member) {
    const queuedParty=!!room.quickQueue&&room.members.size>1;
    if (!room.members.delete(member.mid)) return;
    if(member.ticket)sharedBossArena?.release(member.ticket);
    if(queuedParty)queue.cancel(room);
    member.running=false;
    teamBroadcast(room,member,{t:"runLeave",mid:member.mid});
    const candidate=nextHost(room), online=[...room.members.values()].filter(live);
    if (room.leader===member.mid) room.leader=(online[0] ?? [...room.members.values()][0])?.mid ?? 0;
    if (!handoff(room,member) && room.host===member.mid && candidate) {
      handHost(room,candidate);
    }
    announce(room);
    if(!room.members.size)rooms.delete(room.code);
  }
  function disconnected(room,member,socket) {
    if(member.ws!==socket)return;
    member.ws=null;member.disconnectedAt=now();member.ready=false;
    const wasRunning=member.running;member.running=false;
    if(wasRunning){
      teamBroadcast(room,member,{t:"runLeave",mid:member.mid});
      if(!handoff(room,member)&&room.host===member.mid){
        const next=nextHost(room);
        if(next)handHost(room,next);
      }
    }
    if(!wasRunning&&room.mode==="pvp"&&room.phase==="running")handoff(room,member);
    announce(room);
  }
  // The shared world boss is fought on the arena's map, not in this room. Every
  // member gets a ticket for the same map and plays there on their own, while the
  // room waits in the lobby: whoever comes home first keeps the party.
  function sendOff(member,ticket){member.ready=false;member.ticket=ticket;member.hunting={id:opaque(),ticket};}
  function startHunt(room) {
    const members=[...room.members.values()],{tickets,error}=sharedBossArena.reserve(room.monitorId,members.length);
    if(error)return "shared_boss_"+error;
    members.forEach((member,i)=>{member.ready=false;sendOff(member,tickets[i]);});
    // The ticket goes first: a member still at the gate who sees their own hunt in
    // the room reports being back from it.
    for(const member of members)send(member,{t:"hunt",hunt:member.hunting});
    announce(room);
    return null;
  }
  // Back to teammates who are still fighting, without waiting for the whole party.
  function rejoinHunt(room,member) {
    if(!sharedBossArena||!sharedBoss.view().active)return "shared_boss_closed";
    if(member.hunting)return "hunting";
    // Someone who closed the game keeps the flag until their slot expires.
    if(![...room.members.values()].some(other=>other.hunting&&(live(other)||sharedBossArena.playing(other.hunting.ticket))))return "nobody_hunting";
    const {ticket,error}=sharedBossArena.renew(room.monitorId,member.ticket);
    if(error)return "shared_boss_"+(error==="full"?"mates_full":error);
    sendOff(member,ticket);
    send(member,{t:"hunt",hunt:member.hunting});
    announce(room);
    return null;
  }
  // A member who closed the game would hold the others back until the slot expires.
  function removeOffline(room,member,mid) {
    if(partyDecider(room.leader,[...room.members.values()].map(m=>({mid:m.mid,online:live(m)})))!==member.mid)return "leader_only";
    const other=room.members.get(mid);
    if(!other)return "member_gone";
    // Their party connection can drop alone while they still fight on the shared map.
    if(live(other)||other.hunting&&sharedBossArena?.playing(other.hunting.ticket))return "member_online";
    log(`party removed room=${room.code} mid=${other.mid} by=${member.mid} phase=${room.phase}`);
    remove(room,other);
    return null;
  }
  function startRoom(room) {
    room.phase="running";room.run=opaque();room.host=room.leader;
    if(room.mode==="pvp"){
      for(const team of [0,1])room.hosts[team]=[...room.members.values()].find(m=>m.team===team).mid;
      room.pvp=(isDuel(room)?createDuelMatch:createPvpMatch)(room,{now,send,broadcast,live});
    }
    broadcast(room,{t:"start",room:view(room)});
  }
  const redirectKey=(code,mid,token)=>JSON.stringify([code,mid,token]);
  const queue=createPvpQueue({rooms,now,live,announce,createMatch(sides,teamSize){
    let code;do{code=Array.from(randomBytes(6),n=>"ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[n%32]).join("");}while(rooms.has(code));
    const target={code,monitorId:randomUUID(),version:PARTY_VERSION,mode:"pvp",pvpRules:"character",teamSize,quick:true,hosts:{},phase:"lobby",trip:PVP_TRIP,leader:1,host:1,nextMid:1,members:new Map(),createdAt:now(),run:null,final:null,loot:new Map()},receipts=[];
    for(const [team,groups] of sides.entries())for(const source of groups){
      for(const old of [...source.members.values()]){
        const ws=old.ws,next={...old,mid:target.nextMid++,token:opaque(),team,ws:null,ready:false,running:false,away:false,disconnectedAt:now(),lastSeenAt:now()};
        delete next.movedTo;target.members.set(next.mid,next);
        redirects.set(redirectKey(source.code,old.mid,old.token),{code:target.code,mid:next.mid,token:next.token,until:now()+Math.max(reconnectMs,runReconnectMs)});
        old.ws=null;old.movedTo={room:target,member:next};source.members.delete(old.mid);receipts.push({ws,member:next});
      }
      rooms.delete(source.code);
    }
    while(redirects.size>Math.max(64,maxRooms*16))redirects.delete(redirects.keys().next().value);
    rooms.set(target.code,target);startRoom(target);
    for(const {ws,member} of receipts)if(ws?.readyState===WebSocket.OPEN){ws.send(JSON.stringify({t:"queueMove",credentials:credentials(target,member)}));ws.close(4004,"quick match");}
  }});
  async function body(request) {
    let size=0, chunks=[];
    for await(const chunk of request){size+=chunk.length;if(size>16384)fail("bad_request");chunks.push(chunk);}
    try{return JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{fail("bad_request");}
  }
  // A private key for this lobby connection proves one member's consent.
  // Public room codes and names cannot reserve a spot for another player.
  function warRoom(proof){
    const room=rooms.get(proof?.code);
    if(!room||room.mode!=="coop"||room.phase!=="lobby"||room.quickQueue||
       room.members.size<2||room.members.size>PARTY_LIMIT||!Array.isArray(proof.mids)||proof.mids.length!==room.members.size||
       !sameToken(room.members.get(proof.mid)?.ws?.warKey,proof.key))return null;
    if([...room.members.values()].some((m,i)=>!live(m)||m.mid!==proof.mids[i]))return null;
    return room;
  }
  function warWaiting(room,waiting){
    room.warWaiting=waiting;
    if(waiting)for(const m of room.members.values())m.ready=false;
    announce(room);
  }
  const war=guildWar && mountGuildWar(guildWar,{allowedOrigin,limited,clientAddress,rateNow,warRoom,warWaiting});
  // The world boss is fought on shared maps (server/world-boss-arena.mjs).
  const arena=sharedBoss && sharedBossArena && mountWorldBossArena(sharedBossArena,{identity:worldBossIdentity,allowedOrigin,limited,clientAddress});
  // Two separate events with the same routes: the dungeon boss under the original
  // address and the world boss (BOSS_MODES in standalone-world-boss-protocol.js).
  const bossEvents=[
    {path:"/world-boss",name:"副本王",limit:"wb",boss:worldBoss,extra:()=>({})},
    {path:"/shared-boss",name:"世界王",limit:"sb",boss:sharedBoss,extra:()=>arena?{arena:arena.status()}:{}},
  ].map(event=>({...event,streams:new Set(),lastState:null}));
  const server=http.createServer(async(request,response)=>{
    const origin=request.headers.origin;
    const {pathname:path,searchParams:params}=new URL(request.url,"http://localhost");
    // The public page lives on the battle host, not a game origin. Browsers
    // send Origin even when its module scripts are loaded from that same host.
    const localRecordRead=request.method==="GET" && path.startsWith("/guild-war/") &&
      origin==="https://"+request.headers.host;
    // A separate dashboard origin cannot join rooms, play, or redeem game
    // tickets. Each admin read/write consumes a new, short-lived capability.
    const manager=path==="/guild-war/control"?guildWar?.arena:bossEvents.find(event=>path===event.path+"/control")?.boss;
    const admin=!!manager?.manage && !!guildWar?.redeemAdmin;
    const adminOrigin=admin && (origin===guildWar.adminOrigin && !!origin ||
      allowLocal && allowedOrigin(origin));
    if((admin && !adminOrigin) || (origin && !admin && !localRecordRead && !allowedOrigin(origin))){response.writeHead(403);response.end();return;}
    if(origin)response.setHeader("Access-Control-Allow-Origin",origin);
    response.setHeader("Vary","Origin");response.setHeader("Cache-Control","no-store");
    response.setHeader("Access-Control-Allow-Methods","GET, POST, OPTIONS");response.setHeader("Access-Control-Allow-Headers","content-type");
    if(request.method==="OPTIONS"){response.writeHead(204);response.end();return;}
    const json=(status,value)=>{response.writeHead(status,{"content-type":"application/json; charset=utf-8"});response.end(JSON.stringify(value));};
    if(admin){
      if(request.method!=="POST")return json(405,{error:"method"});
      if(limited("war-admin:"+clientAddress(request),1,60,60000))return json(429,{error:"rate"});
      try{
        const msg=await body(request);
        if(typeof msg?.pass!=="string" || !/^[0-9a-f-]{36}$/i.test(msg.pass))return json(403,{error:"denied"});
        const actor=await guildWar.redeemAdmin(msg.pass);
        if(typeof actor!=="string" || !actor)return json(403,{error:"denied"});
        const result=manager.manage(actor,msg);
        return json(result.error==="changed"?409:result.error==="unavailable"?503:result.error?422:200,result);
      }catch(e){return json(e.code==="bad_request"?400:503,{error:"unavailable"});}
    }
    if(request.method==="GET" && path==="/guild-war"){
      if(!war)return json(404,{error:"disabled"});
      if(limited("war:status:"+clientAddress(request),1,120,60000))return json(429,{error:"rate"});
      return json(200,war.status());
    }
    if(path.startsWith("/guild-war/")){
      if(!war||request.method!=="GET")return json(404,{error:"missing"});
      if(limited("war:records:"+clientAddress(request),1,120,60000))return json(429,{error:"rate"});
      return serveGuildWarRecords(path,params,response,war,json,log);
    }
    if(request.method==="GET" && path==="/town/stream"){
      if(townStreams.size>=5000){json(503,{error:"capacity"});return;}
      response.writeHead(200,{"Content-Type":"text/event-stream","X-Accel-Buffering":"no"});
      response.once("close",()=>townStreams.delete(response));
      response.write(`retry: ${3000+Math.floor(Math.random()*5000)}\n\n`);
      sendBattleCount(response,battleCount());
      return;
    }
    if(request.method==="GET" && path==="/health"){
      const at=now();
      // Public monitoring IDs must never expose the code used to join a room.
      const roomDetails=[...rooms.values()].map(room=>({
        id:room.monitorId,
        createdAt:new Date(room.createdAt).toISOString(),
        ageSeconds:Math.max(0,Math.floor((at-room.createdAt)/1000)),
      }));
      json(200,{ok:true,v:PARTY_VERSION,...war?{guildWar:true}:{},worldBoss:!!worldBoss,sharedBoss:!!sharedBoss,...arena?{sharedBossArena:arena.status()}:{},limit:PARTY_LIMIT,modes:["coop","pvp"],quickPvp:true,pvpLimit:PVP_LIMIT,pvpTeamSizes:PVP_TEAM_SIZES,pvpRules:PVP_RULES,pvpRulesVersion:PVP_RULES_VERSION,pvpStage:PVP_TRIP.stage,rooms:roomDetails.length,roomDetails});return;
    }
    // Boss events: GET is the public status; POST asks for one's own standing
    // and may carry a report of hunt points (server/world-boss.mjs).
    const hunt=bossEvents.find(event=>path===event.path||path.startsWith(event.path+"/")),huntPath=hunt&&path.slice(hunt.path.length);
    if(huntPath==="/stream"){
      const {boss,streams}=hunt;
      if(!boss||request.method!=="GET"){json(404,{error:"missing"});return;}
      const ip=clientAddress(request);
      if(streams.size>=WORLD_BOSS_STREAM_LIMIT||[...streams].filter(stream=>stream.ip===ip).length>=WORLD_BOSS_STREAM_PER_IP){json(503,{error:"capacity"});return;}
      // Spread reconnects after a restart over 3–8 s.
      response.writeHead(200,{"Content-Type":"text/event-stream","Connection":"keep-alive","X-Accel-Buffering":"no"});
      response.write(`retry: ${3000+Math.floor(Math.random()*5000)}\n\n`);
      const stream={ip,response,send(type,data){response.write(`event: ${type}\ndata: ${typeof data==="string"?data:JSON.stringify(data)}\n\n`);}};
      streams.add(stream);
      try{stream.send("state",streamState(boss.view()));}catch{}
      request.on("close",()=>streams.delete(stream));
      return;
    }
    if(huntPath==="/records" || huntPath==="/leaderboard" || huntPath==="/history" || huntPath?.startsWith("/history/")){
      if(request.method!=="GET" || !hunt.boss?.history){json(404,{error:"missing"});return;}
      try {
        if(huntPath==="/records"){
          recordsPage??=readFileSync(new URL("./world-boss-records.html",import.meta.url),"utf8");
          response.writeHead(200,{"Content-Type":"text/html; charset=utf-8","X-Content-Type-Options":"nosniff",
            "Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"});
          response.end(recordsPage.replaceAll("{{event}}",hunt.name));return;
        }
        const limit=Number(params.get("limit")??24),offset=Number(params.get("offset")??0);
        if(!Number.isInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(offset)||offset<0){json(400,{error:"bad_request"});return;}
        hunt.boss.tick();
        if(huntPath==="/leaderboard"){
          const days=params.get("days")??"7",by=params.get("by")??"points";
          if(!["1","7","30","all"].includes(days)||!["points","lastHits","cards"].includes(by)){json(400,{error:"bad_request"});return;}
          json(200,hunt.boss.history.leaderboard(days==="all"?0:Math.floor(now()/60000)*60000-Number(days)*86400000,by,limit,offset));return;
        }
        if(huntPath==="/history"){json(200,hunt.boss.history.list(limit,offset));return;}
        const id=huntPath.slice("/history/".length);
        const detail=historyEventId.test(id)&&hunt.boss.history.detail(id,limit,offset);
        if(!detail){json(404,{error:"missing"});return;}
        json(200,detail);
      }catch(error){log(`boss event ${hunt.path} history read failed: ${error.message}`);json(503,{error:"unavailable"});}
      return;
    }
    if(huntPath==="/loot"){
      try{
        if(!hunt.boss?.history||request.method!=="POST")fail("missing");
        if(limited(`wb-loot:${clientAddress(request)}`,1,600,60000))fail("rate");
        const value=await body(request);
        const ask=validWorldBossRequest({kind:value?.kind,id:value?.id});
        if(!ask||typeof value.id!=="string"||typeof value.eventId!=="string"||!historyEventId.test(value.eventId)||typeof value.run!=="string"||!historyRunId.test(value.run))fail("bad_request");
        const key=await worldBossIdentity(ask,request);if(!key)fail("unauthorized");
        const ok=hunt.boss.history.receive(value.eventId,key,value.run,value.loot);
        json(ok?200:400,{ok});
      }catch(error){json(errors[error.code]??503,{error:errors[error.code]?error.code:"unavailable"});}
      return;
    }
    if(huntPath==="" || huntPath==="/rank-reward"){
      const {boss,extra}=hunt;
      try{
        if(!boss)fail("missing");
        const claim=huntPath==="/rank-reward";
        if(!claim && request.method==="GET"){json(200,{...boss.view(),...extra()});return;}
        if(request.method!=="POST")fail("missing");
        const wait=limited(`${hunt.limit}${claim?"-rank":""}:${clientAddress(request)}`,1,600,60000);
        if(wait){
          response.setHeader("Retry-After",Math.ceil(wait/1000));
          response.setHeader("Access-Control-Expose-Headers","Retry-After");
          fail("rate");
        }
        const validate=claim?validWorldBossRankClaim:validWorldBossRequest;
        const value=await body(request),ask=validate(value);if(!ask)fail("bad_request");
        const key=await worldBossIdentity(ask,request);if(!key)fail("unauthorized");
        if(claim){
          const reward=boss.claimRankReward({...ask,key});
          json(reward.status==="unavailable"?503:200,reward);return;
        }
        const tracked=typeof value.trackRun==="string"&&historyRunId.test(value.trackRun)
          &&(!ask.run||ask.run===value.trackRun)&&boss.registerRun(key,value.trackRun,value.eventId);
        const result=ask.run?boss.report({...ask,key}):null;
        json(200,{...boss.view(key),...extra(),...tracked?{tracked:true}:{},...result?{report:result}:{}});
      }catch(error){json(errors[error.code] ?? 500,{error:error.code ?? "internal"});}
      return;
    }
    try{
      if(request.method!=="POST")fail("missing");
      if(limited(`http:${clientAddress(request)}`,1,60,60000))fail("rate");
      const value=await body(request),profile=validatePartyProfile(value.profile);
      const version=value.v??1;
      if(![1,PARTY_VERSION].includes(version))fail("upgrade_required");
      if(!profile)fail("bad_request");
      if(path==="/pvp/quick/cancel"){
        if(version!==PARTY_VERSION||typeof value.requestId!=="string"||!/^[a-f0-9-]{36}$/i.test(value.requestId))fail("bad_request");
        cancelledQuick.set(value.requestId,rateNow()+60000);
        while(cancelledQuick.size>Math.max(64,maxRooms*16))cancelledQuick.delete(cancelledQuick.keys().next().value);
        for(const room of rooms.values())if(room.quickRequestId===value.requestId&&room.phase==="lobby"&&room.quickQueue&&room.members.size===1){const member=[...room.members.values()][0];remove(room,member);member.ws?.close(1000,"cancelled");}
        json(200,{ok:true});return;
      }
      if(path==="/rooms"||path==="/pvp/quick"){
        const quick=path==="/pvp/quick";
        if(quick&&(typeof value.requestId!=="string"||!/^[a-f0-9-]{36}$/i.test(value.requestId)))fail("bad_request");
        if(quick&&(cancelledQuick.get(value.requestId)??0)>rateNow())fail("quick_cancelled");
        if(quick&&(value.mode!=="pvp"||value.pvpRules!=="character"))fail("bad_request");
        if(quick&&(!Array.isArray(value.capabilities)||!value.capabilities.includes("pvp-quick-v1")))fail("upgrade_required");
        if(rooms.size>=maxRooms)fail("capacity");
        if(value.mode!==undefined&&!["coop","pvp"].includes(value.mode))fail("bad_request");
        if(value.mode==="pvp"&&(!Array.isArray(value.capabilities)||!value.capabilities.includes(PVP_CAPABILITY)))fail("upgrade_required");
        if(value.mode==="pvp"&&value.pvpRules==="duel"&&(value.teamSize!==1||(!Array.isArray(value.capabilities)||!value.capabilities.includes(DUEL_CAPABILITY))))fail("upgrade_required");
        if(value.mode==="pvp"&&!PVP_TEAM_SIZES.includes(value.teamSize===undefined?2:value.teamSize))fail("bad_request");
        if(value.mode==="pvp"&&!PVP_RULES.includes(value.pvpRules===undefined?"fair":value.pvpRules))fail("bad_request");
        if(value.mode==="pvp"&&(version!==PARTY_VERSION||!Array.isArray(value.capabilities)||!value.capabilities.includes("pvp-preparation-v1")))fail("upgrade_required");
        if(value.mode==="pvp"&&value.teamSize===1&&!value.capabilities.includes("pvp-1v1-v1"))fail("upgrade_required");
        if(value.mode==="pvp"&&value.pvpRules==="character"&&!value.capabilities.includes("pvp-character-v1"))fail("upgrade_required");
        const trip=validatePartyTrip(value.mode==="pvp"?PVP_TRIP:value.trip ?? PARTY_DEFAULT_TRIP);if(!trip)fail("bad_request");
        let code;do{code=Array.from(randomBytes(6),n=>"ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[n%32]).join("");}while(rooms.has(code));
        const room={code,monitorId:randomUUID(),version,mode:value.mode??"coop",pvpRules:value.mode==="pvp"?value.pvpRules??"fair":undefined,teamSize:value.mode==="pvp"?value.teamSize??2:undefined,hosts:{},phase:"lobby",trip,leader:1,host:1,nextMid:1,members:new Map(),createdAt:now(),run:null,final:null,loot:new Map()};
        const member=add(room,profile);member.capabilities=value.capabilities;if(quick)room.quickRequestId=value.requestId;rooms.set(code,room);
        if(quick){const error=queue.enqueue(room,member,value.teamSize??2,{initial:true});if(error){rooms.delete(code);fail(error);}}
        json(201,credentials(room,member));return;
      }
      const match=path.match(/^\/rooms\/([A-Z2-9]{6})\/join$/);
      if(!match)fail("missing");
      const room=rooms.get(match[1]);if(!room)fail("missing");
      if(isDuel(room)&&(!Array.isArray(value.capabilities)||!value.capabilities.includes(DUEL_CAPABILITY)))fail("upgrade_required");
      if(room.mode==="pvp"&&(!Array.isArray(value.capabilities)||!value.capabilities.includes(PVP_CAPABILITY)))fail("upgrade_required");
      if(room.version!==version||room.mode==="pvp"&&(!Array.isArray(value.capabilities)||!value.capabilities.includes("pvp-preparation-v1")))fail("upgrade_required");
      if(room.mode==="pvp"&&pvpTeamSize(room)===1&&!value.capabilities.includes("pvp-1v1-v1"))fail("upgrade_required");
      if(room.mode==="pvp"&&pvpRules(room)==="character"&&!value.capabilities.includes("pvp-character-v1"))fail("upgrade_required");
      if(room.quickQueue)fail("started");
      const member=add(room,profile);announce(room);json(201,credentials(room,member));
    }catch(error){json(errors[error.code] ?? 500,{error:error.code ?? "internal"});}
  });
  const sockets=new WebSocketServer({noServer:true,maxPayload:PARTY_MAX_PACKET,perMessageDeflate:false});
  server.on("upgrade",(request,socket,head)=>{
    if(arena&&new URL(request.url,"http://localhost").pathname==="/shared-boss/socket")return arena.upgrade(request,socket,head);
    if(war&&new URL(request.url,"http://localhost").pathname==="/guild-war/socket")return war.upgrade(request,socket,head);
    if(new URL(request.url,"http://localhost").pathname!=="/socket" || !allowedOrigin(request.headers.origin) || sockets.clients.size>=maxRooms*PVP_LIMIT*2){
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");socket.destroy();return;
    }
    sockets.handleUpgrade(request,socket,head,ws=>sockets.emit("connection",ws,request));
  });
  sockets.on("connection",ws=>{
    let room=null,member=null;
    ws.on("error",()=>{});
    const helloTimer=setTimeout(()=>ws.close(1008,"hello timeout"),5000);helloTimer.unref();
    ws.on("close",(code,reason)=>{
      clearTimeout(helloTimer);
      if(room&&member){
        if(member.ws===ws)log(`party disconnect room=${room.code} mid=${member.mid} code=${code} reason=${String(reason).replace(/[^\x20-\x7e]/g,"?").slice(0,64)||"-"} phase=${room.phase}${room.leader===member.mid?" leader":""}${room.host===member.mid?" host":""}`);
        disconnected(room,member,ws);
      }
    });
    // Browsers answer protocol pings below the page, so a background tab whose
    // timers are throttled still counts as connected.
    ws.on("pong",()=>{if(member&&member.ws===ws)member.lastSeenAt=now();});
    ws.on("message",(raw,binary)=>{
      let packet;try{if(binary)throw Error();packet=JSON.parse(raw.toString());}catch{ws.close(1008,"invalid message");return;}
      if(!packet || typeof packet!=="object" || Array.isArray(packet)){ws.close(1008,"invalid message");return;}
      if(!member){
        if(packet.t!=="hello" || ![1,PARTY_VERSION].includes(packet.v) || !validRoomCode(packet.code)){ws.close(1008,"invalid hello");return;}
        room=rooms.get(packet.code);
        if(room && room.version!==packet.v){ws.close(1008,"version mismatch");return;}
        const candidate=room?.members.get(packet.mid);
        const expired=!room?"room":!candidate?"member":!sameToken(candidate.token,packet.token)?"token":candidate.disconnectedAt>0&&now()-candidate.disconnectedAt>graceOf(room,candidate)&&!live(candidate)?"timeout":null;
        if(expired){
          const redirect=typeof packet.token==="string"&&Number.isInteger(packet.mid)?redirects.get(redirectKey(packet.code,packet.mid,packet.token)):null;
          const destination=redirect?.until>now()?rooms.get(redirect.code):null,slot=destination?.members.get(redirect?.mid);
          if(slot&&sameToken(slot.token,redirect.token)){
            if(!Array.isArray(packet.capabilities)||!packet.capabilities.includes("pvp-quick-v1")||!packet.capabilities.includes(PVP_CAPABILITY)){ws.send(JSON.stringify({t:"error",error:"upgrade_required"}));ws.close(1008,"upgrade required");return;}
            ws.send(JSON.stringify({t:"queueMove",credentials:credentials(destination,slot)}));ws.close(4004,"quick match");return;
          }
          log(`party session expired room=${packet.code} mid=${Number.isInteger(packet.mid)?packet.mid:"-"} why=${expired}`);
          ws.close(1008,"session expired");return;
        }
        if(isDuel(room)&&(!Array.isArray(packet.capabilities)||!packet.capabilities.includes(DUEL_CAPABILITY))){ws.send(JSON.stringify({t:"error",error:"upgrade_required"}));ws.close(1008,"upgrade required");return;}
        if(room.mode==="pvp"&&(!Array.isArray(packet.capabilities)||!packet.capabilities.includes(PVP_CAPABILITY))){ws.send(JSON.stringify({t:"error",error:"upgrade_required"}));ws.close(1008,"upgrade required");return;}
        if(room.mode==="pvp"&&pvpRules(room)==="character"&&(!Array.isArray(packet.capabilities)||!packet.capabilities.includes("pvp-character-v1"))){
          ws.send(JSON.stringify({t:"error",error:"upgrade_required"}));ws.close(1008,"upgrade required");return;
        }
        if((room.quick||room.quickQueue)&&(!Array.isArray(packet.capabilities)||!packet.capabilities.includes("pvp-quick-v1"))){
          ws.send(JSON.stringify({t:"error",error:"upgrade_required"}));ws.close(1008,"upgrade required");return;
        }
        // A valid reconnect fences a half-open transport without allocating a new slot.
        const previous=candidate.ws;
        member=candidate;member.everConnected=true;member.capabilities=Array.isArray(packet.capabilities)?packet.capabilities.filter(c=>typeof c==="string").slice(0,16):[];member.ws=ws;member.disconnectedAt=0;member.lastSeenAt=now();member.away=false;
        if(previous&&previous!==ws)previous.close(PARTY_CLOSE.replaced,"replaced");
        // again:true: a finished room can return to the lobby. away:true: this
        // service accepts foreground reports.
        if(war&&room.mode==="coop")ws.warKey=opaque();
        // A member whose connection was down at the start still has a ticket to use.
        const hunt=member.hunting&&arena&&sharedBossArena.unused(member.hunting.ticket)?{hunt:member.hunting}:{};
        clearTimeout(helloTimer);send(member,{t:"welcome",me:member.mid,room:view(room),...hunt,warKey:ws.warKey,reconnectMs,runReconnectMs:graceOf({phase:"running"}),again:true,away:true,quickPvp:true,pvpRulesVersion:PVP_RULES_VERSION});announce(room);return;
      }
      if(member.ws!==ws){
        if(packet.t==="leave"&&member.movedTo){const next=member.movedTo;if(!next.member.ws&&rooms.get(next.room.code)===next.room)remove(next.room,next.member);}
        ws.close(PARTY_CLOSE.replaced,"replaced");return;
      }
      if(limited(`messages:${member.token}`,1,240,1000) || limited(`bytes:${member.token}`,raw.length,2097152,1000)){ws.close(PARTY_CLOSE.rate,"rate limit");return;}
      member.lastSeenAt=now();
      const reject=reason=>send(member,{t:"error",error:reason});
      if(packet.t==="ping"){send(member,{t:"pong",at:packet.at});return;}
      if(packet.t==="leave"){remove(room,member);queue.match();ws.close(1000,"left");return;}
      if(room.warWaiting&&["ready","start","trip","pvpQueue","rejoin","kick"].includes(packet.t))return reject("war_wait");
      if(["pvpQueue","start"].includes(packet.t)&&[...room.members.values()].some(other=>other.hunting))return reject("hunting");
      if(packet.t==="pvpQueue"){
        const error=queue.enqueue(room,member,packet.teamSize);if(error)return reject(error);return;
      }
      if(packet.t==="pvpQueueCancel"){queue.cancel(room);return;}
      if(room.quickQueue&&["trip","team","start"].includes(packet.t))return reject("quick_wait");
      if(packet.t==="pvpPrepare"&&room.mode==="pvp"){
        if(!Number.isSafeInteger(packet.id)||typeof packet.preparing!=="boolean"||packet.editing!==undefined&&typeof packet.editing!=="boolean")return reject("bad_request");
        const profile=packet.profile?validatePartyProfile(packet.profile):null;
        if(packet.profile&&(!profile||profile.name!==member.profile.name||profile.look.job!==member.profile.look.job||profile.look.promotion!==member.profile.look.promotion))return reject("bad_profile");
        const ok=room.phase==="running"&&room.pvp.prepare(member,packet.preparing,packet.editing??packet.preparing);
        if(ok&&profile){
          member.profile=profile;
          for(const other of active(room))if(other!==member&&other.team===member.team)send(other,{t:"runJoin",m:memberView(member)});
          announce(room);
        }
        send(member,{t:"pvpPrepareAck",id:packet.id,ok});return;
      }
      if(packet.t==="away"){
        if(typeof packet.away!=="boolean")return reject("bad_request");
        member.away=packet.away;rebalance(room);return;
      }
      if(packet.t==="runReady"){
        if(room.phase!=="running" && room.phase!=="finished")return reject("not_running");
        const others=active(room).filter(other=>other!==member&&(room.mode!=="pvp"||other.team===member.team));
        const joinedBefore=member.running;
        member.running=true;
        if(room.mode==="pvp"&&!live(room.members.get(hostFor(room,member)))){room.hosts[member.team]=member.mid;teamBroadcast(room,member,{t:"runHost",mid:member.mid},member.mid);}
        if(room.mode!=="pvp"&&room.phase==="running"&&!active(room).some(other=>other.mid===room.host)){room.host=member.mid;broadcast(room,{t:"runHost",mid:room.host},member.mid);}
        rebalance(room,member.mid);
        send(member,{t:"runWelcome",me:member.mid,host:room.final?.from ?? hostFor(room,member),mates:others.map(memberView)});
        for(const loot of room.loot.values())if(room.mode!=="pvp"||loot.team===member.team)send(member,{t:"loot",d:loot.d??loot});
        if(room.mode==="pvp"){room.pvp.tick();room.pvp.welcome(member);}
        if(!joinedBefore)for(const other of others)send(other,{t:"runJoin",m:memberView(member)});
        if(room.final)send(member,{t:"run",from:room.final.from,d:room.final.d});
        return;
      }
      if(room.mode==="pvp"&&["pvpState","pvpKills","pvpAck","pvpChestAck","duelBuild","duelFrame","duelCast","duelHit","duelHeal"].includes(packet.t)){room.pvp?.handle(member,packet);return;}
      if(packet.t==="loot"){
        if(room.version!==PARTY_VERSION || room.phase!=="running" || !member.running)return reject("not_running");
        if(member.mid!==hostFor(room,member))return reject("host_only");
        const loot=validateSharedPartyLoot(packet.d);if(!loot)return reject("invalid_loot");
        const lootKey=room.mode==="pvp"?`${member.team}:${loot.id}`:loot.id;
        const entry=room.loot.get(lootKey),previous=entry?.d??entry;
        if(previous && JSON.stringify(previous)!==JSON.stringify(loot))return reject("invalid_loot");
        if(!previous && room.loot.size>=4096)return reject("capacity");
        if(!previous)room.loot.set(lootKey,room.mode==="pvp"?{team:member.team,d:loot}:loot);
        // The host also waits for this receipt. Replays are idempotent on each client.
        teamBroadcast(room,member,{t:"loot",d:previous??loot});return;
      }
      if(packet.t==="run"){
        // Telemetry already in flight when the host settles is harmless.
        if(room.phase==="finished")return;
        if(room.phase!=="running" || !member.running || !validateBattleData(packet.d))return reject("invalid_battle_data");
        const data=packet.d;
        if(room.version===PARTY_VERSION && ["roll","rollPick","rolled"].includes(data.k))return reject("invalid_battle_data");
        if(data.k==="bye"){remove(room,member);ws.close(1000,"left");return;}
        if(PARTY_HOST_MESSAGES.has(data.k) && member.mid!==hostFor(room,member))return reject("host_only");
        if(room.mode==="pvp"&&["over","win","go"].includes(data.k))return;
        if(room.mode==="pvp")room.pvp.tick();
        if(room.phase==="finished")return;
        if(data.k==="over"){room.phase="finished";room.final={from:member.mid,d:data};}
        if(PARTY_TO_HOST.has(data.k))send(room.members.get(hostFor(room,member)),{t:"run",from:member.mid,d:data});
        else for(const other of active(room))if(other!==member && (room.mode!=="pvp"||other.team===member.team) && (data.k!=="got" || other.mid===data.to))send(other,{t:"run",from:member.mid,d:data});
        if(room.phase==="finished")announce(room);
        return;
      }
      if(packet.t==="chat"){
        const text=partyText(packet.text,160);if(!text || limited(`chat:${member.token}`,1,1,900))return reject("chat_wait");
        const message={t:"chat",id:member.mid,name:member.profile.name,text};teamBroadcast(room,member,message);return;
      }
      // A finished match returns the same party to the lobby, so the team can
      // ready up and go again instead of disbanding.
      if(packet.t==="lobby"){
        if(room.phase==="running")return reject("not_finished");
        member.running=false;member.hunting=null;
        if(room.phase==="finished"){
          room.phase="lobby";room.run=null;room.final=null;room.loot.clear();room.pvp=null;room.hosts={};
          room.host=room.leader;
          for(const other of room.members.values()){other.ready=false;other.running=false;other.preparing=false;other.editing=false;}
        }
        announce(room);return;
      }
      if(room.phase!=="lobby")return reject("already_running");
      if(packet.t==="rejoin"||packet.t==="kick"){
        if(room.quickQueue)return reject("quick_wait");
        const refused=packet.t==="kick"?removeOffline(room,member,packet.mid):room.mode==="pvp"?"nobody_hunting":rejoinHunt(room,member);
        if(refused)reject(refused);
        return;
      }
      if(packet.t==="team"&&room.mode==="pvp"){
        if(![0,1].includes(packet.team))return reject("bad_request");
        if(member.team!==packet.team){const target=[...room.members.values()].filter(m=>m.team===packet.team);if(target.length>=pvpTeamSize(room))target.at(-1).team=member.team;member.team=packet.team;for(const m of room.members.values())m.ready=false;}
      }else if(packet.t==="profile"){
        const profile=validatePartyProfile(packet.profile);if(!profile)return reject("bad_profile");
        if([...room.members.values()].some(other=>other!==member&&other.profile.name.toLowerCase()===profile.name.toLowerCase()))return reject("name_taken");
        member.profile=profile;member.ready=false;
      }else if(packet.t==="trip"){
        if(member.mid!==room.leader)return reject("leader_only");
        if(room.mode==="pvp")return reject("bad_trip");
        const trip=validatePartyTrip(packet.trip);if(!trip)return reject("bad_trip");
        if(room.members.size>partyRoomLimit({trip}))return reject("party_too_large");
        room.trip=trip;for(const other of room.members.values())other.ready=false;
      }else if(packet.t==="ready"){
        member.ready=packet.ready===true;member.hunting=null;
        if(isRaidStage(room.trip.stage))member.raidTank=member.ready && packet.raidTank===true;
      }else if(packet.t==="start"){
        if(member.mid!==room.leader)return reject("leader_only");
        // The shared pool can close while the party readies up or between runs.
        if(room.trip.stage===PARTY_WORLD_BOSS_STAGE&&!worldBoss?.view().active)return reject("world_boss_closed");
        if(room.trip.stage===PARTY_SHARED_BOSS_STAGE&&!(arena&&sharedBoss.view().active))return reject("shared_boss_closed");
        if((room.mode==="pvp"&&(room.members.size!==pvpRoomLimit(room)||[0,1].some(team=>[...room.members.values()].filter(m=>m.team===team).length!==pvpTeamSize(room)))) ||
           room.members.size<partyRoomMinimum(room) || [...room.members.values()].some(other=>!other.ready || !live(other)))return reject("not_ready");
        if(room.trip.stage===PARTY_SHARED_BOSS_STAGE){
          const refused=startHunt(room);if(refused)return reject(refused);
          return;
        }
        startRoom(room);
      }else return reject("unknown_message");
      announce(room);queue.match();
    });
  });
  let streamTicks=0;
  const pvpTick=setInterval(()=>{for(const room of rooms.values())if(room.phase==="running")room.pvp?.tick();},100);pvpTick.unref();
  const sweep=setInterval(()=>{
    for(const room of rooms.values()){
      if(now()-room.createdAt>roomLifetimeMs){for(const member of room.members.values())member.ws?.close(1008,"room expired");rooms.delete(room.code);continue;}
      for(const member of room.members.values()){
        if(live(member)&&now()-member.lastSeenAt>15000)member.ws.terminate();
        else if(live(member)&&now()-member.lastSeenAt>5000)member.ws.ping();
        else if(!live(member)&&member.disconnectedAt>0&&now()-member.disconnectedAt>graceOf(room,member)){
          log(`party removed room=${room.code} mid=${member.mid} after=${graceOf(room,member)}ms phase=${room.phase}`);remove(room,member);
        }
      }
    }
    for(const [key,entry]of limits)if(rateNow()-entry.at>60000)limits.delete(key);
    if(townStreams.size){
      const count=battleCount(),heartbeat=++streamTicks%25===0;
      for(const [response,last] of townStreams)if(heartbeat||count!==last)sendBattleCount(response,count);
    }
    for(const [key,entry]of redirects)if(now()>=entry.until)redirects.delete(key);
    for(const [key,until]of cancelledQuick)if(rateNow()>=until)cancelledQuick.delete(key);
    queue.match();
  },1000);sweep.unref();
  const worldBossSave=setInterval(()=>{for(const {boss,path} of bossEvents)try{boss?.tick();boss?.save();}catch(error){log(`boss event ${path} save failed: ${error.message}`);}},10000);worldBossSave.unref();
  // The stream: notices as they happen, the state when it changed, a keep-alive.
  let bossStreamTicks=0;
  const toStreams=({streams},type,data)=>{for(const stream of streams)try{stream.send(type,data);}catch{streams.delete(stream);}};
  const unsubscribeBosses=bossEvents.map(event=>event.boss?.subscribe?.((type,data)=>toStreams(event,"notice",{type,...data})));
  const worldBossStream=setInterval(()=>{
    bossStreamTicks++;
    for(const event of bossEvents){
      const {boss,streams}=event;
      if(!boss)continue;
      try{boss.tick();}catch{}
      if(!streams.size)continue;
      if(bossStreamTicks%WORLD_BOSS_STREAM_SECS===0){const state=streamState(boss.view());if(state!==event.lastState){event.lastState=state;toStreams(event,"state",state);}}
      if(bossStreamTicks%25===0)for(const stream of streams)try{stream.response.write(": keep-alive\n\n");}catch{streams.delete(stream);}
    }
  },1000);worldBossStream.unref();
  return {server,rooms,
    async listen(port=0,host="127.0.0.1"){await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(port,host,resolve);});return `http://${host}:${server.address().port}`;},
    async close(){
      clearInterval(sweep);
      clearInterval(pvpTick);
      unsubscribeWar?.();
      war?.close();
      arena?.close();
      clearInterval(worldBossSave);
      clearInterval(worldBossStream);
      for(const unsubscribe of unsubscribeBosses)unsubscribe?.();
      for(const {streams} of bossEvents){for(const stream of streams)stream.response.end();streams.clear();}
      for(const response of townStreams.keys())response.end();
      townStreams.clear();
      for(const ws of sockets.clients)ws.terminate();
      await new Promise(resolve=>sockets.close(resolve));
      // Requests under way may finish, but a connection that never sent one would
      // keep the service open until Docker kills it, before the save below.
      const cut=setTimeout(()=>server.closeAllConnections(),closeGraceMs);
      await new Promise(resolve=>server.close(resolve));
      clearTimeout(cut);
      // Saved after the last requests drained, so no late report is lost.
      for(const {boss,path} of bossEvents){
        try{boss?.save();}catch(error){log(`boss event ${path} save failed: ${error.message}`);}
        boss?.history?.close();
      }
    },
  };
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const env=process.env;
  // WORLD_BOSS_* is the dungeon boss (its name before the split), SHARED_BOSS_* the world boss.
  const bossFromEnv=(name,mode)=>env[name]==="off"?null:createWorldBoss({mode,
    times:env[name+"_TIMES"]==="always"?"always":env[name+"_TIMES"]?env[name+"_TIMES"].split(",").map(time=>time.trim()).filter(time=>/^\d{2}:\d{2}$/.test(time)):undefined,
    minutes:env[name+"_MINUTES"]?Number(env[name+"_MINUTES"]):undefined,
    firstPool:env[name+"_FIRST_POOL"]?Number(env[name+"_FIRST_POOL"]):undefined,
    file:env[name+"_FILE"]||null,log:message=>console.log(message)});
  const worldBoss=bossFromEnv("WORLD_BOSS","dungeon"),sharedBoss=bossFromEnv("SHARED_BOSS","world");
  const trustedProxies=(env.PARTY_TRUSTED_PROXIES??"").split(",").map(ip=>ip.trim()).filter(Boolean);
  const sharedBossArena=sharedBoss&&createWorldBossArena({worldBoss:sharedBoss,cap:Number(env.SHARED_BOSS_CAP||ARENA_CAP)});
  const app=createPartyServer({guildWar:guildWarFromEnv(env),worldBoss,sharedBoss,sharedBossArena,trustedProxies,origins:(process.env.ALLOWED_ORIGINS??"").split(",").map(origin=>origin.trim()).filter(Boolean),allowLocal:process.env.NODE_ENV!=="production",maxRooms:Number(process.env.MAX_ROOMS??32),log:message=>console.log(message)});
  const address=await app.listen(Number(process.env.PORT??8787),process.env.HOST??"127.0.0.1");console.log(`Party room service listening at ${address}`);
  for(const signal of ["SIGTERM","SIGINT"])process.once(signal,()=>app.close().then(()=>process.exit(0)));
}
