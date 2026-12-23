import { uiText } from "./standalone-pt-br.js";
import {DUEL_CAPABILITY} from "./standalone-duel-protocol.js";
import {PVP_RULES_VERSION,PVP_CAPABILITY,PVP_TRIP,currentPvpRoom} from "./standalone-pvp-protocol.js";
import {PARTY_VERSION, PARTY_DEFAULT_TRIP, partyText, validRoomCode, validatePartyProfile} from "./standalone-party-protocol.js";

const messages = {
  world_boss_closed:"螞蟻地獄目前未開放，請到特殊副本查看下次討伐時間。",
  shared_boss_closed:"世界王目前未開放，請到特殊副本查看下次討伐時間。",
  shared_boss_full:"世界王的地圖目前坐不下整隊，隊伍尚未進場，請稍後再出發。",
  shared_boss_mates_full:"隊友所在的地圖目前滿了，請稍後再試。",
  nobody_hunting:"隊友都已經回來了，全員準備後可以一起出發。",
  member_online:"這位隊友還在線上，無法移出隊伍。", member_gone:"這位隊友已經不在隊伍中。",
  hunting:"還有隊友在世界王戰場，等所有人回來並準備後再出發。",
  full:"房間已滿。", team_full:"這一隊已有兩人，請選擇另一隊。", started:"這個隊伍已經出發，請加入新的房間。", missing:"找不到房間，請確認房號。",
  name_taken:"隊伍中已有同名角色，請換一個角色加入。", capacity:"戰鬥服務目前已滿，請稍後再試。", rate:"操作過於頻繁，請稍後再試。",
  party_too_large:"一般遠征最多 3 人，請先將隊伍人數減至 3 人再更換目標。",
  not_ready:"請等候至少兩人加入，並確認所有隊員都已準備。", leader_only:"這個操作需要由隊長執行。",
  quick_unsupported:"戰鬥服務尚未支援快速對戰，請更新服務後再試。",
  quick_party_size:"快速對戰的組隊人數超過上限：1v1 請單人排隊，2v2 最多兩人一起排。",
  quick_same_team:"請先讓兩位隊員在同一隊，再加入 2v2 快速對戰。",
  quick_upgrade_required:"隊友版本尚未支援快速對戰，請全員更新後重試。",
  quick_not_ready:"請等所有隊員連線後再加入快速對戰。",
  quick_wait:"正在快速對戰配對中，請先取消配對再更改隊伍。",
  war_wait:"隊友正在等候公會戰，請至「公會 → 情報 → 公會戰」組隊進場。",
  pvp_upgrade_required:"戰鬥服務尚未更新至目前的 PVP 規則，請稍後再試。",
  pvp_unsupported:"戰鬥服務尚未支援這種 PVP 規則，請更新戰鬥服務後再建立房間。",
  bad_request:"房間資料無效，請重新建立隊伍。", chat_wait:"訊息送得太快，請稍後再試。",
  replaced:"這個角色已由另一個連線接手，本次連線已結束。",
  upgrade_required:"隊伍版本不同，請所有隊員更新遊戲後重新組隊。",
  bad_trip:"戰鬥服務尚未支援這個地圖或難度，請稍後再試。", already_running:"隊伍已經出發，無法更改地圖。",
};
export const partyErrorText = code => uiText(messages[code] ?? "戰鬥連線發生問題，請重新建立隊伍。");

export function partyServerURL(address) {
  const url = new URL(address);
  if (url.username || url.password || url.search || url.hash || !(url.protocol === "https:" || url.protocol === "http:" && ["127.0.0.1","localhost"].includes(url.hostname))) throw Error("Invalid party server URL");
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url;
}

// Public town events share one connection. Visitors need no room or credentials.
export function subscribeBattleCount(serverUrl, onCount, EventSourceImpl=globalThis.EventSource, onWarNotice) {
  if (!onCount || !EventSourceImpl) return;
  const url = new URL("town/stream", partyServerURL(serverUrl));
  let source, expiry, closed = false;
  try { source = new EventSourceImpl(url.href); }
  catch { return; }
  const clearCount = () => {
    clearTimeout(expiry);
    if (!closed) onCount(null);
  };
  source.addEventListener("battle-count", event => {
    if (closed) return;
    const count = Number(event.data);
    if (!/^\d+$/.test(event.data) || !Number.isSafeInteger(count)) return clearCount();
    clearTimeout(expiry);
    // Even an unchanged number is refreshed every 25 seconds.
    expiry = setTimeout(clearCount, 55000);
    onCount(count);
  });
  if (onWarNotice) source.addEventListener("guild-war", event => {
    if (closed) return;
    let notice;
    try { notice = JSON.parse(event.data); } catch { return; }
    onWarNotice(notice);
  });
  source.addEventListener("error", clearCount);
  return () => { closed = true; clearTimeout(expiry); source.close(); };
}

// The party slot survives a page reload: this tab keeps its room credentials
// so it can reconnect to the same slot (and role) instead of joining again.
const SAVED_PARTY = "ro-party-session";
function sessionStore(){try{return globalThis.sessionStorage??null;}catch{return null;}}
export function savedParty(serverUrl, name, storage=sessionStore()) {
  try {
    const value=JSON.parse(storage?.getItem(SAVED_PARTY) ?? "null");
    if(value?.server===partyServerURL(serverUrl).href && value.name===name && validRoomCode(value.code) && Number.isInteger(value.mid) && typeof value.token==="string")return value;
  } catch {}
  return null;
}

// A battle this tab dropped out of and can still rejoin: the room was running
// when this tab last heard from it, and the service still holds the slot.
// Read locally, so it is a best guess: the battle may have ended since.
export function waitingPartyBattle(serverUrl, name, storage=sessionStore(), now=Date.now()) {
  const value=savedParty(serverUrl, partyText(name,16), storage);
  if(value?.phase!=="running" || !Number.isFinite(value.at) || !Number.isFinite(value.hold))return null;
  const left=value.at+value.hold-now;
  return left>5000 && left<=value.hold ? {...value,left} : null;
}

// One heartbeat tick. Only a ping left unanswered for 12 s counts against the
// connection: a background tab's timer may tick once a minute, long after the
// last reply arrived, and that alone is not a dead connection.
export function partyHeartbeat(now, lastPacketAt, pingSentAt) {
  const waiting=pingSentAt>0&&lastPacketAt<pingSentAt;
  if(waiting&&now-pingSentAt>12000)return {offline:true,pingSentAt};
  return {offline:false,pingSentAt:waiting?pingSentAt:now};
}

export async function openParty({serverUrl,profile,code=null,trip=PARTY_DEFAULT_TRIP,mode="coop",teamSize=2,pvpRules="fair",quick=false,requestSignal=null,saved=null,onRoom=()=>{},onStart=()=>{},onHunt=()=>{},onStatus=()=>{},onError=()=>{},onChat=()=>{},WebSocketImpl=globalThis.WebSocket,fetchImpl=globalThis.fetch,documentImpl=globalThis.document,storage=sessionStore()}) {
  const base=partyServerURL(serverUrl), own=validatePartyProfile(profile);
  if(!own)throw Error("bad_request");
  let credentials;
  if(saved){
    credentials={v:PARTY_VERSION,code:saved.code,mid:saved.mid,token:saved.token,room:null};
  }else{
    const normalized=code===null?null:String(code).trim().toUpperCase();
    if(normalized!==null&&!validRoomCode(normalized))throw Error("missing");
    const requestId=quick?crypto.randomUUID():null;
    let cancellation=null;
    const cancelRequest=()=>{cancellation=fetchImpl(new URL("pvp/quick/cancel",base),{method:"POST",credentials:"omit",keepalive:true,headers:{"content-type":"application/json"},body:JSON.stringify({v:PARTY_VERSION,profile:own,requestId}),signal:AbortSignal.timeout(5000)}).then(r=>r.arrayBuffer()).catch(()=>{});};
    if(quick)requestSignal?.addEventListener("abort",cancelRequest,{once:true});
    try{
    if(normalized===null&&mode==="pvp"){
      const health=await fetchImpl(new URL("health",base),{credentials:"omit",signal:requestSignal??AbortSignal.timeout(10000)});
      const available=health.ok?await health.json():{};
      if(quick&&available.quickPvp!==true)throw Error("quick_unsupported");
      if(["character","duel"].includes(pvpRules)&&!available.pvpRules?.includes(pvpRules))throw Error("pvp_unsupported");
      if(available.pvpRulesVersion!==PVP_RULES_VERSION||available.pvpStage!==PVP_TRIP.stage)throw Error("pvp_upgrade_required");
    }
    const response=await fetchImpl(new URL(normalized?`rooms/${normalized}/join`:quick?"pvp/quick":"rooms",base),{
      method:"POST",credentials:"omit",headers:{"content-type":"application/json"},body:JSON.stringify({v:PARTY_VERSION,capabilities:[DUEL_CAPABILITY,PVP_CAPABILITY,"pvp","pvp-build-v1","pvp-preparation-v1","pvp-1v1-v1","pvp-character-v1","pvp-quick-v1"],profile:own,...normalized?{}:{trip,mode,...mode==="pvp"?{teamSize,pvpRules,...quick?{requestId}:{}}:{}}}),signal:requestSignal??AbortSignal.timeout(15000),
    });
    credentials=await response.json();
    if(!response.ok)throw Error(credentials.error ?? "bad_request");
    if(credentials.v!==PARTY_VERSION)throw Error("upgrade_required");
    if(normalized===null&&mode==="pvp"&&(credentials.room?.mode!=="pvp"||(credentials.room.teamSize??2)!==teamSize||(credentials.room.pvpRules??"fair")!==pvpRules))throw Error("pvp_unsupported");
    }finally{if(quick)requestSignal?.removeEventListener("abort",cancelRequest);if(cancellation)await cancellation;}
  }
  const forget=()=>{try{if(JSON.parse(storage?.getItem(SAVED_PARTY) ?? "null")?.token===credentials.token)storage.removeItem(SAVED_PARTY);}catch{}};
  let socket=null,closed=false,welcomed=false,runJoined=false,callbacks=null,timer=null,timeout=null,retry=500,lastRun=null,lastHunt=null,fatalReason=null;
  let pvpHandler=null,pvpState=null;
  const pvpQueue=[],preparations=new Map();let preparationId=0,desiredPreparation=null;
  // again: the room service can return a finished match to the lobby; afterRun: we asked it to.
  let again=false,afterRun=false,quickSupport=false,migrating=false,connection="connecting",warKey;
  let room=credentials.room, reconnectDeadline=0,lastPacketAt=Date.now(),pingSentAt=0,reportsAway=false;
  // How long the service holds this slot in a running battle (older services: their one window).
  let hold=30000;
  // Kept with the slot: the last phase seen and when, so another page of this
  // tab (the central plaza) can offer to rejoin a battle this page dropped out of.
  function remember(){
    if(closed)return;
    try{storage?.setItem(SAVED_PARTY,JSON.stringify({server:base.href,name:own.name,code:credentials.code,mid:credentials.mid,token:credentials.token,phase:room?.phase??null,at:Date.now(),hold}));}catch{}
  }
  remember();
  // Background tabs run timers late (once a minute after a while), so time
  // spent hidden must not count as a dead connection or a missed deadline.
  const hidden=()=>documentImpl?.visibilityState==="hidden";
  const socketURL=new URL("socket",base);socketURL.protocol=base.protocol==="https:"?"wss:":"ws:";
  const online=()=>!closed&&welcomed&&socket?.readyState===1;
  const raw=value=>{if(socket?.readyState!==1||closed)return false;socket.send(JSON.stringify(value));return true;};
  // A hidden tab stops the frame loop. Tell the room so a foreground teammate
  // takes over the battle instead of the party freezing with this player.
  function reportAway(){if(reportsAway&&online())raw({t:"away",away:documentImpl?.visibilityState==="hidden"});}
  function status(value){connection=value;onStatus(value);callbacks?.status(value==="online"&&runJoined?"online":value==="online"?"connecting":value);}
  function fatal(reason){
    if(closed)return;
    fatalReason=reason;closed=true;welcomed=false;runJoined=false;clearTimeout(timer);clearTimeout(timeout);clearInterval(heartbeat);forget();
    for(const pending of preparations.values())pending.settle(false);
    socket?.close();onStatus("error");onError(reason);callbacks?.fatal?.(partyErrorText(reason));
    globalThis.removeEventListener?.("online",retryNow);
    globalThis.removeEventListener?.("offline",offlineNow);
    documentImpl?.removeEventListener?.("visibilitychange",reportAway);
    documentImpl?.removeEventListener?.("visibilitychange",wake);
  }
  function update(value){
    if(!value||value.v!==PARTY_VERSION||value.code!==credentials.code||!Array.isArray(value.members))return;
    room=value;if(room.phase==="lobby")afterRun=false;remember();onRoom(room);
  }
  function started(){if(room.run!==lastRun){lastRun=room.run;onStart(room);}}
  // The party goes to the shared world boss: a ticket for its map, not a battle room.
  function hunted(hunt){if(typeof hunt?.ticket==="string"&&hunt.id!==lastHunt){lastHunt=hunt.id;onHunt(hunt);}}
  function receive(message){
    if(closed)return;
    lastPacketAt=Date.now();
    switch(message.t){
      case "welcome":
        warKey=message.warKey;
        if(!currentPvpRoom(message.room)){raw({t:"leave"});fatal("pvp_upgrade_required");break;}
        quickSupport=message.quickPvp===true&&message.pvpRulesVersion===PVP_RULES_VERSION;welcomed=true;retry=500;reconnectDeadline=0;clearTimeout(timeout);again=message.again===true;
        hold=[message.runReconnectMs,message.reconnectMs].find(value=>Number.isInteger(value)&&value>0)??hold;
        // Before the room update: a member at the gate reports being back from any older hunt.
        if(message.hunt){room=message.room;hunted(message.hunt);}
        update(message.room);status("online");
        reportsAway=message.away===true;if(documentImpl?.visibilityState==="hidden")reportAway();
        if(callbacks&&room.phase!=="lobby")raw({t:"runReady"});
        else if(!callbacks&&afterRun&&room.phase==="finished")raw({t:"lobby"});
        // A reloaded page comes back to a battle that is still going: rejoin it
        // instead of waiting in the south gate for a start that already happened.
        else if(!callbacks&&room.phase==="running")started();
        if(room.mode==="pvp"&&desiredPreparation){
          // Loading and opening the editor can overlap. Replay every pending receipt
          // in order, then restore the newest intent if its receipt already arrived.
          for(const pending of preparations.values())raw({t:"pvpPrepare",...pending.packet});
          if(!preparations.has(desiredPreparation.id))raw({t:"pvpPrepare",...desiredPreparation});
        }
        break;
      case "queueMove": {
        const next=message.credentials;
        if(next?.v!==PARTY_VERSION||!validRoomCode(next.code)||!Number.isInteger(next.mid)||next.mid<1||typeof next.token!=="string"||!/^[A-Za-z0-9_-]{32}$/.test(next.token)||next.room?.code!==next.code)return fatal("bad_request");
        migrating=true;credentials=next;retry=0;update(next.room);remember();break;
      }
      case "room": update(message.room);break;
      case "start":
        update(message.room);started();
        break;
      case "hunt": hunted(message.hunt);break;
      case "runWelcome":
        if(!callbacks)break;
        runJoined=true;callbacks.welcome(message.me,message.host,message.mates);callbacks.status("online");break;
      case "runJoin": callbacks?.join(message.m);break;
      case "runLeave": callbacks?.leave(message.mid);break;
      case "runHost": callbacks?.host(message.mid,message.why);break;
      case "run":
        if(message.d?.k==="over"){room={...room,phase:"finished"};remember();}
        if(runJoined)callbacks?.data(message.from,message.d);
        break;
      case "pvp": pvpState=message.d;pvpHandler?.(message);break;
      case "pvpPrepareAck": preparations.get(message.id)?.settle(message.ok);break;
      case "duelHealAck": case "duelCast": case "duelFrame": case "duelImpact": case "pvpChest": case "pvpWave": case "pvpKillsAck": if(pvpHandler)pvpHandler(message);else pvpQueue.push(message);break;
      case "loot": if(runJoined)callbacks?.loot?.(message.d);break;
      case "chat": if(callbacks)callbacks.chat(message);else onChat(message);break;
      case "error": if(message.error==="upgrade_required")fatal(message.error);else onError(message.error);break;
    }
  }
  function connect(){
    if(closed)return;
    const previous=socket;socket=null;previous?.close();
    clearTimeout(timer);welcomed=false;runJoined=false;pingSentAt=0;status("connecting");
    const ws=new WebSocketImpl(socketURL.href);socket=ws;
    timeout=setTimeout(()=>{if(!welcomed&&socket===ws)ws.close();},10000);
    ws.addEventListener("open",()=>{if(socket===ws)raw({t:"hello",v:PARTY_VERSION,code:credentials.code,mid:credentials.mid,token:credentials.token,capabilities:[DUEL_CAPABILITY,PVP_CAPABILITY,"pvp-character-v1","pvp-quick-v1"]});});
    ws.addEventListener("message",event=>{if(socket!==ws)return;let value;try{value=JSON.parse(event.data);}catch{return;}receive(value);});
    ws.addEventListener("error",()=>{});
    ws.addEventListener("close",event=>{
      if(closed||socket!==ws)return;
      socket=null;welcomed=false;runJoined=false;clearTimeout(timeout);status("offline");
      // 4001: another tab took the slot. 1008/1009: the session is over. Every
      // other close, including the service's slow-connection and rate-limit
      // closes (4002/4003), keeps the slot, so try again with the same token.
      if(migrating){migrating=false;status("connecting");timer=setTimeout(connect,0);return;}
      if(event.code===4001)return fatal("replaced");
      if(event.code===1008||event.code===1009)return fatal("expired");
      if(!reconnectDeadline)reconnectDeadline=Date.now()+25000;
      if(Date.now()>=reconnectDeadline&&!hidden())return fatal("expired");
      timer=setTimeout(connect,retry);retry=Math.min(5000,retry*2);
    });
  }
  function retryNow(){if(!closed&&!online()){clearTimeout(timer);connect();}}
  function offlineNow(){if(!closed){welcomed=false;runJoined=false;status("offline");socket?.close();}}
  // Back in the foreground: reconnect now rather than at the next slowed retry,
  // and allow a fresh window when the deadline ran out while hidden.
  function wake(){
    if(closed||hidden()||online())return;
    if(reconnectDeadline)reconnectDeadline=Math.max(reconnectDeadline,Date.now()+10000);
    retryNow();
  }
  globalThis.addEventListener?.("online",retryNow);
  globalThis.addEventListener?.("offline",offlineNow);
  documentImpl?.addEventListener?.("visibilitychange",reportAway);
  documentImpl?.addEventListener?.("visibilitychange",wake);
  const heartbeat=setInterval(()=>{
    if(online()){
      const beat=partyHeartbeat(Date.now(),lastPacketAt,pingSentAt);
      if(beat.offline)offlineNow();
      else{pingSentAt=beat.pingSentAt;raw({t:"ping",at:Date.now()});remember();}
    }
  },5000);heartbeat.unref?.();
  connect();
  return Object.freeze({
    get room(){return room;},get me(){return credentials.mid;},get online(){return online();},get closed(){return closed;},
    get supportsQuick(){return quickSupport;},
    warParty(){
      if(!online()||!warKey||room.phase!=="lobby"||room.mode==="pvp"||room.quickQueue||
         room.members.some(m=>!m.online))return null;
      return {code:room.code,mid:credentials.mid,key:warKey,mids:room.members.map(m=>m.mid)};
    },
    persistSession(){storage=sessionStore();remember();},
    queuePvp(teamSize){if(!quickSupport){onError("quick_unsupported");return false;}return online()&&raw({t:"pvpQueue",teamSize});},
    cancelQuick:()=>raw({t:"pvpQueueCancel"}),
    setProfile:value=>raw({t:"profile",profile:value}),
    ready:(ready,raidTank=false)=>raw({t:"ready",ready,...ready&&raidTank?{raidTank:true}:{}}),
    setTrip:trip=>raw({t:"trip",trip}),
    setTeam:team=>raw({t:"team",team}),
    sendPvp:packet=>online()&&runJoined&&raw(packet),
    preparePvp(preparing,profile=null,editing=preparing){
      if(!online())return Promise.reject(Error(uiText("隊伍連線中斷，請等候重連後再配點。")));
      const id=++preparationId,previousPreparation=desiredPreparation;
      desiredPreparation={id,preparing,editing,...profile?{profile}:{}};
      return new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>{
          preparations.delete(id);
          // The server may have accepted the request even though its receipt was lost.
          // Release that gate now or on reconnect. An editor opened during asset
          // loading restores the loading gate so a failed editor cannot start combat early.
          if(preparing&&desiredPreparation?.id===id){
            const loading=editing&&previousPreparation?.preparing&&previousPreparation.editing===false;
            desiredPreparation={id:++preparationId,preparing:!!loading,editing:false};
            if(online())raw({t:"pvpPrepare",...desiredPreparation});
          }
          reject(Error(uiText("無法確認開場狀態，請稍後再試。")));
        },10000);
        preparations.set(id,{packet:desiredPreparation,settle:ok=>{clearTimeout(timeout);preparations.delete(id);resolve(ok);}});
        raw({t:"pvpPrepare",...desiredPreparation});
      });
    },
    detachRun(){callbacks=null;runJoined=false;},
    // Home from the shared world boss: this member can ready up again.
    huntOver:()=>raw({t:"lobby"}),
    // Back to teammates who are still there: the service answers with a new ticket.
    rejoinHunt:()=>online()&&raw({t:"rejoin"}),
    removeOffline:mid=>online()&&raw({t:"kick",mid}),
    onPvp(handler){pvpHandler=handler;if(pvpState)handler({t:"pvp",d:pvpState});for(const message of pvpQueue.splice(0))handler(message);return ()=>{pvpHandler=null;};},
    start:()=>raw({t:"start"}),
    say:text=>raw({t:"chat",text:partyText(text,160)}),
    createRunLink(handlers){
      callbacks=handlers;
      if(fatalReason)queueMicrotask(()=>handlers.fatal?.(partyErrorText(fatalReason)));
      else if(online())raw({t:"runReady"});
      // After backToLobby() this link is stale: it no longer speaks for the
      // party, and closing it (battle teardown) keeps the party together.
      const current=()=>callbacks===handlers;
      return Object.freeze({get online(){return current()&&online()&&runJoined;},
        send:data=>current()&&online()&&runJoined&&room.phase==="running"&&raw({t:"run",d:data}),
        shareLoot:data=>current()&&online()&&runJoined&&room.phase==="running"&&raw({t:"loot",d:data}),
        say:text=>current()&&online()&&runJoined&&raw({t:"chat",text:partyText(text,160)}),
        close:()=>{if(current())close();},
      });
    },
    // Leaving a finished battle keeps the party: the room returns to the lobby
    // with the same members. Quitting mid-battle, or a room service that cannot
    // do this, still leaves the party. Returns whether the party was kept.
    backToLobby(){
      if(closed)return false;
      if(!again||room.phase==="running"){close();return false;}
      callbacks=null;runJoined=false;
      if(room.phase==="finished"){afterRun=true;raw({t:"lobby"});}
      return true;
    },
    // The south gate that picks the party up after a battle takes over its events.
    rebind(next={}){
      if(closed)return false;
      onRoom=next.onRoom??(()=>{});onStart=next.onStart??(()=>{});onHunt=next.onHunt??(()=>{});onStatus=next.onStatus??(()=>{});
      onError=next.onError??(()=>{});onChat=next.onChat??(()=>{});
      onStatus(connection==="online"&&!online()?"connecting":connection);onRoom(room);return true;
    },
    close,
  });
  function close(){
    if(closed)return;
    for(const pending of preparations.values())pending.settle(false);
    raw({t:"leave"});closed=true;welcomed=false;runJoined=false;clearTimeout(timer);clearTimeout(timeout);clearInterval(heartbeat);forget();
    globalThis.removeEventListener?.("online",retryNow);globalThis.removeEventListener?.("offline",offlineNow);documentImpl?.removeEventListener?.("visibilitychange",reportAway);documentImpl?.removeEventListener?.("visibilitychange",wake);
    socket?.close(1000,"left");socket=null;callbacks=null;
  }
}
