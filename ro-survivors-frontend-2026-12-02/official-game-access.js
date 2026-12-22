import {accountQuery} from "./official-account.js";

// Only the official document calls this module with an authenticated client.
// Keep the allowlist independent of the API gateway's rate-limit table, which
// also contains admin, review and server-only redemption functions.
const gameRPCs = new Set([
  "ro_cloud_claim", "ro_cloud_release", "ro_cloud_handoff", "ro_cloud_commit", "ro_cloud_replace",
  "ro_friend_snapshot", "ro_find_friend", "ro_request_friend", "ro_change_friend",
  // The official inbox owns presence keys, packets and private messages.
  "ro_town_friend",
  "ro_guild_snapshot", "ro_guild_directory", "ro_guild_action", "ro_guild_emblems", "ro_guild_war_pass",
]);
// The database checks the player's current guild role for each action.
const guildActions = new Set([
  "accept", "decline", "cancel", "apply", "claim", "create", "check_in", "leave", "invite", "chat",
  "emblem", "rename", "dissolve", "assign", "transfer", "kick", "role", "research", "notice",
]);

export async function gameRequest(client, owner, operation, value) {
  let response;
  if (operation === "rpc") {
    const {name, args} = value;
    if (!gameRPCs.has(name) || (args !== undefined && (!args || Object.getPrototypeOf(args) !== Object.prototype)))
      throw new Error("Unsupported RPC");
    if (name === "ro_guild_action" && !guildActions.has(args?.p_action)) throw new Error("Unsupported guild action");
    response = await client.rpc(name, args);
  } else {
    response = await accountQuery(client, owner, operation, value);
  }
  // Do not return SDK objects, request metadata, raw exception text or the
  // shared account UUID. The game only needs these two profile fields.
  const {data, error} = response;
  if (error) return {error:{code:error.code, status:response.status}};
  if (operation === "profile" && data) return {data:{handle:data.handle, display_name:data.display_name}};
  return {data};
}

export function serveGame(port, client, owner, {remembered, createInbox} = {}) {
  const lifetime = 8 * 60 * 60 * 1000;
  let closed = false, channel;
  const deadline = Date.now() + lifetime;
  const timer = remembered ? null : setTimeout(() => close(), lifetime);
  const expired = () => remembered ? !remembered.active() : Date.now() >= deadline;
  function send(message) {
    if (!closed) port.postMessage(message);
  }
  const inbox = createInbox?.({
    send, active:() => !closed && !expired(),
    async rpc(name, args) {
      if (closed || expired()) throw new Error("Inactive account");
      const result = await client.rpc(name, args);
      if (expired() || result.error?.status === 401 || result.status === 401) close();
      if (closed) throw new Error("Inactive account");
      return result;
    },
  });
  function close(id, reason = "revoke") {
    if (closed) return;
    closed = true;
    inbox?.close();
    clearTimeout(timer);
    port.onmessage = null;
    if (channel) void client.removeChannel(channel);
    void client.auth.stopAutoRefresh();
    // Page teardown ends this port only. Explicit logout must disable
    // restoration synchronously, even if the network is unavailable.
    const preserve = reason !== "revoke" && remembered;
    if (!preserve) remembered?.forget();
    const signedOut = preserve ? null : client.auth.signOut({scope:"local"}).catch(() => {});
    const finish = () => {
      if (!preserve) remembered?.clearSession();
      // A closing document may still deliver messages to its parent. Never
      // report a navigation as a revoked approval.
      if (reason !== "pagehide") port.postMessage(id ? {id, result:{data:true}} : {type:"expired"});
      port.close();
    };
    // Give an explicit sign-out a chance to revoke the refresh token before
    // the game removes this frame, without requiring a working network.
    if (!id) return finish();
    const timeout = new Promise(resolve => setTimeout(resolve, 2000));
    void Promise.race([signedOut, timeout]).then(finish);
  }
  function listen() {
    if (channel) return;
    channel = client.channel("ro-play:" + owner, {config:{private:true}});
    for (const event of ["friend", "guild", "prepare", "moved"]) {
      channel.on("broadcast", {event}, ({payload}) => {
        if (expired()) return close();
        // Never forward private packets, even during startup or shutdown.
        if (event === "friend") {
          if (payload?.packet) inbox?.receive(payload);
          else if (["incoming","accepted","rejected","cancelled","removed"].includes(payload?.kind)) {
            const {kind,request,handle,peer,to} = payload;
            send({type:"broadcast",event,payload:{kind,request,handle,peer,to}});
          }
          return;
        }
        send({type:"broadcast", event, payload});
      });
    }
    channel.subscribe(status => send({type:"status", status}));
  }
  port.onmessage = async ({data}) => {
    if (closed || expired()) return close();
    const {id, operation, value} = data ?? {};
    if (!Number.isSafeInteger(id) || id <= 0) return;
    if (operation === "logout") return close(id);
    try {
      if (operation === "listen") {
        listen();
        return send({id, result:{data:true}});
      }
      const result = operation === "social" && inbox
        ? {data:await inbox.action(value)}
        : await gameRequest(client, owner, operation, value);
      if (expired() || result.error?.status === 401) return close();
      if (operation === "rpc" && !result.error) inbox?.observe(value.name, result.data);
      send({id, result});
    } catch {
      send({id, result:{error:{code:"game_request_failed"}}});
    }
  };
  return (reason = "detach") => close(undefined, reason);
}
