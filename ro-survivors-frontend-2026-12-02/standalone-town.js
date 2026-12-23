import { uiText } from "./standalone-pt-br.js";
import {DUEL_UI_ENABLED} from "./standalone-duel-protocol.js";
import {createTownPvpChallenges} from "./standalone-town-pvp.js";
import {mountTownPvpChallengeView} from "./standalone-town-pvp-ui.js";
import {PVP_FAIR_UI_ENABLED} from "./standalone-pvp-protocol.js";
import {
  TOWN_MAP, TOWN_VERSION, MAX_PATH_POINTS,
  createTownArea, validateMotion,
} from "./standalone-town-protocol.js";
import { createTownNetwork } from "./standalone-town-network.js";
import { installTownCameraGuard } from "./standalone-town-camera.js";
import { createNativeTownChat } from "./standalone-town-chat.js";
import { createWhisperIdentity } from "./standalone-town-whisper.js";
import { createRemoteMotion, createMotionGate } from "./standalone-town-motion.js";
import { createTownRooms } from "./standalone-town-rooms.js";
import {watchLocalProfile} from "./cloud-save.js";
import {townFriendService} from "./standalone-friends.js";
import {guildService, paintGuildBadge} from "./standalone-guilds.js";
import {connectTownFriends} from "./standalone-town-friends.js";
import { mountTownPartyInvites } from "./standalone-town-party.js";
import { mountStandaloneParty } from "./standalone-party-ui.js";
import { mountPartyWindow } from "./standalone-party-window.js";
import { mountWarNotices } from "./standalone-town-war-news.js";
import { mountTownBanners } from "./standalone-town-banners.js";
import { mountTownCaptain } from "./standalone-town-captain.js";
import { mountTownServices, requestSoloLaunch } from "./standalone-town-services.js";
export { townArrivalPoint } from "./standalone-town-services.js";
export { createPostman } from "./standalone-mail.js";
import { createQuickParty, markQuickPartyClient, isQuickPartyClient } from "./standalone-town-quick-party.js";
import { createTownInspect } from "./standalone-town-inspect.js";
import { mountWorldBossTicker } from "./standalone-world-boss.js";

export function prepareSouthGateMap(source, cellSize, tileSize) {
  const area = createTownArea(source.walk, cellSize);
  const x = area.spawn.x, y = area.spawn.y;
  const map = {
    ...source,
    // The archived south-gate ambient WAV files are absent. Keep the field BGM
    // while avoiding repeated missing-file requests from positional emitters.
    ambient: source.ambient ? { ...source.ambient, emitters: [] } : source.ambient,
    walk: { ...source.walk, mask: area.mask },
    center: [(x / tileSize - source.width / 2) * source.zoom, (source.height / 2 - y / tileSize) * source.zoom],
  };
  return { map, area };
}

// The native chat writes --kb on its own element. Measure the remaining
// space only when the keyboard, viewport or town controls change.
function fitMobileChat(town, chat) {
  const lobbyUI = town.parentElement;
  const mobile = window.matchMedia("(max-width: 600px), (any-pointer: coarse)");
  const controls = [...town.querySelectorAll(".town-heading, .town-actions, .town-quick-actions, .town-minimap")];
  function fit() {
    const keyboardHeight = parseFloat(chat.style.getPropertyValue("--kb")) || 0;
    const height = window.innerHeight - keyboardHeight;
    // A full minimap needs about 280px plus space for the composer.
    // At less than 250px even the normal heading and the composer compete.
    const raised = mobile.matches && keyboardHeight > 0 && chat.getClientRects().length > 0;
    const tight = raised && height < 250;
    town.classList.toggle("town-compact-bar", tight);
    town.classList.toggle("town-hide-map", raised && height < 410);
    chat.classList.toggle("town-compact-chat", tight);
    if (!mobile.matches) {
      lobbyUI.style.removeProperty("--town-chat-top");
      return;
    }
    const edge = Math.max(...controls.map(node => node.getBoundingClientRect().bottom));
    lobbyUI.style.setProperty("--town-chat-top", Math.ceil(edge + 8) + "px");
  }
  const resize = new ResizeObserver(fit);
  for (const node of controls) resize.observe(node);
  const keyboard = new MutationObserver(fit);
  keyboard.observe(chat, { attributes: true, attributeFilter: ["style"] });
  window.addEventListener("resize", fit);
  mobile.addEventListener("change", fit);
  fit();
  return () => {
    window.removeEventListener("resize", fit);
    mobile.removeEventListener("change", fit);
    resize.disconnect();
    keyboard.disconnect();
    lobbyUI.style.removeProperty("--town-chat-top");
    chat.classList.remove("town-compact-chat");
  };
}

function createUI(lobby, area, onExit, onCharacter, onRetry, chatUI) {
  const root = document.createElement("div");
  root.id = "south-gate-town";
  root.lang = uiText("zh-Hant");
  root.innerHTML = `
    <div class="town-heading ro-window">
      <div class="ro-title" role="heading" aria-level="1">${uiText("普隆德拉南門")}</div>
      <div class="town-place-body">
        <strong>${uiText("南門入口廣場")}</strong>
        <span id="town-connection" role="status">
          <span><span id="town-link">${uiText("正在連線…")}</span><span id="town-account"></span></span>
          <span id="town-player-id" hidden></span>
        </span>
        <button class="ro-btn small" id="town-retry" type="button" hidden>${uiText("重新連線")}</button>
        <div class="town-heading-tools"></div>
      </div>
    </div>
    <div class="town-quick-actions"><button class="ro-btn" id="town-quick" type="button" hidden>${uiText("快速組隊")}</button></div>
    <div class="town-actions"><button class="ro-btn" id="town-character" type="button" aria-keyshortcuts="C">${uiText("人物")} <kbd class="desktop-only">C</kbd></button><button class="ro-btn" id="town-friends" type="button">${uiText("好友")}</button><button class="ro-btn" id="town-exit" type="button">${uiText("離開")}<span class="town-long">${uiText("廣場")}</span></button></div>
    <aside class="town-minimap ro-window" aria-label="${uiText("南門活動範圍小地圖")}">
      <div class="ro-title" id="town-count" title="${uiText("在線包含南門與組隊出團的連線玩家")}"><span>${uiText("在線")} <span id="town-online">—</span></span><span class="town-divider"> / </span><span>${uiText("南門")} <span id="town-local">—</span> ${uiText("人")}</span></div>
      <div class="town-minimap-image"><img src="assets/maps/prt_fild08/minimap.png" alt="${uiText("普隆德拉南門地圖")}" draggable="false"><span class="town-map-bounds"></span><i class="town-map-self"></i></div>
      <span id="town-coordinates" class="town-coordinates"></span>
    </aside>`;
  document.getElementById("lobby-ui").append(root);
  const $ = selector => root.querySelector(selector);
  $("#town-exit").addEventListener("click", onExit);
  $("#town-character").addEventListener("click", onCharacter);
  $("#town-character").addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") event.stopPropagation();
  });
  $("#town-retry").addEventListener("click", onRetry);
  const unwatchProfile = watchLocalProfile(({signedIn, playerId}) => {
    $("#town-account").textContent = signedIn ? uiText(" · 已登入") : uiText(" · 訪客");
    $("#town-player-id").textContent = playerId ? `ID：${playerId}` : "";
    $("#town-player-id").hidden = !playerId;
  });
  // Phones: 離開 sits in the heading's title bar and 人物/組隊 join the chat
  // room button in one row inside the heading, instead of a second row below.
  const compact = window.matchMedia("(max-width: 600px)");
  const actions = $(".town-actions"), exit = $("#town-exit");
  const layout = () => {
    if (compact.matches) { $(".town-heading-tools").append(actions); $(".town-heading > .ro-title").after(exit); }
    else { $(".town-minimap").before(actions); actions.append(exit); }
  };
  layout(); compact.addEventListener("change", layout);
  const releaseChatLayout = fitMobileChat(root, chatUI.chat.root);
  let local = 0, battles = null;
  const renderCounts = () => {
    const connected = root.dataset.connection === "online" && local > 0;
    $("#town-local").textContent = connected ? local : "—";
    $("#town-online").textContent = connected && battles !== null ? local + battles : "—";
  };
  Object.assign($(".town-map-bounds").style, {
    left: `${area.bounds.x0 / area.w * 100}%`, top: `${area.bounds.y0 / area.h * 100}%`,
    width: `${(area.bounds.x1 - area.bounds.x0) / area.w * 100}%`, height: `${(area.bounds.y1 - area.bounds.y0) / area.h * 100}%`,
  });
  return {
    root,
    status(value) {
      root.dataset.connection = value;
      renderCounts();
      $("#town-link").textContent = ({ online: uiText("已連線"), connecting: uiText("正在連線…"), reconnecting: uiText("連線中斷，正在重連…"), error: uiText("暫時無法連線") })[value] ?? uiText("已離線");
      $("#town-retry").hidden = !["error", "reconnecting"].includes(value);
      chatUI.status(value === "online");
    },
    count(number) { local = number; root.dataset.players = String(number); renderCounts(); },
    battleCount(number) { battles = number; renderCounts(); },
    frame() {
      const x = lobby.player.x, y = lobby.player.y;
      const point = $(".town-map-self");
      point.style.left = `${x / (area.w * area.cellSize) * 100}%`;
      point.style.top = `${y / (area.h * area.cellSize) * 100}%`;
      $("#town-coordinates").textContent = `${Math.floor(x / area.cellSize)}, ${area.h - 1 - Math.floor(y / area.cellSize)}`;
      root.dataset.x = String(Math.round(x)); root.dataset.y = String(Math.round(y));
    },
    destroy() { unwatchProfile(); releaseChatLayout(); compact.removeEventListener("change", layout); root.remove(); },
  };
}

export async function mountSouthGateTown({ lobby, area, three, camera, tileSize, name, look, jobs, equipment, encodeFacing, applyPeerPose, createChat, formatEmote, onCharacter, onExit, configLoader, party, captain, services = null, quick = null, inspect = null }) {
  const whisperIdentity = await (townFriendService?.officialTown?.() ?? createWhisperIdentity());
  const id = whisperIdentity.id, remote = new Map();
  const restoreCamera = installTownCameraGuard(lobby, area, camera, tileSize);
  let disposed = false, network = null, bootGeneration = 0, rooms = null;
  let partyUI = null,pvpChallenges=null,partyPresence="";
  function refreshPartyPresence(){const next=JSON.stringify([pvpChallenges?.presence(),pvpChallenges?.busy]);if(next!==partyPresence){partyPresence=next;void network?.refresh?.();}}
  let captainUI = null;
  let servicesUI = null;
  let quickParty = null;
  let currentLook = look, lookSeq = 0;
  let seq = 0;
  const motionGate = createMotionGate(area.speed);
  let previous = { x: lobby.player.x, y: lobby.player.y }, velocity = { x: 0, y: 0 };
  let frameMotion = { type: "stop", x: previous.x, y: previous.y, seq, at: Date.now(), f: encodeFacing(lobby.player) };
  lobby.myId = id;
  lobby.classDef = { ...lobby.classDef, speed: lobby.classDef.speed };
  lobby.nameLabel.classList.remove("guest");
  document.body.classList.add("in-south-gate-town");
  const chatUI = createNativeTownChat({ lobby, createChat, getNetwork: () => network, name, formatEmote,
    guild: guildService, getParty: () => partyUI, official:whisperIdentity.whisper ? whisperIdentity : null,
    roomCommand: text => guildService?.command(text) || rooms?.command(text) || false });
  lobby.chat = chatUI.chat;
  const ui = createUI(lobby, area, onExit, () => { partyUI?.editingCharacter(); onCharacter(); }, () => void boot(), chatUI);
  rooms = createTownRooms({lobby,root:ui.root,identity:whisperIdentity,name,
    stop:()=>{lobby.keys.clear();lobby.movePath=null;},notify:text=>chatUI.system(text)});
  const inspector = inspect ? createTownInspect({getNetwork:()=>network,readProfile:inspect.profile,system:chatUI.system,
    show:(peerName,peerLook,profile)=>{lobby.keys.clear();lobby.movePath=null;inspect.show(peerName,peerLook,profile);}}) : null;
  const challengeView=party?mountTownPvpChallengeView({root:document.getElementById("lobby-ui"),lobby,onAccept:()=>void pvpChallenges?.accept(),onDecline:()=>pvpChallenges?.decline(),onCancel:()=>pvpChallenges?.cancel()}):null;
  if(party)pvpChallenges=createTownPvpChallenges({id,name,getNetwork:()=>network,getParty:()=>partyUI,notify:chatUI.system,onChange:value=>{challengeView.render(value);refreshPartyPresence();}});
  const challengeTimer=pvpChallenges?setInterval(()=>pvpChallenges.tick(),500):null;
  const townFriends = connectTownFriends({account:townFriendService,id,getNetwork:()=>network,lobby,system:chatUI.system,
    getParty:()=>partyUI, whisper:chatUI.whisperTo, invite:peerId=>partyInvites?.invite(peerId),
    inspect:peerId=>inspector?.request(peerId)});
  const detachGuild = guildService?.attachTown({
    contact: townFriends.presence, root: ui.root,
    busy: () => !!(partyUI?.working || quickParty?.seeking || pvpChallenges?.busy),
    warParty: () => partyUI?.room ? partyUI.warParty() : undefined,
    takeWarParty: () => partyUI?.takeWarParty(),
    syncGuild: chatUI.syncGuild, readingGuild: () => chatUI.chat.currentChannel === "guild",
    refresh() {
      paintGuildBadge(lobby.nameLabel, guildService.badge());
      lobby.menu?.updateGuild?.();
      void network?.refresh?.();
    },
    stop() { lobby.keys.clear(); lobby.movePath = null; },
  });
  const partyInvites = party ? mountTownPartyInvites({lobby,townFriends,getNetwork:()=>network,getParty:()=>partyUI,system:chatUI.system,whisperTo:chatUI.whisperTo,getQuick:()=>quickParty,getChallenge:()=>partyUI?pvpChallenges:null,
    inspect:inspector?peerId=>inspector.request(peerId):null}) : null;
  ui.root.querySelector("#town-friends").onclick = () => {
    lobby.keys.clear();
    lobby.movePath = null;
    window.dispatchEvent(new Event("ro-open-game-friends"));
  };
  const interactionBlocked=(allowFriends=false)=>Boolean(document.querySelector("#game-guild[open], #cloud-save[open]"))||(!allowFriends&&Boolean(document.getElementById("game-friends")?.open))||[...document.querySelectorAll('.overlay:not(.hidden)')].some(node=>node.id!=='loading'&&!(node.id==='npc-dialog'&&node.querySelector('.standalone-party')));
  if(PVP_FAIR_UI_ENABLED&&party?.pvpBuild){
    const configure=document.createElement("button");configure.id="town-pvp-build";configure.type="button";configure.className="ro-btn";configure.textContent=uiText("PVP 配置");
    configure.onclick=()=>{lobby.keys.clear();lobby.movePath=null;if(partyUI)partyUI.configurePvp();else party.pvpBuild.open({onApply:()=>{},onClose:()=>{}});};
    const actions=ui.root.querySelector(".town-actions");
    actions.insertBefore(configure,actions.querySelector("#town-exit"));
  }
  const partyWindow = party ? mountPartyWindow({root:ui.root,jobName:party.jobName,stageName:party.stageName,onOpen:()=>partyUI?.open(),onReady:()=>partyUI?.toggleReady(),onRejoin:()=>partyUI?.rejoin(),onLeave:()=>partyUI?.quit(),guard:()=>{lobby.keys.clear();lobby.movePath=null;}}) : null;
  // A quick-party match lasts one battle: back in the south gate it breaks up
  // instead of staying together like a party the players built themselves.
  const quickEnded = !!party?.resume && isQuickPartyClient(party.resume);
  if (quickEnded) party.resume.close();
  const warNotices = party ? mountWarNotices(ui.root, chatUI.system) : null;
  const partyReady = party ? mountStandaloneParty({...party,onChat:chatUI.partyMessage,onBattleCount:ui.battleCount,onWarNotice:warNotices.show,resume:quickEnded?null:party.resume,beforeQuickPvp:()=>quickParty?.cancel(false),interactionBlocked,actions:ui.root.querySelector(".town-actions"),onChange:state=>{if(state.challenging||state.room?.quickQueue||state.room?.mode==="pvp")quickParty?.cancel(false);partyWindow?.update(state);chatUI.syncParty(state);syncQuickEntry();refreshPartyPresence();},
    onStart:(client,room)=>{if(quickParty?.owns(room))markQuickPartyClient(client);party.onStart(client,room);},
    onHunt:party.onHunt&&((client,hunt)=>{if(quickParty?.owns(client.room))markQuickPartyClient(client);party.onHunt(client,hunt);})}).then(controller => {
    if (disposed) controller?.destroy(); else partyUI = controller;
    if (!disposed && quickEnded) chatUI.system(uiText("快速組隊的戰鬥結束，隊伍已解散。想再出發可以再次快速組隊。"));
    else if (!disposed && controller?.room && party.resume) chatUI.system(uiText("戰鬥結束，隊伍仍保留。全員準備後，隊長可以再次出發；不想繼續可在組隊視窗離開隊伍。"));
  }).catch(error => { party.resume?.close(); console.warn("[party] Could not mount", error.name); }) : Promise.resolve();
  chatUI.system(uiText("歡迎來到南門入口廣場。請在小地圖標示的範圍內活動。"));
  const makeMotion = () => {
    const p = lobby.player;
    const base = { x: p.x, y: p.y, at: Date.now(), seq, f: encodeFacing(p) };
    const points = lobby.movePath?.slice(0, MAX_PATH_POINTS).map(point => ({ x: point.x, y: point.y }));
    if (lobby.menuOpen() || document.hidden) return { ...base, type: "stop" };
    if (points?.length && lobby.movePath.length <= MAX_PATH_POINTS) {
      const motion = validateMotion({ ...base, type: "path", points }, area);
      if (motion) return motion;
    }
    if (Math.hypot(velocity.x, velocity.y) > 0.01) return { ...base, type: "velocity", vx: velocity.x, vy: velocity.y };
    return { ...base, type: "stop" };
  };
  const metadata = () => {
    const seeking = quickParty?.presence();
    const friendContact = townFriends.presence();
    return { v: TOWN_VERSION, map: TOWN_MAP, id, name, friendContact, guild: guildService?.badge(),
      ...(friendContact && guildService?.canReceiveInvites() ? {guildInvites: 1} : {}),
      look: currentLook, lookSeq, motion: makeMotion(), ...(pvpChallenges&&partyUI?{pvpChallenges:1,...DUEL_UI_ENABLED?{pvpDuels:1}:{},pvpBusy:pvpChallenges.busy?1:0,pvpParty:pvpChallenges.presence()}:{}), ...(seeking ? { quick: seeking } : {}) };
  };
  const nativeSetAvatar = lobby.setAvatar;
  lobby.setAvatar = (parts, nextLook, profile) => {
    if (disposed) return;
    nativeSetAvatar.call(lobby, parts, nextLook, profile);
    captainUI?.refresh();
    servicesUI?.refresh();
    if (nextLook && JSON.stringify(nextLook) !== JSON.stringify(currentLook)) {
      currentLook = nextLook; lookSeq++;
      void network?.sendLook(currentLook, lookSeq).catch(() => {});
    }
  };
  function setMotion(peerId, motion) {
    const peer = remote.get(peerId);
    if (!peer) return;
    peer.receive(motion);
  }
  function addPeer(peer) {
    lobby.others.get(peer.id)?.destroy();
    lobby.others.delete(peer.id);
    lobby.addOther({ id: peer.id, name: peer.name, look: peer.look, x: peer.motion.x, y: peer.motion.y, f: peer.motion.f });
    const avatar = lobby.others.get(peer.id);
    const choose = event => {
      if (event.type === "keydown" && !["Enter", " "].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      lobby.openMenu({id:peer.id,name:peer.name});
    };
    avatar.label.classList.add("town-player-name");
    paintGuildBadge(avatar.label, peer.guild);
    avatar.label.setAttribute("role", "button");
    avatar.label.setAttribute("tabindex", "0");
    avatar.label.setAttribute("aria-label", uiText("選擇玩家 {0}", peer.name));
    avatar.label.dataset.peerId = peer.id;
    avatar.label.addEventListener("click", choose);
    avatar.label.addEventListener("keydown", choose);
    remote.set(peer.id, createRemoteMotion(peer.motion, area));
    avatar.update = dt => {
      const state = remote.get(peer.id);
      if (!state) return;
      const position = state.step(performance.now(), dt);
      avatar.x = position.x; avatar.y = position.y;
      avatar.pet?.update(dt, position.x, position.y);
      if (avatar.player) applyPeerPose(avatar.player, position, position.facing, position.dx, position.dy, dt);
    };
  }
  function leave(peerId) {
    if (lobby.menu?.id === peerId) lobby.closeMenu();
    remote.delete(peerId);
    inspector?.forget(peerId);
    lobby.others.get(peerId)?.destroy();
    lobby.others.delete(peerId);
    const bubble = lobby.bubbles.get(peerId);
    if (bubble) { bubble.el.remove(); lobby.bubbles.delete(peerId); }
  }
  async function boot() {
    const generation = ++bootGeneration;
    ui.status("connecting");
    const old = network; network = null;
    await old?.close();
    for (const peerId of [...remote.keys()]) leave(peerId);
    ui.count(0);
    if (disposed || generation !== bootGeneration) return;
    try {
      const config = await (configLoader ? configLoader() : fetch(new URL("./standalone-town-config.json", import.meta.url)).then(response => {
        if (!response.ok) throw new Error("Configuration unavailable"); return response.json();
      }));
      if (disposed || generation !== bootGeneration) return;
      if (!config.supabaseUrl?.startsWith("https://") || !config.publishableKey?.startsWith("sb_publishable_") || !/^[a-z0-9-]{1,80}$/.test(config.room)) throw new Error("Invalid town configuration");
      rooms.connect(config);
      chatUI.source(config.room);
      const next = await createTownNetwork({ config, id, metadata, area, jobs, equipment, whisperIdentity, partyInvites: !!partyUI, onParty: message => {if(message.data?.type?.startsWith("pvp-"))void pvpChallenges?.receive(message);else partyInvites?.receive(message);}, onInspect: message => inspector?.receive(message), onRelayStatus:chatUI.relayStatus, onPeer: addPeer, onMotion: setMotion, onLeave: leave,
        onContact: townFriends.updateMenu,
        onGuild: (peerId, badge) => {
          paintGuildBadge(lobby.others.get(peerId)?.label, badge);
          if (lobby.menu?.id === peerId) lobby.menu.updateGuild?.();
        },
        onLook: (peerId, nextLook) => { if (!disposed) lobby.others.get(peerId)?.setLook(nextLook); },
        onStatus: value => { if (!disposed && generation === bootGeneration) ui.status(value); },
        onCount: number => { if (!disposed && generation === bootGeneration) ui.count(number); },
        onChat: message => { if (!disposed) { chatUI.message(message); if(message.origin!=="battle"&&remote.has(message.id))lobby.bubble(message.id, message.text); } },
        onWhisper: message => { if (!disposed) chatUI.whisper(message); },
        onEmote: (peerId, value) => { if (!disposed) lobby.showEmote(peerId, value); },
      });
      if (disposed || generation !== bootGeneration) { await next.close(); return; }
      network = next;
      motionGate.reset();
    } catch (error) {
      if (disposed || generation !== bootGeneration) return;
      ui.status("error"); chatUI.system(uiText("無法加入廣場，請按「重新連線」再試一次。"));
      console.warn("[south-gate] Could not connect", error.name);
    }
  }
  lobby.sendPosition = dt => {
    if (disposed) return;
    const p = lobby.player, duration = Math.max(0.001, dt);
    velocity = { x: (p.x - previous.x) / duration, y: (p.y - previous.y) / duration };
    const speed = Math.hypot(velocity.x, velocity.y);
    if (speed > area.speed) { velocity.x *= area.speed / speed; velocity.y *= area.speed / speed; }
    previous = { x: p.x, y: p.y };
    frameMotion = makeMotion();
    if (network?.online && motionGate.shouldSend(frameMotion)) {
      seq++; frameMotion.seq = seq;
      void network.sendMotion(frameMotion).catch(() => {});
    }
  };
  const render = lobby.render.bind(lobby);
  lobby.render = () => { render(); if (!disposed) {ui.frame();rooms.frame();} };
  // Reuse native avatar hit testing and menu positioning with standalone actions.
  lobby.openMenu = value => partyInvites ? partyInvites.openMenu(value) : chatUI.whisperTo(value.id,value.name);
  lobby.onlineEl.onclick = null;
  lobby.onlineEl.classList.remove("pick");
  const stop = () => { lobby.keys.clear(); lobby.movePath = null; velocity = { x: 0, y: 0 }; motionGate.reset(); };
  const visibility = () => { if (document.hidden) { stop(); lobby.sendPosition(0.016); } else network?.resync(); };
  const escape = event => {
    if (event.key !== "Escape" || event.target?.closest?.("#lobby-chat, #game-friends, #game-guild, #guild-war, #cloud-save") || document.querySelector(".overlay:not(.hidden)")) return;
    event.preventDefault(); event.stopImmediatePropagation();
    chatUI.input.blur(); stop();
  };
  const pageHide = () => { bootGeneration++; void network?.close(); network = null; };
  const pageShow = event => { if (event.persisted && !disposed) void boot(); };
  const offline = () => {
    bootGeneration++; ui.status("reconnecting");
    void network?.close(); network = null;
    for (const peerId of [...remote.keys()]) leave(peerId);
    ui.count(0);
  };
  const online = () => { if (!disposed) void boot(); };
  window.addEventListener("blur", stop);
  window.addEventListener("keydown", escape, true);
  window.addEventListener("pagehide", pageHide);
  window.addEventListener("pageshow", pageShow);
  window.addEventListener("offline", offline);
  window.addEventListener("online", online);
  document.addEventListener("visibilitychange", visibility);
  // World boss announcements from the battle service, only while at the south gate.
  const worldBossTicker = party ? mountWorldBossTicker({ root: ui.root, system: line => chatUI.system(line) }) : null;
  let banners;
  const originalDestroy = lobby.destroy.bind(lobby);
  lobby.destroy = () => {
    if (!disposed) {
      disposed = true; bootGeneration++;
      detachGuild?.();
      townFriends.destroy();
      banners?.destroy();
      warNotices?.destroy();
      worldBossTicker?.destroy();
      rooms.dispose();
      whisperIdentity.close?.();
      lobby.setAvatar = nativeSetAvatar;
      restoreCamera();
      window.removeEventListener("blur", stop); document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("keydown", escape, true); window.removeEventListener("pagehide", pageHide); window.removeEventListener("pageshow", pageShow);
      window.removeEventListener("offline", offline); window.removeEventListener("online", online);
      void network?.close(); network = null;
      remote.clear(); chatUI.destroy(); lobby.chat = null; ui.destroy(); document.body.classList.remove("in-south-gate-town");
      clearInterval(challengeTimer);pvpChallenges?.destroy();challengeView?.destroy();inspector?.destroy();inspect?.close?.();quickParty?.destroy();servicesUI?.destroy();captainUI?.destroy();partyInvites?.destroy();partyUI?.destroy();partyWindow?.destroy();
    }
    originalDestroy();
  };
  await partyReady;
  if (!disposed && guildService && three && partyUI?.serverUrl) {
    banners = mountTownBanners({
      area, three, world: lobby.world3d, root: ui.root, serverUrl: partyUI.serverUrl,
    });
  }
  if(!disposed&&partyUI&&partyInvites)quickParty=createQuickParty({
    myId:id,getNetwork:()=>network,getParty:()=>partyUI,root:ui.root.querySelector(".town-heading"),system:chatUI.system,
    canStart:trip=>party.canStart(trip),stageName:stage=>party.stageName?.(stage),
    onPresence:()=>{void network?.refresh?.();},
    // Quick party keeps its own status window: the ordinary party window and
    // the 組隊 button stay out of it until the search ends.
    onSeeking:active=>{ui.root.classList.toggle("quick-party-active",active);syncQuickEntry();},
    invite:(peerId,key,room)=>partyInvites.inviteQuick(peerId,key,room),
  });
  // Hidden while searching (its status window takes over) and inside a party.
  function syncQuickEntry(){
    const entry=ui.root.querySelector("#town-quick");
    if(entry)entry.hidden=disposed||!quickParty||quickParty.seeking||!!partyUI?.room;
  }
  // Quick party from the captain: pick only the map, then match here.
  const startQuick=trip=>{const blocked=quickParty?quickParty.start(trip):uiText("組隊功能目前無法使用。");if(blocked)chatUI.system(blocked);return blocked;};
  const chooseQuick=()=>{
    if(!quickParty||!party.chooseQuickTrip){chatUI.system(uiText("組隊功能目前無法使用。"));return;}
    if(quickParty.seeking){chatUI.system(uiText("正在快速組隊中，可在「快速組隊」視窗取消。"));return;}
    party.chooseQuickTrip(trip=>{startQuick(trip);},()=>{});
  };
  // The same quick party, one click away at the top centre of the screen.
  const quickEntry=ui.root.querySelector("#town-quick");
  quickEntry.addEventListener("click",()=>{lobby.keys.clear();lobby.movePath=null;chooseQuick();});
  quickEntry.addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" ")event.stopPropagation();});
  syncQuickEntry();
  if(!disposed&&captain)captainUI=mountTownCaptain({...captain,lobby,area,getParty:()=>partyUI,onQuick:quickParty?chooseQuick:null,getQuick:()=>quickParty});
  if(!disposed&&services)servicesUI=mountTownServices({lobby,area,services,context:{
    solo:(title,launch)=>requestSoloLaunch({getParty:()=>partyUI,showDialog:captain?.showDialog??party?.showDialog,title,launch}),
    getParty:()=>partyUI,
  }});
  if (!disposed) void boot();
  if(!disposed&&quick)startQuick(quick);
  return Object.freeze({ id, area, dispose: () => lobby.destroy() });
}
