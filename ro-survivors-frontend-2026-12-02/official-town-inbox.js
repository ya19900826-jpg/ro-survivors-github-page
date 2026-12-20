import {createWhisperIdentity,createWhisperTransport} from "./standalone-town-whisper.js";
import {CHAT_INTERVAL,TOWN_MAP,TOWN_VERSION,cleanText,validPeerId,validWhisperKey} from "./standalone-town-protocol.js";

// The south gate is anonymous. Keep its ephemeral identity separate from
// account keys. Resolve names and keys from the official room, never the fork.
export async function createTownInbox({client,active,send,room,chat,exit}) {
  const identity = await createWhisperIdentity();
  const dialog = document.getElementById("town-whispers");
  const list = dialog.querySelector("#town-contacts");
  const search = dialog.querySelector("input[type=search]");
  const peers = new Map();
  let closed = false, last = -Infinity, latest, unread = new Map();
  const online = () => !closed && !!active();
  const channel = client.channel(room);
  const interaction = kind => value => {
    if (online()) send({type:"town",id:identity.id,kind,value});
  };
  const transport = createWhisperTransport({
    id:identity.id,identity,room,online,getPeer:id => peers.get(id),
    async sendInbox(id,packet) {
      const target = client.channel(room + ":inbox:" + id);
      try { return (await target.httpSend("whisper",packet)).success === true; }
      finally { await client.removeChannel(target); }
    },
    onWhisper({id,text,messageId}) {
      latest = id;
      chat.receive(peers.get(id),text,messageId);
    },
    onInspect:interaction("inspect"),onParty:interaction("party"),
  });
  function render() {
    if (!dialog.open || dialog.classList.contains("in-whisper")) return;
    const query = search.value.toLowerCase();
    list.replaceChildren();
    const visible = [...peers.values()].filter(peer => peer.name.toLowerCase().includes(query));
    visible.sort((a,b) => (unread.get(b.request_id) || 0) - (unread.get(a.request_id) || 0));
    for (const peer of visible) {
      const button = document.createElement("button");
      button.type = "button";
      const count = unread.get(peer.request_id);
      button.textContent = peer.name + " · " + peer.id.slice(0,8) + (count ? "（"+count+" 則未讀）" : "");
      button.onclick = () => chat.open(peer);
      list.append(button);
    }
    if (!visible.length) list.textContent = query ? "找不到這位玩家。" : "目前沒有其他玩家在線。";
  }
  search.oninput = render;
  dialog.querySelector("header button").onclick = exit;
  function sync() {
    if (!online()) return;
    const next = new Map();
    for (const [id,entries] of Object.entries(channel.presenceState())) {
      if (!validPeerId(id) || id === identity.id || !Array.isArray(entries) || next.size >= 500) continue;
      const player = entries.find(p => p.id === id && p.v === TOWN_VERSION && p.map === TOWN_MAP &&
        validWhisperKey(p.whisperKey) && cleanText(p.name,24));
      if (!player) continue;
      const name = cleanText(player.name,24);
      next.set(id,{id,name,request_id:"town:"+id,whisperKey:player.whisperKey,
        display_name:name,handle:id.slice(0,8),presence:{place:"town"}});
    }
    peers.clear();
    for (const [id,peer] of next) peers.set(id,peer);
    chat.sync([...peers.values()]);
    render();
  }
  channel.on("presence",{event:"sync"},sync).subscribe();
  return {
    dialog,chat,id:identity.id,publicKey:identity.publicKey,
    counts(entries) { unread = new Map(entries); render(); },
    open(thread) {
      search.value = "";
      const peer = peers.get(thread === "reply" ? latest : thread);
      if (peer) chat.open(peer);
      else render();
    },
    async post(peer,text,messageId) {
      if (performance.now() - last < CHAT_INTERVAL) return false;
      last = performance.now();
      return (await transport.send(peer,text,"message",{messageId})).ok;
    },
    async action(action,{id,kind,value,packet,key}) {
      if (!online()) return false;
      if (action === "townDelivery") {
        // No decrypted result goes to the relay. Only validated party and
        // equipment events have callbacks outside the official document.
        await transport.receive(packet);
        return true;
      }
      if (action === "townInteraction" && (kind === "inspect" || kind === "party"))
        return transport.send(peers.get(id),value,kind);
      if (action === "townChallenge" && packet?.kind === "message") {
        // The room service challenge has a distinct, fixed authenticated
        // context. A chat envelope is never valid in this context.
        const nonce = await identity.open(key,packet,"ro-town-rooms-auth-v1:"+room);
        return /^[A-Za-z0-9_-]{43}$/.test(nonce) ? nonce : false;
      }
      return false;
    },
    close() {
      closed = true;
      transport.close();
      void client.removeChannel(channel);
      peers.clear();
      chat.sync([]);
      list.replaceChildren();
      search.oninput = dialog.querySelector("header button").onclick = null;
    },
  };
}
