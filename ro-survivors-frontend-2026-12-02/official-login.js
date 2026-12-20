import {officialSite} from "./official-account.js";

// An opaque reference alone cannot authenticate a player. The official frame
// must also have the matching session for this origin in the same browser.
const approvalKey = "ro-survivors.official-approval.v1";
function lastApproval() {
  try { return localStorage.getItem(approvalKey); } catch { return null; }
}
function forget(approval) {
  try { if (approval && lastApproval() === approval) localStorage.removeItem(approvalKey); } catch {}
}

// Both login and whispers must stay usable above a phone's software keyboard.
function showFrame(dialog) {
  const view = window.visualViewport;
  function fit() {
    if (!view || !dialog.open) return;
    dialog.style.setProperty("--view-height",view.height+"px");
    dialog.style.setProperty("--view-top",view.offsetTop+"px");
  }
  dialog.showModal();
  fit();
  view?.addEventListener("resize",fit);
  view?.addEventListener("scroll",fit);
  return () => {
    view?.removeEventListener("resize",fit);
    view?.removeEventListener("scroll",fit);
    dialog.close();
  };
}

// The fork receives one game-only port, scoped to this tab. All three
// sign-in methods keep account credentials on the official origin.
function authorize(approval, method) {
  const inline = method === "email" || method === "pair";
  const state = crypto.randomUUID();
  // Moving an iframe between dialogs reloads it and destroys its credentials.
  // Use a single modal for the lifetime of the official document.
  const dialog = document.createElement("dialog");
  dialog.id = "official-whispers";
  dialog.ariaLabel = "RO Survivors · 密語";
  const frame = document.createElement("iframe");
  frame.title = dialog.ariaLabel;
  frame.referrerPolicy = "no-referrer";
  frame.src = officialSite + "/authorize.html#bridge/" + state;
  dialog.append(frame);
  document.body.append(dialog);
  let popup;
  if (!approval && !inline) {
    let index = 0;
    while (index < window.length && window[index] !== frame.contentWindow) index++;
    try {
      popup = window.open(officialSite + "/authorize.html#login/" + state + "/" + index,
        "_blank", "popup,width=500,height=760");
    } catch {
      // Some embedded browsers throw instead of returning null.
    }
  }
  return new Promise((resolve, reject) => {
    // A background tab can resume after the popup closes but before the
    // browser dispatches the already queued grant from the official frame.
    let closing, hideForm, ready = false;
    const watch = popup && setInterval(() => {
      if (popup?.closed) closing ??= setTimeout(() => cancel(ready ? "cancelled" : "blocked"), 1000);
    }, 500);
    const timeout = !approval && setTimeout(() => cancel("timeout"), (inline ? 10 : 5) * 60 * 1000);
    const startup = setTimeout(() => cancel("unavailable"), approval ? 10000 : 20000);
    function cleanup() {
      clearInterval(watch);
      clearTimeout(closing);
      clearTimeout(startup);
      clearTimeout(timeout);
      window.removeEventListener("message", receive);
      frame.onload = null;
      dialog.oncancel = null;
      if (inline) {
        hideForm?.();
        dialog.removeAttribute("data-login");
        frame.title = dialog.ariaLabel = "RO Survivors · 密語";
      }
    }
    function cancel(reason) {
      cleanup();
      dialog.remove();
      popup?.close();
      reject(Object.assign(new Error(reason), {code:"official_" + reason}));
    }
    function receive(event) {
      if (event.origin !== officialSite || event.source !== frame.contentWindow || event.data?.state !== state) return;
      const {type, id} = event.data;
      if (type === "missing" && approval) {
        cleanup();
        dialog.remove();
        forget(approval);
        return resolve(null);
      }
      if (type === "unavailable") return cancel("unavailable");
      if (type === "ready" && (popup || inline)) {
        ready = true;
        clearTimeout(startup);
      }
      if (type === "cancelled") return cancel("cancelled");
      if (type !== "authorized" || !event.ports[0] || typeof id !== "string") return;
      cleanup();
      resolve({dialog, frame, port:event.ports[0], id, approval:event.data.approval});
    }
    if (!popup && !approval && !inline) return cancel("blocked");
    if (inline) {
      frame.title = dialog.ariaLabel = "RO Survivors · Sign in";
      dialog.dataset.login = "";
      dialog.oncancel = () => cancel("cancelled");
      hideForm = showFrame(dialog);
    }
    window.addEventListener("message", receive);
    frame.onload = () => frame.contentWindow.postMessage(
      approval ? {type:"resume", state, approval} : {type:inline ? method : "attach", state}, officialSite);
  });
}

export function createOfficialLogin(onExpired, onUnread) {
  let current, channel, roster, friends, town, sequence = 0;
  const pending = new Map();
  // A restored page retains its JavaScript heap, but its game port was
  // closed on pagehide. Recreate it through the normal startup checks.
  window.addEventListener("pageshow", event => {
    if (event.persisted && current) location.reload();
  });
  function disconnect() {
    if (!current) return;
    friends?.close();
    town = null;
    hide();
    current.port.close();
    current.dialog.remove();
    current = channel = undefined;
    for (const settle of pending.values()) settle({error:{code:"disconnected"}});
    pending.clear();
  }
  let hideFrame;
  function hide(exit = false) {
    hideFrame?.();
    hideFrame = null;
    if (exit) roster?.close();
    roster = null;
  }
  async function social(action, params) {
    const {data,error} = await request("social",{action,...params});
    return error ? false : data;
  }
  async function openWhisper(dialog, thread) {
    if (!current || current.dialog.open) return;
    const grant = current;
    roster = dialog;
    hideFrame = showFrame(grant.dialog);
    const opened = await social("open",{roster:dialog?.id ?? "town-whispers",thread});
    if (current === grant && !opened && roster === dialog) hide();
  }
  function closeWhisper(dialog) {
    if (!current?.dialog.open || roster !== dialog) return;
    hide();
    void social("back");
  }
  function request(operation, value) {
    if (!current) return Promise.resolve({error:{code:"disconnected"}});
    const id = ++sequence;
    return new Promise(resolve => {
      const timeout = setTimeout(() => pending.get(id)?.({error:{code:"timeout"}}), 16000);
      pending.set(id, result => {
        clearTimeout(timeout);
        pending.delete(id);
        resolve(result);
      });
      current.port.postMessage({id, operation, value});
    });
  }
  function receive({data}) {
    if (data.type === "expired") {
      forget(current.approval);
      disconnect();
      onExpired();
    } else if (data.type === "unread") {
      onUnread(data.counts);
      town?.unread?.(data.counts["town-whispers"]);
    } else if (data.type === "town" && data.id === town?.id) {
      town?.receive?.(data);
    } else if (data.type === "exit") {
      hide(data.exit);
    } else if (data.type === "interaction") {
      friends?.receive(data);
    } else if (data.type === "broadcast") {
      channel?.events.get(data.event)?.({payload:data.payload});
    } else if (data.type === "status") {
      channel?.status?.(data.status);
    } else {
      pending.get(data.id)?.(data.result);
    }
  }
  function attach(grant) {
    disconnect();
    current = grant;
    grant.dialog.oncancel = event => {
      event.preventDefault();
      closeWhisper(roster);
    };
    grant.port.onmessage = event => { if (current === grant) receive(event); };
    return {id:grant.id};
  }
  return {
    openWhisper, closeWhisper,
    async enterTown() {
      const identity = await social("enterTown");
      if (!identity) throw new Error("Official town chat unavailable");
      const {id} = identity;
      const call = (action,options) => social(action,{...options,visit:id});
      town = {
        ...identity,
        open:(key,packet) => call("townChallenge",{key,packet}),
        whisper:peer => openWhisper(null,peer),
        transport({onParty,onInspect}) {
          const receive = ({kind,value}) => {
            if (kind === "party") onParty(value);
            if (kind === "inspect") onInspect(value);
          };
          this.receive = receive;
          return {
            send:(peer,value,kind) => call("townInteraction",{id:peer.id,kind,value}),
            receive:packet => call("townDelivery",{packet}),
            disconnect() {},
            close:() => { if (this.receive === receive) this.receive = null; },
          };
        },
        close() {
          if (town !== this) return;
          town = null;
          void call("leaveTown");
        },
      };
      return town;
    },
    connectFriends(options) {
      friends?.close();
      friends = remoteFriends(social, options);
      return friends;
    },
    async login(method = "password") {
      const grant = await authorize(null, method);
      try {
        if (grant.approval) localStorage.setItem(approvalKey, grant.approval);
        else localStorage.removeItem(approvalKey);
      } catch { /* This page can still play without persistent storage. */ }
      return attach(grant);
    },
    async resume() {
      if (current) return {id:current.id};
      const approval = lastApproval();
      if (!approval) return;
      const grant = await authorize(approval);
      if (!grant) return;
      if (lastApproval() !== approval) {
        grant.port.close();
        grant.dialog.remove();
        return;
      }
      return attach(grant);
    },
    pause:disconnect,
    async logout() {
      if (!current) return;
      forget(current.approval);
      await request("logout");
      disconnect();
    },
    gameQuery:request,
    rpc:(name, args) => name === "ro_town_contact"
      ? request("social",{action:"contact",visit:args.p_peer,leave:args.p_leave})
      : request("rpc", {name, args}),
    // The official frame owns a single private subscription. cloud-play
    // only listens for these events and never publishes to this channel.
    channel() {
      channel = {
        events:new Map(),
        on(_, {event}, listener) { this.events.set(event, listener); return this; },
        subscribe(listener) { this.status = listener; void request("listen"); },
      };
      return channel;
    },
    removeChannel(previous) {
      if (channel === previous) channel = undefined;
    },
  };
}

// The game publishes the current character and handles game interactions.
// The official frame owns the entire private inbox, including its identity.
function remoteFriends(social, {game, lease, onParty, show, error}) {
  let stopped = false, last, pending;
  const jobs = [...game.jobs()];
  async function sync() {
    if (stopped || !lease()) return;
    if (pending) return pending;
    const {place,read} = game.scene();
    const hero = read();
    const scene = {place,name:hero?.name,look:game.appearance(hero),profile:hero ? game.profile(hero) : null};
    const key = JSON.stringify([lease(),scene]);
    if (key === last) return;
    pending = social("scene",{scene,jobs}).then(ok => { if (ok) last = key; })
      .finally(() => { pending = null; });
    return pending;
  }
  const timer = setInterval(sync,1500);
  return {
    sync,
    act(contact,kind,value) {
      if (!stopped && lease() && (kind === "party" || kind === "inspect"))
        return social(kind,{id:contact.request_id,peer:contact.presence.id,value});
    },
    inspectApplicant(contact) {
      if (!stopped && lease()) return social("applicant",{
        id:contact.application_id,reviewer:contact.reviewer_id,peer:contact.presence.id,
      });
    },
    receive({kind,contact,value}) {
      if (stopped || !lease()) return;
      if (kind === "party") onParty(contact,value);
      if (kind === "inspect") show(() => game.inspect(value.name,value.look,value.profile));
      if (kind === "error") error(value);
    },
    cancelInspect() { if (!stopped) void social("cancelInspect"); },
    close() { stopped = true; clearInterval(timer); },
  };
}
