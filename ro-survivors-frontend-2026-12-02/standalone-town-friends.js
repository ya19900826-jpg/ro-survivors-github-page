import { uiText } from "./standalone-pt-br.js";
import {validPeerId} from "./standalone-town-protocol.js";

// Keep permanent player IDs and authentication data out of town presence.
// Only check a friendship when the player opens a menu, never during movement.

export function connectTownFriends({account, id, getNetwork, lobby, system, getParty, whisper, invite, inspect}) {
  const reasons = {
    missing: uiText("對方目前無法加入好友。"),
    profile_required: uiText("請先登入並設定玩家 ID。"),
    self: uiText("無法加自己為好友。"),
    friend: uiText("你們已經是好友。"),
    incoming: uiText("已收到對方的邀請，請到「好友」確認。"),
    outgoing: uiText("已送出好友邀請，等待對方回覆。"),
    unavailable: uiText("暫時無法確認好友狀態，請稍後再試。"),
    limited: uiText("操作過於頻繁，請稍後再試。"),
  };
  let contact, disposed = false, registration = 0, checking = 0;
  const pending = new Set();
  const invitations = new Map();
  let responding = false;
  const panel = document.createElement("aside");
  panel.id = "town-friend-invitation";
  panel.className = "ro-window";
  panel.hidden = true;
  panel.setAttribute("aria-label", uiText("好友邀請"));
  panel.innerHTML = `<div class="ro-title">${uiText("好友邀請")}</div>
    <div class="town-invite-body">
      <p role="status"></p>
      <div class="town-invite-actions">
        <button type="button" class="ro-btn primary" data-action="accept">${uiText("接受")}</button>
        <button type="button" class="ro-btn" data-action="reject">${uiText("拒絕")}</button>
        <button type="button" class="ro-btn" data-action="later">${uiText("稍後")}</button>
      </div>
    </div>`;
  document.getElementById("lobby-ui").append(panel);
  const stopWalking = () => { lobby.keys.clear(); lobby.movePath = null; };
  panel.onfocusin = stopWalking;
  panel.onpointerdown = event => { stopWalking(); event.stopPropagation(); };
  panel.onkeydown = event => event.stopPropagation();

  function showNext() {
    const invitation = invitations.values().next().value;
    panel.hidden = !invitation;
    if (!invitation) return;
    const peer = getNetwork()?.peer(invitation.peer);
    const who = peer ? `${peer.name}（${invitation.handle}）` : invitation.handle;
    panel.querySelector("p").textContent = uiText("{0} 想加你為好友。", who);
    for (const button of panel.querySelectorAll("button")) button.disabled = responding;
  }

  function dismiss(request) {
    if (invitations.delete(request)) showNext();
    if (lobby.menu) updateMenu(lobby.menu.id);
  }

  // Only the signed-in player's private channel supplies notifications.
  // The existing friend RPC checks the recipient and pending request again.
  function receive(event) {
    if (disposed || !account.ready() || event?.to !== id || !validPeerId(event.request)
        || !/^[a-z0-9_]{3,20}$/.test(event.handle ?? "")) return false;
    if (event.kind === "incoming") {
      if (invitations.has(event.request)) return false;
      if (invitations.size < 10) invitations.set(event.request, event);
      showNext();
      system(uiText("{0} 傳來好友邀請，可在「好友」中回覆。", event.handle));
    } else {
      invitations.delete(event.request);
      showNext();
      if (event.kind === "accepted") system(uiText("{0} 已接受你的好友邀請。", event.handle));
      if (event.kind === "rejected") system(uiText("{0} 已拒絕你的好友邀請。", event.handle));
    }
    if (lobby.menu) updateMenu(lobby.menu.id);
    return true;
  }

  panel.onclick = async event => {
    const action = event.target.closest("button")?.dataset.action;
    const invitation = invitations.values().next().value;
    if (!action || !invitation || responding || disposed) return;
    if (action === "later") return dismiss(invitation.request);
    if (!["accept","reject"].includes(action)) return;
    if (!account.ready()) return;
    responding = true;
    showNext();
    try {
      const updated = await account.respond(invitation.request, action);
      if (disposed || !invitations.delete(invitation.request)) return;
      if (!updated) system(uiText("好友邀請已失效。"));
      else if (action === "accept") system(uiText("已和 {0} 成為好友。", invitation.handle));
      else system(uiText("已拒絕 {0} 的好友邀請。", invitation.handle));
      if (lobby.menu) updateMenu(lobby.menu.id);
    } catch {
      if (!disposed) system(uiText("無法回覆好友邀請，請稍後再試。"));
    } finally {
      responding = false;
      if (!disposed) showNext();
    }
  };

  function updateMenu(peerId) {
    if (lobby.menu?.id !== peerId) return;
    const button = lobby.menu.el.querySelector('[data-town-party="friend"]');
    if (button) void configure(button, peerId);
  }

  async function register() {
    const version = ++registration;
    const previously = contact;
    contact = undefined;
    if (!account?.ready()) {
      invitations.clear();
      showNext();
    } else {
      try {
        const ticket = await account.contact(id);
        if (disposed || version !== registration) return;
        if (validPeerId(ticket)) contact = ticket;
      } catch {
        // Town and party play remain available during a friend service outage.
        if (disposed || version !== registration) return;
      }
    }
    if (contact !== previously) void getNetwork()?.refresh?.();
    if (lobby.menu) updateMenu(lobby.menu.id);
  }

  // The active visit must match both the server's peer and its opaque ticket.
  function action(presence, kind) {
    const peer = getNetwork()?.peer(presence.peer);
    if (!peer || !presence.ticket || target(peer.id) !== presence.ticket) return null;
    if (kind === "whisper" && peer.whisperKey) return () => whisper(peer.id,peer.name);
    if (kind === "inspect" && peer.inspect) return () => inspect(peer.id);
    if (kind === "invite" && peer.partyInvites && getParty()) return () => invite(peer.id);
    return null;
  }
  const unsubscribe = account?.subscribe({register, receive, dismiss, action, getParty, system});
  void register();

  function target(peerId) {
    const network = getNetwork();
    return network?.online && network.peer(peerId)?.friendContact;
  }

  async function check(peerId, ticket, send) {
    try { return await account.friend(peerId, ticket, send); }
    catch (error) { return error?.code === "PT429" ? "limited" : "unavailable"; }
  }

  async function configure(button, peerId) {
    const version = ++checking;
    const ticket = target(peerId);
    button.disabled = true;
    button.title = uiText("確認好友狀態中…");
    button.onclick = null;
    const state = !account?.ready() ? "profile_required"
      : peerId === id ? "self" : !ticket ? "missing"
      : pending.has(peerId) ? "outgoing" : await check(peerId, ticket, false);
    if (disposed || version !== checking || lobby.menu?.id !== peerId ||
        lobby.menu.el.querySelector('[data-town-party="friend"]') !== button || target(peerId) !== ticket) return;
    button.disabled = state !== "available";
    button.title = button.disabled ? reasons[state] ?? reasons.unavailable : "";
    if (button.disabled) return;
    button.onclick = async () => {
      if (disposed || pending.has(peerId) || !account.ready() || target(peerId) !== ticket) return;
      const name = getNetwork().peer(peerId).name;
      button.disabled = true;
      pending.add(peerId);
      lobby.closeMenu();
      const outcome = await check(peerId, ticket, true);
      pending.delete(peerId);
      if (disposed) return;
      system(outcome === "outgoing" ? uiText("已向 {0} 送出好友邀請。", name) : reasons[outcome] ?? reasons.unavailable);
      updateMenu(peerId);
    };
  }

  return {
    presence: () => contact,
    updateMenu,
    destroy() {
      disposed = true;
      unsubscribe?.();
      invitations.clear();
      panel.remove();
      if (contact) void account.contact(id, true).catch(() => {});
    },
  };
}
