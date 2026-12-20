import {guildService} from "./standalone-guilds.js";

const copy = {
  title: ["Amigos", "Friends", "好友", "Amigos", "フレンド"],
  close: ["Cerrar", "Close", "關閉", "Fechar", "閉じる"],
  refresh: ["Actualizar", "Refresh", "重新整理", "Atualizar", "更新"],
  openAccount: ["Abrir cuenta", "Open account", "前往帳號", "Abrir conta", "アカウントを開く"],
  signIn: ["Inicia sesión para agregar amigos.", "Sign in to add friends.", "登入後即可加好友。", "Entre para adicionar amigos.", "ログインしてフレンドを追加できます。"],
  makeId: ["Elige un ID de jugador para agregar amigos.", "Choose a player ID to add friends.", "設定玩家 ID 後就能加好友。", "Escolha um ID de jogador para adicionar amigos.", "プレイヤーIDを設定するとフレンドを追加できます。"],
  myId: ["Tu ID", "Your ID", "我的玩家 ID", "Seu ID", "自分のID"],
  playerName: ["Nombre de jugador", "Player name", "玩家名稱", "Nome de jogador", "プレイヤー名"],
  unnamed: ["Sin definir", "Not set", "尚未設定", "Não definido", "未設定"],
  setName: ["Elegir nombre", "Set name", "設定名稱", "Definir nome", "名前を設定"],
  rename: ["Cambiar nombre", "Edit name", "更改名稱", "Alterar nome", "名前を変更"],
  nameRule: ["Nombre de jugador (1–24 caracteres)", "Player name (1–24 characters)", "玩家名稱（1–24 個字元）", "Nome de jogador (1–24 caracteres)", "プレイヤー名（1〜24文字）"],
  invalidName: ["Escribe un nombre visible de 1 a 24 caracteres.", "Enter a visible name of 1–24 characters.", "請輸入 1–24 個字元的名稱，不能只有空白。", "Digite um nome visível de 1 a 24 caracteres.", "空白のみを避け、1〜24文字で入力してください。"],
  save: ["Guardar", "Save", "儲存", "Salvar", "保存"],
  nameSaved: ["Nombre guardado.", "Player name saved.", "玩家名稱已儲存。", "Nome salvo.", "プレイヤー名を保存しました。"],
  nameError: ["No se pudo guardar el nombre.", "Couldn't save the player name. Try again.", "無法儲存玩家名稱，請再試一次。", "Não foi possível salvar o nome.", "プレイヤー名を保存できませんでした。"],
  playerId: ["ID de jugador", "Player ID", "對方的玩家 ID", "ID do jogador", "相手のプレイヤーID"],
  search: ["Buscar", "Search", "搜尋", "Buscar", "検索"],
  invite: ["Enviar solicitud", "Send request", "送出好友邀請", "Enviar solicitação", "申請を送る"],
  incoming: ["Solicitudes recibidas", "Received requests", "收到的邀請", "Solicitações recebidas", "受信した申請"],
  outgoing: ["Solicitudes enviadas", "Sent requests", "已送出的邀請", "Solicitações enviadas", "送った申請"],
  friend: ["Lista de amigos", "Friend list", "好友名單", "Lista de amigos", "フレンドリスト"],
  online: ["En línea", "Online", "在線", "Online", "オンライン"],
  offline: ["Desconectado", "Offline", "離線", "Offline", "オフライン"],
  unknown: ["Sin datos", "Unavailable", "狀態未知", "Indisponível", "状態不明"],
  select: ["Selección de personaje", "Character selection", "角色選擇", "Seleção de personagem", "キャラクター選択"],
  plaza: ["Plaza de la fuente", "Fountain Plaza", "噴泉廣場", "Praça da Fonte", "噴水広場"],
  town: ["Puerta sur", "South Gate", "普隆德拉南門", "Portão Sul", "南門"],
  menu: ["Menú", "Main menu", "主選單", "Menu", "メニュー"],
  battle: ["Expedición", "Solo expedition", "單人遠征", "Expedição solo", "ソロ遠征"],
  party: ["En grupo", "Party battle", "組隊戰鬥", "Em grupo", "パーティ戦闘中"],
  pvp: ["PvP", "PvP", "對戰中", "PvP", "対戦中"],
  whisper: ["Susurrar", "Whisper", "密語", "Sussurrar", "耳打ち"],
  inspect: ["Inspeccionar", "View gear", "查看裝備", "Ver equipamento", "装備を見る"],
  partyInvite: ["Invitar al grupo", "Invite to party", "邀請組隊", "Convidar para grupo", "パーティに誘う"],
  travel: ["Ir a la puerta sur e invitar", "Go to South Gate and invite", "前往南門並邀請組隊", "Ir ao Portão Sul e convidar", "南門へ移動して誘う"],
  join: ["Ir al grupo", "Join at South Gate", "前往南門並入隊", "Entrar no Portão Sul", "南門で参加"],
  partyRequest: ["Invitación de grupo", "Party invitation", "組隊邀請", "Convite para grupo", "パーティ招待"],
  partySent: ["Invitación enviada", "Party invitation sent", "已送出組隊邀請", "Convite enviado", "招待を送りました"],
  send: ["Enviar", "Send", "傳送", "Enviar", "送信"],
  me: ["Yo", "Me", "我", "Eu", "自分"],
  noCharacter: ["Elige un personaje.", "Select a character first.", "請先選擇角色。", "Escolha um personagem.", "キャラクターを選択してください。"],
  stale: ["Estado cambiado. Reintenta.", "Friend status changed. Try again.", "好友狀態已變更，請重新確認。", "Estado alterado. Tente novamente.", "状態が変わりました。再確認してください。"],
  failed: ["Sin respuesta. Reintenta.", "No response. Try again.", "無法送達，請確認連線後再試。", "Sem resposta. Tente novamente.", "応答がありません。もう一度お試しください。"],
  partyFailed: ["Grupo no disponible.", "Cannot join or invite right now.", "目前無法組隊，請確認角色與隊伍狀態。", "Grupo indisponível.", "現在パーティに参加できません。"],
  accept: ["Aceptar", "Accept", "接受", "Aceitar", "承認"],
  reject: ["Rechazar", "Decline", "拒絕", "Recusar", "拒否"],
  cancel: ["Cancelar", "Cancel", "取消", "Cancelar", "キャンセル"],
  remove: ["Quitar amigo", "Remove friend", "移除好友", "Remover amigo", "フレンド解除"],
  confirmRemove: ["Confirmar", "Confirm removal", "確認移除", "Confirmar remoção", "解除する"],
  noEntries: ["Todavía no tienes amigos ni solicitudes.", "You have no friends or requests yet.", "目前還沒有好友或邀請。", "Você ainda não tem amigos ou solicitações.", "フレンドや申請はまだありません。"],
  missing: ["No se encontró ese ID.", "Player ID not found.", "找不到這個玩家 ID。", "ID não encontrado.", "プレイヤーIDが見つかりません。"],
  self: ["Este es tu ID.", "This is your player ID.", "這是你自己的玩家 ID。", "Este é o seu ID.", "これは自分のプレイヤーIDです。"],
  alreadyFriend: ["Ya son amigos.", "You are already friends.", "你們已經是好友。", "Vocês já são amigos.", "すでにフレンドです。"],
  sent: ["Solicitud enviada.", "Friend request sent.", "已送出好友邀請。", "Solicitação de amizade enviada.", "フレンド申請を送りました。"],
  received: ["Este jugador ya te envió una solicitud.", "This player has already sent you a request.", "這位玩家已經向你送出邀請。", "Este jogador já enviou uma solicitação.", "このプレイヤーはすでに申請を送っています。"],
  accepted: ["Amigo agregado.", "Friend added.", "已加為好友。", "Amigo adicionado.", "フレンドになりました。"],
  rejected: ["Solicitud rechazada.", "Request declined.", "已拒絕邀請。", "Solicitação recusada.", "申請を拒否しました。"],
  canceled: ["Solicitud cancelada.", "Request canceled.", "已取消邀請。", "Solicitação cancelada.", "申請を取り消しました。"],
  removed: ["Amigo eliminado.", "Friend removed.", "已移除好友。", "Amigo removido.", "フレンドを解除しました。"],
  changed: ["La solicitud cambió. Se actualizó la lista.", "The request changed. The list has been refreshed.", "邀請狀態已變更，名單已更新。", "A solicitação mudou. A lista foi atualizada.", "申請が変更されたためリストを更新しました。"],
  loading: ["Cargando…", "Loading…", "處理中…", "Carregando…", "処理中…"],
  rateLimit: ["Inténtalo más tarde.", "Too many requests. Try again later.", "操作過於頻繁，請稍後再試。", "Tente novamente mais tarde.", "しばらくしてからお試しください。"],
  error: ["No se pudo conectar. Inténtalo de nuevo.", "Couldn't reach the friend list. Try again.", "無法連線至好友服務，請再試一次。", "Não foi possível acessar a lista. Tente novamente.", "フレンドリストに接続できません。もう一度お試しください。"],
};

const actions = {
  accept: "accepted",
  reject: "rejected",
  cancel: "canceled",
  remove: "removed",
};

const lookupMessages = {
  missing: "missing",
  self: "self",
  friend: "alreadyFriend",
  outgoing: "sent",
  incoming: "received",
  profile_required: "makeId",
};

// The town only receives operations scoped to an opaque, per-visit contact.
export let townFriendService;

export function installGameFriends({whispers,translate, getClient, getOwner, getPlayerId, canOpenAccount, openAccount, accountLabel, savePlayerId, savePlayerName, game, getLease}) {
  const dialog = document.getElementById("game-friends");
  const heading = dialog.querySelector("h2");
  const close = dialog.querySelector("#friends-close");
  const refresh = dialog.querySelector("#friends-refresh");
  const account = dialog.querySelector("#friends-account");
  const profile = dialog.querySelector("#friends-profile");
  const ownerId = dialog.querySelector("#friends-owner-id");
  const nameLine = dialog.querySelector("#friends-name-line");
  const ownerName = dialog.querySelector("#friends-owner-name");
  const rename = dialog.querySelector("#friends-rename");
  const nameForm = dialog.querySelector("#friends-name-form");
  const nameInput = nameForm.querySelector("input");
  const nameSave = nameForm.querySelector('[type="submit"]');
  const nameCancel = nameForm.querySelector('[type="button"]');
  const form = dialog.querySelector("#friends-search");
  const input = form.querySelector("input");
  const search = form.querySelector("button");
  const lookup = dialog.querySelector("#friends-lookup");
  const lists = dialog.querySelector("#friends-lists");
  const status = dialog.querySelector("#friends-status");
  const selectButton = document.getElementById("save-friends");
  const notice = document.getElementById("friend-notice");
  const invitations = new Map();
  let connection, starting, changingScene, polling, pollTimer, noticeTimer;
  let knownFriends=[];
  const chat=whispers.register({
    dialog, content:dialog.querySelector(".ro-body"), badge:updateBadge, refresh:poll,
    notify:contact => alertFriend((contact ? playerLabel(contact)+" · " : "")+label("whisper")),
    async send(target,value,messageId) {
      await connect();
      return connection?.act(target,"message",value,messageId);
    },
  });
  let snapshot, found, removing, message, busy = false;
  let editingId = false, editingName = false;
  let generation = 0;

  function label(key) {
    return copy[key] ? translate(...copy[key]) : accountLabel(key);
  }

  function button(text, click, primary = false) {
    const node = document.createElement("button");
    node.type = "button";
    node.className = primary ? "ro-btn small primary" : "ro-btn small";
    node.textContent = label(text);
    node.disabled = busy;
    node.onclick = click;
    return node;
  }

  function setMessage(key, error = false) {
    message = {key, error};
  }

  function playerLabel({display_name, handle}) {
    return display_name ? `${display_name} (${handle})` : handle;
  }

  function renderIdentity({display_name, handle}) {
    const name = document.createElement("b");
    if (!display_name) {
      name.textContent = handle;
      return name;
    }
    const text = document.createElement("bdi");
    text.textContent = display_name;
    const id = document.createElement("small");
    id.className = "fr-handle";
    id.textContent = "ID · " + handle;
    name.append(text, id);
    return name;
  }

  function renderContact(contact, group) {
    const row = document.createElement("li");
    row.append(renderIdentity(contact));
    if (group === "incoming") {
      row.append(button("accept", () => change(contact, "accept"), true),
        button("reject", () => change(contact, "reject")));
    } else if (group === "outgoing") {
      row.append(button("cancel", () => change(contact, "cancel")));
    } else {
      renderFriend(row, contact);
    }
    return row;
  }

  function renderFriend(row, contact) {
    const {presence,request_id:id} = contact;
    row.className = presence ? "fr-row on" : "fr-row";
    const dot = document.createElement("i");
    dot.className = "fr-dot";
    row.prepend(dot);
    const where = document.createElement("span");
    where.className = "fr-where";
    where.textContent = presence ? [label("online"),presence.name,label(presence.place)].filter(Boolean).join(" · ")
      : label(presence === null ? "offline" : "unknown");
    row.append(where);
    if (removing === id) {
      const confirm = document.createElement("div");
      confirm.className = "fr-acts";
      confirm.append(button("confirmRemove", () => change(contact, "remove"), true),
        button("cancel", () => { removing = undefined; render(); }));
      row.append(confirm);
      return;
    }
    const tools = document.createElement("div");
    tools.className = "fr-tools";
    if (guildService?.canInvite()) {
      const invite = button("invite", () => guildService.invitePlayer(contact.handle,{value:contact.handle}));
      invite.textContent = "邀請入會";
      tools.append(invite);
    }
    const remove = button("remove", () => { removing = id; render(); });
    remove.title = remove.textContent;
    remove.setAttribute("aria-label",remove.title);
    remove.textContent = "×";
    remove.classList.add("fr-remove");
    tools.append(remove);
    row.append(tools);
    const actions = document.createElement("div");
    actions.className = "fr-acts";
    if (presence || chat.has(contact)) {
      const whisper = button("whisper", () => chat.open(contact));
      whisper.dataset.whisper=chat.id(contact);
      actions.append(whisper);
    }
    if (presence && ["select","plaza","town"].includes(presence.place)) {
      const invitation = invitations.get(id);
      if (invitation && invitation.expiresAt > Date.now()) {
        actions.append(button("join", () => travel(contact,invitation), true),
          button("reject", () => decline(contact)));
      } else if (presence.name) {
        actions.append(button(town ? "partyInvite" : "travel", () => interact(contact,"invite")));
      }
    }
    if (presence?.name) actions.append(button("inspect", () => interact(contact,"inspect")));
    if (actions.childElementCount) row.append(actions);
  }

  function alertFriend(text) {
    clearTimeout(noticeTimer);
    notice.textContent = text;
    notice.hidden = dialog.open || !["select","plaza","town"].includes(game.scene().place);
    noticeTimer = setTimeout(() => { notice.hidden = true; },8000);
  }

  function syncFriends(next) {
    knownFriends=next.contacts.filter(c=>c.status==="friend");
    chat.sync(knownFriends);
  }
  async function addMessage(peer,text,messageId) {
    if (!peer || !getLease()) return;
    const lease=getLease();
    const find=()=>knownFriends.find(c=>c.request_id===peer.request_id);
    if (!find()) {
      try {
        const next=await request("ro_friend_snapshot");
        if (lease!==getLease()) return;
        syncFriends(next);
      } catch { return; }
    }
    const contact=find();
    if (contact && chat.receive(contact,text,messageId)) {
      alertFriend(playerLabel(contact)+" · "+label("whisper"));
      if (dialog.open) render();
    }
  }
  function updateBadge() {
    const count = chat.unread() || invitations.size;
    for (const trigger of [selectButton,document.getElementById("lobby-friends"),document.getElementById("town-friends")]) {
      if (trigger) trigger.toggleAttribute("data-friend-unread",count > 0);
    }
  }

  function onParty(peer,data) {
    if (data.type !== "invite" || data.quick || data.expiresAt <= Date.now() ||
        data.expiresAt > Date.now()+65000 || !["select","plaza","town"].includes(game.scene().place)) return;
    const id = peer.request_id;
    invitations.set(id,data);
    alertFriend(playerLabel(peer) + " · " + label("partyRequest"));
    updateBadge();
    if (dialog.open) { render(); void poll(); }
    setTimeout(() => {
      if (invitations.get(id) !== data) return;
      invitations.delete(id);
      updateBadge();
      if (dialog.open) render();
    },data.expiresAt-Date.now());
  }

  function decline(contact) {
    invitations.delete(contact.request_id);
    updateBadge();
    render();
  }

  async function connect() {
    if (!game || !getOwner() || !getPlayerId?.()) return;
    if (connection) return connection.sync();
    if (starting) return starting;
    const owner = getOwner();
    const task = Promise.resolve().then(async () => {
      const create = getClient().connectFriends ?? (await import("./standalone-friend-network.js")).createFriendNetwork;
      const next = await create({
        game, lease:getLease, request, onMessage:addMessage, onParty,
        onGuildWhisper:(peer,text,messageId)=>guildService?.receiveWhisper(peer,text,messageId),
        show: display => {
          if (!dialog.open || owner !== getOwner()) return;
          dialog.close();
          display();
        },
        error: text => { if (dialog.open) { status.textContent = text; status.setAttribute("data-error",""); } },
      });
      if (starting !== task || getOwner() !== owner) return next.close();
      connection = next;
      await next.sync();
    }).catch(() => { /* Keep ID and request controls independent of the live inbox. */ })
      .finally(() => { if (starting === task) starting = undefined; });
    starting = task;
    return task;
  }

  // Recheck the relationship and session before reusing a public town peer.
  async function resolve(contact,current) {
    await connect();
    await load(current);
    if (!current()) return;
    const next = snapshot.contacts.find(c => c.request_id === contact.request_id && c.status === "friend");
    if (!next?.presence || next.presence.id !== contact.presence?.id ||
        next.presence.name !== contact.presence?.name || !getLease()) {
      setMessage("stale",true);
      return;
    }
    return next;
  }

  function interact(contact,kind) {
    if (kind === "invite") return travel(contact);
    void run(async current => {
      const next = await resolve(contact,current);
      if (!next) return;
      const action = town?.action(next.presence,kind);
      if (action) {
        dialog.close();
        action();
      } else if (!await connection?.act(next,"inspect") && current()) setMessage("failed",true);
    });
  }

  async function travel(contact,invitation) {
    if (changingScene) return;
    await run(async current => {
      const next = await resolve(contact,current);
      if (!next) return;
      const scene = game.scene();
      if (![next.presence.place,scene.place].every(place => ["select","plaza","town"].includes(place))) return setMessage("stale",true);
      const action = !invitation && town?.action(next.presence,"invite");
      if (action) {
        dialog.close();
        action();
        return;
      }
      const entry = document.getElementById(scene.place === "select" ? "btn-town" : "lobby-town");
      if (!town && (!entry || entry.disabled || !scene.read())) return setMessage("noCharacter",true);
      const owner = getOwner(), channel = connection;
      if (!channel) return setMessage("failed",true);
      const active = () => channel === connection && owner === getOwner() && getLease();
      changingScene = true;
      dialog.close();
      try {
        if (!town) {
          entry.click();
          const deadline = Date.now()+30000;
          while (active() && Date.now() < deadline && !document.getElementById("loading").classList.contains("hidden")) {
            await new Promise(done => setTimeout(done,100));
          }
        }
        if (!active()) return;
        const party = town?.getParty();
        if (!party || party.busy) throw new Error("Party unavailable");
        if (invitation) {
          if (invitations.get(next.request_id) !== invitation || Date.now() >= invitation.expiresAt) throw new Error("Expired");
          invitations.delete(next.request_id);
          updateBadge();
          if (!await party.joinInvitation(invitation.code)) throw new Error("Cannot join");
        } else {
          const {partyInvitation} = await import("./standalone-friend-network.js");
          const offer = await partyInvitation(party);
          if (!offer || !active() || !await channel.act(next,"party",offer)) throw new Error("Cannot invite");
          town?.system(playerLabel(next) + " · " + label("partySent"));
        }
      } catch {
        if (active()) alertFriend(label("partyFailed"));
      } finally { changingScene = false; }
    });
  }

  function render() {
    selectButton.textContent = label("title");
    heading.textContent = label("title");
    close.textContent = label("close");
    refresh.textContent = label("refresh");
    account.textContent = label(editingId ? "cancel" : "openAccount");
    const signedIn = Boolean(getOwner());
    const playerId = snapshot?.player_id;
    const needsId = signedIn && playerId === null && !editingId;
    account.hidden = signedIn ? !editingId : !canOpenAccount();
    account.disabled = busy;
    refresh.hidden = !signedIn || editingId;
    refresh.disabled = busy;
    form.hidden = editingName || (!playerId && !editingId);
    form.querySelector("label").textContent = editingId ? accountLabel("playerId") : label("playerId");
    input.enterKeyHint = editingId ? "done" : "search";
    input.disabled = busy;
    search.textContent = label(editingId ? "savePlayerId" : "search");
    search.disabled = busy;
    profile.hidden = !playerId && !editingId;
    ownerId.textContent = editingId ? label("playerIdRule") : playerId ? `${label("myId")} · ${playerId}` : "";
    // Pre-migration servers omit display_name. A null name can be set.
    nameLine.hidden = rename.hidden = !playerId || snapshot.display_name === undefined || editingName;
    nameLine.querySelector("span").textContent = label("playerName") + " ·";
    ownerName.textContent = snapshot?.display_name || label("unnamed");
    rename.textContent = label(snapshot?.display_name ? "rename" : "setName");
    rename.disabled = busy;
    nameForm.hidden = !editingName;
    nameForm.querySelector("label").textContent = label("nameRule");
    nameSave.textContent = label("save");
    nameCancel.textContent = label("cancel");
    nameInput.disabled = nameSave.disabled = nameCancel.disabled = busy;
    nameInput.setAttribute("aria-invalid", String(message?.key === "invalidName"));
    const key = busy ? "loading" : message?.key ?? (!signedIn ? "signIn" : needsId ? "makeId" : undefined);
    status.textContent = key ? label(key) : "";
    status.toggleAttribute("data-error", !busy && Boolean(message?.error));
    lookup.replaceChildren();
    if (!editingName && found?.status === "available") {
      lookup.append(renderIdentity(found), button("invite", () => invite(found.handle), true));
    }

    lists.replaceChildren();
    if (needsId) {
      lists.append(button("choosePlayerId", () => {
        editingId = true;
        message = undefined;
        input.value = "";
        render();
        input.focus();
      }, true));
    }
    const contacts = snapshot?.contacts ?? [];
    if (snapshot) syncFriends(snapshot);
    for (const group of ["incoming", "outgoing", "friend"]) {
      const matching = contacts.filter(row => row.status === group);
      if (!matching.length) continue;
      if (group === "friend") matching.sort((a,b) => Number(!!b.presence)-Number(!!a.presence));
      const section = document.createElement("section");
      const title = document.createElement("h3");
      title.textContent = group === "friend" && matching.every(row => "presence" in row)
        ? label(group) + " · " + label("online") + " " + matching.filter(row => row.presence).length + "/" + matching.length
        : label(group);
      const rows = document.createElement("ul");
      rows.append(...matching.map(contact => renderContact(contact, group)));
      section.append(title, rows);
      lists.append(section);
    }
    if (playerId && !contacts.length) {
      const note = document.createElement("p");
      note.textContent = label("noEntries");
      lists.append(note);
    }
    chat.update();
  }

  async function request(name, args) {
    const {data, error} = await getClient().rpc(name, args);
    if (error) throw error;
    return data;
  }

  function changeRequest(id, action) {
    return request("ro_change_friend", {request_id_to_change: id, friend_action: action});
  }

  let town;
  if (getPlayerId) townFriendService = {
    ready: () => Boolean(getOwner() && getPlayerId()),
    officialTown: () => getOwner() ? getClient()?.enterTown?.() : undefined,
    contact: (peer, leave = false) => request("ro_town_contact", {p_peer: peer, p_leave: leave}),
    friend: (peer, contact, send) => request("ro_town_friend", {p_peer: peer, p_contact: contact, p_send: send}),
    respond: changeRequest,
    subscribe(listener) {
      town = listener;
      updateBadge();
      void connect();
      return () => { if (town === listener) town = undefined; };
    },
  };

  async function load(current) {
    const next = await request("ro_friend_snapshot");
    if (!current()) return;
    syncFriends(next);
    for (const id of invitations.keys()) if (!knownFriends.some(c=>c.request_id===id)) invitations.delete(id);
    snapshot = next;
  }

  async function poll() {
    if (!dialog.open || !getOwner() || busy || editingId || polling || document.hidden) return;
    const started = generation, previous = snapshot;
    const current = () => dialog.open && started === generation && !busy && !editingId && snapshot === previous;
    polling = true;
    try {
      await load(current);
      if (dialog.open && !busy && started === generation && JSON.stringify(previous) !== JSON.stringify(snapshot)) {
        if (message?.key === "error") message = undefined;
        render();
      }
    } catch {
      if (current()) {
        for (const contact of snapshot?.contacts ?? []) delete contact.presence;
        setMessage("error",true);
        render();
      }
    } finally { polling = false; }
  }

  async function run(operation, failure = "error") {
    const owner = getOwner();
    if (busy || !owner) return;
    const started = generation;
    const current = () => dialog.open && generation === started && getOwner() === owner;
    busy = true;
    message = undefined;
    render();
    try {
      await operation(current);
    } catch (error) {
      if (current()) setMessage(error?.code === "PT429" ? "rateLimit" : failure, true);
    } finally {
      if (current()) {
        busy = false;
        render();
      }
    }
  }

  function invite(handle) {
    void run(async current => {
      const outcome = await request("ro_request_friend", {player_handle: handle});
      if (!current()) return;
      found = undefined;
      input.value = "";
      setMessage(lookupMessages[outcome] ?? "error");
      await load(current);
    });
  }

  function change(contact, action) {
    void run(async current => {
      const updated = await changeRequest(contact.request_id, action);
      town?.dismiss(contact.request_id);
      if (!current()) return;
      removing = undefined;
      found = undefined;
      setMessage(updated ? actions[action] : "changed");
      await load(current);
    });
  }

  rename.onclick = () => {
    editingName = true;
    message = undefined;
    nameInput.value = snapshot.display_name ?? "";
    render();
    nameInput.focus();
    nameInput.select();
  };
  nameCancel.onclick = () => {
    editingName = false;
    message = undefined;
    nameInput.value = "";
    render();
    rename.focus();
  };
  nameForm.onkeydown = event => {
    if (event.key === "Escape" && !event.isComposing) {
      event.preventDefault();
      nameCancel.click();
    }
  };
  nameInput.oninput = () => {
    if (message?.key === "invalidName" || message?.key === "nameError") {
      message = undefined;
      render();
    }
  };
  nameForm.onsubmit = async event => {
    event.preventDefault();
    if (!editingName || busy) return;
    const value = nameInput.value.trim().normalize("NFC");
    if (Array.from(value).length > 24 || !/[^\s\u200b-\u200d\u2060]/u.test(value) ||
        /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/u.test(value)) {
      setMessage("invalidName", true);
      render();
      nameInput.focus();
      return;
    }
    await run(async current => {
      const name = await savePlayerName(value);
      if (!current() || name === undefined) return;
      snapshot = {...snapshot, display_name: name};
      editingName = false;
      nameInput.value = "";
      setMessage("nameSaved");
    }, "nameError");
    if (dialog.open) (editingName ? nameInput : rename).focus();
  };

  form.onsubmit = event => {
    event.preventDefault();
    const player_handle = input.value.trim();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(player_handle)) return;
    if (editingId) {
      void run(async current => {
        const handle = await savePlayerId(player_handle);
        if (!current() || handle === undefined) return;
        if (!handle) return setMessage("playerIdTaken", true);
        snapshot.player_id = handle;
        editingId = false;
        input.value = "";
        setMessage("playerIdSaved");
      }, "playerIdError");
      return;
    }
    if (!snapshot?.player_id) return;
    void run(async current => {
      const result = await request("ro_find_friend", {player_handle});
      if (!current()) return;
      found = result;
      if (result?.status !== "available") setMessage(lookupMessages[result?.status] ?? "missing");
    });
  };
  input.oninput = () => {
    found = undefined;
    lookup.replaceChildren();
  };
  refresh.onclick = () => run(load);
  close.onclick = () => dialog.close();
  account.onclick = () => {
    if (editingId) {
      editingId = false;
      message = undefined;
      input.value = "";
      render();
      lists.querySelector("button")?.focus();
      return;
    }
    dialog.close();
    openAccount();
  };
  dialog.addEventListener("keydown", event => event.stopPropagation());
  dialog.addEventListener("close", () => {
    clearInterval(pollTimer);
    connection?.cancelInspect();
    chat.close();
    generation++;
    snapshot = found = removing = message = undefined;
    editingId = editingName = false;
    busy = false;
    input.value = "";
    nameInput.value = "";
  });

  function open() {
    if (dialog.open) return;
    notice.hidden = true;
    dialog.showModal();
    render();
    if (getOwner()) {
      void connect();
      void run(load);
      if (game) pollTimer = setInterval(poll,6000);
    }
  }
  notice.onclick = open;
  document.addEventListener("visibilitychange",poll);
  window.addEventListener("online",poll);

  document.addEventListener("click", event => {
    if (!event.target.closest?.("#lobby-friends, #save-friends")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    open();
  }, true);
  window.addEventListener("ro-open-game-friends", open);
  window.addEventListener("ro-lang", render);
  selectButton.hidden = false;
  document.body.classList.add("ro-game-friends-enabled");
  render();
  return {
    open, place:label, refreshTown() {
      if (!getLease()) knownFriends=[];
      void town?.register();
      void connect();
    },
    async whisperGuild(self,member,text,messageId) {
      await connect();
      return connection?.whisperGuild(self,member,text,messageId);
    },
    async inspectApplicant(contact) {
      await connect();
      return connection?.inspectApplicant(contact);
    },
    receiveTown(event) {
      if (event?.kind === "packet" || event?.kind === "guild_whisper" || event?.kind === "guild_application") {
        void connection?.receive(event);
        return;
      }
      if (!town?.receive(event)) return;
      if (dialog.open && !editingId) void run(load);
    },
    reset() {
      if (dialog.open) dialog.close();
      starting = undefined;
      connection?.close();
      connection = undefined;
      knownFriends=[];
      chat.sync([]);
      invitations.clear();
      notice.hidden = true;
      updateBadge();
    },
  };
}
