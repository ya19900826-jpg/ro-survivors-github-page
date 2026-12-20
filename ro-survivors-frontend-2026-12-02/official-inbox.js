import {createFriendNetwork} from "./standalone-friend-network.js";
import {createWhispers} from "./standalone-whisper-panel.js";
import {createTownInbox} from "./official-town-inbox.js";
import {officialAPI} from "./official-account.js";

// Runs only in the authenticated official document. Never accept a contact,
// recipient key, chat body, send operation or history request from the parent.
export function createOfficialInbox({rpc,send,active,client}) {
  document.body.classList.add("inbox");
  document.documentElement.lang = navigator.language;
  const lang = navigator.language.split("-")[0];
  const languages = ["es","en","zh","pt","ja"];
  const translate = (...values) => values[languages.indexOf(lang)] ?? values[1];
  const places = {select:"角色選擇",plaza:"噴泉廣場",town:"普隆德拉南門",menu:"主選單",battle:"單人遠征",party:"組隊戰鬥",pvp:"PvP"};
  let lease, timer, network, opening, current, self, scene, jobs, town, entering, revision = 0;
  const getLease = () => active() && lease;
  const whispers = createWhispers({
    getLease, getClient:() => ({rpc}), translate,
    place:key => lang === "zh" ? places[key] : key,
    onUnread(counts) {
      town?.counts(counts["town-whispers"]);
      send({type:"unread",counts});
    },
    onExit(exit) {
      if (!current) return;
      if (current === town && !exit) return town.open();
      current.dialog.close();
      if (current === town) exit = false;
      current = null;
      send({type:"exit",exit});
    },
  });
  // Text selections should not be draggable into the surrounding page.
  document.addEventListener("dragstart",event => event.preventDefault());
  document.addEventListener("keydown",event => {
    if (event.key === "Escape" && !event.isComposing) {
      event.preventDefault();
      back();
      send({type:"exit",exit:false});
    }
  });

  async function request(name,args) {
    const {data,error} = await rpc(name,args);
    if (error) throw error;
    return data;
  }
  function roster(id,name,post) {
    const dialog = document.getElementById(id);
    const chat = whispers.register({dialog,content:dialog,send:post,badge() {},refresh});
    let contacts = [], serial = 0;
    function sync(data) {
      serial++;
      if (id === "game-friends") contacts = data.contacts.filter(c => c.status === "friend");
      else {
        self = data.guild?.member_id;
        contacts = (data.guild?.members ?? []).filter(m => m.member_id !== self).concat(data.application_contacts ?? []);
      }
      chat.sync(contacts);
    }
    async function refresh() {
      const started = serial;
      try {
        const data = await request(name);
        if (getLease() && started === serial) sync(data);
      } catch { /* Keep the last confirmed roster until the next refresh. */ }
    }
    return {
      dialog,chat,sync,refresh,find:match => contacts.find(match),
      clear() { serial++; contacts = []; },
      async receive(match,text,messageId) {
        const started = revision;
        if (!contacts.some(match)) await refresh();
        const contact = contacts.find(match);
        if (contact && getLease() && started === revision) chat.receive(contact,text,messageId);
      },
    };
  }
  const friends = roster("game-friends","ro_friend_snapshot",
    (peer,text,id) => network?.act(peer,"message",text,id));
  const guild = roster("game-guild","ro_guild_snapshot",
    (peer,text,id) => network?.whisperGuild(self,peer,text,id));
  const townDialog = document.getElementById("town-whispers");
  const townChat = whispers.register({
    dialog:townDialog,content:townDialog,badge() {},refresh() {},
    send:(peer,text,id) => town?.post(peer,text,id),
  });
  function leaveTown() {
    if (current && current === town) {
      back();
      send({type:"exit",exit:false});
    }
    town?.close();
    town = null;
  }
  async function enterTown() {
    if (entering) return false;
    entering = true;
    const started = revision;
    try {
      const config = await fetch("./standalone-town-config.json",{redirect:"error",signal:AbortSignal.timeout(8000)});
      const {supabaseUrl,room} = await config.json();
      if (!config.ok || supabaseUrl !== officialAPI || !/^[a-z0-9-]{1,80}$/.test(room) || started !== revision) return false;
      leaveTown();
      const next = await createTownInbox({client,active:getLease,send,room,chat:townChat,
        exit:() => { back(); send({type:"exit",exit:false}); }});
      if (!getLease() || started !== revision) { next.close(); return false; }
      town = next;
      return {id:town.id,publicKey:town.publicKey};
    } finally { entering = false; }
  }
  function back() {
    const old = current;
    current = null;
    old?.chat.close();
    old?.dialog.close();
  }
  function interaction(kind,value,contact) {
    if (getLease()) send({type:"interaction",kind,value,contact});
  }
  function connect() {
    if (network || opening) return opening;
    const started = revision;
    opening = createFriendNetwork({
      request,lease:getLease,
      game:{
        scene:() => ({place:scene.place,ref:scene.ref,read:() => scene}),
        appearance:() => scene.look, profile:() => scene.profile, jobs:() => jobs,
        inspect:(name,look,profile) => interaction("inspect",{name,look,profile}),
      },
      show:display => display(), error:text => interaction("error",text),
      onParty:({request_id,handle,display_name},value) => interaction("party",value,{request_id,handle,display_name}),
      onMessage:(peer,text,id) => friends.receive(c => c.request_id === peer.request_id,text,id),
      onGuildWhisper:(peer,text,id) => guild.receive(c => peer.application_id
        ? c.application_id === peer.application_id && c.reviewer_id === peer.reviewer_id && c.presence?.id === peer.id
        : self === peer.self && c.member_id === peer.member,text,id),
    }).then(next => {
      if (!getLease() || started !== revision) next.close();
      else network = next;
    }).finally(() => { if (started === revision) opening = null; });
    return opening;
  }
  function clear() {
    revision++;
    clearTimeout(timer);
    leaveTown();
    network?.close();
    lease = network = opening = scene = self = null;
    friends.clear();
    guild.clear();
    whispers.clear();
  }
  return {
    observe(name,data) {
      if (name === "ro_cloud_release") return clear();
      if (name === "ro_cloud_claim") {
        if (lease && lease !== data?.lease_id) clear();
        lease = data?.lease_id;
        clearTimeout(timer);
        if (lease) timer = setTimeout(clear,60000);
      }
      if (!getLease()) return;
      if (name === "ro_friend_snapshot") friends.sync(data);
      if (name === "ro_guild_snapshot") guild.sync(data);
    },
    receive(payload) {
      if (getLease()) void network?.receive(payload).catch(() => {});
    },
    async action(params) {
      const {action,roster,thread,id,peer,value,reviewer} = params;
      if (action === "back") { back(); return true; }
      if (!getLease()) return false;
      if (action === "enterTown") return enterTown();
      if (action === "contact" && town && town.id === params.visit)
        return request("ro_town_contact",{p_peer:town.id,p_leave:params.leave === true});
      if (action === "leaveTown" && town && town.id === params.visit) { leaveTown(); return true; }
      if (typeof action === "string" && action.startsWith("town") && town && town.id === params.visit)
        return town.action(action,params);
      if (action === "scene") {
        const {name,look,place,profile} = params.scene;
        jobs = new Set(params.jobs);
        scene = {name,look,place,profile,ref:JSON.stringify([name,look])};
        await connect();
        await network?.sync();
        return !!network;
      }
      if (action === "open") {
        if (town && roster === townDialog.id && !current) {
          current = town;
          townDialog.show();
          town.open(thread);
          return true;
        }
        const target = roster === friends.dialog.id ? friends : roster === guild.dialog.id ? guild : null;
        const contact = target?.find(c => target.chat.id(c) === thread);
        if (!contact || current) return false;
        current = target;
        target.dialog.show();
        target.chat.open(contact);
        return true;
      }
      if (!network) return false;
      if (action === "cancelInspect") { network.cancelInspect(); return true; }
      if (action === "applicant") {
        const contact = guild.find(c => c.application_id === id && c.reviewer_id === reviewer);
        return !!self && !!contact?.presence && contact.presence.id === peer && network.inspectApplicant?.(contact);
      }
      if (action === "inspect" || action === "party") {
        const contact = friends.find(c => c.request_id === id);
        return !!contact?.presence && contact.presence.id === peer && network.act(contact,action,value);
      }
      return false;
    },
    close:clear,
  };
}
