import {createWhisperTransport} from "./standalone-town-whisper.js";
import {createTownInspect} from "./standalone-town-inspect.js";
import {cleanText,validPeerId,validWhisperKey,validateLook} from "./standalone-town-protocol.js";

// Keep applications separate from friendships, membership and previous
// applications, even when both players still have the same device keys.
export function createApplicationInbox({identity,online,lease,request,game,onGuildWhisper}) {
  const channels=new Map();
  function channel({application_id,reviewer_id},reviewing,id,whisperKey) {
    if (typeof reviewing!=="boolean" || ![application_id,reviewer_id,id].every(validPeerId) || !validWhisperKey(whisperKey)) return;
    const scope=application_id+":"+reviewer_id;
    const old=channels.get(scope);
    if (old?.peer.id===id && old.reviewing===reviewing) return old;
    old?.close();
    const peer={application_id,reviewer_id,id,whisperKey,inspect:true};
    const transport=createWhisperTransport({
      identity,id:identity.id,room:"ro-guild-application:"+scope,online,
      getPeer:target=>target===id ? peer : undefined,
      sendInbox:async (_,packet)=>online() && request("ro_guild_application_packet",{
        p_lease:lease(),p_application:application_id,p_reviewer:reviewer_id,p_packet:packet,
      }),
      onWhisper:({text,messageId})=>onGuildWhisper(peer,text,messageId),
      onInspect:message=>{
        // Only the applicant answers equipment requests. Never serve the
        // reviewer's profile in response to an applicant's packet.
        const asking=message.data.type==="request";
        if (reviewing ? !asking : asking) void inspector.receive(message);
      },
    });
    const network={
      get online(){return online();},
      peer:target=>target===id ? peer : undefined,
      sendInspect:(_,data)=>transport.send(peer,data,"inspect"),
    };
    let pending;
    function finish(result) {
      pending?.(result);
      pending=undefined;
    }
    const inspector=createTownInspect({
      getNetwork:()=>network,
      // The RPC rate-limits inspections. Even an immediate reopen must
      // recheck permissions and receive a reply for the current character.
      fresh:0,interval:0,
      readProfile:()=>{
        const character=game.scene().read();
        return character && game.profile(character);
      },
      show:(name,look,profile)=>finish(name && look ? {name,look,profile} : null),
      system:()=>finish(null),
    });
    const entry={
      peer,reviewing,transport,
      inspect(){
        if (pending) return null;
        return new Promise(resolve=>{
          pending=resolve;
          void inspector.request(id).catch(()=>finish(null));
        });
      },
      close(){
        channels.delete(scope);
        inspector.destroy();
        transport.close();
        finish(null);
      },
    };
    channels.set(scope,entry);
    if (channels.size>32) channels.values().next().value.close();
    return entry;
  }
  return {
    async send(self,contact,text,messageId) {
      const target=channel(contact,!!self,contact.presence?.id,contact.presence?.key);
      return !!target && (await target.transport.send(target.peer,text,"message",{messageId})).ok;
    },
    inspect(contact) {
      return channel(contact,true,contact.presence?.id,contact.presence?.key)?.inspect();
    },
    receive(event) {
      const {packet,reviewing}=event;
      if (!["message","ack","inspect","inspect-ack"].includes(packet.kind)) return;
      const target=channel(event,reviewing,packet.from,event.key);
      if (!target) return;
      if (reviewing && packet.kind==="inspect") {
        target.peer.name=cleanText(event.name,24);
        target.peer.look=validateLook(event.look,game.jobs());
      }
      return target.transport.receive(packet);
    },
    close(){for (const entry of channels.values()) entry.close();},
  };
}
