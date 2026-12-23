import { uiText } from "./standalone-pt-br.js";
import {emblem} from "./standalone-guild-war-emblem.js";
export {emblem,guildEmblemArt} from "./standalone-guild-war-emblem.js";
// Guild data lives in the signed-in account service, never the local save.
// Town advertises invite availability separately from the guild nameplate.
export let guildService;

const errors = {
  denied:"你沒有這項權限。", changed:"會籍或邀請已變更，請確認最新名單。",
  invalid:"請檢查字數、特殊字元或重複的職稱。", already_joined:"玩家已加入公會。",
  pending:"已有入會申請或邀請，請查看待處理項目。", missing:"找不到該公會或玩家，請確認名稱或對方是否還在南門。",
  full:"公會人數已達上限。", name_taken:"這個公會名稱已有人使用。",
  name_unchanged:"請輸入與目前不同的公會名稱。", rename_cooldown:"尚未到下次可改名的時間。",
  profile_required:"請先設定玩家 ID。", metal_required:"請先至南門領取華麗金屬。",
  town_required:"請在南門連線後再領取。", transfer_required:"請先移交會長職位。",
  checked_in:"今天已簽到，明天再來吧。", level_max:"公會已達最高等級。",
  research_closed:"研發魔物尚未開放。",
  research_learned:"這項研發已完成。", research_no_points:"沒有可用的研發點。",
  level_required:"公會達到 Lv.2 後，會長才能上傳自訂會徽。",
};
const tabs = {info:"情報", members:"成員", roles:"職位", notice:"公告", research:"研發"};
const places = {select:"角色選擇", menu:"主選單", town:"普隆德拉南門", plaza:"噴泉廣場",
  battle:"單人遠征", party:"組隊戰鬥", pvp:"對戰中"};
const lastOnlineFormat = () => new Intl.DateTimeFormat(uiText("zh-TW"), {
  timeZone:"Asia/Taipei", year:"numeric", month:"2-digit", day:"2-digit",
  hour:"2-digit", minute:"2-digit", hourCycle:"h23",
});
const permissions = {invite:"招募及審核",edit:"編輯公告",kick:"移除下級",cast_skill:"施放公會技能"};
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function button(text, click, primary = false) {
  const node = el("button", text, "ro-btn small" + (primary ? " primary" : ""));
  node.type = "button";
  node.onclick = click;
  return node;
}
function row(...children) {
  const node = el("div", null, "guild-row");
  node.append(...children);
  return node;
}
function field(label, length, value = "") {
  const input = el("input");
  input.type = "text";
  input.autocomplete = "off";
  input.maxLength = length;
  input.placeholder = label;
  input.setAttribute("aria-label", label);
  input.value = value;
  return input;
}
function submitForm(input, label, run) {
  const form = el("form", null, "guild-row");
  const send = button(label, null, true);
  send.type = "submit";
  form.append(input, send);
  form.onsubmit = event => {
    event.preventDefault();
    run(input.value.trim());
  };
  return form;
}
export function appendGuildLabel(node, badge) {
  node.append(el("span", badge.name, "guild-name"));
  if (badge.title) node.append(` [${badge.title}]`);
}
export function paintGuildBadge(label, badge) {
  if (!label) return;
  label.querySelector(".guild-tag")?.remove();
  label.removeAttribute("aria-description");
  if (!badge) return;
  const tag = el("span", null, "guild-tag");
  // Fit the built-in shield's painted bounds to the 20px nameplate slot.
  const crest = emblem(badge.emblem);
  if (badge.emblemId && guildService) {
    // A background player's old presence may outlive a removed emblem.
    let shown=null;
    async function sync(refresh) {
      if (refresh && !tag.isConnected) return;
      if (!document.hidden) {
        const pixels=await guildService.publicEmblem(badge,refresh);
        if (!tag.isConnected) return;
        if (pixels!==shown) {
          tag.firstElementChild.replaceWith(pixels ? emblem(badge.emblem,pixels) : crest);
          shown=pixels;
        }
      }
      setTimeout(()=>sync(true),60000);
    }
    void sync(false);
  }
  crest.setAttribute("viewBox", "1 2 22 20");
  crest.setAttribute("preserveAspectRatio", "none");
  tag.append(crest);
  appendGuildLabel(tag, badge);
  tag.title = tag.textContent;
  label.append(tag);
  label.setAttribute("aria-description", tag.textContent);
}
export function guildCommand(text) {
  const match = /^\/guild(?:\s+"([^"]*)")?$/i.exec(text.trim());
  return match ? match[1] ?? "" : null;
}

export function installGuilds({getClient, getPublicClient, getOwner, whispers, ready, openAccount, sendWhisper, inspectApplicant, game}) {
  const dialog = document.getElementById("game-guild");
  const content = dialog.querySelector("#guild-content");
  const nav = dialog.querySelector("#guild-tabs");
  const status = dialog.querySelector("#guild-status");
  const refresh = dialog.querySelector("#guild-refresh");
  let war, openingWar=false;
  let data, town, version = 0, reading = 0, writing = false, pending = false;
  let tab = "info", proposed = "", unread = false, timer;
  let directorySort = "level", directoryPage = 1, createFirst = false;
  const guild = () => data?.guild;
  const rights = () => guild()?.roles[guild().rank];
  // Only the public nameplate can outlive a play lease, and only during
  // this account's current visit. Chat, permissions and invites use live data.
  let idleBadge;
  const badge = () => {
    if (guild()) return {name:guild().name, emblem:guild().emblem, title:rights().title,
      ...(guild().emblem_id ? {emblemId:guild().emblem_id} : {})};
    if (town && idleBadge && idleBadge.owner === getOwner()) return idleBadge.value;
  };
  // Resolve references only through the account service. Never render pixels
  // supplied by other players in town presence. Group simultaneous arrivals.
  const pendingArt = new Map();
  let artTimer;
  async function fetchArt() {
    const batch = [...pendingArt].slice(0,100);
    for (const [id] of batch) pendingArt.delete(id);
    artTimer = pendingArt.size ? setTimeout(fetchArt,250) : null;
    let designs;
    try {
      const client = await getPublicClient();
      const {data} = await client.rpc("ro_guild_emblems",{p_ids:batch.map(([id])=>id)});
      designs=data;
    } catch { /* Keep the built-in design when offline. */ }
    for (const [id,listeners] of batch) {
      for (const resolve of listeners) resolve(designs?.[id]);
    }
  }
  async function publicEmblem({name,emblemId},refresh=false) {
    if (!refresh && emblemId && guild()?.emblem_id===emblemId && guild().name===name) return guild().pixels;
    const design=await new Promise(resolve=>{
      if (!pendingArt.has(emblemId)) pendingArt.set(emblemId,[]);
      pendingArt.get(emblemId).push(resolve);
      artTimer ??= setTimeout(fetchArt,80);
    });
    return design?.name===name ? design.pixels : null;
  }
  // Wait for confirmed non-membership before accepting invitations.
  const canReceiveInvites = () => data?.guild === null && ready();

  function message(text = "", error = false) {
    status.textContent = text;
    status.toggleAttribute("data-error", error);
  }
  const chat=whispers.register({
    dialog,content,refresh:()=>load(true),
    send:(member,value,messageId)=>sendWhisper(guild()?.member_id,member,value,messageId),
    badge() {
      const attention=chat.unread() || !!data?.requests.some(r=>r.application===!!guild());
      for (const node of document.querySelectorAll("[data-open-guild]")) node.toggleAttribute("data-unread",attention);
      nav.querySelector('[data-page="members"]')?.toggleAttribute("data-unread",attention);
    },
  });
  const indicators=chat.update;
  function findMember(id) {
    return guild()?.members.find(m => m.member_id===id);
  }
  function applicationContact(peer) {
    return data?.application_contacts?.find(c=>c.application_id===peer.application_id && c.reviewer_id===peer.reviewer_id);
  }
  const applicationInbox=[];
  function deliverApplication(peer,text,messageId) {
    const contact=applicationContact(peer);
    if (contact?.presence?.id!==peer.id) return false;
    chat.receive(contact,text,messageId);
    return true;
  }
  async function receiveWhisper(peer,text,messageId) {
    if (!peer || !ready()) return;
    if (peer.application_id) {
      // A first message can arrive before the contact is visible, including
      // during a write. Wait for a snapshot started after the delivery.
      if (!deliverApplication(peer,text,messageId)) {
        applicationInbox.push({peer,text,messageId});
        if (applicationInbox.length>100) applicationInbox.shift();
        receive("application");
      }
      return;
    }
    const started=version;
    if (guild()?.member_id!==peer.self || !findMember(peer.member)?.presence) await load();
    if (started!==version || !ready() || guild()?.member_id!==peer.self) return;
    const member=findMember(peer.member);
    if (member) chat.receive(member,text,messageId);
  }
  function reset({keepTownBadge = false} = {}) {
    applicationInbox.length=0;
    chat.sync([]);
    const visible = keepTownBadge && town && getOwner() && badge();
    idleBadge = visible ? {owner:getOwner(), value:visible} : undefined;
    war?.close();
    version++;
    reading++;
    clearTimeout(timer);
    timer = null;
    content.inert = nav.inert = refresh.disabled = false;
    data = undefined;
    pending = writing = unread = false;
    proposed = "";
    town?.syncGuild(null);
    if (dialog.open) dialog.close();
    content.replaceChildren();
    nav.replaceChildren();
    message();
    indicators();
    town?.refresh();
  }
  function failure(error) {
    if (["PT429","PT422"].includes(error?.code)) return uiText("操作太快，請稍候再試。");
    if (error?.code === "42501") return uiText("遊玩權限已變更，請重新登入。");
    if (error?.code === "PGRST202") return uiText("此伺服器尚未開放公會。");
    return uiText("無法連線至公會服務，請重新整理。");
  }
  async function rpc(name, args) {
    const response = await getClient().rpc(name, args);
    if (response.error) throw response.error;
    return response.data;
  }
  async function load(force = false, afterWrite = false) {
    if (!getOwner() || !ready()) return;
    if (writing && !afterWrite) { pending = true; return; }
    const read = ++reading;
    const waiting=applicationInbox.length;
    try {
      const next = await rpc("ro_guild_snapshot");
      if (reading !== read || !ready()) return;
      const switched = guild()?.member_id !== next.guild?.member_id;
      const leaderChanged = (guild()?.rank===0) !== (next.guild?.rank===0);
      const oldBadge = badge();
      const wasRecruitable = canReceiveInvites(), couldInvite = rights()?.invite;
      const changed = JSON.stringify(data) !== JSON.stringify(next);
      if (switched) {
        war?.close();
        chat.sync([]);
        tab = "info";
        unread = false;
      }
      data = next;
      const members=guild()?.members.filter(member=>member.member_id!==guild().member_id) ?? [];
      chat.sync(members.concat(data.application_contacts ?? []));
      for (const {peer,text,messageId} of applicationInbox.splice(0,waiting)) deliverApplication(peer,text,messageId);
      // A confirmed snapshot, including no membership, supersedes the badge.
      idleBadge = undefined;
      if (town) {
        town.syncGuild(guild(), data.player_id, unread);
        unread = false;
      }
      if (wasRecruitable !== canReceiveInvites() || couldInvite !== rights()?.invite ||
          JSON.stringify(oldBadge) !== JSON.stringify(badge())) town?.refresh();
      if (dialog.open && (force || switched || changed)) {
        const editing = content.contains(document.activeElement) && !document.activeElement.closest(".guild-directory-header,.guild-directory,.guild-application,.guild-application-reply");
        if (force || switched || (tab==="info" && leaderChanged) || (tab==="research" || !editing) && !content.querySelector("[data-dirty]")) {
          render();
        } else {
          // A settlement can arrive while a guild form has unsaved edits.
          const merit=content.querySelector(".guild-merit");
          if(merit&&guild()?.war_merit)merit.replaceWith(meritInfo(guild().war_merit));
        }
      }
      indicators();
    } catch (error) {
      if (reading !== read) return;
      if (error?.code === "42501") reset({keepTownBadge:true});
      else if (dialog.open) {
        if (!data) content.replaceChildren();
        message(failure(error), true);
      }
    }
  }
  function receive(kind) {
    if (kind === "chat" && !town) {
      unread = true;
      return;
    }
    if (timer) return;
    timer = setTimeout(() => { timer = null; void load(); }, 250);
  }
  async function act(action, args = {}, success = "", after) {
    if (writing) return;
    if (!getOwner() || !ready()) return message(uiText("請等待雲端同步完成。"),true);
    const started = version;
    reading++;
    writing = true;
    content.inert = nav.inert = true;
    refresh.disabled = true;
    message(uiText("處理中…"));
    try {
      const result = await rpc("ro_guild_action", {p_action:action, p_data:{member_id:guild()?.member_id,...args}});
      if (started !== version) return;
      if (result === "ok") {
        after?.();
        message(success);
      } else {
        const reason = action==="create" && result==="name_taken" ? uiText("這個公會名稱已有人使用，華麗金屬已保留。") : uiText(errors[result]);
        message(reason ?? uiText("操作未完成，請重新整理。"), true);
        const staleListing = action==="apply" && ["full","pending","missing"].includes(result);
        if (action!=="research" && !staleListing && !["changed","denied","already_joined","checked_in","level_max","level_required","rename_cooldown"].includes(result)) return;
      }
      // A concurrent broadcast must not supersede the post-write refresh.
      await load(true,true);
    } catch (error) {
      if (started === version) message(failure(error), true);
    } finally {
      if (started === version) {
        writing = false;
        content.inert = nav.inert = false;
        refresh.disabled = false;
        if (pending) { pending = false; receive("refresh"); }
      }
    }
  }
  function confirmAction(prompt, label, action) {
    const box = el("div", null, "guild-confirm");
    const cancel = button(uiText("取消"), () => { message(); render(); });
    box.append(el("p", prompt), row(cancel, button(label, action, true)));
    box.dataset.dirty = "";
    content.replaceChildren(box);
    message();
    cancel.focus();
  }
  function picker(initial, save, pixels) {
    const box = el("div", null, "guild-picker");
    const unlocked=guild()?.level>=2;
    if (!unlocked) pixels=undefined;
    let selected = initial, custom = !!pixels;
    const preview = button("", () => { custom=true; box.dataset.dirty=""; update(); });
    preview.setAttribute("aria-label",uiText("自訂會徽"));
    const choices = el("div", null, "guild-choices");
    const submit = save(() => ({emblem:selected, ...(custom ? {pixels} : {})}));
    const update = () => {
      for (const node of choices.children) node.setAttribute("aria-pressed", String(!custom && Number(node.dataset.emblem) === selected));
      if (guild()) {
        submit.textContent=custom ? uiText("送出審核") : uiText("儲存會徽");
        submit.disabled=custom && pixels===guild().pixels;
      }
      preview.hidden = !pixels;
      preview.setAttribute("aria-pressed",String(custom));
      if (pixels) preview.replaceChildren(emblem(selected,pixels),uiText("自訂會徽"));
    };
    for (let slot=0; slot<20; slot++) {
      const i=(slot%5)*4+Math.floor(slot/5);
      const pick = button("", () => { selected=i; custom=false; box.dataset.dirty=""; update(); });
      pick.dataset.emblem=String(i);
      const icon = emblem(i);
      pick.setAttribute("aria-label",icon.getAttribute("aria-label"));
      pick.append(icon);
      choices.append(pick);
    }
    update();
    if (unlocked && data.custom_emblems) {
      const input=el("input"), hint=el("small",uiText("PNG、JPG、WebP 或 BMP，最大 5 MB。"));
      const upload=button(uiText("上傳圖片"),()=>input.click());
      const error=el("small");
      error.setAttribute("role","alert");
      error.hidden=input.hidden=true;
      input.type="file";
      input.accept="image/png,image/jpeg,image/webp,image/bmp,.bmp";
      input.onchange=async ()=>{
        const [file]=input.files;
        if (!file) return;
        input.value="";
        upload.disabled=error.hidden=true;
        try {
          const {cropGuildEmblem}=await import("./standalone-guild-emblem-editor.js");
          await cropGuildEmblem(box,file,value=>{
            pixels=value;
            custom=true;
            box.dataset.dirty="";
            update();
          });
        } catch (e) {
          error.hidden=false;
          error.textContent=e instanceof TypeError ? uiText("無法載入會徽編輯器，請再試一次。") : e.message;
        } finally { upload.disabled=false; }
      };
      const source=row(preview,upload,hint,input,error);
      source.classList.add("guild-custom-choice");
      box.append(source);
    }
    if (!unlocked) box.append(el("small",uiText("可選用內建會徽。公會達到 Lv.2 後可上傳自訂會徽。")));
    else if (data.custom_emblems) box.append(el("small",uiText("自訂圖通過審核後才會公開。儲存內建圖會立即換圖並取消送審。")));
    box.append(choices,submit);
    return box;
  }
  function appendPlayerName(node, player, self = false) {
    node.append(el("bdi",player.display_name || player.handle));
    if (self) node.append(uiText("（你）"));
    if (player.display_name) node.append(el("small","ID · "+player.handle,"fr-handle"));
  }
  function applicationWhisper(contact) {
    const talk=button(uiText("密語"),()=>chat.open(contact));
    if (contact) talk.dataset.whisper=chat.id(contact);
    talk.disabled=!contact || (!contact.presence && !chat.has(contact));
    if (talk.disabled) talk.title=contact ? uiText("對方已離線") : uiText("伺服器尚未開放申請密語");
    return talk;
  }
  async function viewApplicant(contact,trigger) {
    const started=version;
    trigger.disabled=true;
    trigger.textContent=uiText("讀取中");
    let gear;
    try {
      gear=await inspectApplicant(contact);
    } catch { /* A changed application or lease can reject the request. */ }
    if (started!==version || !dialog.open || !trigger.isConnected) return;
    trigger.disabled=false;
    trigger.textContent=uiText("查看");
    if (writing || dialog.classList.contains("in-whisper")) return;
    const live=applicationContact(contact)?.presence;
    if (!gear || !ready() || live?.id!==contact.presence.id || gear.name!==live.name) {
      message(uiText("無法取得裝備，請確認對方仍在線且申請尚未結束。"),true);
      void load(true);
      return;
    }
    const scroll=content.scrollTop;
    dialog.close();
    game.inspect(gear.name,gear.look,gear.profile,()=>{
      if (started!==version || !ready() || dialog.open || !guild()) return;
      open();
      tab="members";
      render();
      content.scrollTop=scroll;
    });
  }
  function requests() {
    if (!data.requests.length) return;
    content.append(el("h3", uiText("申請與邀請")));
    const guildSide = !!guild();
    for (const req of data.requests) {
      const incoming = req.application === guildSide;
      const contacts=data.application_contacts?.filter(c=>c.application_id===req.id) ?? [];
      const line = row();
      if (guildSide) {
        const name = el("strong");
        appendPlayerName(name,req);
        line.append(name);
      } else {
        line.append(emblem(req.emblem,req.pixels),el("strong",req.name));
      }
      line.append(el("small",req.application ? uiText("申請入會") : uiText("入會邀請")));
      let actions=line;
      if (guildSide && incoming) {
        const [contact]=contacts;
        const inspect=button(uiText("查看"),()=>viewApplicant(contact,inspect));
        inspect.disabled=!contact?.presence?.name;
        inspect.title=!contact ? uiText("伺服器尚未開放查看裝備") : !contact.presence ? uiText("對方已離線")
          : !contact.presence.name ? uiText("對方尚未選擇角色") : uiText("查看裝備");
        line.classList.add("guild-application");
        actions=el("div",null,"guild-application-actions");
        actions.append(applicationWhisper(contact),inspect);
        line.append(actions);
      }
      if (incoming) actions.append(button(uiText("接受"), () => act("accept",{request:req.id},uiText("已接受。")),true),
        button(uiText("拒絕"), () => act("decline",{request:req.id},uiText("已拒絕。"))));
      else line.append(button(uiText("撤回"), () => act("cancel",{request:req.id},uiText("已撤回。"))));
      content.append(line);
      if (!guildSide) for (const contact of contacts) {
        const name=el("strong");
        appendPlayerName(name,contact);
        const reply=row(name,applicationWhisper(contact));
        reply.classList.add("guild-application-reply");
        content.append(reply);
      }
    }
  }
  function applyToGuild(value) {
    return act("apply",{value},uiText("已送出申請。"));
  }
  function directoryEntry(g) {
    const request = data.requests.find(r=>r.name===g.name);
    let state = g.member_count>=g.capacity ? uiText("已滿員") : "";
    if (request) state = request.application ? uiText("已申請") : uiText("已受邀");
    const apply = button(state || uiText("申請入會"),()=>applyToGuild(g.name),!state);
    apply.disabled = !!state;
    const info = el("div");
    info.append(el("strong",g.name),el("small","Lv."+g.level+"　"+g.member_count+" / "+g.capacity+uiText(" 人")));
    const entry = el("div",null,"guild-list-entry");
    entry.setAttribute("role","group");
    entry.setAttribute("aria-label",g.name);
    entry.append(emblem(g.emblem,g.pixels),info,apply);
    return entry;
  }
  function renderDirectory() {
    const header = row(el("h3",uiText("加入公會")));
    header.classList.add("guild-directory-header");
    const list = el("section",null,"guild-directory");
    list.setAttribute("aria-label",uiText("公會列表"));
    list.setAttribute("aria-live","polite");
    const sorts = row();
    sorts.setAttribute("role","group");
    sorts.setAttribute("aria-label",uiText("公會排序"));
    for (const [key,label] of [["level",uiText("公會等級 ↓")],["newest",uiText("最新成立")]]) {
      const pick = button(label, () => {
        if (directorySort===key) return;
        directorySort=key;
        void showPage(1);
      });
      pick.dataset.sort=key;
      sorts.append(pick);
    }
    header.append(sorts);
    content.append(header,list);

    async function showPage(page) {
      directoryPage=page;
      for (const pick of sorts.children) {
        const active=pick.dataset.sort===directorySort;
        pick.classList.toggle("primary",active);
        pick.setAttribute("aria-pressed",String(active));
      }
      const loading=el("small",uiText("正在讀取公會列表…"));
      if (list.childElementCount) loading.style.minHeight=list.offsetHeight+"px";
      list.replaceChildren(loading);
      try {
        const result=await rpc("ro_guild_directory",{p_sort:directorySort,p_page:page});
        // Sorting, refreshing or leaving this view detaches the previous request's placeholder.
        if (!loading.isConnected || !dialog.open || !ready()) return;
        directoryPage=result.page;
        const rows=el("div",null,"guild-list");
        for (const g of result.items) rows.append(directoryEntry(g));
        list.replaceChildren(result.items.length ? rows : el("small",uiText("目前還沒有公會。")));
        if (result.pages>1) {
          const prev=button(uiText("上一頁"),()=>showPage(result.page-1));
          const next=button(uiText("下一頁"),()=>showPage(result.page+1));
          prev.disabled=result.page===1;
          next.disabled=result.page===result.pages;
          list.append(row(prev,el("small",uiText("第 ")+result.page+" / "+result.pages+uiText(" 頁")),next));
        }
      } catch (error) {
        if (!loading.isConnected) return;
        if (error?.code==="PGRST202") {
          sorts.remove();
          list.replaceChildren(el("small",uiText("尚未開放公會列表，可輸入完整公會名稱申請。")));
        } else list.replaceChildren(el("small",failure(error)));
      }
    }
    void showPage(directoryPage);
  }
  function renderEntry() {
    requests();
    // Keep the founding form in view after /guild "name" or the tutorial.
    if (createFirst) renderCreation();
    renderDirectory();
    const find = field(uiText("完整公會名稱"),16);
    find.required = true;
    content.append(submitForm(find,uiText("申請加入"),applyToGuild));
    if (!createFirst) renderCreation();
  }
  function renderCreation() {
    content.append(el("h3",uiText("創立公會")));
    const metal = row(el("strong",uiText("華麗金屬 × ") + Number(data.metal)));
    metal.classList.add("guild-metal");
    content.append(metal);
    if (!data.metal) {
      content.append(el("p",uiText("在普隆德拉南門開啟「公會」，完成創會教學即可領取一枚。加入別人的公會不需要材料。")));
      if (town) metal.append(button(uiText("創會教學"), () => confirmAction(
        uiText("全帳號的角色共用一席。創會消耗一枚華麗金屬，會長離會前須先移交職位。僅剩會長時才能解散公會。"),
        uiText("完成並領取"), () => act("claim",{contact:town?.contact()},uiText("已領取華麗金屬。"),()=>{createFirst=true;})),true));
      return;
    }
    const name = field(uiText("公會名稱（2–16 字）"),16,proposed);
    name.required = true;
    name.minLength = 2;
    name.oninput = () => { proposed = name.value; };
    content.append(el("p",uiText("挑選會徽並輸入公會名稱。創會後全帳號共用會籍。")));
    content.append(picker(0, selected => submitForm(name, uiText("建立公會"), value => {
      if (value.length<2) return message(uiText(errors.invalid),true);
      const {emblem}=selected();
      confirmAction(uiText("消耗一枚華麗金屬，創立「")+value+uiText("」？"), uiText("確認創立"),
        () => act("create",{value,emblem},uiText("公會成立！"),() => { proposed=""; createFirst=false; }));
    })));
  }
  async function openWar() {
    if (openingWar || war || !ready()) return;
    const member = guild()?.member_id;
    const available = () => member && member===guild()?.member_id && ready() && dialog.open &&
      !town?.busy() && town?.warParty()!==null && ["select","town","plaza"].includes(game.scene().place);
    if (!available()) return message(uiText("請取消配對，並確認一般隊伍全員在線、同屬一個公會。"),true);
    const character = game.scene().read();
    if (!character) return message(uiText("請先選擇出戰角色。"),true);
    openingWar = true;
    message(uiText("正在開啟戰前準備…"));
    try {
      const {openGuildWar} = await import("./standalone-guild-war.js");
      if (!available()) return message(uiText("狀態已變更，請重新開啟公會戰。"),true);
      message();
      town?.stop();
      war = openGuildWar({
        profile:{name:character.name,look:game.war.appearance(character)}, guild:guild().name,member,
        getMerit:()=>guild()?.war_merit,
        native:game.war, emblem, current:{talents:character.talents,spec:character.spec,
          advancedJob:character.advancedJob,secondarySpec:character.secondarySpec},
        getParty:()=>town?.busy()?null:town?.warParty(),
        takeParty:()=>town?.takeWarParty(),
        ticket:async()=>member===guild()?.member_id && ready() ? rpc("ro_guild_war_pass") : null,
        suspend:()=>dialog.close(),
        resume:()=>{
          if(member!==guild()?.member_id||!ready())return false;
          open();
          return true;
        },
        onClose:()=>{war=undefined;}
      });
    } catch { message(uiText("無法載入公會戰，請稍後再試。"),true); }
    finally { openingWar=false; }
  }

  function guildProgress(g) {
    const box=el("div",null,"guild-progress");
    // Older account servers still award one level per 50 XP.
    const thresholds=g.xp_thresholds??[0,50,100,150,200,250];
    const max=g.level>=thresholds.length;
    const start=thresholds[g.level-1];
    const required=max?1:thresholds[g.level]-start;
    const current=max?required:g.xp-start;
    const level=el("div",null,"guild-level");
    level.append(el("b",uiText("公會 Lv.")+g.level));
    const label=row(level,el("span",max?uiText("已達最高等級"):current+" / "+required+" EXP"));
    const bar=el("progress");
    bar.max=required;
    bar.value=current;
    bar.setAttribute("aria-label",uiText("公會升級進度"));
    const meter=el("div");
    meter.append(label,bar);
    box.append(meter);
    if (!max) {
      const check=button(g.checked_in?uiText("今日已簽到"):uiText("簽到 +5"),()=>act("check_in",{},uiText("簽到成功，已增加公會經驗。")),!g.checked_in);
      check.disabled=g.checked_in;
      check.title=uiText("每個帳號每天可簽到一次，台灣時間午夜重置。");
      box.append(check);
    }
    const tip=el("small",g.level<2
      ? uiText("再 ")+(required-current)+uiText(" EXP 解鎖自訂會徽")+(g.saved_emblem?uiText("，升級後自動恢復原圖。"):g.saved_submission?uiText("，已保留送審紀錄。"):uiText("。"))
      : data.custom_emblems ? uiText("已解鎖自訂會徽，會長可上傳圖片送審。") : uiText("已達自訂會徽等級，暫未開放審核。"));
    tip.className="guild-unlock";
    box.append(tip);
    if (!max) {
      const sources=el("dl");
      sources.id="guild-xp-sources";
      sources.hidden=true;
      const expedition=el("dt",uiText("遠征通關"));
      expedition.append(el("small",uiText("今日 ")+(g.expeditions_today??0)+uiText(" / 5 次")));
      sources.append(el("dt",uiText("每日簽到")),el("dd","+5"),expedition,el("dd","+1"),
        el("dt",uiText("公會戰每次攻佔")),el("dd","+10"),el("dt",uiText("擊殺敵方玩家")),el("dd","+1"));
      const help=el("button","!","guild-xp-help");
      help.type="button";
      help.title=uiText("公會經驗來源");
      help.setAttribute("aria-label",help.title);
      help.setAttribute("aria-controls",sources.id);
      help.setAttribute("aria-expanded","false");
      help.onclick=()=>{
        sources.hidden=!sources.hidden;
        help.setAttribute("aria-expanded",String(!sources.hidden));
      };
      help.onkeydown=event=>{
        if (event.key==="Escape" && !sources.hidden) {
          event.preventDefault();
          help.click();
        }
      };
      level.append(help);
      box.append(sources);
    }
    return box;
  }
  function meritInfo({available,total}){
    const merit=el("div",null,"guild-merit");
    merit.append(el("strong",uiText("可用戰功 ")+available.toLocaleString(uiText("zh-TW"))),
      el("small",uiText("累積戰功 ")+total.toLocaleString(uiText("zh-TW"))));
    return merit;
  }
  function renderRename(g) {
    if (g.rename_available_at) {
      const next = new Date(g.rename_available_at).toLocaleString(uiText("zh-TW"),{
        timeZone:"Asia/Taipei",hourCycle:"h23",dateStyle:"short",timeStyle:"medium",
      });
      content.append(el("small",uiText("下次可改名時間　")+next+uiText("（台灣時間）")));
      return;
    }
    const rename = el("details",null,"guild-rename");
    const name = field(uiText("新公會名稱（2–16 字）"),16);
    name.required = true;
    name.minLength = 2;
    rename.append(el("summary",uiText("公會改名")),el("small",uiText("每 5 天可免費改名一次，所有公會進度都會保留。")),
      submitForm(name,uiText("改名"),value => {
        if ([...value].length<2) return message(uiText("公會名稱需為 2–16 字。"),true);
        if (value===g.name) return message(uiText(errors.name_unchanged),true);
        confirmAction(uiText("將「")+g.name+uiText("」改為「")+value+uiText("」？原名稱會立即釋出，5 天後才能再次改名。"),uiText("確認改名"),
          () => act("rename",{value},uiText("公會已改名為「")+value+uiText("」。")));
      }));
    content.append(rename);
  }
  function renderInfo(g) {
    const info = el("div",null,"guild-identity");
    const leader = g.members.find(m => m.rank===0);
    info.append(el("h3",g.name), el("p",uiText("會長　")+leader.handle,"guild-leader"),
      el("span",g.members.length+" / "+(g.research?.capacity??12)+uiText(" 人"),"guild-count"),
      el("small",uiText("我的職位　")+rights().title,"guild-title"),
      el("small",uiText("在線 ")+g.members.filter(m => m.online).length+uiText(" 人"),"guild-online-count"));
    const heading = row(emblem(g.emblem,g.pixels),info);
    heading.classList.add("guild-heading");
    content.append(heading);
    if (g.level) content.append(guildProgress(g));
    if (game?.war) {
      // Warm the dialog modules while the player reads guild info.
      void import("./standalone-guild-war.js").catch(()=>{});
      const actions=el("div",null,"guild-war-entry");
      if(g.war_merit)actions.append(meritInfo(g.war_merit));
      const entry=button(uiText("公會戰"),openWar,true);
      entry.id="guild-war-open";
      entry.title=uiText("公會戰 · 普隆德拉");
      actions.append(entry);
      heading.append(actions);
    }
    if (g.rank===0) {
      if (g.removal_reason) {
        const notice=el("div",null,"guild-notice");
        notice.append(el("strong",uiText("自訂會徽已下架")),el("p",g.removal_reason));
        content.append(notice);
      }
      if (g.submission) {
        const {pixels,rejection}=g.submission;
        const state=row(emblem(g.emblem,pixels),el("strong",rejection ? uiText("會徽已退回") : uiText("會徽審核中")));
        state.classList.add("guild-notice");
        if (rejection) state.append(el("p",rejection));
        content.append(state);
      }
      const change = el("details");
      change.append(el("summary",uiText("更換會徽")),picker(g.emblem, selected => button("",()=>{
        const design=selected();
        return act("emblem",design,design.pixels ? uiText("已送審，通過前保留原會徽。") : uiText("已更新會徽。"));
      },true),g.pixels));
      content.append(change);
      if (g.rename_available_at!==undefined) renderRename(g);
      if (g.members.length===1) {
        const remove = el("details"), name=field(uiText("輸入完整公會名稱"),16);
        name.required = true;
        remove.append(el("summary",uiText("解散公會")),submitForm(name,uiText("解散"),value =>
          confirmAction(uiText("確認解散「")+g.name+uiText("」？公會與頻道紀錄將永久刪除。"),uiText("確認解散"),
            () => act("dissolve",{value},uiText("已解散公會。")))));
        content.append(remove);
      } else content.append(el("small",uiText("可在「成員」移交會長。僅剩自己時才可解散。")));
    } else content.append(button(uiText("退出公會"),()=>confirmAction(uiText("確定要離開「")+g.name+uiText("」？"),uiText("確認退出"),
      () => act("leave",{},uiText("已退出公會。")))));
  }
  function renderMembers(g) {
    if (rights().invite) {
      const id = field(uiText("玩家 ID"),20);
      id.required=true;
      id.pattern="[A-Za-z0-9_]{3,20}";
      content.append(submitForm(id,uiText("邀請入會"),value=>act("invite",{value},uiText("已送出公會邀請。"))));
      requests();
    }
    const online=g.members.filter(m=>m.online).length;
    const roster = el("div",null,"guild-roster");
    content.append(el("h3",uiText("公會成員　")+g.members.length+" / "+(g.research?.capacity??12)+uiText(" · 在線 ")+online),roster);
    for (const member of g.members) {
      const target = member.member_id;
      const title = g.roles[member.rank].title;
      const self = target===g.member_id;
      const line = el("div",null,"guild-member fr-row"+(member.online?" on":""));
      const header = el(self?"div":"summary",null,"guild-member-info");
      const name = el("b");
      const identity = el("span",null,"guild-member-name");
      identity.append(name,el("span",title,"guild-rank"));
      header.append(el("i",null,"fr-dot"),identity);
      roster.append(line);
      if (self) {
        appendPlayerName(name,member,true);
        line.append(header);
        continue;
      }
      name.append(el("bdi",member.display_name || member.handle));
      const manage = member.rank>g.rank && (g.rank===0 || rights().kick);
      const menu = el("details");
      header.title = manage ? uiText("成員資料與管理") : uiText("成員資料");
      menu.append(header,el("small",uiText("玩家 ID · ")+member.handle));
      line.append(menu);
      const live = member.presence;
      const last = member.last_character ? uiText("上次遊玩 · ")+member.last_character : uiText("尚無遊玩紀錄");
      const where = el("small",null,"fr-where");
      const at = Date.parse(member.last_online_at);
      if (member.online) {
        where.textContent = [uiText("在線"),live?.name,uiText(places[live?.place]),!live?.name && member.last_character && last]
          .filter(Boolean).join(" · ");
      } else if (Number.isFinite(at)) {
        const time = el("time",uiText("上次上線 ")+lastOnlineFormat().format(at));
        time.dateTime = member.last_online_at;
        time.title = uiText("台灣時間");
        where.append(time);
        if ("last_character" in member) menu.append(el("small",last));
      } else {
        where.textContent = "last_character" in member ? uiText("離線 · ")+last : uiText("離線");
      }
      header.append(where);
      const hasHistory=chat.has(member);
      if ("presence" in member || hasHistory) {
        const talk=button(uiText("密語"),()=>chat.open(member));
        if (!live && hasHistory) talk.title=talk.ariaLabel=uiText("查看密語");
        talk.dataset.whisper=chat.id(member);
        talk.disabled=!live && !hasHistory;
        if (talk.disabled) talk.title=member.online?uiText("對方尚未連上密語服務"):uiText("對方已離線");
        line.append(talk);
      }
      if (manage) {
        const actions = row();
        if (g.rank===0) {
          const select = el("select");
          select.setAttribute("aria-label",member.handle+uiText(" 的職位"));
          for (const role of g.roles.slice(1)) select.add(new Option(role.title,role.rank,false,role.rank===member.rank));
          menu.append(row(select,button(uiText("指派"),()=>act("assign",{target,rank:Number(select.value)},uiText("職位已更新。")))));
          actions.append(button(uiText("移交會長"),()=>confirmAction(uiText("將會長移交給 ")+member.handle+uiText("？你將接任對方的職位。"),uiText("確認移交"),
            ()=>act("transfer",{target},uiText("已移交會長。")))));
        }
        if (rights().kick) actions.append(button(uiText("移除"),()=>confirmAction(uiText("將 ")+member.handle+uiText(" 移出公會？"),uiText("確認移除"),
          ()=>act("kick",{target},uiText("已移除成員。")))));
        menu.append(actions);
      }
    }
  }
  function renderRoles(g) {
    content.append(el("p",uiText("依序由高至低。會長保有全部權限，只有會長能指派職位與移交。")));
    for (const role of g.roles) {
      const box = el("div",null,"guild-role");
      const title = field(uiText("職稱 ")+(role.rank+1),12,role.title);
      title.required = true;
      title.readOnly = g.rank!==0;
      const options = row();
      const flags = {};
      for (const [key,source] of Object.entries(permissions)) {
        const text = uiText(source);
        if (key==="cast_skill" && !g.research) continue;
        const label = el("label"), checkbox = el("input");
        checkbox.type="checkbox";
        checkbox.checked=role.rank===0 || role[key];
        checkbox.disabled=g.rank!==0 || role.rank===0 || key==="kick" && role.rank===3;
        flags[key]=checkbox;
        label.append(checkbox,text);
        options.append(label);
      }
      if (g.rank===0) box.append(submitForm(title,uiText("儲存"),value=>act("role",{rank:role.rank,value,
        ...Object.fromEntries(Object.entries(flags).map(([key,input])=>[key,input.checked]))},uiText("已儲存職稱與權限。"))));
      else box.append(el("strong",role.title));
      box.append(options);
      content.append(box);
    }
  }
  let selectedTech="expand";
  function renderResearch(g) {
    const {points,ranks,capacity,guardian_open}=g.research;
    const leader=g.rank===0;
    const skills={
      expand:{name:uiText("擴編"),icon:"extension",max:4,description:uiText("每級增加 1 名公會成員名額。目前上限 ")+capacity+uiText(" 人。")},
      recall:{name:uiText("緊急呼叫"),icon:"emergencycall",description:uiText("使戰場內所有陣亡的公會成員立即原地復活。")},
      guardian:{name:uiText("研發魔物"),icon:"guardresearch",closed:!guardian_open,
        description:uiText("佔領時隨機召喚 1 隻守城 MVP。公會成員免受牠的攻擊與技能效果影響。")},
      crystal_hp:{name:uiText("水晶生命"),icon:"guardup",crystal:true,bonus:uiText("生命 +10%"),
        description:uiText("華麗金屬最大生命增加 10%，每次回血比例不變。")},
      crystal_regen:{name:uiText("水晶回復"),icon:"regeneration",crystal:true,bonus:uiText("回復 +1%"),
        description:uiText("華麗金屬每次多回復最大生命的 1%，預設由 1% 提至 2%。回血間隔不變。")},
    };
    const tree=el("div",null,"tree-col active guild-research");
    const head=el("div",null,"tree-head");
    head.append(emblem(g.emblem,g.pixels),el("b",uiText("公會研發樹")),el("span","Lv."+g.level,"spec-tag"),
      el("span",uiText("可用 ")+points+uiText(" 點"),"pts"));
    const board=el("div",null,"tree-board");
    const fork=el("div",null,"tree-board guild-crystal");
    fork.setAttribute("role","group");
    fork.setAttribute("aria-label",uiText("水晶強化，兩項皆可研發"));
    const plus=el("span","＋","guild-crystal-plus");
    plus.setAttribute("aria-hidden","true");
    fork.append(el("b",uiText("水晶強化"),"guild-crystal-title"),plus);
    const detail=el("div",null,"guild-tech-detail");
    detail.setAttribute("aria-live","polite");
    function select(id) {
      selectedTech=id;
      for (const node of tree.querySelectorAll(".talent")) {
        const active=node.dataset.node===id;
        node.classList.toggle("picked",active);
        node.setAttribute("aria-pressed",String(active));
      }
      const {name,max=1,description,crystal}=skills[id];
      const rank=ranks[id];
      const label=rank===max?uiText("已滿級"):!leader?uiText("僅會長可研發"):g.level<3?uiText("Lv.3 開放"):points?uiText("研發 1 點"):uiText("點數不足");
      const action=button(label,()=>confirmAction(uiText("花費 1 點研發「")+name+uiText("」至 Lv.")+(rank+1)+uiText("？確認後無法退點。"),
        uiText("確認研發"),()=>act("research",{node:id,rank:rank+1,member_id:g.member_id},uiText("已研發「")+name+uiText("」。"))),true);
      action.disabled=!leader||rank===max||!points;
      detail.replaceChildren(row(el("strong",name+"　"+rank+"/"+max),action),el("p",description));
      if (crystal) detail.append(el("small",uiText("兩項各需 1 點，佔領時效果可疊加。")));
      if (id==="recall" || id==="guardian")
        detail.append(el("small",uiText("會長或獲授權的職位可在「戰況」施放，全會每場共用 1 次。")));
    }
    for (const [id,skill] of Object.entries(skills)) {
      const {name,icon,max=1,description,crystal,closed,bonus}=skill;
      const rank=ranks[id];
      const status=closed?uiText("尚未開放"):rank+"/"+max;
      const node=el("button",null,"talent "+(rank===max?"maxed":rank?"some":points?"can":""));
      node.type="button";
      node.dataset.node=id;
      node.disabled=!!closed;
      node.title=node.disabled?name+" · "+status:description;
      node.setAttribute("aria-label",name+" "+status);
      const img=el("img");
      img.alt="";
      img.src="./assets/icons/gd_"+icon+".png";
      node.append(img,el("span",status,"rank"),el("span",bonus??name,"guild-tech-name"));
      node.onclick=()=>select(id);
      (crystal?fork:board).append(node);
      if(id===selectedTech&&node.disabled)selectedTech="expand";
    }
    tree.append(head,board,fork,detail);
    select(selectedTech);
    content.append(tree,el("small",uiText("Lv.3 起每升一級獲得 1 點，Lv.6 共 4 點。研發後全會生效，無法退點。")));
  }
  function renderNotice(g) {
    content.append(el("h3",uiText("公會公告")),el("p",g.notice || uiText("尚無公告。"),"guild-notice"));
    if (rights().edit) content.append(submitForm(field(uiText("公告內容（最多 120 字）"),120,g.notice),
      uiText("儲存公告"),value => act("notice",{value},uiText("公告已更新。"))));
  }
  function render() {
    nav.replaceChildren();
    content.replaceChildren();
    content.scrollTop = 0;
    refresh.hidden = !getOwner();
    if (!getOwner() || data && !data.player_id) {
      const signedIn = Boolean(getOwner());
      content.append(el("p", signedIn ? uiText("設定玩家 ID 後，即可加入或建立公會。") : uiText("登入並設定玩家 ID 後，即可加入或建立公會。")),
        button(signedIn ? uiText("設定玩家 ID") : uiText("前往登入"), () => {
          // Signing in resets guild state. Preserve a name entered with /guild.
          const name = proposed;
          if (openAccount(() => {
            data = undefined;
            open(name);
          })) dialog.close();
          else message(uiText("帳號操作進行中，請稍後再試。"), true);
        }, true));
    } else if (!data) content.append(el("p",uiText("正在讀取公會資料…")));
    else if (!guild()) renderEntry();
    else {
      if (tab==="research" && !guild().research) tab="info";
      for (const [key,source] of Object.entries(tabs)) {
        const text = uiText(source);
        if (key==="research" && !guild().research) continue;
        const pick = button(text,()=>{if (key!=="members") chat.close();tab=key;message();render();},key===tab);
        pick.dataset.page=key;
        pick.setAttribute("aria-pressed",String(key===tab));
        nav.append(pick);
      }
      ({info:renderInfo,members:renderMembers,roles:renderRoles,notice:renderNotice,research:renderResearch})[tab](guild());
    }
    indicators();
  }
  function open(name = "") {
    if (dialog.open || war?.inBattle) return;
    town?.stop();
    document.getElementById("game-friends").close();
    proposed = name;
    createFirst = !!name;
    directorySort = "level";
    directoryPage = 1;
    tab = chat.unread() ? "members" : "info";
    message();
    dialog.showModal();
    render();
    if (getOwner() && !ready()) message(uiText("請等待雲端同步完成。"));
    else void load(!data);
    watch();
  }
  dialog.addEventListener("keydown",event=>event.stopPropagation());
  dialog.addEventListener("input",event=>{
    event.target.dataset.dirty="";
  });
  dialog.addEventListener("close",()=>{
    if (dialog.open) return;
    chat.close();
    if(!war?.inBattle)war?.close();
    watch();
    nav.replaceChildren();
    content.replaceChildren();
  });
  dialog.querySelector("#guild-close").onclick=()=>dialog.close();
  refresh.onclick=()=>{message();void load(true);};
  for (const opener of document.querySelectorAll("[data-open-guild]")) {
    opener.hidden=false;
    opener.onclick=()=>open();
  }
  window.addEventListener("keydown",event=>{
    if (!event.altKey || event.code!=="KeyG" || event.repeat || event.isComposing ||
        event.target?.closest?.("input,textarea,select,[contenteditable]") ||
        document.querySelector("dialog[open]") ||
        !document.querySelector("#charselect:not(.hidden), #lobby-ui:not(.hidden)")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    open();
  },true);
  // Only poll while someone is looking at the roster or reading guild chat.
  let poll;
  function watch() {
    clearInterval(poll);
    if (dialog.open || town?.readingGuild()) {
      poll = setInterval(() => { if (!document.hidden) void load(); }, 15000);
    }
  }
  guildService = {
    readingChanged() {
      watch();
      if (town?.readingGuild()) void load();
    },
    async sendChat(member, value) {
      if (!ready() || !member || member !== guild()?.member_id) return uiText(errors.changed);
      const started = version;
      try {
        const result = await rpc("ro_guild_action", {p_action:"chat", p_data:{member_id:member, value}});
        if (started !== version) return uiText(errors.changed);
        if (["ok","changed","denied"].includes(result)) await load();
        return result === "ok" ? null : uiText(errors[result]) ?? uiText("公會訊息未送出。");
      } catch (error) {
        if (started === version && error?.code === "42501") reset({keepTownBadge:true});
        return failure(error);
      }
    },
    reset, receive, receiveWhisper, badge, publicEmblem, canReceiveInvites,
    leaseChanged() {
      if (!ready()) reset({keepTownBadge:true});
      else { message(); void load(true); }
    },
    canInvite:()=>!!rights()?.invite && ready(),
    invitePlayer(name, details) {
      if (!guildService.canInvite()) return;
      open();
      tab="members";
      confirmAction(uiText("邀請 ")+name+uiText(" 加入「")+guild().name+uiText("」？"),uiText("送出邀請"),
        ()=>act("invite",details,uiText("已送出公會邀請。")));
    },
    command(text) {
      const name = guildCommand(text);
      if (name===null) return false;
      open(name);
      return true;
    },
    attachTown(options) {
      idleBadge = undefined;
      town = options;
      town.syncGuild(guild(), data?.player_id, unread);
      if (unread) void load();
      unread = false;
      const entry=button(uiText("公會"),()=>open());
      entry.id="town-guild";
      entry.dataset.openGuild="";
      options.root.querySelector("#town-friends").after(entry);
      indicators();
      options.refresh();
      return ()=>{
        if (town === options) {
          if(!war?.inBattle)war?.close();
          town = undefined;
          idleBadge = undefined;
          watch();
        }
      };
    },
  };
  return guildService;
}
