import {createTownChatFeed} from "./standalone-town-chat-feed.js";
import { TOWN_MAP, TOWN_VERSION, CHAT_INTERVAL, cleanText, validPeerId, parsePeer, validateMotion, validateLook } from "./standalone-town-protocol.js";
import { createWhisperIdentity, createWhisperTransport } from "./standalone-town-whisper.js";

export async function createTownNetwork({ config, id, metadata, area, jobs, equipment, onPeer, onMotion, onLook = () => {}, onContact = () => {}, onGuild = () => {}, onLeave, onChat, onWhisper = () => {}, onRelayStatus = () => {}, onParty = () => {}, onInspect = () => {}, partyInvites = false, onEmote = () => {}, onStatus, onCount, clientFactory, whisperIdentity }) {
  const identity = await (whisperIdentity ?? createWhisperIdentity());
  // inspect: 1 tells peers this client answers 查看裝備 requests.
  const snapshot = () => ({ ...metadata(), whisperKey: identity.publicKey, partyInvites: partyInvites ? 1 : 0, inspect: 1 });
  const createClient = clientFactory ?? (await import("./vendor/supabase-client.js")).createClient;
  const client = createClient(config.supabaseUrl, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    realtime: { heartbeatIntervalMs: 20000 },
  });
  const peers = new Map(), pending = new Map(), chatTimes = new Map(), chatIds = new Set(), emoteTimes = new Map(), awaitingState = new Set();
  let disposed = false, online = false, trackedSeq = -1, trackedLookSeq = -1;
  let lastChat = -Infinity, lastWhisper = -Infinity, lastEmote = -Infinity, trackingTimer = null, connectTimer = null;
  const channelName = config.room;
  const channels = { room: null, inbox: null }, subscribed = new Set();
  const RETRY_START_MS = 1000, RETRY_MAX_MS = 15000;
  let activeJoin = null, retryTimer = null, retryDelay = RETRY_START_MS;
  const status = value => { if (!disposed) onStatus(value); };
  const isCurrent = () => !disposed && online;
  const count = () => onCount(peers.size + (online ? 1 : 0));
  async function sendInbox(to, payload) {
    const target = client.channel(`${channelName}:inbox:${to}`, { config: { broadcast: { ack: true, self: false } } });
    try { return (await target.httpSend("whisper", payload)).success === true; }
    finally { await client.removeChannel(target); }
  }
  const whispers = identity.transport?.({onParty,onInspect}) ??
    createWhisperTransport({ id, room: channelName, identity, getPeer: peerId => peers.get(peerId), online: isCurrent, sendInbox, onWhisper, onParty, onInspect });

  const feedAbort=new AbortController();
  const feedTask=createTownChatFeed({config,client,signal:feedAbort.signal,onMessage:message=>{
    if(disposed||chatIds.has(message.messageId))return;
    chatIds.add(message.messageId);if(chatIds.size>300)chatIds.delete(chatIds.values().next().value);
    onChat(message);
  },onStatus:value=>{if(!disposed)onRelayStatus(value);}}).catch(()=>{if(!disposed)onRelayStatus("unavailable");return null;});

  function receiveMotion(peerId, value) {
    const peer = peers.get(peerId), motion = validateMotion(value, area);
    if (!peer || !motion || motion.seq <= peer.motion.seq) return;
    peer.motion = motion;
    onMotion(peerId, motion);
  }
  function receiveState(value) {
    if (disposed || !online || !value || value.id === id) return;
    const peer = parsePeer(value, value.id, area, jobs, equipment);
    if (!peer) return;
    if (!peers.has(peer.id)) { buffer(peer.id, { kind: "state", value }); return; }
    receiveMotion(peer.id, peer.motion);
    receiveLook(peer.id, { look: peer.look, seq: peer.lookSeq });
  }
  function receiveLook(peerId, value) {
    const peer = peers.get(peerId);
    if (!peer || !Number.isSafeInteger(value?.seq) || value.seq <= peer.lookSeq) return;
    const look = validateLook(value.look, jobs, equipment);
    if (!look) return;
    peer.look = look; peer.lookSeq = value.seq;
    onLook(peerId, look);
  }
  function buffer(peerId, message) {
    if (!validPeerId(peerId) || pending.size >= 500 && !pending.has(peerId)) return;
    const list = pending.get(peerId) ?? [];
    list.push(message);
    pending.set(peerId, list.slice(-3));
  }
  function receiveChat(peerId, value) {
    const peer = peers.get(peerId);
    if (!peer || !value || !validPeerId(value.messageId) || typeof value.text !== "string" || value.text.length > 640) return;
    if (chatIds.has(value.messageId)) return;
    const channel = value.channel ?? "local";
    if (!["local", "general"].includes(channel)) return;
    const now = performance.now(), text = cleanText(value.text);
    if (!text || now - (chatTimes.get(peerId) ?? -Infinity) < CHAT_INTERVAL * 0.8) return;
    chatTimes.set(peerId, now);
    chatIds.add(value.messageId);
    if (chatIds.size > 300) chatIds.delete(chatIds.values().next().value);
    onChat({ id: peerId, name: peer.name, text, channel, messageId: value.messageId, self: false, source:channelName, origin:"town" });
  }
  function receiveEmote(peerId, value) {
    if (!peers.has(peerId) || !Number.isInteger(value) || value < 0 || value > 97) return;
    const now = performance.now();
    if (now - (emoteTimes.get(peerId) ?? -Infinity) < CHAT_INTERVAL * 0.8) return;
    emoteTimes.set(peerId, now);
    onEmote(peerId, value);
  }
  function receive(message) {
    if (disposed || !online || !message || message.v !== TOWN_VERSION || message.map !== TOWN_MAP || message.id === id || !validPeerId(message.id)) return;
    if (message.kind === "hello") {
      if (peers.has(message.id)) void sendState(message.id).catch(() => {});
      else if (awaitingState.size < 500) awaitingState.add(message.id);
      return;
    }
    if (!["motion", "chat", "emote", "look"].includes(message.kind)) return;
    if (!peers.has(message.id)) { buffer(message.id, { kind: message.kind, value: message.payload }); return; }
    if (message.kind === "motion") receiveMotion(message.id, message.payload);
    else if (message.kind === "chat") receiveChat(message.id, message.payload);
    else if (message.kind === "look") receiveLook(message.id, message.payload);
    else receiveEmote(message.id, message.payload);
  }
  async function sendState(to) {
    if (!isCurrent() || !peers.has(to)) return;
    const state = snapshot();
    // Freshly joined players already advertised this exact pose through Presence.
    if (state.motion.seq <= trackedSeq && (state.lookSeq ?? 0) <= trackedLookSeq) return;
    const target = client.channel(`${channelName}:inbox:${to}`, { config: { broadcast: { ack: true, self: false } } });
    try {
      await target.httpSend("state", state);
    } finally { await client.removeChannel(target); }
  }
  function syncPeers() {
    if (disposed || !online) return;
    const active = new Set();
    for (const [peerId, entries] of Object.entries(channels.room.presenceState())) {
      if (peerId === id || active.size >= 500 || !Array.isArray(entries)) continue;
      const peer = entries.slice(-3).map(value => parsePeer(value, peerId, area, jobs, equipment)).find(Boolean);
      if (!peer) continue;
      active.add(peerId);
      if (!peers.has(peerId)) { peers.set(peerId, peer); onPeer(peer); }
      else {
        receiveMotion(peerId, peer.motion);
        receiveLook(peerId, { look: peer.look, seq: peer.lookSeq });
        // Quick-party seeking changes through Presence only.
        const current = peers.get(peerId);
        if (current.friendContact !== peer.friendContact) {
          current.friendContact = peer.friendContact;
          onContact(peerId);
        }
        if (current.guild?.name !== peer.guild?.name || current.guild?.emblem !== peer.guild?.emblem ||
            current.guild?.emblemId !== peer.guild?.emblemId || current.guild?.title !== peer.guild?.title || current.guildInvites !== peer.guildInvites) {
          current.guild = peer.guild;
          current.guildInvites = peer.guildInvites;
          onGuild(peerId, peer.guild);
        }
        if (peer.quick) current.quick = peer.quick; else delete current.quick;
        if(peer.pvpChallenges){current.pvpChallenges=true;current.pvpDuels=peer.pvpDuels===true;current.pvpBusy=peer.pvpBusy;if(peer.pvpParty)current.pvpParty=peer.pvpParty;else delete current.pvpParty;}
        else{delete current.pvpChallenges;delete current.pvpDuels;delete current.pvpBusy;delete current.pvpParty;}
      }
      const buffered = pending.get(peerId);
      pending.delete(peerId);
      for (const message of buffered ?? []) {
        if (message.kind === "state") receiveState(message.value);
        else if (message.kind === "motion") receiveMotion(peerId, message.value);
        else if (message.kind === "chat") receiveChat(peerId, message.value);
        else if (message.kind === "look") receiveLook(peerId, message.value);
        else receiveEmote(peerId, message.value);
      }
      if (awaitingState.delete(peerId)) void sendState(peerId).catch(() => {});
    }
    for (const peerId of peers.keys()) {
      if (active.has(peerId)) continue;
      peers.delete(peerId); chatTimes.delete(peerId); emoteTimes.delete(peerId); pending.delete(peerId); awaitingState.delete(peerId);
      onLeave(peerId);
    }
    count();
  }
  async function track() {
    const join = activeJoin;
    if (!join) return false;
    const state = snapshot();
    const result = await channels.room.track(state);
    if (join !== activeJoin || result !== "ok") return false;
    trackedSeq = state.motion.seq; trackedLookSeq = state.lookSeq ?? 0;
    return true;
  }
  async function ready() {
    if (disposed || activeJoin || retryTimer !== null || subscribed.size !== 2) return;
    // The SDK can rejoin the same channel while a previous push is still pending.
    const join = Symbol();
    activeJoin = join;
    try {
      const registered = await track();
      if (join !== activeJoin) return;
      if (!registered) return disconnected({ retry: true });
      online = true;
      status("online");
      syncPeers();
      clearTimeout(connectTimer);
      retryDelay = RETRY_START_MS;
      trackingTimer = setInterval(() => void track().catch(() => {}), 15000);
      await broadcast("hello", {});
    } catch {
      if (join === activeJoin) disconnected({ retry: true });
    }
  }
  function disconnected({ retry }) {
    if (disposed) return;
    activeJoin = null;
    online = false;
    whispers.disconnect();
    clearInterval(trackingTimer);
    for (const peerId of peers.keys()) onLeave(peerId);
    peers.clear(); pending.clear(); awaitingState.clear(); chatTimes.clear(); emoteTimes.clear();
    count(); status("reconnecting");
    if (retry && retryTimer === null) {
      retryTimer = setTimeout(() => {
        retryTimer = null;
        connect();
      }, retryDelay);
      retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
    }
  }
  function subscribe(kind) {
    const broadcast = { ack: true, self: false };
    const channel = kind === "room"
      ? client.channel(channelName, { config: { broadcast, presence: { key: id } } })
      : client.channel(`${channelName}:inbox:${id}`, { config: { broadcast } });
    channels[kind] = channel;
    const current = () => !disposed && channels[kind] === channel;
    if (kind === "room") {
      channel.on("presence", { event: "sync" }, () => { if (current()) syncPeers(); });
      channel.on("broadcast", { event: "town" }, ({ payload }) => { if (current()) receive(payload); });
    } else {
      channel.on("broadcast", { event: "state" }, ({ payload }) => { if (current()) receiveState(payload); });
      channel.on("broadcast", { event: "whisper" }, ({ payload }) => { if (current()) void whispers.receive(payload); });
    }
    channel.subscribe(value => {
      if (!current()) return;
      if (value === "SUBSCRIBED") {
        subscribed.add(kind);
        void ready();
      } else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(value)) {
        // Supabase retries errors and timeouts itself. CLOSED removes the channel.
        subscribed.delete(kind);
        if (value === "CLOSED") channels[kind] = null;
        disconnected({ retry: value === "CLOSED" });
      }
    });
  }
  function connect() {
    if (disposed) return;
    if (!channels.inbox) subscribe("inbox");
    if (!channels.room) subscribe("room");
    // A failed Presence push leaves both subscriptions intact.
    void ready();
  }
  async function broadcast(kind, payload) {
    if (!isCurrent()) return false;
    const result = await channels.room.send({ type: "broadcast", event: "town", payload: { v: TOWN_VERSION, map: TOWN_MAP, id, kind, payload } });
    return result === "ok";
  }

  status("connecting");
  connectTimer = setTimeout(() => { if (!online) status("error"); }, 20000);
  connect();

  return Object.freeze({
    get online() { return online && !disposed; },
    sendMotion: motion => broadcast("motion", motion),
    async sendLook(value, seq) {
      const look = validateLook(value, jobs, equipment);
      if (!look || !Number.isSafeInteger(seq) || seq < 1 || !isCurrent()) return false;
      // Existing peers receive the look immediately; joiners get the current
      // snapshot via hello/state. Keep Presence on its regular timer so rapid
      // equipment or pet changes cannot exhaust the client Presence quota.
      return broadcast("look", { look, seq });
    },
    peer: peerId => peers.get(peerId),
    peers: () => [...peers.values()],
    // Re-publish Presence now (quick-party start/stop); routine updates stay on the timer.
    refresh: async () => isCurrent() && track().catch(() => false),
    async sendParty(peerId, data) {
      const peer = peers.get(peerId);
      if (!peer) return {ok:false,reason:"missing"};
      if (!peer.partyInvites) return {ok:false,reason:"unsupported"};
      return whispers.send(peer, data, "party");
    },
    async sendWhisper(target, value) {
      if (identity.transport) return {ok:false,reason:"unsupported"};
      const text = cleanText(value);
      if (!text || !isCurrent()) return { ok: false, reason: "offline" };
      let peer;
      if (target?.id) peer = peers.get(target.id);
      else {
        const name = cleanText(target?.name, 24).toLowerCase();
        const matches = [...peers.values()].filter(entry => entry.name.toLowerCase() === name);
        if (matches.length > 1) return { ok: false, reason: "ambiguous" };
        peer = matches[0];
      }
      if (!peer) return { ok: false, reason: "missing" };
      if (!peer.whisperKey) return { ok: false, reason: "unsupported" };
      if (performance.now() - lastWhisper < CHAT_INTERVAL) return { ok: false, reason: "wait" };
      lastWhisper = performance.now();
      const result = await whispers.send(peer, text);
      return { ...result, id: peer.id, name: peer.name, text };
    },
    async sendChat(value, channel = "local") {
      const text = cleanText(value), now = performance.now();
      if (!text || !isCurrent()) return { ok: false, reason: "offline" };
      if (!["local", "general"].includes(channel)) return { ok: false, reason: "channel" };
      if (now - lastChat < CHAT_INTERVAL) return { ok: false, reason: "wait" };
      lastChat = now;
      const messageId = crypto.randomUUID();
      chatIds.add(messageId);if(chatIds.size>300)chatIds.delete(chatIds.values().next().value);
      const ok = await broadcast("chat", { text, channel, messageId });
      return { ok, text, channel, messageId, source:channelName, reason: ok ? null : "offline" };
    },
    async sendEmote(value) {
      if (!isCurrent() || !Number.isInteger(value) || value < 0 || value > 97 || performance.now() - lastEmote < CHAT_INTERVAL) return false;
      lastEmote = performance.now();
      return broadcast("emote", value);
    },
    async sendInspect(peerId, data) {
      const peer = peers.get(peerId);
      if (!peer) return {ok:false,reason:"missing"};
      if (!peer.inspect) return {ok:false,reason:"unsupported"};
      return whispers.send(peer, data, "inspect");
    },
    resync() { if (isCurrent()) void broadcast("hello", {}); },
    async close() {
      if (disposed) return;
      disposed = true; online = false; activeJoin = null; feedAbort.abort();
      whispers.close();
      clearInterval(trackingTimer); clearTimeout(connectTimer); clearTimeout(retryTimer);
      const removal = client.removeAllChannels();
      client.realtime.disconnect();
      await removal;
      const feed=await feedTask;await feed?.close();client.realtime.disconnect();
      peers.clear(); pending.clear(); awaitingState.clear(); chatTimes.clear(); chatIds.clear(); emoteTimes.clear();
    },
  });
}
