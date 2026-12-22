import {WebSocket,WebSocketServer} from "ws";
import {WAR_PROTOCOL} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";
import {watchWarCards} from "./guild-war-cards.mjs";
import {createGuildWar} from "./guild-war.mjs";
const tokenPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function guildWarFromEnv(env){
  if(env.GUILD_WAR!=="on")return null;
  const url=new URL("/rest/v1/rpc/ro_redeem_guild_war_pass",env.GUILD_WAR_SUPABASE_URL);
  const key=env.GUILD_WAR_PUBLIC_KEY;
  const secret=env.GUILD_WAR_XP_SECRET;
  if(secret&&!/^[0-9a-f]{64}$/.test(secret))throw Error("Invalid guild war XP secret format.");
  if(url.protocol!=="https:" || !key?.startsWith("sb_publishable_") || !env.GUILD_WAR_FILE)
    throw Error("Configure guild war with the HTTPS account service, publishable key and a persistent journal.");
  return {
    arena:createGuildWar({file:env.GUILD_WAR_FILE,log:console.error,
      reportProgress:secret?async({guild,start,captures,kills,settled,winner=false})=>{
        const response=await fetch(new URL(settled?"ro_guild_war_settle":"ro_guild_war_progress",url),{
          method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
          headers:{"content-type":"application/json",apikey:key},
          body:JSON.stringify({p_secret:secret,p_guild:guild,p_start:start,p_captures:captures,p_kills:kills,
            ...(settled?{p_winner:winner}:{})}),
        });
        if(!response.ok||await response.json()!=="ok")throw Error("Guild war progress report not accepted");
      }:undefined}),
    cardsUrl:env.GUILD_WAR_CARDS_URL,
    adminOrigin:env.RO_ADMIN_ORIGIN,
    castleEmblems:secret?async guilds=>{
      const response=await fetch(new URL("ro_guild_war_emblems",url),{
        method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
        headers:{"content-type":"application/json",apikey:key},
        body:JSON.stringify({p_secret:secret,p_guilds:guilds}),
      });
      if(!response.ok)throw Error("Castle emblems unavailable");
      return response.json();
    }:undefined,
    async redeemAdmin(token){
      const response=await fetch(new URL("ro_redeem_war_admin_pass",url),{
        method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
        headers:{"content-type":"application/json",apikey:key},body:JSON.stringify({p_token:token}),
      });
      if(!response.ok)throw Error("War administration unavailable");
      return response.status===204?null:response.json();
    },
    async crystal(guild){
      const response=await fetch(new URL("ro_guild_crystal",url),{
        method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
        headers:{"content-type":"application/json",apikey:key},body:JSON.stringify({p_guild:guild}),
      });
      if(!response.ok)throw Error("Crystal research unavailable");
      return response.status===204?null:response.json();
    },
    async removals(){
      const endpoint=new URL("ro_guild_emblem_removals",url);
      const response=await fetch(endpoint,{method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
        headers:{"content-type":"application/json",apikey:key},body:"{}"});
      if(!response.ok)throw Error("Emblem moderation service unavailable");
      return response.json();
    },
    async redeem(token){
      const response=await fetch(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
        headers:{"content-type":"application/json",apikey:key},body:JSON.stringify({p_token:token})});
      if(!response.ok)throw Error("Guild membership service unavailable");
      return response.json();
    },
  };
}

// All members of all guilds join the same arena. Only accept an opaque,
// single-use token from the game client, never a client-supplied guild ID.
export function mountGuildWar({arena,redeem,removals,castleEmblems,crystal,cardsUrl},{allowedOrigin,limited,clientAddress,rateNow,warRoom,warWaiting}){
  const stopCards=cardsUrl&&watchWarCards(cardsUrl,arena.updateCards);
  const sockets=new WebSocketServer({noServer:true,maxPayload:16384,perMessageDeflate:false});
  let closed=false,failedSync=false,failedCastles=false;
  async function refreshEmblems(){
    const owners=arena.castleOwners();
    if(castleEmblems && owners.size){
      try {
        const feed=await castleEmblems([...owners.keys()]);
        if(!closed)arena.setEmblems(feed,owners);
        failedCastles=failedSync=false;
        return;
      } catch {
        // Older account services still need to be able to remove a crest.
        if(!failedCastles && !closed)console.warn("Castle emblems unavailable. Retrying in 30 seconds.");
        failedCastles=true;
      }
    }
    if(closed || !removals)return;
    try {
      const values=await removals();
      if (!closed) arena.setEmblemRemovals(values);
      failedSync=false;
    } catch {
      if(!failedSync && !closed)console.warn("Guild emblem sync unavailable. Retrying in 30 seconds.");
      failedSync=true;
    }
  }
  const moderation=(removals||castleEmblems) && setInterval(refreshEmblems,30000);
  const progress=setInterval(()=>void arena.flushProgress(),5000);
  progress.unref();
  if(moderation){moderation.unref();void refreshEmblems();}
  // Check even offline holders until both permanent upgrades are cached.
  let nextCrystal=0,checkedGuild;
  function syncCrystal(holder){
    if(!crystal||!holder||holder===checkedGuild&&rateNow()<nextCrystal)return;
    checkedGuild=holder;nextCrystal=rateNow()+30000;
    void crystal(holder).then(ranks=>{
      if(!closed&&holder===checkedGuild&&arena.reinforce(holder,ranks))nextCrystal=Infinity;
    }).catch(()=>{}); // retry after the next interval
  }
  const connections=new Map();
  const waiting=new Map();
  function upgrade(request,socket,head){
    const ip=clientAddress(request);
    if(!allowedOrigin(request.headers.origin)||sockets.clients.size>=256||limited("war:"+ip,1,60,60000)){
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");socket.destroy();return;
    }
    sockets.handleUpgrade(request,socket,head,ws=>sockets.emit("connection",ws,request));
  }
  function dismiss(ws,error,extra={}){
    if(ws.readyState!==WebSocket.OPEN)return;
    if(error==="respawning")extra.epoch=arena.epoch;
    ws.send(JSON.stringify({t:"error",error,...extra}));
    ws.close(1008,error);
  }
  function welcome(ws,user,start,joined,status){
    const old=connections.get(user.seat);
    ws.seat=user.seat;ws.guild=user.guild;ws.round=start;ws.epoch=status.epoch;ws.id=joined.id;
    ws.user=user;
    connections.set(user.seat,ws);
    if(old)dismiss(old,"replaced");
    // The round is shared, but the chest history belongs to this seat alone.
    ws.send(JSON.stringify({t:"welcome",me:ws.id,spawn:joined.spawn,profile:joined.profile,
      progress:joined.progress,rollSeed:joined.rollSeed,rollKit:joined.rollKit,picks:joined.picks,skills:arena.skillInfo(user),...status}));
  }
  function release(group){
    waiting.delete(group.room);
    for(const peer of group.peers.values()){
      peer.group=null;peer.proof=null;peer.entry=null;
    }
    warWaiting(group.room,false);
  }
  function cancel(group,error,detail){
    release(group);
    for(const [index,peer] of [...group.peers.values()].entries()){
      if(detail?.index===index)dismiss(peer,detail.error,{job:detail.job,build:detail.build});
      else dismiss(peer,error,{retryAfterMs:detail?.retryAfterMs});
    }
  }
  function validGroup(group){
    for(const peer of group.peers.values()){
      if(peer.readyState!==WebSocket.OPEN||warRoom(peer.proof)!==group.room)return false;
    }
    return true;
  }
  // Wait for the whole live lobby before requesting short-lived account passes.
  // No waiting socket participates in combat or receives another player's kit.
  function assemble(ws,msg){
    const room=warRoom?.(msg.party);
    if(!room)return dismiss(ws,"party");
    if(msg.start!==arena.start)return dismiss(ws,"ended");
    const status=arena.status();
    if(!status.open)return dismiss(ws,"closed");
    if(status.restartAt)return dismiss(ws,"restarting");
    let group=waiting.get(room);
    if(group&&!validGroup(group)){cancel(group,"party");return dismiss(ws,"party");}
    if(!group){
      group={room,start:msg.start,epoch:arena.epoch,peers:new Map(),until:rateNow()+120000};
      waiting.set(room,group);
      warWaiting(room,true);
    }
    if(group.peers.has(msg.party.mid))return dismiss(ws,"party");
    ws.group=group;ws.proof=msg.party;
    group.peers.set(msg.party.mid,ws);
    const count=group.peers.size,total=room.members.size;
    if(count===total){
      group.authorizing=true;
      group.until=rateNow()+15000;
    }
    const notice=JSON.stringify({t:group.authorizing?"authorize":"waiting",count,total});
    for(const peer of group.peers.values())peer.send(notice);
  }
  function admitParty(group){
    if(group.epoch!==arena.epoch)return cancel(group,"restarted");
    const peers=[...group.peers.values()];
    if(peers.some(p=>!p.entry))return;
    if(!validGroup(group))return cancel(group,"party");
    const entries=peers.map(p=>p.entry);
    const result=arena.joinParty(entries,group.start);
    if(result.error)return cancel(group,result.index===undefined?result.error:"party_cancelled",result);
    release(group);
    const status=arena.status();
    peers.forEach((peer,i)=>welcome(peer,entries[i].user,group.start,result.joined[i],status));
  }
  function detach(ws){
    if(ws.group)cancel(ws.group,"party_cancelled");
    if(ws.id && connections.get(ws.seat)===ws){
      connections.delete(ws.seat);
      if(arena.start===ws.round&&arena.battleEpoch===ws.epoch)arena.leave(ws.id);
    }
  }
  sockets.on("connection",ws=>{
    ws.until=rateNow()+10000;
    ws.on("error",()=>{});
    ws.on("close",()=>detach(ws));
    ws.on("message",async(raw,binary)=>{
      if(ws.readyState!==WebSocket.OPEN)return;
      if(ws.id&&(ws.round!==arena.start||ws.epoch!==arena.battleEpoch||connections.get(ws.seat)!==ws))return;
      let msg;
      try{if(binary)throw Error();msg=JSON.parse(raw.toString());}catch{return dismiss(ws,"invalid");}
      if(!msg||typeof msg!=="object")return dismiss(ws,"invalid");
      if(ws.id&&msg.t==="native"){
        if(limited("war:move:"+ws.seat,1,50,1000))return dismiss(ws,"rate");
        const timers=arena.control(ws.id,msg);
        if(timers)ws.send(JSON.stringify({t:"timers",...timers}));
        return;
      }
      if(ws.id&&msg.t==="upgrade"){
        if(limited("war:upgrade:"+ws.seat,1,120,1000))return dismiss(ws,"rate");
        if(!arena.upgrade(ws.id,msg.index,msg.choice,msg.deity))return dismiss(ws,"build");
        return;
      }
      if(ws.id&&(msg.t==="gems"||msg.t==="chest")){
        if(limited("war:loot:"+ws.seat,1,30,1000))return dismiss(ws,"rate");
        if(msg.t==="gems"){
          if(arena.collect(ws.id,msg.ids,msg.food)){
            const {bonus,personalXP}=arena.progression(ws.id);
            ws.send(JSON.stringify({t:"gems",ids:msg.ids,food:msg.food,bonus,personalXP}));
          }
        }else{
          const choice=arena.pickChest(ws.id,msg.index,msg.choice,msg.box);
          if(choice===null){
            const status=arena.status();
            if(status.paused||status.start!==ws.round||arena.battleEpoch!==ws.epoch)return;
            return dismiss(ws,"build");
          }
          ws.send(JSON.stringify({t:"chest",index:msg.index,choice}));
        }
        return;
      }
      if(!ws.id&&msg.v!==WAR_PROTOCOL)return dismiss(ws,"upgrade");
      if(!ws.id&&!ws.pending&&!ws.group&&msg.t==="party")return assemble(ws,msg);
      const casting=ws.id&&msg.t==="skill";
      if(casting&&(!["recall","guardian"].includes(msg.skill)||limited("war:skill:"+ws.seat,1,5,10000))){
        ws.send(JSON.stringify({t:"skills",result:"rate",ack:true,skills:arena.skillInfo(ws.user)}));
        return;
      }
      if(ws.pending||ws.entry||msg.party!==undefined||!casting&&msg.t!==(ws.id?"renew":"join")||!tokenPattern.test(msg.token)||
          (ws.group&&(!ws.group.authorizing||msg.start!==ws.group.start))||
          (ws.id && !casting && rateNow()-ws.checked<5000))return dismiss(ws,"invalid");
      ws.pending=true;
      const epoch=arena.epoch;
      try{
        const user=await redeem(msg.token);
        if(ws.readyState!==WebSocket.OPEN)return;
        // Renewals for active players remain valid across the final hit.
        if(!ws.id&&epoch!==arena.epoch){
          return dismiss(ws,arena.status().restartAt?"restarting":"restarted");
        }
        if(ws.group&&(!user?.guild||!user.seat))return cancel(ws.group,"party_guild");
        if(!user?.guild||!user.seat || (ws.id&&(user.seat!==ws.seat||user.guild!==ws.guild)))
          return dismiss(ws,"membership");
        ws.checked=rateNow();
        ws.until=ws.checked+35000;
        if(ws.id){
          if(connections.get(ws.seat)!==ws||ws.round!==arena.start||ws.epoch!==arena.battleEpoch)return;
          ws.user=user;
          arena.refreshEmblem(user);
          const result=casting?arena.castSkill(user,msg.skill):undefined;
          ws.send(JSON.stringify({t:"skills",ack:true,skills:arena.skillInfo(user),result}));
          if(result==="ok")for(const peer of connections.values()){
            if(peer!==ws&&peer.guild===user.guild&&peer.readyState===WebSocket.OPEN)
              peer.send(JSON.stringify({t:"skills",skills:arena.skillInfo(peer.user)}));
          }
          return;
        }
        if(ws.group){
          ws.entry={user,profile:msg.profile,build:msg.build};
          return admitParty(ws.group);
        }
        if(msg.reconnect&&(msg.epoch??0)!==arena.epoch)
          return dismiss(ws,arena.status().restartAt?"restarting":"restarted");
        const joined=arena.join(user,msg.profile,msg.build,msg.start,msg.reconnect===true);
        if(joined.error)return dismiss(ws,joined.error,{job:joined.job,build:joined.build,retryAfterMs:joined.retryAfterMs});
        welcome(ws,user,msg.start,joined,arena.status());
      }catch{dismiss(ws,"unavailable");}
      finally{ws.pending=false;}
    });
  });
  let lastRevision=-1,metadata,compact,designs=new Map();
  const tick=setInterval(()=>{
    const state=arena.tick();
    if(!state.idle)syncCrystal(state.holder);
    if(!sockets.clients.size)return;
    for(const group of waiting.values()){
      if(state.idle || group.start!==state.start)cancel(group,state.idle?"closed":"ended");
      else if(group.epoch!==state.epoch)cancel(group,state.restartAt?"restarting":"restarted");
      else if(group.until<=rateNow())cancel(group,"party_timeout");
      else if(!validGroup(group))cancel(group,"party");
    }
    const frame=JSON.stringify({t:"frame",...state});
    if(lastRevision!==state.revision||state.events.some(e=>e.kind==="capture"||e.kind==="kill")){
      // Monster spawns change the roster frequently. Send WebP bytes only
      // on the first roster for this connection or when a crest changes.
      const rows=arena.rank(), entities=arena.roster();
      const art=new Map(rows.filter(r=>r.pixels).map(r=>[r.id,r.pixels]));
      if (art.size!==designs.size || rows.some(r=>designs.get(r.id)!==r.pixels)) designs=art;
      metadata={t:"roster",entities,rows};
      compact=art.size ? JSON.stringify({...metadata,reuseEmblems:true,
        rows:rows.map(({pixels,...row})=>row)}) : null;
      lastRevision=state.revision;
      for(const ws of connections.values())ws.updated=false;
    }
    let restart,captured;
    for(const ws of sockets.clients){
      if(ws.readyState!==WebSocket.OPEN||ws.group)continue;
      if(ws.id&&(state.idle||state.start!==ws.round)){
        const next=arena.status();
        const done=next.previous?.start===ws.round && next.cancelledStart!==ws.round;
        ws.send(JSON.stringify(done?{t:"result",...next.previous}:{t:"cancelled"}));
        ws.close(1000,done?"ended":"cancelled");continue;
      }
      if(ws.id&&arena.battleEpoch!==ws.epoch){
        restart??=JSON.stringify({t:"restart",...arena.status()});
        ws.send(restart);ws.close(1000,"restarted");continue;
      }
      if(ws.until<=rateNow()){dismiss(ws,"expired");continue;}
      if(!ws.id)continue;
      if(ws.bufferedAmount>524288){ws.terminate();continue;}
      if(state.restartAt){
        const seconds=Math.ceil((state.restartAt-state.at)/1000);
        if(seconds>0&&seconds!==ws.lastCountdown){
          ws.lastCountdown=seconds;
          if(!captured){
            const holder=arena.rank().find(row=>row.id===state.holder);
            captured=JSON.stringify({t:"captured",seconds,guild:holder.name,emblem:holder.emblem,pixels:holder.pixels});
          }
          ws.send(captured);
        }
      }
      if(!ws.updated){
        if(compact && ws.designs===designs)ws.send(compact);
        else {
          if(typeof metadata!=="string")metadata=JSON.stringify(metadata);
          ws.send(metadata);
          ws.designs=designs;
        }
        ws.updated=true;
      }
      ws.send(frame);
    }
  },100);
  tick.unref();
  // A card release can change the catalog without changing the wire protocol.
  // Advertise the actual server catalog only on the preparation HTTP endpoint.
  const status=()=>({...arena.status(),cardIds:arena.cardIds,pendingCards:arena.pendingCards});
  return {upgrade,status,history:arena.history,close(){
    closed=true;
    if(stopCards)stopCards();
    clearInterval(moderation);
    clearInterval(progress);
    clearInterval(tick);
    for(const ws of sockets.clients){detach(ws);ws.terminate();}
    sockets.close();
    arena.close();
  }};
}
