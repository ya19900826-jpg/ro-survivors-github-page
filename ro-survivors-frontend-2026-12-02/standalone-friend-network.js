// This inbox is scoped to an accepted friendship and the current play lease.
// Reuse the town's encrypted packet formats, but never advertise this key there.
import {createWhisperIdentity, createWhisperTransport} from "./standalone-town-whisper.js";
import {cleanText, validPeerId, validWhisperKey, validateLook} from "./standalone-town-protocol.js";
import {whisperScope} from "./standalone-whisper-history.js";
import {createTownInspect} from "./standalone-town-inspect.js";
import {createApplicationInbox} from "./standalone-guild-application-network.js";
import {TOWN_INVITE_LIFETIME} from "./standalone-town-party-protocol.js";
import {PARTY_LIMIT} from "./standalone-party-protocol.js";
import {pvpRoomLimit} from "./standalone-pvp-protocol.js";

export async function createFriendNetwork({game, lease, request, onMessage, onGuildWhisper, onParty, show, error}) {
  const identity = await createWhisperIdentity();
  const peers = new Map();
  let stopped = false, last, publishing, retryAt = 0;
  const active = () => !stopped && navigator.onLine && Boolean(lease());
  const online = () => active() && last?.token === lease();
  const applications=createApplicationInbox({identity,online,lease,request,game,onGuildWhisper});
  const transport = createWhisperTransport({
    id: identity.id, identity, room: "ro-friends", online,
    getPeer: id => peers.get(id),
    sendInbox: (id, packet) => {
      const peer = peers.get(id);
      if (!peer || !online()) return Promise.resolve(false);
      return request("ro_friend_packet", {p_lease:lease(), p_request:peer.request_id, p_packet:packet});
    },
    onWhisper: ({id,text,messageId}) => onMessage(peers.get(id),text,messageId),
    onParty: ({id,data}) => onParty(peers.get(id),data),
    onInspect: message => void inspector.receive(message),
  });
  // Reuse the device key, but keep guild messages in their own authenticated
  // context. A guild peer never acquires friend, inspection or party rights.
  const guildPeers = new Map();
  const guildTransport = createWhisperTransport({
    id: identity.id, identity, room: "ro-guild-whispers", online,
    getPeer: id => guildPeers.get(id),
    sendInbox: (id, packet) => {
      const peer = guildPeers.get(id);
      if (!peer || !online()) return Promise.resolve(false);
      return request("ro_guild_whisper", {p_lease:lease(), p_sender:peer.self, p_target:peer.member, p_packet:packet});
    },
    onWhisper: ({id,text,messageId}) => onGuildWhisper(guildPeers.get(id),text,messageId),
  });

  async function sendMessage(channel,peer,contact,text,messageId,self) {
    const options={messageId};
    let stored=false;
    if ("has_whispers" in contact) {
      const scope=whisperScope(lease(),contact,self);
      options.deliver=async (_id,packet)=>{
        if (!online() || lease()!==scope.p_lease) return false;
        // The server archives the separate text argument and broadcasts only ciphertext.
        stored=await request("ro_whisper_send",{...scope,p_packet:packet,p_body:cleanText(text)});
        return stored;
      };
    }
    const result=await channel.send(peer,text,"message",options);
    return result.ok || (stored ? "stored" : false);
  }

  function rememberGuild(self,member,id,whisperKey) {
    if (![self,member,id].every(validPeerId) || self===member || !validWhisperKey(whisperKey)) return;
    const peer = {self,member,id,whisperKey};
    guildPeers.set(id,peer);
    if (guildPeers.size>32) guildPeers.delete(guildPeers.keys().next().value);
    return peer;
  }
  const network = {
    get online() { return online(); },
    peer: id => peers.get(id),
    sendInspect: (id,data) => transport.send(peers.get(id),data,"inspect"),
  };
  const inspector = createTownInspect({
    getNetwork: () => network,
    readProfile: () => {
      const character = game.scene().read();
      return character && game.profile(character);
    },
    show: (name,look,profile) => {
      if (!look) throw new Error("Missing character appearance");
      show(() => game.inspect(name,look,profile));
    },
    system: error,
  });

  // Serialize scene writes. Normal play only renews the existing cloud lease.
  async function sync() {
    if (!active() || Date.now() < retryAt) return;
    if (publishing) return publishing;
    const {place, ref, read} = game.scene();
    const token = lease();
    if (last?.token === token && last.place === place && last.ref === ref) return;
    publishing = Promise.resolve().then(() => {
      if (!active() || token !== lease()) return false;
      const character = read();
      return request("ro_friend_presence",{p_lease:token,p_peer:identity.id,p_key:identity.publicKey,p_place:place,
        p_name:cleanText(character?.name,24) || null,p_look:game.appearance(character)});
    }).then(ok => {
      if (ok && active() && token === lease()) last = {token,place,ref};
      else retryAt = Date.now()+5000;
    }).catch(err => {
      retryAt = Date.now() + (err?.code === "PGRST202" ? 60000 : 8000);
    }).finally(() => { publishing = null; });
    return publishing;
  }

  function remember(contact) {
    const {presence, request_id, handle} = contact;
    if (!validPeerId(request_id) || !validPeerId(presence?.id) || !validWhisperKey(presence.key)) return;
    const old = peers.get(presence.id);
    const name = cleanText(presence.name,24) || handle;
    if (old?.name !== name || old?.request_id !== request_id) inspector.forget(presence.id);
    const peer = {id:presence.id,request_id,handle,display_name:cleanText(contact.display_name,24),name,whisperKey:presence.key,inspect:true,
      look:old?.name === name ? old.look : null};
    peers.set(peer.id,peer);
    return peer;
  }

  async function receive(event) {
    const packet = event.packet;
    if (!active() || packet?.to !== identity.id) return;
    await sync();
    if (!online()) return;
    if (event.kind === "guild_application") return applications.receive(event);
    if (event.kind === "guild_whisper") {
      if (!["message","ack"].includes(packet.kind) ||
          !rememberGuild(event.target,event.sender,packet.from,event.key)) return;
      return guildTransport.receive(packet);
    }
    if (!/^[a-z0-9_]{3,20}$/.test(event.handle)) return;
    const peer = remember({request_id:event.request,handle:event.handle,display_name:event.display_name,
      presence:{id:packet.from,key:event.key,name:event.name}});
    if (!peer) return;
    if (packet.kind === "inspect") peer.look = validateLook(event.look,game.jobs());
    await transport.receive(packet);
  }

  const hide = () => {
    if (!online()) return;
    last = undefined;
    void request("ro_friend_presence",{p_lease:lease(),p_peer:identity.id,p_key:null,
      p_place:null,p_name:null,p_look:null}).catch(()=>{});
  };
  const timer = setInterval(sync,1500);
  window.addEventListener("pagehide",hide);
  window.addEventListener("pageshow",sync);
  window.addEventListener("online",sync);
  return {
    sync, receive,
    async whisperGuild(self,member,text,messageId) {
      await sync();
      if (member.application_id) return applications.send(self,member,text,messageId);
      const peer=rememberGuild(self,member.member_id,member.presence?.id,member.presence?.key);
      return !!peer && sendMessage(guildTransport,peer,member,text,messageId,self);
    },
    async inspectApplicant(contact) {
      await sync();
      return online() && applications.inspect(contact);
    },
    async act(contact, kind, value, messageId) {
      await sync();
      const peer = remember(contact);
      if (!online() || !peer) return false;
      if (kind === "message") return sendMessage(transport,peer,contact,value,messageId);
      if (kind === "inspect") return inspector.request(peer.id);
      const result = await transport.send(peer,value,kind);
      return result.ok;
    },
    cancelInspect: () => inspector.cancel(),
    close() {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("pagehide",hide);
      window.removeEventListener("pageshow",sync);
      window.removeEventListener("online",sync);
      inspector.destroy();
      applications.close();
      transport.close();
      guildTransport.close();
      guildPeers.clear();
      peers.clear();
    },
  };
}

export async function partyInvitation(party) {
  if (!party || party.busy) return null;
  const room = await party.ensureRoom();
  if (!room || room.phase !== "lobby" || room.members.length >= (room.mode === "pvp" ? pvpRoomLimit(room) : PARTY_LIMIT)) return null;
  return {type:"invite",inviteId:crypto.randomUUID(),code:room.code,expiresAt:Date.now()+TOWN_INVITE_LIFETIME};
}
