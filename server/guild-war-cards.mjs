import {isDeepStrictEqual} from "node:util";
import {WAR_CARDS,WAR_PROTOCOL} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";

const slots=new Set(Object.values(WAR_CARDS).map(c=>c.slot));
const effects=new Set(Object.values(WAR_CARDS).flatMap(c=>Object.keys(c.stats)));
const object=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);

// Only the operator's configured feed supplies data. Never evaluate game JS or
// use IDs, slots, bonuses or URLs proposed by a client as catalog definitions.
function validate(cards,previous){
  if(!object(cards)||Object.keys(cards).length>2048)throw Error("Invalid card catalog");
  for(const [id,card] of Object.entries(cards)){
    if(!/^[1-9]\d{0,7}$/.test(id)||!object(card)||!slots.has(card.slot)||
        Object.keys(card).some(k=>!["slot","stats","mvp"].includes(k))||
        ("mvp" in card&&typeof card.mvp!=="boolean")||!object(card.stats)||!Object.keys(card.stats).length)
      throw Error("Invalid card definition");
    for(const [key,n] of Object.entries(card.stats)){
      if(!effects.has(key)||!Number.isFinite(n)||Math.abs(n)>1000||
         (n<0&&!["damageReduction","regen"].includes(key))||
         (key==="revives"&&!Number.isSafeInteger(n)))throw Error("Invalid card effect on "+id);
    }
  }
  // A truncated response or stale release must never invalidate a saved kit.
  for(const [id,card] of Object.entries(previous)){
    if(cards[id]?.slot!==card.slot)throw Error("Missing or moved card "+id);
  }
}

// Each arena owns its own catalog. Keep both versions in the same journal as
// the seats, so a restart needs neither the website nor a second state file.
export function createWarCards(){
  let active=WAR_CARDS,pending;
  return {
    get active(){return active;},
    get pending(){return !!pending;},
    snapshot(){
      return active===WAR_CARDS&&!pending?undefined:{active,pending};
    },
    restore(saved){
      if(!saved)return;
      validate(saved.active,{});
      if(saved.pending)validate(saved.pending,saved.active);
      active={...WAR_CARDS,...saved.active};
      pending=saved.pending&&{...WAR_CARDS,...saved.pending};
    },
    update(data,occupied){
      if(data?.schema!==1||data.protocol!==WAR_PROTOCOL)throw Error("Incompatible guild war card catalog");
      const next=data.cards;
      validate(next,active);
      if(isDeepStrictEqual(next,pending??active))return false;
      // Let new IDs in immediately. Existing bonuses stay fixed until the
      // round ends, including after a capture, logout, or reconnect.
      active=occupied?{...next,...active}:next;
      pending=isDeepStrictEqual(active,next)?undefined:next;
      return true;
    },
    advance(){
      if(pending)active=pending;
      pending=undefined;
    },
  };
}

export function watchWarCards(url,apply,{log=console.warn}={}){
  const source=new URL(url);
  if(source.protocol!=="https:"||source.username||source.password)throw Error("Expected an HTTPS guild war card feed");
  const stop=new AbortController();
  let timer,failed=false,etag;
  async function refresh(){
    try{
      const res=await fetch(source,{redirect:"error",cache:"no-store",
        signal:AbortSignal.any([stop.signal,AbortSignal.timeout(5000)]),
        headers:etag?{"If-None-Match":etag}:{}});
      if(res.status!==304){
        if(!res.ok)throw Error("HTTP "+res.status);
        const chunks=[];
        let size=0;
        for await(const chunk of res.body){
          size+=chunk.byteLength;
          if(size>256*1024)throw Error("Card catalog too large");
          chunks.push(chunk);
        }
        if(stop.signal.aborted)return;
        apply(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        etag=res.headers.get("etag");
      }
      failed=false;
    }catch(error){
      if(!failed&&!stop.signal.aborted)log("Keeping previous guild war cards: "+error.message);
      failed=true;
    }
    if(!stop.signal.aborted)timer=setTimeout(refresh,60000).unref();
  }
  void refresh();
  return ()=>{stop.abort();clearTimeout(timer);};
}
