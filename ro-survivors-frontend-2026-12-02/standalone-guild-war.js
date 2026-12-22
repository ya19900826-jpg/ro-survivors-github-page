import { warRanking } from "./standalone-guild-war-ranking.js";
import { mountWarHistory } from "./standalone-guild-war-history.js";
import {partyServerURL} from "./standalone-party-client.js";
import {WAR_JOBS,WAR_CARDS,STANDARD,WAR_STAGE,WAR_GUARDIANS,WAR_MONSTERS,WAR_WEAPONS,WAR_PROTOCOL,WAR_RESTART_MS,DEFENDER_PRIORITY_MS,METAL_REGEN,METAL_PROTECTION_MS,PVP_RATIO,freshBuild,warBuild,warStats,
  SLOTS,warAppearance,gearOptions,warSlots,warCards,cardType,cardList,cardCapacity,warSkillSelection,equipWeapon,equipOffhand,validWarTalents,guaranteedChests,chestLimit} from "./standalone-guild-war-rules.js";
import {mountNativeWar,metalWaitText} from "./standalone-guild-war-view.js";
import {warLoadout,WAR_RECORD_SLOTS} from "./standalone-guild-war-loadout.js";

// Frozen at the last v11 deployment without card discovery. Never infer that
// an older battle node supports a new card just because the website lists it.
const legacyCards=new Set([
  4001,4002,4003,4004,4006,4007,4008,4009,4010,4012,4014,4015,4016,4017,4019,4020,4021,4022,4023,4024,
  4025,4026,4027,4028,4029,4030,4033,4034,4035,4037,4038,4040,4041,4044,4047,4048,4049,4052,4054,4055,
  4060,4061,4066,4069,4073,4074,4075,4077,4079,4080,4084,4085,4086,4089,4090,4091,4093,4094,4095,4098,
  4100,4102,4103,4109,4110,4111,4113,4114,4115,4117,4118,4120,4122,4123,4125,4127,4128,4129,4131,4136,
  4137,4140,4142,4143,4144,4146,4147,4155,4156,4157,4159,4166,4168,4172,4174,4178,4179,4183,4185,4190,
  4195,4196,4197,4199,4204,4206,4210,4211,4212,4217,4221,4224,4225,4227,4229,4235,4239,4243,4244,4251,
  4255,4256,4259,4266,4283,4287,4290,4291,4292,4293,4296,4297,4299,4301,4306,4313,4314,4318,4322,4323,
  4324,4328,4330,4372,4375,4415,4417,4524,4525,4625,4626,95061,95062,95063,95064,95065,95092,95093,95101,95102,
  300297,
]);

// Cosmetic inventory icons for the issued variants, in STANDARD order.
const gearIcons={headgear:[2299,2211,2275,2234],shield:[2103,2101],armor:[2316,2314,2305,2321],
  garment:[2505,2503],shoes:[2411,2403,2405,2402],accessory:[2605,2610]};
const labels={
  closed:"公會戰目前未開放。",
  cancelled:"管理員已取消本場，不計分，城主維持不變。",
  upgrade:"前端與戰鬥服務版本不同，請重新整理或等候伺服器更新。",
  membership:"會籍已變更，請重新確認。",unavailable:"戰鬥服務暫時無法驗證會籍。",
  build:"請確認職業天賦、技能、裝備與插槽。", ended:"上一場已結束，請重新開啟公會戰。",
  switched:"本場已代表另一公會參戰。",replaced:"已在其他視窗出戰。",
  restarting:"華麗金屬已被擊破，請等倒數結束再進場。",
  defender_priority:"守方優先進場，請等進場倒數結束。",
  restarted:"華麗金屬已被擊破，戰場已重開，請重新進場。",
  party:"隊伍或連線已變更，請全員確認隊伍後重新進場。",
  party_guild:"組隊進場須全員加入同一個公會，隊伍尚未進場。",
  party_cancelled:"隊友取消或未通過檢查，請全員重新按「組隊進場」。",
  party_timeout:"等候逾時，請確認全員同公會並一起按「組隊進場」。",
  respawning:"請等復活倒數結束後再進場。",
  expired:"連線已過期，請重新進場。",rate:"操作太頻繁，請稍後重試。",
};
const text=(tag,copy,cls)=>{
  const e=document.createElement(tag);
  if(copy!=null)e.textContent=copy;
  if(cls)e.className=cls;
  return e;
};
function button(copy,click,primary=false){
  const b=text("button",copy,"ro-btn small"+(primary?" primary":""));
  b.type="button";b.onclick=click;return b;
}
function picture(source) {
  const img=document.createElement("img");img.alt="";img.loading="lazy";
  if(source)img.src=source;
  return img;
}
function timeOf(ms) {
  return new Date(ms).toLocaleTimeString("zh-TW",{timeZone:"Asia/Taipei",hour12:false,hour:"2-digit",minute:"2-digit"});
}
const warDate=new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const hhmm=n=>String(Math.floor(n/60)%24).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
const slotText=(start,duration)=>hhmm(start)+"–"+(start+duration>=1440?"隔日 ":"")+hhmm(start+duration);
function changeText(change){
  const when=change.effectiveAt!=null?warDate.format(change.effectiveAt):"下一場";
  const prefix=when+" 起　"+(change.reopens?"恢復開放，":"");
  if(!change.enabled)return prefix+"關閉公會戰";
  const {schedule,duration,startMinute,interval,days,rightMinute,rightDuration}=change;
  if(schedule==="manual")return prefix+"手動開戰，每場 "+duration+" 分鐘";
  if(schedule==="repeat")return prefix+"以 "+hhmm(startMinute)+" 為基準，每 "+interval+" 分鐘開戰，每場 "+duration+" 分鐘";
  const week=days===127?"每天":"每週"+"日一二三四五六".split("").filter((_,i)=>days&(1<<i)).join("、");
  return prefix+week+" "+(schedule==="dual"?"左旗 "+slotText(startMinute,duration)+"、右旗 "+slotText(rightMinute,rightDuration):slotText(startMinute,duration));
}

// Retain the display when leaving for town. Only the server can admit a seat.
const respawnWaits=new Map();
export function openGuildWar({profile,guild,member,native,current,emblem,ticket,onClose,suspend,resume,getParty=()=>undefined,takeParty,getMerit}){
  const {gender}=profile.look, job=profile.look.promotion??profile.look.job, def=WAR_JOBS[job];
  if(!def)throw Error("job");
  const root=text("dialog",null,"ro-window");
  root.id="guild-war";root.setAttribute("aria-label","公會戰");
  root.innerHTML='<div class="ro-title"><strong>公會戰 · 普隆德拉</strong><button type="button" class="ro-btn small">返回公會</button></div>'+
    '<div class="war-sheet"><div class="war-round"></div>'+
    '<div class="war-availability" aria-label="開戰狀態"><div class="war-current" aria-live="polite" aria-atomic="true"><b></b><span></span></div><div class="war-upcoming" hidden></div></div>'+
    '<div class="war-phase" role="timer" hidden></div><nav></nav><section></section>'+
    '<div class="war-bottom"><span role="status"></span></div></div>';
  const get=key=>root.querySelector(key), content=get("section"), status=get('[role="status"]');
  const tools=get(".war-bottom"),head=get(".war-round"),nav=get("nav");
  const availability=get(".war-availability"),upcoming=get(".war-upcoming");
  let settled=false,unavailable=false,upcomingKey;
  const close=()=>scene?void leave("close"):root.close();
  get(".ro-title button").onclick=close;
  document.body.append(root);
  const memory=warLoadout(member,job,undefined,gender),saved=memory.read();
  const advancedJob=def.advancements?.[gender]===current?.advancedJob?current?.advancedJob:undefined;
  let build=saved?.build??freshBuild(job),page="talents",endpoint,round,arena,socket,renew,retry,timeout,entryEpoch,disposed=false;
  // Keep the last visit's kit editable for the rest of this round. A new
  // round or a change of advancement starts from the character's own tree.
  let enteredStart=build.advancedJob===advancedJob?saved?.start:null;
  build.advancedJob=advancedJob;
  let connecting=false,retries=0,pendingStatus,validUntil=0,scene,returning=false;
  let treeJob=job,branch=build.spec??0,closeTalents,cards,refreshCardOptions,serverCards=legacyCards;
  const supported=id=>serverCards.has(id);
  const selection=()=>warSkillSelection(job,build,gender);
  const readyPage=()=>enteredStart!=null||!selection().needsConfirmation?"summary":"talents";
  const remember=()=>memory.save(build,enteredStart);
  const preview=()=>native.preview(profile,{...build,weaponId:WAR_WEAPONS[build.gear.weapon].id});
  const characterTree=readCharacterTalents();
  function readCharacterTalents(){
    const spec=def.base&&[0,1,2].includes(current?.spec)?current.spec:null;
    const secondarySpec=advancedJob&&spec!==null&&[0,1,2].includes(current.secondarySpec)&&
      current.secondarySpec!==spec?current.secondarySpec:undefined;
    const original=current?.talents??{};
    const talents=native.importTalents(preview(),original,spec,secondarySpec);
    const valid=validWarTalents(job,talents,spec,gender,{advancedJob,secondarySpec});
    const skipped=!valid||Object.keys(original).some(id=>original[id]>0&&original[id]!==talents[id]);
    return {talents:valid?talents:{},spec:valid?spec:null,secondarySpec:valid?secondarySpec:undefined,skipped};
  }
  function applyCharacterTalents(){
    build={...build,talents:{...characterTree.talents},spec:characterTree.spec,secondarySpec:characterTree.secondarySpec};
    build.skills=selection().chosen;
    treeJob=job;branch=build.spec??0;
  }
  function matchesCharacterTree(){
    return characterTree.spec===build.spec && characterTree.secondarySpec===build.secondarySpec &&
      Object.keys(characterTree.talents).length===Object.keys(build.talents).length &&
      Object.entries(characterTree.talents).every(([id,n])=>build.talents[id]===n);
  }
  const slotCards=key=>cardList(build,key).filter(id=>WAR_CARDS[id].slot===cardType(key));
  const gearName=key=>key==="offhand"?"副手"+WAR_WEAPONS[build.gear.offhand].name
    :key==="weapon"&&build.gear.offhand!==undefined?"主手"+WAR_WEAPONS[build.gear.weapon].name:STANDARD[key][build.gear[key]][0];
  function weaponName({gear}){
    if(gear.offhand===undefined)return STANDARD.weapon[gear.weapon][0];
    const main=WAR_WEAPONS[gear.weapon].name,side=WAR_WEAPONS[gear.offhand].name;
    return main===side?"雙持"+main:main+"＋"+side;
  }
  function notify(copy){status.textContent=copy;}
  function showMerit(result){
    const balance=getMerit?.();
    const rules=round?.meritRules;
    if(!balance||!rules)return;
    const row=(result??round).rows.find(r=>r.id===balance.guild);
    if(result&&row?.merit==null)return;
    const summary=text("div",null,"war-merit-summary");
    const current="本場 +"+(row?.merit??0).toLocaleString("zh-TW");
    const bonus=row?.winnerMerit?"（含城主獎勵 +"+row.winnerMerit+"）":"";
    const label=result?"公會戰功　"+current+bonus:"可用戰功 "+balance.available.toLocaleString("zh-TW")+
      (round.open?"　"+current:"");
    const winnerRule=rules.winner?"，結算城主 +"+rules.winner:"";
    summary.append(text("strong",label,"war-merit"),text("span",result
      ?"戰功由全體會員共用，入帳後可在公會情報查看。"
      :`擊破華麗金屬 +${rules.capture}，擊殺敵方玩家 +${rules.kill}${winnerRule}。戰功跨場累積，全會共用。`));
    content.prepend(summary);
  }
  let records;
  function historyButton(back){
    return button("歷史戰績",()=>{
      if(!endpoint)return notify("公會戰服務尚未連線。");
      const host=text("div");
      const link=text("a","開啟獨立戰績頁 ↗","war-public-link");
      link.href=endpoint.href+"/records";
      link.target="_blank";
      link.rel="noopener noreferrer";
      head.replaceChildren(text("b","公會戰歷史戰績"));
      nav.replaceChildren();
      content.replaceChildren(host);
      content.scrollTop=0;
      tools.replaceChildren(link,button("返回",()=>{
        records.destroy();
        records=null;
        back();
      },true));
      records=mountWarHistory(host,endpoint.href+"/history");
    });
  }
  const phase=get(".war-phase");
  const occupied=name=>name+(name.endsWith("公會")?"":"公會")+"已佔領";
  let phaseTimer,receivedAt=0,victory;
  const guildId=getMerit?.()?.guild;
  const defending=()=>guildId?round.holder===guildId:round.rows.some(row=>row.id===round.holder&&row.name===guild);
  const remaining=until=>until-round.now-(performance.now()-receivedAt);
  const priorityLeft=()=>round?.attackersEnterAt&&!round.restartAt?Math.max(0,remaining(round.attackersEnterAt)):0;
  let wait=respawnWaits.get(member),waitTimer;
  function rememberWait(ms,epoch,grouped=false){
    wait=ms>0?{until:performance.now()+ms,start:round.start,epoch,grouped}:null;
    // A teammate's longer wait only applies to this group attempt.
    if(!wait)respawnWaits.delete(member);
    else if(!grouped)respawnWaits.set(member,wait);
  }
  function updateWait(){
    clearTimeout(waitTimer);
    const enter=get("#war-enter");
    if(scene||disposed||!enter)return;
    const revive=wait?wait.until-performance.now():0;
    if(wait&&revive<=0)rememberWait(0);
    const priority=priorityLeft();
    const left=Math.max(revive,priority&&!defending()?priority:0);
    const seconds=Math.ceil(left/1000);
    enter.disabled=unavailable||round?.paused||round?.open===false||seconds>0||!!round?.restartAt;
    const countdown=left>revive?"進場倒數 ":wait?.grouped?"隊員復活 ":"復活倒數 ";
    enter.textContent=unavailable||round?.paused?"暫停進場":round?.rules?.enabled===false?"已關閉":round?.open===false?"尚未開放":seconds>0?countdown+seconds+" 秒":enter.dataset.label;
    if(seconds>0){
      waitTimer=setTimeout(updateWait,left-(seconds-1)*1000+5);
      // A capture can release an offline player before the original deadline.
      if(wait&&!connecting&&round&&performance.now()-receivedAt>=2000)void loadStatus(true);
    }
  }
  function setRound(next){
    round=next;
    unavailable=false;
    renderAvailability();
    receivedAt=performance.now();
    if(wait&&(wait.start!==next.start||wait.epoch!==next.epoch))rememberWait(0);
    updatePhase();
  }
  // Use server time, including time spent loading the town between sieges.
  function updatePhase(){
    clearTimeout(phaseTimer);
    const owner=round.rows.find(row=>row.id===round.holder);
    const priority=priorityLeft();
    const left=priority||remaining(round.restartAt||round.metalProtectedUntil);
    const seconds=Math.ceil(left/1000);
    phase.hidden=!(seconds>0);
    updateWait();
    if(seconds>0){
      if(round.restartAt)phase.textContent=occupied(owner.name)+"，"+seconds+" 秒後重新開始。";
      else if(priority)phase.textContent=(defending()?"我方":"守方")+"優先進場，"+seconds+" 秒後開放攻方進場。";
      else phase.textContent=metalWaitText(seconds,defending());
      phaseTimer=setTimeout(updatePhase,left-(seconds-1)*1000+5);
    }else if(round.restartAt&&!scene&&!disposed){
      validUntil=0;
      void loadStatus(true);
    }else if(round.open===false&&round.nextStart>round.now&&round.nextStart-round.now<=10000){
      // Don't lose the entire priority window waiting for the next status poll.
      phaseTimer=setTimeout(refreshStatus,remaining(round.nextStart)+5);
    }
  }
  function showCapture({guild:name,emblem:crest,pixels,seconds}){
    if(!victory){
      rememberWait(0);
      victory=text("div");
      victory.id="guild-war-capture";
      victory.innerHTML='<strong></strong><span role="timer"><b></b> 秒後返回戰前準備</span><i aria-hidden="true"></i>';
      victory.querySelector("strong").textContent=occupied(name);
      victory.prepend(emblem(crest,pixels));
      arena?.captured(victory);
    }
    victory.querySelector("b").textContent=seconds;
    victory.style.setProperty("--remaining",seconds*1000/WAR_RESTART_MS);
  }
  const hours=state=>state?.end>0 && state.end%3600000===0;
  const flagLabel=side=>side==="left"?"左旗　":side==="right"?"右旗　":"";
  function renderAvailability(){
    let kind="loading",label="讀取中",info="正在確認戰場狀態";
    if(unavailable || round?.paused){
      kind="paused";label="暫停進場";info=unavailable?"暫時無法取得戰況，正在重新連線":"戰場暫停中";
    }else if(round?.rules?.enabled===false){
      kind="closed";label="已關閉";info="目前停止開放，城主維持不變";
    }else if(round?.open===false){
      kind="waiting";label="等待開戰";
      info=round.nextStart?"下場　"+flagLabel(round.nextCastle)+warDate.format(round.nextStart)+"（台灣時間）":"尚未安排下一場";
    }else if(round){
      kind="live";label="戰鬥中";
      info=flagLabel(round.castle)+timeOf(round.start)+"–"+(round.end-round.start>=86400000||timeOf(round.end)<timeOf(round.start)?"隔日 ":"")+timeOf(round.end)+"（台灣時間）";
    }
    availability.dataset.state=kind;
    const badge=get(".war-current b"),detail=get(".war-current span");
    if(badge.textContent!==label)badge.textContent=label;
    if(detail.textContent!==info)detail.textContent=info;
    const lines=unavailable?[]:(round?.scheduleChanges??[]).map(changeText);
    if(lines.length && !(kind==="live" || kind==="waiting"&&round.nextStart))lines[0]+="（台灣時間）";
    const key=lines.join("\n");
    if(upcomingKey===key)return;
    upcomingKey=key;
    upcoming.hidden=!lines.length;
    upcoming.replaceChildren();
    if(!lines.length)return;
    const first=text("div");
    first.append(text("b","排程預告"),text("span",lines[0]));
    upcoming.append(first);
    if(lines.length>1){
      const more=text("details");
      more.append(text("summary","另有 "+(lines.length-1)+" 筆變更"));
      for(const line of lines.slice(1))more.append(text("div",line));
      upcoming.append(more);
    }
  }
  function closedText(state){
    if(state.rules?.enabled===false||!state.nextStart)return labels.closed;
    return "尚未開放　下次開戰 "+flagLabel(state.nextCastle)+warDate.format(state.nextStart)+"（台灣時間）";
  }
  function header(){
    renderAvailability();
    head.replaceChildren(
      text("b",guild+"　·　"+profile.name+"（"+native.jobName(job,gender)+"）"),
      text("span",round && round.open!==false && !unavailable?"戰場 Lv."+round.level+"　原城主　"+(round.owner?.name??"無"):""));
  }
  function step(next){
    if(connecting)return;
    refreshCardOptions=null;
    closeTalents?.();closeTalents=null;
    page=next;
    root.classList.toggle("panel-window",page==="talents");
    content.className=page==="talents"?"ro-body panel-body":"";
    content.replaceChildren();content.scrollTop=0;
    nav.replaceChildren();tools.replaceChildren(status);
    notify("");
    const pages={talents:"① 職業天賦",skills:"② 出戰技能",gear:"③ 制式裝備",cards:"④ 選擇卡片",records:"紀錄",score:"戰況"};
    for(const [key,title] of Object.entries(pages)){
      const b=button(title,()=>step(key),page===key);
      if(title.includes(" ")){
        const [number,label]=title.split(" ");
        b.setAttribute("aria-label",title);
        b.replaceChildren(text("span",number+" ","war-step-number"),label);
      }
      b.dataset.warTab=key;
      b.setAttribute("aria-pressed",String(key===page));
      nav.append(b);
    }
    if(page==="talents"){
      renderTalents();
      tools.append(button("選擇技能",()=>step("skills"),true));
    }else if(page==="skills"){
      const plan=selection();
      const list=text("div",null,"tk-detail war-skills");
      content.append(list);
      native.renderTowerSkills(list,plan,skills=>{
        const top=list.querySelector(".tk-grow").scrollTop;
        build.skills=skills;
        remember();
        step("skills");
        content.querySelector(".tk-grow").scrollTop=top;
      },{title:"出戰技能",hint:"紫色鎖定格由開局天賦提供，會占用名額。進場後只能強化已帶入的招式，離場後可重新選招。"});
      tools.append(button("選擇裝備",()=>step("gear"),true));
      notify("已選 "+plan.equipped.length+" / "+plan.max+" 招");
    }else if(page==="gear"){
      const slots=warSlots(build.gear);
      content.append(text("p",native.jobName(job,gender)+"的城戰配給 · 數字為卡槽數。個人裝備、精煉、寶石和寵物不會帶入。"));
      for(const row of Object.keys(STANDARD)){
        const line=text("div",null,"war-gear");
        const side=row==="shield",slot=side&&slots.offhand?slots.offhand:slots[row];
        if(!slot){
          line.append(text("b",job==="assassin"?"副手":"盾牌"),text("small",job==="assassin"?"拳刃占用雙手。選擇短劍或單手劍可雙持或搭配盾牌。":"雙手武器無法搭配盾牌或盾牌卡。"));
          content.append(line);
          continue;
        }
        line.append(text("b",slot[0]+" ×"+slot[1]));
        const options=text("div",null,"war-options");
        for(const k of side?["shield","offhand"]:[row])for(const i of gearOptions(job,k,gender,build.gear.weapon)){
          const [name,desc]=STANDARD[k==="offhand"?"weapon":k][i];
          const b=button("",()=>{
            const count=warCards(build).length;
            const removed=slots.offhand?gearName("offhand"):"盾牌";
            if(k==="weapon")equipWeapon(build,i);
            else if(side)equipOffhand(build,k,i);
            else build.gear[k]=i;
            if(k==="weapon"||side)build.skills=selection().chosen;
            remember();
            const top=content.scrollTop;step("gear");content.scrollTop=top;
            if(count>warCards(build).length)notify("已卸下"+removed+"及其卡片。");
          });
          b.className="war-choice";b.dataset.slot=k;b.dataset.variant=i;
          b.setAttribute("aria-pressed",String(build.gear[k]===i));
          const copy=text("span");
          const details=k==="offhand"?"武器卡 ×"+SLOTS.weapon[1]+" · 攻擊 +"+WAR_WEAPONS[i].atk
            :side&&job==="assassin"?"盾牌卡 ×"+SLOTS.shield[1]+" · "+desc:desc;
          copy.append(text("b",k==="offhand"?"副手"+WAR_WEAPONS[i].name:name),text("small",details));
          b.append(copy);
          options.append(b);
        }
        line.append(options);
        content.append(line);
      }
      const stats=warStats(job,build);
      const main=WAR_WEAPONS[build.gear.weapon],side=WAR_WEAPONS[build.gear.offhand];
      notify(weaponName(build)+" · 攻擊 +"+(main.atk+(side?.atk??0))+(main.matk?" · 魔攻 +"+main.matk:"")+" · 防禦 +"+stats.def+" · 生命 "+stats.mhp);
      tools.append(button("選擇卡片",()=>step("cards"),true));
    }else if(page==="cards"){
      renderCards();
    }else if(page==="summary"){
      renderSummary();
    }else if(page==="records"){
      renderRecords();
    }else{
      const rule=round?.rules;
      showMerit();
      const regen=rule?.regenPercent??METAL_REGEN.percent;
      const opening=rule?.opening??1;
      const endLabel=hours(round)?"整點":"結算";
      content.append(text("p",`華麗金屬被擊破後，最後一擊的公會改為防守。${WAR_RESTART_MS/1000} 秒內可繼續戰鬥或主動離場，倒數結束後場內玩家回到戰前準備。金屬重生時回滿血，全場共用 ${rule?.protection??METAL_PROTECTION_MS/1000} 秒無敵時間。來自敵方玩家的傷害降至原本的 ${rule?.pvp??PVP_RATIO*100}%，同公會免傷。`),
        text("p",regen?`華麗金屬連續 ${rule?.regenDelay??METAL_REGEN.delayMs/1000} 秒未受傷後，每 ${rule?.regenInterval??METAL_REGEN.intervalMs/1000} 秒恢復最大生命值的 ${regen}%。再次受傷會中斷恢復並重新計時。`:"華麗金屬不會自動回血。"),
        text("p",round?.holdPoints
          ? `👑 本場排名　原城主開場已有 ${opening} 次攻佔。每次攻佔得 1 分，${endLabel}時的守方另得 ${round.holdPoints} 分。最高分獲勝，同分依序看原城主、擊殺數、先達成者。`
          : `👑 原城主開場已有 ${opening} 次攻佔。攻佔最多者獲勝，並列時原城主優先，其餘先比擊殺數，再比達成順序。`));
      content.append(text("p",`開戰或戰場重開時，守方公會可先進場，其他公會等 ${DEFENDER_PRIORITY_MS/1000} 秒。無城主時全員可立即進場。進場與復活同時倒數，兩者都結束就能進場。`));
      content.append(text("p","傷害、減傷、閃避、回血和技能冷卻由伺服器判定。多段攻擊與持續傷害會在施放時合併結算。換裝、復活或重連都會保留剩餘冷卻時間。"));
      if(rule)content.append(text("p",`復活等待 ${rule.respawn} 秒，每次陣亡再增加 ${rule.respawnStep} 秒，最多 ${rule.respawnMax} 秒。`));
      if(round?.castles){
        if(rule.enabled && rule.schedule==="dual" && round.scheduleChanges?.length)
          content.append(text("h3","現行時段與城主"));
        for(const side of ["left","right"]){
          const start=side==="left"?rule.startMinute:rule.rightMinute;
          const duration=side==="left"?rule.duration:rule.rightDuration;
          const slot=rule.enabled && rule.schedule==="dual"?slotText(start,duration)+"　":"";
          content.append(text("p",flagLabel(side)+slot+"城主　"+(round.castles[side]?.name??"無")));
        }
      }
      if(round?.open===false){
        if(!round.castles)content.append(text("p","城主　"+(round.owner?.name??"無")));
      }else if(round){
        content.append(text("h3","戰場 Lv."+round.level+"　保底 "+guaranteedChests(round.level)+" 箱，最多 "+chestLimit(round.level)+" 箱"),
          text("p","全場共享經驗，個人打怪最多領先 5 級。每 5 級補足一次免費開箱，另可花 Zeny 提前開 2 箱。每次攻佔後，戰場從 Lv.1 開始，寶箱和場內成長重算。"));
        const defense=text("h3",null,"war-defense");
        defense.append(text("span","本場防守　"+(round.rows.find(r=>r.id===round.holder)?.name??"尚無")),
          text("span","華麗金屬最大血量 "+round.maxMetal.toLocaleString("zh-TW")));
        content.append(defense);
        if(round.rows.length)content.append(warRanking(round.rows,emblem));
        if(round.previous){
          content.append(text("h3","上一場"+flagLabel(round.previous.castle)+"城主　"+(round.previous.winner?.name??"無人攻佔")),warRanking(round.previous.rows,emblem));
        }
      }
      tools.append(historyButton(()=>{header();step("score");void loadStatus(true);}),
        button("更新戰況",()=>loadStatus(true)),button("返回準備",()=>step(readyPage()),true));
    }
  }
  function confirm(title,message,action,accept,cancel="取消",decline){
    closeTalents?.();
    const dialog=text("dialog",null,"ro-window npc-window");
    const body=text("div",null,"ro-body"),buttons=text("div",null,"btn-row pad");
    body.append(text("div",message,"npc-text"));
    buttons.append(text("span",null,"spacer"),button(cancel,()=>{dialog.close();decline?.();}),
      button(action,()=>{dialog.close();accept();},true));
    dialog.append(text("div",title,"ro-title"),body,buttons);
    dialog.setAttribute("aria-label",title);
    dialog.onclose=()=>dialog.remove();
    content.append(dialog);
    dialog.showModal();
    buttons.lastElementChild.focus();
  }
  function renderTalents(){
    // The character tab supplies the translated instructions, reset controls
    // and responsive tree layout. Only this copy can change the war draft.
    const hero=preview();
    const board=text("div",null,"talent-trees");
    const row=document.querySelector("#cp-tab-talents .cp-reset-row").cloneNode(true);
    const reset=row.querySelector("#cp-reset"),specReset=row.querySelector("#cp-spec-reset");
    reset.removeAttribute("id");specReset.removeAttribute("id");
    reset.dataset.warReset="";specReset.dataset.warSpecReset="";
    const tip=text("div",null,"tooltip hidden");
    content.append(board,row,tip);

    function render(effect){
      panel.render(treeJob,branch,effect);
      const active=WAR_JOBS[treeJob]?treeJob:job;
      const applied=matchesCharacterTree();
      load.classList.toggle("hidden",applied);
      const prefix=applied?(characterTree.skipped?"已略過不符規則的配點 · ":"已套用角色天賦 · "):"";
      notify(prefix+native.jobName(active,gender)+"剩餘 "+native.trees.skillLeft(hero,active)+" 點");
    }
    function update(effect){
      build.talents=hero.talents;
      build.spec=hero.spec??null;
      build.secondarySpec=hero.secondarySpec;
      build.skills=selection().chosen;
      remember();
      render(effect);
    }
    const panel=native.createTalentPanel({
      read:()=>hero,board,tooltip:tip,reset,specReset,
      onChange:update,
      onJob(id){treeJob=id;branch=id===job?(build.spec??0):0;render();},
      onBranch(index){branch=index;render();},
      onSpec(index){
        const name=board.querySelector(".tree-col.t"+index+" .tree-head b").textContent;
        const second=hero.spec!=null;
        const tip=advancedJob?"兩條專精共用 "+def.advancedPoints+" 點，可免費重置。":"可免費重置。";
        confirm(second?"第二專精":"專精","選擇「"+name+"」為公會戰"+(second?"第二":"")+"專精？"+tip,"選擇",()=>{
          if(second)hero.secondarySpec=index;
          else hero.spec=index;
          branch=index;
          update({pick:index});
        });
      },
    });
    closeTalents=panel.close;
    const load=button("重新帶入角色天賦",()=>{
      applyCharacterTalents();
      remember();
      step("talents");
    });
    load.dataset.warImport="";
    row.insertBefore(load,specReset);
    reset.onclick=()=>{
      const next=native.trees.resetTalents(hero,treeJob);
      if(Object.keys(next).length===Object.keys(hero.talents).length)return;
      confirm(reset.textContent,"重置公會戰的"+native.jobName(treeJob,gender)+"天賦並取回點數？角色本身的配點不會改變。","重置",()=>{
        hero.talents=next;
        update();
      });
    };
    specReset.onclick=()=>confirm(specReset.textContent,"重置公會戰專精並取回二轉天賦點數？角色本身的專精不會改變。","重置",()=>{
      const old=[hero.spec,hero.secondarySpec].filter(index=>index!=null);
      delete hero.spec;
      delete hero.secondarySpec;
      hero.talents=native.trees.resetTalents(hero,job);
      update({reset:old});
    });
    render();
  }
  function enterButton(){
    const party=getParty();
    const grouped=party?.mids.length>1;
    const proceed=()=>connect(false,party);
    const enter=button(grouped?"組隊進場":"進入戰場",()=>{
      const missing=warCards(build).filter(id=>!supported(id));
      if(round&&missing.length)return reviewCards(missing);
      const plan=selection();
      if(!plan.needsConfirmation)return proceed();
      confirm("尚未選滿技能","已選 "+plan.equipped.length+" / "+plan.max+" 招。要補選或替換技能，需先離開戰場。",
        "選擇技能",()=>step("skills"),grouped?"組隊進場":"直接進場",proceed);
    },true);
    if(grouped)notify("全隊 "+party.mids.length+" 人須同公會。各自確認後一起出現在同一角。");
    enter.id="war-enter";
    enter.dataset.label=enter.textContent;
    tools.append(enter);
    updateWait();
  }
  function renderRecords(){
    const list=text("div",null,"war-records");
    const describe=kit=>{
      const points=Object.values(kit.talents).reduce((sum,n)=>sum+n,0);
      return [weaponName(kit),"天賦 "+points+" 點",
        "技能 "+warSkillSelection(job,kit,gender).equipped.length+"/"+def.limit,"卡片 "+warCards(kit).length+"/"+cardCapacity(warSlots(kit.gear))].join(" · ");
    };
    const currentKit=text("div",null,"war-current-kit");
    currentKit.append(text("b","目前配置"),text("span",describe(build)));
    content.append(currentKit,list);
    tools.append(button("返回準備",()=>step(readyPage()),true));
    const hint="紀錄只存於此瀏覽器，每個職業各有 "+WAR_RECORD_SLOTS+" 格。";
    let closeEditor;
    function draw(message=hint){
      closeEditor=null;
      list.replaceChildren();
      try{
        for(let n=1;n<=WAR_RECORD_SLOTS;n++)list.append(recordRow(n,memory.readRecord(n)));
        notify(message);
      }catch(error){list.replaceChildren();notify(error.message);}
    }
    function recordRow(n,entry){
      const row=text("div",null,"war-record");
      row.dataset.warRecord=n;
      row.setAttribute("role","group");
      row.setAttribute("aria-label","紀錄 "+n);
      const number=text("b",String(n),"war-record-number");
      const info=text("div",null,"war-record-info"),actions=text("div",null,"war-record-actions");
      if(entry?.build){
        const stamp=new Date(entry.at).toLocaleString("zh-TW",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false});
        info.append(text("b",entry.name),text("time",stamp),text("small",describe(entry.build)));
        const load=button("載入",()=>edit("load"),true);
        if(entry.build.advancedJob&&entry.build.advancedJob!==advancedJob){
          load.disabled=true;
          info.append(text("span","需對應的進階二轉職業"));
        }
        actions.append(load);
      }else{
        info.append(text("span",entry?"配置已失效，請重新儲存。":"尚未儲存"));
      }
      actions.append(button(entry?"覆寫":"儲存目前配置",()=>edit("save")));
      if(entry)actions.append(button("刪除",()=>edit("delete")));
      row.append(number,info,actions);
      function edit(mode){
        const save=mode==="save",load=mode==="load";
        closeEditor?.();
        const trigger=document.activeElement;
        closeEditor=()=>{
          row.replaceChildren(number,info,actions);
          closeEditor=null;
          notify(hint);
        };
        function cancelEdit(){closeEditor();trigger?.focus();}
        const form=text("form",null,"war-record-form");
        const input=text("input");
        if(save){
          input.maxLength=16;
          input.value=entry?.name??"";
          input.placeholder="配置 "+n;
          input.setAttribute("aria-label","配置名稱");
          input.id="war-record-name";
          const label=text("label",entry?"覆寫第 "+n+" 格":"儲存到第 "+n+" 格");
          label.htmlFor=input.id;
          form.append(label,input);
        }else{
          const name=entry.name??"第 "+n+" 格";
          form.append(text("b",load?"用「"+name+"」取代目前配置？":"刪除「"+name+"」？"));
        }
        const cancel=button("取消",cancelEdit);
        const accept=text("button",save?(entry?"確認覆寫":"確認儲存"):load?"確認載入":"確認刪除","ro-btn small primary");
        accept.type="submit";
        const controls=text("div",null,"war-record-actions");
        controls.append(cancel,accept);form.append(controls);
        form.onkeydown=e=>{
          if(e.key==="Escape"&&!e.isComposing){e.preventDefault();cancelEdit();}
        };
        form.onsubmit=e=>{
          e.preventDefault();
          try{
            if(JSON.stringify(memory.readRecord(n))!==JSON.stringify(entry)){
              return draw("第 "+n+" 格已在其他分頁更新，請重新確認。");
            }
            if(save){
              memory.saveRecord(n,input.value,build);
              draw("已儲存到第 "+n+" 格。");
            }else if(load){
              build={...structuredClone(entry.build),advancedJob};
              treeJob=job;branch=build.spec??0;
              remember();
              step(readyPage());
              notify("已載入「"+entry.name+"」。"+(selection().needsConfirmation?"仍有空格，可繼續選招。":""));
            }else{
              memory.deleteRecord(n);
              draw("已刪除第 "+n+" 格，目前配置不變。");
            }
          }catch(error){notify(error.message);}
        };
        row.replaceChildren(number,form);
        if(save){input.focus();input.select();}else cancel.focus();
      }
      return row;
    }
    draw();
  }
  // The server stores card IDs. Derive their equipment from the same slot
  // rules for editing and quick entry, including two-handed loadouts.
  function renderSockets(slots,actions){
    const rack=text("div",null,"war-rack");
    const heading=text("div",null,"war-rack-title");
    heading.append(text("b","裝備與插卡"),text("span","卡片　"+warCards(build).length+" / "+cardCapacity(slots)));
    if(actions){
      const browse=button("全部卡片",()=>actions.choose(""));
      browse.className="war-browse-all";
      heading.append(browse);
    }
    rack.append(heading);
    for(const [key,[slotName,capacity]] of Object.entries(slots)){
      const index=build.gear[key],name=gearName(key);
      const equipped=slotCards(key);
      const row=text("div",null,"war-socket-row");
      row.dataset.equipment=key;
      row.setAttribute("role","group");
      row.setAttribute("aria-label",slotName+" · "+name);
      const gear=actions?button("",()=>actions.choose(key)):text("div");
      gear.className="war-socket-gear";
      if(actions)gear.setAttribute("aria-label","篩選"+slotName+"卡片 · "+name);
      const label=text("span");
      label.append(text("small",slotName+"　"+equipped.length+"/"+capacity),text("b",name));
      const icon=key==="weapon"||key==="offhand"?WAR_WEAPONS[index].id:gearIcons[cardType(key)][index];
      gear.append(picture(new URL("./assets/items/"+icon+".png",import.meta.url).href),label);
      const sockets=text("div",null,"war-sockets");
      for(let n=0;n<capacity;n++){
        const id=equipped[n];
        if(id==null){
          const empty=actions?button("選擇卡片",()=>actions.choose(key)):text("span","空卡槽");
          empty.className="war-socket-empty";
          empty.setAttribute("aria-label",name+" 第 "+(n+1)+" 槽，"+empty.textContent);
          sockets.append(empty);
          continue;
        }
        const card=native.card(id);
        const filled=text("div",null,"war-socket-card");
        filled.dataset.equippedCard=id;
        filled.title=card.name+" · "+card.effects;
        filled.append(picture(card.icon),text("span",card.name));
        if(actions){
          const remove=button("",()=>actions.remove(id));
          remove.className="war-eject";
          remove.setAttribute("aria-label","從"+name+"卸下"+card.name);
          remove.title="卸下"+card.name;
          filled.append(remove);
        }
        sockets.append(filled);
      }
      row.append(gear,sockets);
      rack.append(row);
    }
    return rack;
  }
  function renderSummary(){
    const summary=text("div",null,"war-summary");
    function group(label,items){
      const row=text("div",null,"war-items");
      for(const {icon,name} of items){
        const item=text("span");
        if(icon)item.append(picture(icon));
        item.append(name);
        row.append(item);
      }
      summary.append(text("h3",label),row);
    }
    const slots=warSlots(build.gear);
    group("職業天賦",native.trees.lineage(job).map(id=>({
      name:native.jobName(id,gender)+" "+native.trees.spent(build.talents,id)+" 點",
    })));
    const {equipped,fixed}=selection();
    group("技能　"+equipped.length+" / "+def.limit,equipped.map(id=>{
      const skill=native.skill(id);
      return fixed.includes(id)?{...skill,name:"🔒 "+skill.name}:skill;
    }));
    summary.append(renderSockets(slots));
    content.append(summary);
    notify(enteredStart!=null?"已保留上次配置，可調整後再進場。":"出戰配置已就緒。");
    enterButton();
  }
  function reviewCards(ids){
    stop();
    step("cards");
    const names=ids.map(id=>native.card(id).name).join("、");
    confirm("確認公會戰卡片","戰鬥伺服器尚未開放"+names+"。要從目前配置卸下嗎？已存的紀錄會保留。","卸下卡片",()=>{
      for(const key of ["cards","accessory2Cards","offhandCards"]){
        if(build[key])build[key]=build[key].filter(id=>!ids.includes(id));
      }
      remember();
      step("cards");
      notify("已卸下"+names+"，可重新選卡或進場。");
    });
  }
  function renderCards(){
    // Compute descriptions and build the full catalog only on the editor tab.
    cards??=Object.entries(WAR_CARDS).map(([key,spec])=>{
      const id=Number(key);
      return {id,...spec,...native.card(id)};
    });
    const slots=warSlots(build.gear);
    const available=cards.filter(card=>slots[card.slot]);
    const targetName=key=>cardType(key)==="accessory"&&build.gear.accessory===build.gear.accessory2
      ?slots[key][0]:gearName(key);
    const selectedCount=key=>slotCards(key).length;
    const query=text("input");query.type="search";query.placeholder="搜尋卡名或效果";query.setAttribute("aria-label",query.placeholder);
    const slot=text("select");slot.setAttribute("aria-label","卡片部位");slot.add(new Option("全部部位",""));
    for(const [k,[name]] of Object.entries(slots))slot.add(new Option(name,k));
    const mvp=button("只看王卡",()=>{mvp.setAttribute("aria-pressed",String(mvp.getAttribute("aria-pressed")!=="true"));filter();});
    mvp.setAttribute("aria-pressed","false");
    const editor=text("div",null,"war-card-editor"),book=text("div",null,"war-book");
    const bar=text("div",null,"war-filters"),list=text("div",null,"war-cards");
    const title=text("b"),count=text("span"),top=text("div",null,"war-book-title");
    const back=button("返回裝備",()=>{showRack(slot.value);hint();});
    back.className="war-back-to-gear";
    const noResults=text("p","沒有符合條件的卡片。","war-no-cards");
    top.append(title,count,back);
    bar.append(top,query,slot,mvp);
    book.append(bar,list,noResults);
    let rack=renderSockets(slots,{choose,remove});
    editor.append(rack,book);
    content.append(editor);
    enterButton();
    const options=available.map(card=>{
      const b=button("",()=>toggle(card));
      b.className="war-choice";b.dataset.card=card.id;
      const desc=text("span"),name=text("b",card.name);
      if(card.mvp)name.prepend(text("span","王卡","war-mvp"));
      desc.append(name,text("small",card.effects));
      const state=text("strong");
      b.append(picture(card.icon),desc,state);
      list.append(b);
      return {card,b,state,search:[card.name,card.effects,String(card.id)].join(" ").toLowerCase()};
    });
    function showRack(key){
      editor.classList.remove("war-browsing");
      const target=key?rack.querySelector('[data-equipment="'+key+'"] .war-socket-gear'):rack.querySelector("button");
      target?.focus({preventScroll:true});
      target?.scrollIntoView({block:"nearest"});
    }
    function hint(){
      const key=slot.value;
      if(!key)return notify("每種卡限一張，離場後可重新配卡。");
      const gear=targetName(key);
      notify(selectedCount(key)===slots[key][1]
        ?gear+"已插滿，換卡前請先卸下一張。"
        :"選擇要插入"+gear+"的卡片。");
    }
    function filter(resetScroll=true){
      const word=query.value.trim().toLowerCase(),key=slot.value;
      const bossOnly=mvp.getAttribute("aria-pressed")==="true";
      let shown=0;
      const type=cardType(key);
      for(const {card,b,search} of options){
        b.hidden=!!((type&&card.slot!==type)||(bossOnly&&!card.mvp)||!search.includes(word));
        if(!b.hidden)shown++;
      }
      for(const row of rack.querySelectorAll("[data-equipment]")){
        row.querySelector(".war-socket-gear").setAttribute("aria-pressed",String(row.dataset.equipment===key));
      }
      title.textContent=key?targetName(key)+"可用卡片":bossOnly?"王卡":"卡片清單";
      count.textContent=shown+" 種";
      noResults.hidden=shown!==0;
      if(resetScroll)list.scrollTop=0;
      hint();
    }
    function filterSlot(){
      // Show existing cards first when inspecting a slot. Keep the order
      // stable during a click so the next card doesn't move under the finger.
      const selected=slot.value?slotCards(slot.value):[];
      const installed=selected.map(id=>options.find(({card})=>card.id===id).b);
      const rest=options.filter(({card})=>!selected.includes(card.id));
      list.replaceChildren(...installed,...rest.map(({b})=>b));
      refresh();
      list.scrollTop=0;
    }
    function choose(key){
      slot.value=key;query.value="";mvp.setAttribute("aria-pressed","false");
      editor.classList.add("war-browsing");
      filterSlot();
      if(back.getClientRects().length)back.focus({preventScroll:true});
    }
    function remove(id){
      const card=cards.find(c=>c.id===id);
      const key=cardSlot(card);
      toggle(card);
      rack.querySelector('[data-equipment="'+key+'"] .war-socket-gear')?.focus({preventScroll:true});
    }
    function cardSlot(card){
      const first=card.slot,second=first==="weapon"?"offhand":first==="accessory"?"accessory2":null;
      if(!second||!slots[second])return first;
      if(cardList(build,second).includes(card.id))return second;
      if(build.cards.includes(card.id))return first;
      if(slot.value===first||slot.value===second)return slot.value;
      return selectedCount(first)<slots[first][1]?first:second;
    }
    function toggle(card){
      const key=cardSlot(card),gear=targetName(key);
      const target=cardList(build,key);
      const index=target.indexOf(card.id),used=index!==-1;
      if(used)target.splice(index,1);
      else if(selectedCount(key)>=slots[key][1]){
        notify(slots[key][0]+"插槽已滿，請先從"+gear+"卸下卡片。");
        editor.classList.remove("war-browsing");
        const row=rack.querySelector('[data-equipment="'+key+'"]');
        row.scrollIntoView({block:"nearest"});
        row.querySelector(".war-eject")?.focus({preventScroll:true});
        return;
      }else target.push(card.id);
      remember();
      const rackTop=rack.scrollTop,updated=renderSockets(slots,{choose,remove});
      rack.replaceWith(updated);rack=updated;
      rack.scrollTop=rackTop;
      refresh();
      if(!used&&slot.value===key&&selectedCount(key)===slots[key][1]&&back.getClientRects().length)showRack(key);
      notify(used?"已從"+gear+"卸下"+card.name+"。":card.name+"已插入"+gear+"。");
    }
    refreshCardOptions=()=>{
      const equipped=new Set(warCards(build));
      for(const {card,b,state} of options){
        const chosen=equipped.has(card.id),key=cardSlot(card);
        b.setAttribute("aria-pressed",String(chosen));
        b.disabled=chosen?!!slot.value&&slot.value!==key:!supported(card.id);
        const gear=targetName(key);
        state.textContent=!supported(card.id)?"尚未開放":chosen?"已插入":slots[key][0];
        if(chosen)state.append(text("small",gear));
        state.title=gear;
      }
    };
    function refresh(){
      refreshCardOptions();
      filter(false);
    }
    slot.onchange=filterSlot;
    query.oninput=()=>filter();
    refresh();
  }
  // Opening the dialog and immediately pressing Enter share a single lookup.
  // Only reuse a short-lived result within the same server hour. Joining
  // always needs a fresh pass and a server-confirmed round and loadout.
  function loadStatus(force=false){
    if(!force&&round&&!round.paused&&performance.now()<validUntil)return Promise.resolve(round);
    if(!pendingStatus)pendingStatus=fetchStatus().finally(()=>{pendingStatus=null;});
    return pendingStatus;
  }
  async function fetchStatus(){
    validUntil=0;
    try{
      if(!endpoint){
        const cfg=await (await fetch(new URL("./standalone-party-config.json",import.meta.url),{signal:AbortSignal.timeout(6000)})).json();
        if(disposed)return null;
        if(!cfg.enabled)throw Error();
        endpoint=new URL("guild-war",partyServerURL(cfg.serverUrl));
      }
      const began=performance.now();
      const response=await fetch(endpoint,{cache:"no-store",signal:AbortSignal.timeout(6000)});
      if(!response.ok)throw Error();
      const next=await response.json();
      if(disposed)return null;
      if(next.protocol!==WAR_PROTOCOL){
        notify(labels.upgrade);
        return null;
      }
      if(!Number.isFinite(next.start)||!Array.isArray(next.rows))throw Error();
      const newRound=enteredStart!=null&&enteredStart!==next.start;
      if(newRound){
        enteredStart=null;
        applyCharacterTalents();
      }
      const available=Array.isArray(next.cardIds)?new Set(next.cardIds):legacyCards;
      if(available.size!==serverCards.size||[...available].some(id=>!serverCards.has(id))){
        serverCards=available;
        refreshCardOptions?.();
      }
      setRound(next);
      validUntil=began+Math.min(5000,next.end-next.now-1000);
      if(records||settled)return next;
      header();
      if(!connecting){
        if(page==="score"||newRound){
          const scroll=content.scrollTop;
          step(page==="summary"?readyPage():page);
          if(page==="score")content.scrollTop=scroll;
        }
      }
      return next;
    }catch{
      if(!disposed){
        unavailable=true;
        renderAvailability();updateWait();
      }
      return null;
    }
  }
  function stop(){
    clearTimeout(timeout);clearTimeout(retry);clearTimeout(renew);
    const old=socket;socket=null;old?.close();
    connecting=false;tools.inert=nav.inert=content.inert=false;
  }
  function report(message){
    if(arena)arena.notify(message);
    else notify(message);
  }
  function dispose(){
    records?.destroy();
    if(disposed)return;
    clearInterval(settingsPoll);clearTimeout(phaseTimer);clearTimeout(waitTimer);victory?.remove();
    document.removeEventListener("visibilitychange",refreshStatus);
    disposed=true;closeTalents?.();stop();root.remove();onClose();
  }
  async function leave(mode,detail){
    if(returning||disposed)return;
    returning=true;
    victory?.remove();victory=null;
    stop();
    const previous=scene;
    arena?.destroy();arena=null;
    if(previous){
      await previous.loading?.catch(()=>{});
      await previous.exit?.();
      scene=null;
      if(!resume()){dispose();return;}
    }
    returning=false;
    if(mode==="close"){dispose();return;}
    if(!root.open)root.showModal();
    if(mode==="finish")finish(detail);
    else{header();step(readyPage());if(detail)notify(detail);}
  }
  function fail(reason){void leave("error",reason);}
  // The account service issues only one outstanding pass per player.
  // Serialize periodic renewal and casts until the socket acknowledges it.
  async function authorize(ws,skill){
    if(!ws||ws!==socket||ws.readyState!==WebSocket.OPEN||ws.authorizing){
      if(skill)arena?.notify("正在確認會籍，請稍後再試。");
      return;
    }
    ws.authorizing=true;
    clearTimeout(renew);
    try{
      const token=await ticket();
      if(ws!==socket)return;
      if(token)ws.send(JSON.stringify({t:skill?"skill":"renew",token,skill}));
      else fail(labels.membership);
    }catch{if(socket===ws)ws.close();}
  }
  function launch(packet) {
    if(scene){
      arena?.reconnect(packet);
      return;
    }
    const stats=warStats(job,build);
    // Only issued pieces are applied here. Monster cards are applied
    // once using the game's own card definitions in the native loadout.
    const issued=warStats(job,{...build,cards:[],offhandCards:[],accessory2Cards:[]});
    const {equipped,fixed}=selection();
    const kit={...build,equippedCards:warCards(build),equipped,fixed,stage:WAR_STAGE,pool:[...Object.keys(WAR_MONSTERS),...Object.keys(WAR_GUARDIANS)],
      mhp:stats.mhp,weaponId:WAR_WEAPONS[build.gear.weapon].id,
      applyEquipment(s){
        s.atk+=issued.attack;s.matk+=100+(issued.matk??0);s.def+=issued.def;
        s.damageMult+=issued.damageMult??0;
        s.armor+=issued.armor??0;s.damageReduction+=issued.damageReduction??0;
        s.speedMult+=issued.speedMult??0;s.haste+=issued.haste-1;
        s.critChance+=issued.critChance??0;s.areaMult+=issued.areaMult??0;
        s.flee+=issued.flee??0;s.regen+=issued.regen??0;
      }};
    const quit=()=>void leave("close");
    const send=msg=>{if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify(msg));};
    let roster,frame;
    // Both dialogs must be out of the browser's top layer before the native
    // canvas takes focus. Keep the same authenticated transport while loading.
    scene={};
    clearTimeout(phaseTimer);
    root.close();suspend();
    const runtime=native.launch({session:packet,build:kit,quit,takeParty,active:()=>!returning&&!disposed,
      create(game,adapters){
        arena=mountNativeWar({game,session:packet,build:kit,native:adapters,emblem,send,cast:skill=>authorize(socket,skill),quit,onRespawn:rememberWait});
        return arena;
      }});
    scene=runtime;scene.start=packet.start;
    runtime.buffer=event=>{if(event.t==="roster")roster=event;if(event.t==="frame")frame=event;};
    runtime.loading.then(()=>{
      if(scene!==runtime||returning||disposed)return;
      runtime.buffer=null;
      if(victory)arena.captured(victory);
      if(roster)arena.receive(roster);
      if(frame)arena.receive(frame);
    }).catch(error=>{
      console.warn("[guild war] Could not enter castle",error);
      if(!returning)fail("無法載入普隆德拉王座廳，請重新進場。");
    });
  }
  function restarted(packet){
    setRound(packet);validUntil=0;entryEpoch=undefined;
    const holder=packet.rows.find(row=>row.id===packet.holder)?.name;
    return leave("restart",(holder?holder+" 攻佔城池。":"")+"戰場已重開，等級和寶箱已重算。");
  }
  // A connection lost during the countdown can no longer resume its old seat.
  async function recoverCapture(){
    const next=await loadStatus(true);
    if(disposed||returning||!scene)return;
    if(!next)return fail(labels.unavailable);
    if(next.cancelledStart===scene.start)return fail(labels.cancelled);
    if(next.start!==scene.start)return leave("finish",next.previous);
    if(!next.restartAt)return restarted(next);
    const owner=next.rows.find(row=>row.id===next.holder);
    showCapture({guild:owner.name,emblem:owner.emblem,pixels:owner.pixels,seconds:Math.ceil((next.restartAt-next.now)/1000)});
    retry=setTimeout(recoverCapture,Math.min(1000,next.restartAt-next.now));
  }
  // A disconnected player stays suspended, keeping the native scene and its
  // progress. Poll only the public match status until a new ticket can be used.
  function resumeAfterDeath(){
    if(disposed||returning||!arena)return;
    const left=wait?wait.until-performance.now():0;
    arena.respawn(left);
    if(left<=0)return connect(true);
    retry=setTimeout(resumeAfterDeath,Math.min(left,1000));
    if(performance.now()-receivedAt>=2000)void loadStatus(true);
  }
  async function connect(rejoin=false,party){
    if(disposed||returning||connecting)return;
    if(!warBuild(job,build,gender))return report(labels.build);
    if(!rejoin&&(party===null||JSON.stringify(party)!==JSON.stringify(getParty())))return fail(labels.party);
    const grouped=party?.mids.length>1;
    connecting=true;
    tools.inert=nav.inert=content.inert=true;
    report(rejoin?"連線中斷，正在重新加入…":"正在確認公會資格…");
    const start=rejoin?scene.start:round?.start,previousStart=enteredStart;
    try{
      // A pass is single-use. Only request it on entry, in parallel with
      // status if that lookup is still running or needs refreshing.
      const [state,pass]=await Promise.all([loadStatus(rejoin),grouped?null:ticket()]);
      if(disposed||returning)return;
      if(!rejoin&&JSON.stringify(party)!==JSON.stringify(getParty()))return fail(labels.party);
      if(rejoin&&state?.cancelledStart===start)return fail(labels.cancelled);
      if(state?.open===false)return fail(closedText(state));
      if(!state || state.paused)return fail(status.textContent===labels.upgrade?labels.upgrade:"公會戰服務尚未開放或暫停中。");
      if(start!==undefined&&state.start!==start)return leave("finish",state.previous);
      if(state.restartAt)return rejoin?recoverCapture():fail(labels.restarting);
      if(rejoin&&state.epoch!==entryEpoch)return restarted(state);
      if(priorityLeft()&&!defending())return fail(labels.defender_priority);
      if(previousStart!=null&&enteredStart==null)return fail("新場次已套用角色天賦，請重新確認出戰配置。");
      if(!rejoin){
        const missing=warCards(build).filter(id=>!supported(id));
        if(missing.length)return reviewCards(missing);
      }
      if(!grouped&&!pass)return fail(labels.membership);
      const url=new URL(endpoint);
      url.protocol=url.protocol==="https:"?"wss:":"ws:";
      url.pathname+="/socket";
      const ws=socket=new WebSocket(url);
      const guildArt=new Map();
      timeout=setTimeout(()=>{if(ws===socket)ws.close();},9000);
      const display={name:profile.name,look:warAppearance(job,profile.look,build.gear)};
      const join=token=>ws.send(JSON.stringify({t:"join",v:WAR_PROTOCOL,start:round.start,token,profile:display,build,
        reconnect:rejoin,...rejoin?{epoch:entryEpoch}:{}}));
      ws.onopen=()=>grouped?ws.send(JSON.stringify({t:"party",v:WAR_PROTOCOL,start:round.start,party})):join(pass);
      ws.onmessage=async event=>{
        if(disposed||socket!==ws)return;
        const packet=JSON.parse(event.data);
        // While the map loads only the last roster is kept. Resolve compact
        // rosters here so a preceding crest update or removal isn't lost.
        if(packet.t==="roster"){
          if(packet.reuseEmblems){
            for(const row of packet.rows)row.pixels=guildArt.get(row.id);
          }else{
            guildArt.clear();
            for(const row of packet.rows)if(row.pixels)guildArt.set(row.id,row.pixels);
          }
        }
        if(grouped&&connecting&&packet.t==="waiting"){
          clearTimeout(timeout);
          timeout=setTimeout(()=>{if(ws===socket)fail(labels.party_timeout);},125000);
          notify("已準備 "+packet.count+"/"+packet.total+"，等候同公會隊友按「組隊進場」。");
          tools.inert=false;
          tools.replaceChildren(status,button("取消等候",()=>fail("已取消組隊進場。")));
          return;
        }
        if(grouped&&connecting&&packet.t==="authorize"){
          clearTimeout(timeout);
          timeout=setTimeout(()=>{if(ws===socket)fail(labels.party_timeout);},16000);
          tools.inert=true;
          notify("全員已準備，正在確認會籍…");
          try{
            const token=await ticket();
            if(ws!==socket)return;
            if(!token)return fail(labels.party_guild);
            join(token);
          }catch{if(ws===socket)fail(labels.unavailable);}
          return;
        }
        if(packet.t==="error"){
          if(packet.error==="respawning"&&packet.retryAfterMs>0){
            rememberWait(packet.retryAfterMs,packet.epoch,grouped);
            if(rejoin&&arena){stop();return resumeAfterDeath();}
            return leave("error");
          }
          if(packet.error==="defender_priority")void loadStatus(true);
          if(packet.error==="restarting"){
            if(scene){stop();return recoverCapture();}
            void loadStatus(true);
          }
          if(packet.error==="locked")return fail(packet.job===job?"請先離開原戰場，再以新配置進場。":"請換回本場原職業。");
          return fail(labels[packet.error]??"無法加入公會戰。");
        }
        if(packet.t==="cancelled"){
          enteredStart=null;rememberWait(0);validUntil=0;
          await leave("error",labels.cancelled);
          if(!disposed)void loadStatus(true);
          return;
        }
        if(packet.t==="result")return leave("finish",packet);
        if(packet.t==="captured")return showCapture(packet);
        if(packet.t==="restart")return restarted(packet);
        if(packet.t==="welcome"){
          clearTimeout(timeout);
          rememberWait(0);
          connecting=false;retries=0;enteredStart=packet.start;entryEpoch=packet.epoch;
          remember();
          // Older v2 battle nodes omit the cosmetic layers in their welcome.
          if(!packet.profile.look.equip)packet.profile.look=display.look;
          try{launch(packet);}catch(error){
            console.warn("[guild war] Scene unavailable",error);
            return fail("無法切換戰場，請返回選角畫面再試。");
          }
          renew=setTimeout(()=>authorize(ws),20000);
        }else if(packet.t==="skills"){
          if(packet.ack){
            ws.authorizing=false;
            clearTimeout(renew);
            renew=setTimeout(()=>authorize(ws),20000);
          }
          arena?.receive(packet);
        }else if(scene?.buffer)scene.buffer(packet);else arena?.receive(packet);
      };
      ws.onclose=()=>{
        if(disposed||socket!==ws)return;
        stop();
        if(victory){arena?.suspend();return recoverCapture();}
        if(!arena||++retries>3)return fail("戰場連線中斷，請重新加入。");
        arena.suspend();
        report("連線中斷，正在重新加入…");
        if(wait)return resumeAfterDeath();
        retry=setTimeout(()=>connect(true),1200*retries);
      };
    }catch{if(!disposed)fail("無法驗證會籍，請重新開啟公會戰。");}
  }
  function finish(result){
    settled=true;
    void loadStatus(true);
    nav.replaceChildren();
    head.replaceChildren(text("b",flagLabel(result?.castle)+(hours(result)?"整點結算":"本場結算")+"　·　"+(result?.winner ? result.winner.name+" 取得城池" : "本場無人取得城池")));
    content.replaceChildren(warRanking(result?.rows??[],emblem));
    if(result)showMerit(result);
    const winner=result?.rows?.find(row=>row.winnerMerit);
    if(winner)content.append(text("p",winner.name+" 成為城主，額外獲得 "+winner.winnerMerit+" 點公會戰功。"));
    const defender=result?.rows?.find(row=>row.holdBonus);
    if(defender)content.append(text("p",defender.name+" 守到最後，本場排名加 "+defender.holdBonus+" 分。"));
    if(content.querySelector(".war-crown"))content.append(text("p","👑 攻佔次數已含開場加分，原城主同分時優先。"));
    content.scrollTop=0;
    tools.replaceChildren(historyButton(()=>finish(result)),button("下一場",()=>{
      clearTimeout(phaseTimer);phase.hidden=true;
      settled=false;enteredStart=null;round=null;
      applyCharacterTalents();
      header();step(readyPage());void loadStatus();
    },true));
  }
  root.addEventListener("close",()=>{
    if(!scene&&!root.open)dispose();
  });
  root.addEventListener("keydown",e=>e.stopPropagation());
  function refreshStatus(){
    if(!disposed && !scene && !connecting && root.open && !document.hidden)void loadStatus(true);
  }
  const settingsPoll=setInterval(refreshStatus,5000);
  document.addEventListener("visibilitychange",refreshStatus);
  root.showModal();
  if(enteredStart==null)applyCharacterTalents();
  void loadStatus();header();step(readyPage());
  return {close,get inBattle(){return !!scene;}};
}
