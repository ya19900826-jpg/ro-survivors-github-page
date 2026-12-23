// Read-only guild overview. The account database rechecks the admin list on every call.
import {emblem} from "./standalone-guild-war-emblem.js";

const day=new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit"});
const minute=new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",
  day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const clock=new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",hour:"2-digit",minute:"2-digit",
  second:"2-digit",hourCycle:"h23"});
const number=value=>value.toLocaleString("zh-TW");

export function guildOverview({rpc,denied,expired}) {
  const el=id=>document.getElementById("g-"+id);
  const main=document.getElementById("guilds"), space=el("workspace"), items=el("items"), search=el("query");
  const mobile=matchMedia("(max-width:780px)");
  // Separate counters: a slow detail must not discard a newer list, or the reverse.
  let listing=0, reading=0, page=1, selected=null, timer;
  const node=(tag,text)=>{
    const made=document.createElement(tag);
    if(text!==undefined)made.textContent=text;
    return made;
  };
  const say=(text="",error=false)=>{
    el("status").textContent=text;
    el("status").toggleAttribute("data-error",error);
  };
  async function failed(error) {
    if(error?.code==="42501"||error?.status===403)return denied();
    if(error?.status===401||error?.code==="PGRST301")return expired();
    say(error?.code==="PGRST202"?"帳號服務尚未安裝公會總覽功能。":
      error?.status===429||error?.code==="PT429"?"操作太頻繁，請稍後再試。":
      "暫時無法取得資料，請確認網路後重新整理。",true);
  }
  function hideDetail() {
    reading++;
    el("detail").hidden=true;
    space.classList.remove("selected");
    for(const name of ["crest","name","stats","count","members"])el(name).replaceChildren();
  }
  function empty() {
    items.replaceChildren();
    el("totals").textContent=el("range").textContent=el("pages").textContent="";
    el("list").hidden=el("empty").hidden=true;
    selected=null;
    hideDetail();
  }

  function draw(guild) {
    el("crest").replaceChildren(emblem(guild.emblem,guild.pixels));
    el("name").textContent=guild.name;
    const {level,xp,thresholds}=guild;
    const stats=[
      ["等級","Lv."+level],
      ["經驗",level>=thresholds.length?"已達最高等級":
        number(xp-thresholds[level-1])+" / "+number(thresholds[level]-thresholds[level-1])+" EXP"],
      ["可用戰功",number(guild.merit_available)],
      ["累積戰功",number(guild.merit_total)],
      ["成員",guild.members.length+" / "+guild.capacity+" 人"],
      ["成立日期",day.format(new Date(guild.created_at))],
    ];
    el("stats").replaceChildren(...stats.map(([label,value])=>{
      const box=node("div");
      box.append(node("dt",label),node("dd",value));
      return box;
    }));
    el("count").textContent="成員 "+guild.members.length+" 人";
    el("members").replaceChildren(...guild.members.map(member=>{
      const row=node("tr"), name=node("th",member.name);
      name.scope="row";
      if(member.name!==member.handle)name.append(node("small",member.handle));
      const cell=(label,value)=>{
        const made=node("td",value);
        made.dataset.label=label;
        return made;
      };
      const online=cell("最後上線",member.online?"上線中":
        member.last_online_at?minute.format(new Date(member.last_online_at)):"未記錄");
      online.toggleAttribute("data-online",member.online);
      row.append(name,cell("職位",member.title),cell("最後遊玩角色",member.character||"未記錄"),
        cell("加入日期",day.format(new Date(member.joined_at))),online);
      return row;
    }));
  }

  // quiet keeps the current detail on screen while the same guild is read again.
  async function choose(id,open=false,quiet=false) {
    const current=++reading;
    selected=id;
    for(const button of items.children)button.setAttribute("aria-pressed",String(button.dataset.id===id));
    if(!quiet)el("detail").hidden=true;
    space.classList.toggle("selected",open||space.classList.contains("selected"));
    try {
      const guild=await rpc("ro_guild_admin_detail",{p_guild:id});
      if(current!==reading)return;
      if(!guild) {
        selected=null;
        await load();
        return say("這個公會已經解散，清單已更新。",true);
      }
      draw(guild);
      el("detail").hidden=false;
      if(open&&mobile.matches)el("name").focus();
    } catch(error) {
      if(current!==reading)return;
      hideDetail();
      await failed(error);
    }
  }

  async function load() {
    clearTimeout(timer);
    const current=++listing;
    const term=search.value.trim();
    el("refresh").disabled=true;
    try {
      const data=await rpc("ro_guild_admin_list",{p_search:term,p_sort:el("sort").value,p_page:page});
      if(current!==listing)return;
      page=data.page;
      say();
      el("synced").textContent="更新於 "+clock.format(new Date());
      el("totals").textContent="共 "+number(data.guilds)+" 個公會　·　"+number(data.members)+" 名成員";
      const blank=!data.items.length;
      el("list").hidden=blank;
      el("empty").hidden=!blank;
      el("empty-title").textContent=term?"沒有符合的公會":"目前還沒有公會";
      const start=(page-1)*data.page_size;
      el("range").textContent=blank?"":(start+1)+"–"+(start+data.items.length)+" / "+data.total;
      const pages=Math.ceil(data.total/data.page_size);
      el("pager").hidden=pages<=1;
      el("prev").disabled=page<=1;
      el("next").disabled=page>=pages;
      el("pages").textContent=page+" / "+pages;
      items.replaceChildren(...data.items.map(guild=>{
        const pick=node("button"), text=node("span",guild.name), side=node("span","Lv."+guild.level);
        pick.type="button";
        pick.className="g-choice";
        pick.dataset.id=guild.id;
        text.append(node("small","會長 "+(guild.leader||"未設定")),
          node("small",guild.member_count+" / "+guild.capacity+" 人"));
        side.append(node("small","戰功 "+number(guild.merit_total)));
        pick.append(emblem(guild.emblem,guild.pixels),text,side);
        pick.onclick=()=>choose(guild.id,true);
        return pick;
      }));
      if(blank){selected=null;return hideDetail();}
      const kept=data.items.some(guild=>guild.id===selected);
      if(!kept){items.scrollTop=0;space.classList.remove("selected");}
      await choose(kept?selected:data.items[0].id,false,kept);
    } catch(error) {
      if(current!==listing)return;
      empty();
      await failed(error);
    } finally {
      if(current===listing)el("refresh").disabled=false;
    }
  }

  const restart=()=>{page=1;void load();};
  el("refresh").onclick=()=>void load();
  el("sort").onchange=restart;
  el("search").onsubmit=event=>{event.preventDefault();restart();};
  search.oninput=()=>{clearTimeout(timer);listing++;timer=setTimeout(restart,250);};
  el("prev").onclick=()=>{page--;void load();};
  el("next").onclick=()=>{page++;void load();};
  el("back").onclick=()=>{
    space.classList.remove("selected");
    items.querySelector("[aria-pressed=true]")?.focus();
  };

  function close() {
    listing++;
    clearTimeout(timer);
    empty();
    say();
    el("synced").textContent="";
    search.value="";
    el("sort").value="level";
    page=1;
    main.hidden=true;
  }
  return {
    close,
    open(){close();main.hidden=false;void load();},
    refresh(){if(!main.hidden)void load();},
  };
}
