import {warDashboard} from "./war.js";
import {guildOverview} from "./guilds.js";
import {createClient} from "./supabase-client.js";
import {emblem,validGuildPixels} from "./standalone-guild-war-emblem.js";

const byId=id=>document.getElementById(id);
const login=byId("login"), dialog=byId("confirm"), desk=byId("desk"), entry=byId("entry");
const search=byId("query"), items=byId("items"), detail=byId("detail"), space=byId("workspace");
const views=[...document.querySelectorAll("[data-view]")];
const mobile=matchMedia("(max-width:780px)");
const stamp=new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",
  day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const clock=new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",hour:"2-digit",minute:"2-digit",
  second:"2-digit",hourCycle:"h23"});
let client, view="pending", page=1, rows=[], selected, decision, generation=0;
let searchTimer, busy=false, signedIn=false, warUrl, bossUrls={};
const war=warDashboard({rpc,denied:()=>logout("戰鬥管理權限已變更，請重新登入。")});
const guilds=guildOverview({rpc,denied:()=>logout("公會總覽權限已變更，請重新登入。"),
  expired:()=>logout("登入已過期，請重新登入。")});
const sections={"emblems-page":"emblems","guilds-page":"guilds","war-page":"war",
  "shared-boss-page":"world","boss-page":"dungeon"};
function section(name) {
  clearTimeout(searchTimer);
  generation++;
  setBusy(false);
  for(const [id,target] of Object.entries(sections))byId(id).setAttribute("aria-pressed",String(target===name));
  war.close();
  guilds.close();
  desk.hidden=name!=="emblems";
  byId("war").hidden=!["war","world","dungeon"].includes(name);
  if(name==="emblems")void refresh();
  else if(name==="guilds")guilds.open();
  else war.open(name==="war"?warUrl:bossUrls[name],name==="war"?null:name);
}
for(const [id,name] of Object.entries(sections))byId(id).onclick=()=>section(name);
async function enterAdmin(){
  const identity=await rpc("ro_war_admin_identity",{});
  if (!identity?.war && !identity?.emblems) return logout("此帳號沒有會徽審核權限或公會戰管理權限。");
  signedIn=true;
  login.reset();
  entry.hidden=true;
  byId("account").hidden=false;
  byId("handle").textContent=identity.handle;
  byId("sections").hidden=!identity.war;
  byId("emblems-page").hidden=!identity.emblems;
  for(const [id,name] of Object.entries(sections))if(name!=="emblems")byId(id).hidden=!identity.war;
  section(identity.emblems?"emblems":"war");
}
const storageKey="ro-emblem-admin-v1";
const status=(text="",error=false)=>{
  byId("result").textContent=text;
  byId("result").toggleAttribute("data-error",error);
};

function reset(message="") {
  generation++;
  signedIn=false;
  war.close();
  guilds.close();
  byId("sections").hidden=byId("war").hidden=true;
  clearTimeout(searchTimer);
  dialog.close();
  byId("decision").reset();
  byId("reason").setCustomValidity("");
  selected=decision=null;
  rows=[];
  items.replaceChildren();
  for(const id of ["large","native","before","nameplate","meta","guild","target","warning","handle","synced","pending","published","range","pages"]) {
    byId(id).replaceChildren();
  }
  detail.hidden=desk.hidden=byId("account").hidden=true;
  entry.hidden=false;
  space.classList.remove("selected");
  login.reset();
  search.value="";
  view="pending";
  page=1;
  status();
  setPasswordVisible(false);
  byId("login-error").textContent=message;
  byId("signin").textContent="登入後台";
  byId("signin").disabled=!client;
  setBusy(false);
}
function setBusy(value) {
  busy=value;
  byId("refresh").disabled=value;
  space.inert=value;
  space.setAttribute("aria-busy",String(value));
  for (const button of views) button.disabled=value;
  byId("submit").disabled=value;
}
function setPasswordVisible(show) {
  byId("password").type=show?"text":"password";
  byId("reveal").setAttribute("aria-pressed",String(show));
  byId("reveal").setAttribute("aria-label",show?"隱藏密碼":"顯示密碼");
}

async function logout(message="") {
  reset(message);
  byId("signin").disabled=true;
  try {
    // Do not revoke a session being used in the game or on another device.
    await client.auth.signOut({scope:"local"});
  } finally {
    sessionStorage.removeItem(storageKey);
    byId("signin").disabled=false;
  }
}

function describe(error) {
  if(error?.code==="PGRST202")return "帳號服務尚未安裝會徽管理功能。";
  if(error?.status===429 || error?.code==="PT429")return "操作太頻繁，請稍後再試。";
  return "暫時無法取得資料，請確認網路後重新整理。";
}
async function rpc(name,args) {
  const {data,error,status}=await client.rpc(name,args);
  if (error) throw Object.assign(error,{status});
  return data;
}
async function handleError(error) {
  if (error?.code==="42501" || error?.status===403) {
    await logout("此帳號沒有會徽審核權限，請使用審核員帳號。");
  } else if(error?.status===401 || error?.code==="PGRST301") {
    await logout("登入已過期，請重新登入。");
  } else if (desk.hidden) {
    await logout(describe(error));
  } else {
    status(describe(error),true);
  }
}

function show(row,open=false) {
  selected=row;
  detail.hidden=!row;
  space.classList.toggle("selected",!!row && open);
  if(!row)return;
  const isPending=view==="pending";
  for(const button of items.children)button.setAttribute("aria-pressed",String(button.dataset.id===row.id));
  byId("guild").textContent=row.name;
  const time=row.at ? (isPending?"送審於 ":"公開於 ")+stamp.format(new Date(row.at))+"（台灣時間）" : "公開時間未記錄";
  byId("meta").textContent="會長 "+(row.leader||"未設定")+"　·　"+time;
  byId("zoom-label").textContent=isPending?"送審會徽":"已公開會徽";
  byId("before-label").textContent=isPending?"目前會徽":"下架後";
  byId("native-label").textContent=row.pixels.startsWith("webp:")?"原圖 64 × 64":"舊圖 24 × 24";
  const image=emblem(row.emblem,row.pixels);
  byId("large").replaceChildren(image);
  byId("before").replaceChildren(emblem(row.emblem,isPending?row.current_pixels:null));
  byId("native").replaceChildren(emblem(row.emblem,row.pixels));
  byId("nameplate").replaceChildren(emblem(row.emblem,row.pixels),row.name);
  byId("approve").hidden=byId("reject").hidden=!isPending;
  byId("remove").hidden=isPending;
  byId("warning").textContent=!isPending && row.has_pending?"此公會另有一張待審會徽。下架現用圖不會取消送審。":"";
  byId("approve").disabled=true;
  if (isPending) void verifyPreview(row,image);
  if (open && mobile.matches) byId("guild").focus();
}

async function verifyPreview(row,image) {
  try {
    if (!validGuildPixels(row.pixels)) throw Error();
    if (image instanceof HTMLImageElement) {
      await image.decode();
      if (image.naturalWidth!==64 || image.naturalHeight!==64)throw Error();
      const canvas=document.createElement("canvas");
      canvas.width=canvas.height=64;
      const ctx=canvas.getContext("2d");
      ctx.drawImage(image,0,0);
      if (!ctx.getImageData(0,0,64,64).data.some((v,i)=>i%4===3 && v>0)) throw Error();
    }
    if (selected===row)byId("approve").disabled=false;
  } catch {
    if (selected===row)byId("warning").textContent="圖片損壞或全透明，無法核准，請退回。";
  }
}

function render(data) {
  const isPending=view==="pending";
  const old=selected?.id;
  const chosen=data.items.find(r=>r.id===old);
  const expanded=!!chosen && space.classList.contains("selected");
  page=data.page;
  rows=data.items;
  desk.hidden=byId("account").hidden=false;
  entry.hidden=true;
  byId("handle").textContent=data.handle;
  byId("synced").textContent="更新於 "+clock.format(new Date());
  for (const button of views) {
    button.setAttribute("aria-pressed",String(button.dataset.view===view));
    byId(button.dataset.view).textContent=data[button.dataset.view];
  }
  const blank=rows.length===0;
  byId("empty").hidden=!blank;
  byId("queue").hidden=blank;
  byId("empty-title").textContent=search.value.trim()?"沒有符合的公會":isPending?"所有會徽都已審核完畢":"目前沒有公開的自訂會徽";
  byId("clear").hidden=!search.value.trim();
  byId("sort").textContent=isPending?"最早送審優先":"最近公開優先";
  const start=(page-1)*data.page_size;
  byId("range").textContent=(start+1)+"–"+(start+rows.length)+" / "+data.total;
  const pages=Math.ceil(data.total/data.page_size);
  byId("pager").hidden=pages<=1;
  byId("prev").disabled=page<=1;
  byId("next").disabled=page>=pages;
  byId("pages").textContent=page+" / "+pages;
  items.replaceChildren();
  for(const row of rows) {
    const pick=document.createElement("button"), text=document.createElement("span"), meta=document.createElement("small");
    pick.className="choice";
    pick.dataset.id=row.id;
    text.textContent=row.name;
    meta.textContent=row.at?stamp.format(new Date(row.at)):"會長 "+(row.leader||"未設定");
    text.append(meta);
    pick.append(emblem(row.emblem,row.pixels),text);
    pick.onclick=()=>show(row,true);
    items.append(pick);
  }
  show(chosen || rows[0],expanded);
  if (!chosen)items.scrollTop=0;
}

async function refresh({result="",error=false}={}) {
  if (!signedIn || dialog.open || !byId("war").hidden || !byId("guilds").hidden) return;
  const current=++generation;
  const filter=search.value.trim();
  setBusy(true);
  clearTimeout(searchTimer);
  try {
    const data=await rpc("ro_emblem_admin_list",{p_view:view,p_search:filter,p_page:page});
    if (current!==generation || !signedIn) return;
    render(data);
    status(result,error);
  } catch(e) {
    if(current===generation) {
      // A failed view switch must never leave actions for the previous list.
      items.replaceChildren();
      byId("queue").hidden=byId("empty").hidden=true;
      show(null);
      await handleError(e);
    }
  } finally {
    if(current===generation)setBusy(false);
  }
}

const actions={
  approve:["通過並公開","所有玩家將能看到這張會徽。","已公開"],
  reject:["退回會徽","會長會看到退回原因，原會徽保持不變。","已退回"],
  remove:["下架會徽","公會將恢復內建會徽。會長會看到下架原因。待審圖片不受影響，歷史戰績保留當時的會徽。","已下架"],
};
function ask(action) {
  if (busy || !selected || dialog.open) return;
  decision={action,row:selected};
  const [label,impact]=actions[action];
  byId("dialog-title").textContent=label;
  byId("target").replaceChildren(emblem(selected.emblem,selected.pixels),selected.name);
  byId("impact").textContent=impact;
  byId("reason").value="";
  byId("reason").setCustomValidity("");
  byId("reason").required=action==="remove";
  byId("reason-label").textContent=action==="remove"?"下架原因（必填，最多 80 字）":"退回原因（選填，最多 80 字）";
  byId("reason").hidden=byId("reason-label").hidden=action==="approve";
  byId("submit").textContent=action==="approve"?"確認公開":action==="remove"?"確認下架":"確認退回";
  byId("submit").className=action==="approve"?"primary":"danger";
  dialog.showModal();
  (action==="approve"?byId("cancel"):byId("reason")).focus();
}

byId("reason").oninput=()=>byId("reason").setCustomValidity("");
byId("decision").onsubmit=async event=>{
  event.preventDefault();
  if (!decision || busy || !signedIn) return;
  const {row,action}=decision;
  const reason=byId("reason").value.trim();
  if (action==="remove" && !reason) {
    byId("reason").setCustomValidity("請填寫下架原因。");
    byId("reason").reportValidity();
    return;
  }
  const current=++generation;
  setBusy(true);
  dialog.close();
  decision=null;
  search.disabled=true;
  try {
    const code=await rpc("ro_emblem_admin_action",{p_action:action,p_id:row.id,p_reason:reason});
    if (current!==generation) return;
    if(code==="denied") throw {code:"42501"};
    const text=code==="ok"?actions[action][2]+"「"+row.name+"」的會徽。":
      code==="changed"?"會徽已由其他人處理或更換，請確認最新清單。":"無法處理這筆資料，請檢查原因後再試。";
    await refresh({result:text,error:code!=="ok"});
  } catch(e) {
    if (current===generation)await handleError(e);
  } finally {
    search.disabled=false;
    if(current===generation)setBusy(false);
  }
};
for(const action of Object.keys(actions))byId(action).onclick=()=>ask(action);
byId("cancel").onclick=()=>dialog.close();
byId("refresh").onclick=()=>refresh();
byId("back").onclick=()=>{
  space.classList.remove("selected");
  items.querySelector('[aria-pressed=true]')?.focus();
};
for(const btn of document.querySelectorAll("[data-bg][aria-pressed]"))btn.onclick=()=>{
  byId("large").dataset.bg=btn.dataset.bg;
  for(const sibling of btn.parentElement.children)sibling.setAttribute("aria-pressed",String(sibling===btn));
};
for(const button of views)button.onclick=()=>{
  view=button.dataset.view;
  page=1;
  search.value="";
  selected=null;
  void refresh();
};
byId("prev").onclick=()=>{page--;void refresh();};
byId("next").onclick=()=>{page++;void refresh();};
byId("clear").onclick=()=>{search.value="";page=1;void refresh();};
byId("search").onsubmit=e=>{e.preventDefault();page=1;void refresh();};
search.oninput=()=>{
  clearTimeout(searchTimer);
  generation++;
  page=1;
  space.inert=true;
  searchTimer=setTimeout(refresh,250);
};
byId("reveal").onclick=()=>setPasswordVisible(byId("password").type==="password");
byId("logout").onclick=()=>logout();
login.onsubmit=async event=>{
  event.preventDefault();
  if (!client || byId("signin").disabled)return;
  byId("signin").disabled=true;
  byId("signin").textContent="驗證中…";
  byId("login-error").textContent="";
  try {
    const {error}=await client.auth.signInWithPassword({
      email:byId("email").value.trim(),password:byId("password").value,
    });
    byId("password").value="";
    if(error) throw error;
    await enterAdmin();
  } catch (e) {
    reset(e.status===400 || e.status===422?"電子郵件或密碼不正確。":describe(e));
  }
};

async function init(){
  try {
    const config=await (await fetch("./config.json",{cache:"no-store"})).json();
    const {supabaseUrl,publishableKey}=config;
    warUrl=config.warUrl;
    bossUrls={world:config.sharedBossUrl,dungeon:config.bossUrl};
    client=createClient(supabaseUrl,publishableKey,{
      auth:{storage:sessionStorage,storageKey,persistSession:true,detectSessionInUrl:false,autoRefreshToken:true},
      global:{fetch:(url,options)=>fetch(url,{...options,cache:"no-store",signal:AbortSignal.timeout(15000)})},
    });
    client.auth.onAuthStateChange(event=>{
      if (event==="SIGNED_OUT" && signedIn) reset("登入已過期，請重新登入。");
    });
    const {data:{session}}=await client.auth.getSession();
    if (session) await enterAdmin();
    else reset();
  } catch {reset("無法載入帳號服務，請重新整理。");}
}
// Recheck the same server-side permission on returning to a background tab.
document.addEventListener("visibilitychange",()=>{
  if (document.hidden || !signedIn || busy || dialog.open) return;
  guilds.refresh();
  void refresh();
});
void init();
