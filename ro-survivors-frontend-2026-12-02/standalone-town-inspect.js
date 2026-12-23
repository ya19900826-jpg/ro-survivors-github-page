import { uiText } from "./standalone-pt-br.js";
import {inspectProfileHash, sanitizeInspectProfile, validTownInspectMessage} from "./standalone-town-inspect-protocol.js";

const CACHE_LIMIT = 50;

// 查看裝備 at the south gate: ask one player for the equipment snapshot the
// original online lobby used for "Inspeccionar", and open the same panel.
// Requests and answers travel through the encrypted, recipient-bound inbox.
//
// Profiles are kept per player while both stay in the south gate. Within
// `fresh` the panel reopens from memory without asking; after that the request
// names the kept fingerprint and an unchanged player answers "same" instead of
// sending the profile again. `fresh` stays longer than the answer `interval`,
// so ordinary repeated clicks never meet the answering player's rate limit.
export function createTownInspect({getNetwork,readProfile,show,system,timeout=8000,interval=2000,fresh=10000}) {
  const failures = {missing:uiText("對方已離開南門。"),unsupported:uiText("對方的版本還不能查看裝備，請對方更新遊戲。"),offline:uiText("南門連線中斷，請重新連線後再試。"),timeout:uiText("對方沒有回應，請稍後再試。"),wait:uiText("正在查看其他玩家，請稍候。")};
  let destroyed=false,waiting=null;
  const answered=new Map(),cache=new Map();
  function settle(text){if(!waiting)return;clearTimeout(waiting.timer);waiting=null;if(text&&!destroyed)system(text);}
  function remember(peerId,entry){
    cache.delete(peerId);cache.set(peerId,entry);
    if(cache.size>CACHE_LIMIT)cache.delete(cache.keys().next().value);
  }
  function open(peerId,profile){
    const peer=getNetwork()?.peer(peerId);
    if(!peer){system(failures.missing);return false;}
    try{show(peer.name,peer.look,profile);return true;}
    catch(error){system(uiText("無法顯示這位玩家的裝備。"));console.warn("[south-gate] Inspect failed",error?.name);return false;}
  }
  async function request(peerId){
    const network=getNetwork(),peer=network?.peer(peerId);
    if(destroyed)return false;
    if(!network?.online){system(failures.offline);return false;}
    if(!peer){system(failures.missing);return false;}
    if(!peer.inspect){system(failures.unsupported);return false;}
    if(waiting){system(failures.wait);return false;}
    const kept=cache.get(peerId);
    if(kept&&Date.now()-kept.at<fresh)return open(peerId,kept.profile);
    const requestId=crypto.randomUUID();
    waiting={requestId,peerId,timer:setTimeout(()=>settle(failures.timeout),timeout)};
    try{
      const result=await network.sendInspect(peerId,{type:"request",requestId,...(kept?{have:kept.hash}:{})});
      if(!result.ok&&waiting?.requestId===requestId)settle(failures[result.reason]??failures.timeout);
      return result.ok===true;
    }catch{if(waiting?.requestId===requestId)settle(failures.offline);return false;}
  }
  async function answer(message,data){
    const now=Date.now();
    // One answer per player every couple of seconds; requests are cheap to send.
    if(now-(answered.get(message.id)??-Infinity)<interval)return;
    answered.set(message.id,now);if(answered.size>500)answered.delete(answered.keys().next().value);
    let profile=null;
    try{profile=sanitizeInspectProfile(readProfile());}catch{profile=null;}
    if(!profile||destroyed)return;
    const hash=await inspectProfileHash(profile);
    const reply=data.have===hash?{type:"same",requestId:data.requestId,hash}:{type:"profile",requestId:data.requestId,profile};
    if(!destroyed)await getNetwork()?.sendInspect(message.id,reply).catch(()=>{});
  }
  async function receive(message){
    if(destroyed)return;
    const data=validTownInspectMessage(message?.data);if(!data)return;
    if(data.type==="request"){await answer(message,data);return;}
    if(!waiting||waiting.requestId!==data.requestId||waiting.peerId!==message.id)return;
    const kept=cache.get(message.id);
    if(data.type==="same"){
      // Only a fingerprint we sent can confirm what we kept.
      if(!kept||kept.hash!==data.hash){settle(uiText("無法顯示這位玩家的裝備，請再試一次。"));return;}
      settle(null);remember(message.id,{...kept,at:Date.now()});open(message.id,kept.profile);return;
    }
    const hash=await inspectProfileHash(data.profile);
    if(destroyed||waiting?.requestId!==data.requestId)return;
    settle(null);remember(message.id,{profile:data.profile,hash,at:Date.now()});open(message.id,data.profile);
  }
  return {request,receive,
    cancel(){settle(null);},
    // The player left, or this south gate reconnected: what we kept may be stale.
    forget(peerId){cache.delete(peerId);},
    get pending(){return !!waiting;},get cached(){return cache.size;},
    destroy(){destroyed=true;settle(null);answered.clear();cache.clear();}};
}
