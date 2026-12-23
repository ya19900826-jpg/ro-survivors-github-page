// A one-use capability is sent to the battle host. The player's account token
// stays on the existing Supabase service and never enters the battle logs.
const el=id=>document.getElementById("war-"+id);
const weekdays="日一二三四五六";
const siegeLabels={
  enabled:"開放公會戰",schedule:"排程",days:"開戰日",startMinute:"開戰時間",interval:"間隔（分）",duration:"每場（分）",
  hp:"水晶血量",regenDelay:"未受傷等待（秒）",regenInterval:"回血間隔（秒）",regenPercent:"每次回血（%）",
  protection:"重生無敵（秒）",pvp:"玩家傷害（%）",respawn:"基礎復活（秒）",respawnStep:"每次增加（秒）",respawnMax:"復活上限（秒）",
  opening:"原城主開場加分",hold:"最後守城加分",
  rightMinute:"右旗開戰時間",rightDuration:"右旗時長（分）",
};
const bossLabels={
  enabled:"開放活動",schedule:"排程",days:"開放日",times:"開放時刻",startMinute:"開戰時間",
  interval:"間隔（分）",duration:"每場（分）",auto:"血量模式",hp:"固定血量",crowd:"總血量",
  goal:"目標時間（分）",grow:"太快打完增加（%）",shrink:"太慢打完減少（%）",
  rateFirst:"開場每秒上限（點）",rateMax:"最高每秒上限（點）",rateRamp:"升到最高（分）",
  attack:"攻擊力（%）",size:"體型（%）",
  casting:"出招頻率（%）",spread:"每幾人多震一個目標",spreadMax:"地震目標上限",bar:"鑽地血條厚度（%）",
};
// An older battle service does not know these rules, so they are neither shown
// nor sent there. The last group needs the shared map.
const tuningFields={goal:[1,120],grow:[0,300],shrink:[0,90]};
const rateFields={rateFirst:[10,5000],rateMax:[10,5000],rateRamp:[1,120]};
const strengthFields={
  "boss-body":{attack:[10,5000],size:[50,250]},
  "boss-casts":{casting:[50,200],spread:[1,100],spreadMax:[1,20],bar:[50,2000]},
};
const strengthRules=["crowd",...Object.values(strengthFields).flatMap(Object.keys)];
const modes={now:"立即",next:"下一場",at:"指定時間",cancel:"取消排程"};
const pad=n=>String(n).padStart(2,"0");
const clock=s=>s%60?(s>60?Math.floor(s/60)+" 分 ":"")+s%60+" 秒":s/60+" 分鐘";
const time=m=>pad(Math.floor(m/60))+":"+pad(m%60);
const dayNames=mask=>[...weekdays].filter((_,i)=>mask&(1<<i)).join("、");
const local=at=>new Date(at+8*3600000).toISOString().slice(0,16);
const display=at=>local(at).replace("T"," ");
function format(key,value){
  if(value==null)return "未設定";
  if(key==="enabled")return value?"開放":"關閉";
  if(key==="schedule")return {repeat:"固定間隔",weekly:"指定星期",manual:"手動一場",dual:"雙場"}[value];
  if(key==="auto")return value?"自動":"固定";
  if(key==="crowd")return value?"隨人數增加":"不隨人數變動";
  if(key==="times")return value.join("、");
  if(key==="days")return dayNames(value);
  if(key==="startMinute"||key==="rightMinute")return time(value);
  return String(value);
}
function summary(r){
  if(!r.enabled)return "auto" in r?"關閉活動":"關閉公會戰";
  if(r.schedule==="dual"){
    const range=(n,d)=>time(n)+"–"+(n+d>=1440?"隔日 ":"")+time((n+d)%1440);
    return (r.days===127?"每天":"週"+dayNames(r.days))+"　左旗 "+range(r.startMinute,r.duration)+"　右旗 "+range(r.rightMinute,r.rightDuration);
  }
  const slot=r.schedule==="weekly"?"週"+dayNames(r.days)+" "+(r.times?.join("、")??time(r.startMinute)):
    r.schedule==="repeat"?"每 "+r.interval+" 分鐘開戰":"手動開戰";
  return slot+"，每場 "+r.duration+" 分鐘";
}
const errors={
  same_minute:"同一分鐘內無法重開同一場討伐，請稍候再試。",
  invalid:"請檢查數值與時段，每場不可互相重疊。",invalid_time:"請選擇未來一年內未使用的生效時間。",
  no_next:"沒有可用的下一場，或已有下一場排程。",full:"最多可保留 20 筆排程。",
  changed:"場次或設定已變更，請重新整理並核對後再送出。",rate:"操作太頻繁，請稍後再試。",
  confirm_cancel:"請重新確認要取消的場次。",unavailable:"戰鬥服務暫時無法使用，請重新整理確認最新狀態。",
};
const make=(tag,text)=>{
  const node=document.createElement(tag);
  node.textContent=text;
  return node;
};
function button(text,run){
  const b=make("button",text);
  b.type="button";b.onclick=run;
  return b;
}
export function warDashboard({rpc,denied}){
  let boss=null,labels=siegeLabels;
  const slots=document.getElementById("boss-slots"),add=document.getElementById("boss-add");
  function addSlot(value=""){
    const line=make("div",""),input=document.createElement("input");
    input.type="time";input.value=value;input.required=true;input.setAttribute("aria-label","開放時刻");
    const remove=button("移除",()=>{
      line.remove();dirty=true;hints();
    });
    line.append(input,remove);slots.append(line);
    return input;
  }
  add.onclick=()=>{
    if(slots.children.length>=24)return;
    const input=addSlot();
    dirty=true;hints();input.focus();
  };
  const form=el("form"),fields=form.elements,dialog=el("confirm"),week=el("days");
  const days=[...weekdays].map((day,i)=>{
    const label=make("label",""),box=document.createElement("input");
    box.type="checkbox";box.value=String(1<<i);
    label.append(box,"週"+day);
    week.append(label);
    return box;
  });
  for(const n of [5,10,15,20,30,45,60,90,120,180,240,360,480,720,1440]){
    fields.interval.add(new Option(n%60?n+" 分鐘":n/60+" 小時",n));
  }
  for(const [group,limits] of Object.entries({
    metal:{hp:[100,10000000],protection:[0,600],regenDelay:[0,3600],regenInterval:[1,600],regenPercent:[0,100]},
    combat:{pvp:[0,100],respawn:[1,300],respawnStep:[0,60],respawnMax:[1,600]},
    points:{opening:[0,100],hold:[0,100]},
  })){
    for(const [name,[min,max]] of Object.entries(limits)){
      const label=make("label",labels[name]), input=document.createElement("input");
      Object.assign(input,{name,type:"number",min,max,step:1,required:true});
      label.append(input);
      el(group).append(label);
    }
  }
  for(const [group,limits] of Object.entries({"boss-goal":tuningFields,"boss-rate-fields":rateFields,...strengthFields})){
    for(const [name,[min,max]] of Object.entries(limits)){
      const label=make("label",bossLabels[name]),input=document.createElement("input");
      Object.assign(input,{name,type:"number",min,max,step:1,required:true});
      label.append(input);
      document.getElementById(group).append(label);
    }
  }
  const usedLabels=()=>Object.keys(labels).filter(k=>!boss||k in state.rules);
  const estimate=()=>fields.crowd.checked?state.adaptivePart:state.adaptive;
  let endpoint,state,version,timer,intent,tunable=false,dirty=false,serial=0,posting=false;
  function say(text="",error=false){
    el("status").textContent=text;
    el("status").toggleAttribute("data-error",error);
  }
  function readForm(){
    const r={};
    const dual=fields.schedule.value==="dual"&&!boss;
    for(const k of usedLabels()){
      if(k==="rightMinute"||k==="rightDuration")continue;
      if(k==="crowd")r.crowd=fields.crowd.checked;
      else if(k==="auto")r.auto=fields.hpMode.value==="auto";
      // Not in use with a fixed HP: whatever was typed there does not count.
      else if(k in tuningFields&&fields.hpMode.value!=="auto")r[k]=state.rules[k];
      else if(boss&&k==="hp")r.hp=fields.hpMode.value==="auto"?state.rules.hp:Number(fields.fixedHp.value);
      else if(k==="times")r.times=[...slots.querySelectorAll("input")].map(n=>n.value).filter(Boolean).sort();
      else if(k==="enabled")r[k]=fields.enabled.checked;
      else if(k==="schedule")r[k]=fields.schedule.value;
      else if(k==="days")r[k]=days.reduce((mask,box)=>mask|(box.checked?Number(box.value):0),0);
      else if(k==="startMinute"){
        const [hour,minute]=fields.startTime.value.split(":").map(Number);
        r[k]=hour*60+minute;
      }else r[k]=Number(fields[k].value);
    }
    if(dual){
      r.startMinute=fields.leftTime.valueAsNumber/60000;
      r.duration=Number(fields.leftDuration.value);
      r.rightMinute=fields.rightTime.valueAsNumber/60000;
      r.rightDuration=Number(fields.rightDuration.value);
    }
    return r;
  }
  function fill(r){
    const dual=r.schedule==="dual";
    fields.leftTime.value=time(dual?r.startMinute:1260);
    fields.leftDuration.value=dual?r.duration:30;
    fields.rightTime.value=time(dual?r.rightMinute:1380);
    fields.rightDuration.value=dual?r.rightDuration:30;
    const strong=!!boss&&strengthRules.every(k=>k in state.rules);
    tunable=!!boss&&Object.keys({...tuningFields,...rateFields}).every(k=>k in state.rules);
    for(const [id,shown] of [["boss-crowd",strong],["boss-rate",tunable],["boss-strength",strong],["boss-map",strong&&boss==="world"]]){
      const part=document.getElementById(id);
      part.hidden=!shown;
      for(const input of part.querySelectorAll("input"))input.disabled=!shown;
    }
    // Drafts from the history may be older than the strength rules.
    if(boss)r={...state.rules,...r};
    fields.crowd.checked=!!r.crowd;
    for(const k of usedLabels()){
      if(k==="rightMinute"||k==="rightDuration"||k==="crowd")continue;
      if(k==="times"){
        slots.replaceChildren();
        r.times.forEach(t=>addSlot(t));
      }else if(k==="auto")fields.hpMode.value=r.auto?"auto":"fixed";
      else if(boss&&k==="hp")fields.fixedHp.value=r.auto?estimate():r.hp;
      else if(k==="enabled")fields.enabled.checked=r[k];
      else if(k==="days")days.forEach(box=>{box.checked=!!(r.days&Number(box.value));});
      else if(k==="startMinute")fields.startTime.value=time(r[k]);
      else fields[k].value=r[k];
    }
    version=state.version;
    fields.mode.value=canNext()?"next":"now";
    fields.at.value=local(state.now+3600000);
    hints();
  }
  function canNext(){
    return (state.canQueueNext??(state.open||state.nextStart!=null))&&!state.queue.some(job=>job.mode==="next");
  }
  function impact(r,mode){
    if(mode==="next")return state.open?"本場依現行規則結算，下個開戰週期改用這份設定。":"在下個開戰時刻套用，依新排程判斷是否開場。";
    if(boss&&!r.enabled)return mode==="at"?"到指定時間若正在討伐，立即取消本場，不列入戰績、不發擊殺獎勵。":
      state.open?"立即取消本場，不列入戰績，也不發擊殺獎勵。":"停止後續開場。已完成的戰績與獎勵不受影響。";
    if(!r.enabled)return mode==="at"?"到指定時間若仍在對戰，將取消該場、不計分並保留原城主。":
      state.open?"將立即取消本場，不計分、不寫入戰績，保留原城主。":"關閉後停止開戰。";
    if(!boss&&state.open&&mode==="now"&&(r.schedule==="dual")!==!!state.castle)
      return "本場照原定時間結束，新時段從下一場開始使用。";
    const duration=v=>state.castle==="right"&&v.schedule==="dual"?v.rightDuration:v.duration;
    if(state.open&&mode==="now"&&duration(r)!==duration(state.rules)&&(boss?state.event.start:state.start)+duration(r)*60000<=state.now)
      return "本場已超過新時長，套用後會立即結算。";
    if(boss&&r.schedule==="manual"&&mode==="at")return "到指定時間若沒有進行中的討伐，開放一場。進行中的場次不會被新場次覆蓋。";
    if(r.schedule==="manual")return state.open?"現有場次結束後停止自動開戰。":"生效時開一場，結束後停止自動開戰。";
    return "戰鬥數值在生效時更新。開戰時段從下次排程開始使用，場次長度會套用到進行中的對局。";
  }
  function hints(){
    const r=readForm();
    const repeat=r.schedule==="repeat",manual=r.schedule==="manual";
    const dual=r.schedule==="dual";
    el("dual").hidden=!dual;
    for(const input of el("dual").querySelectorAll("input"))input.disabled=!dual;
    fields.duration.disabled=el("duration").hidden=dual;
    week.hidden=r.schedule!=="weekly"&&!dual;
    el("time").hidden=dual || manual || boss&&!repeat;
    fields.startTime.disabled=el("time").hidden;
    const multiple=boss&&r.schedule==="weekly";
    const timeBox=document.getElementById("boss-times");
    timeBox.disabled=timeBox.hidden=!multiple;
    add.disabled=slots.children.length>=24;
    for(const b of slots.querySelectorAll("button"))b.disabled=slots.children.length<=1;
    if(boss){
      fields.fixedHp.disabled=r.auto;
      document.getElementById("boss-hp-label").textContent=(r.crowd?"每人":r.auto?"":"全服")+(r.auto?"自動預估血量":"固定血量");
      document.getElementById("boss-health-hint").textContent=(r.auto?
        "依討伐結果自動調整下一場的"+(r.crowd?"每人":"全服")+"血量。切回自動時，本場血量維持不變。":
        "固定值套用於每一場。進行中改血量會保留剩餘百分比和已累積的貢獻。")+
        (r.crowd?"總血量是每人血量乘以參加人數。打滿 1,000 點才算一人，加入時依剩餘比例增加。":"")+
        (!!r.crowd!==!!state.rules.crowd&&state.open?"切換計算方式從下一場開始，本場維持原本的算法。":"");
      const tuning=document.getElementById("boss-tuning");
      tuning.hidden=!tunable||!r.auto;
      for(const input of tuning.querySelectorAll("input"))input.disabled=tuning.hidden;
      if(tunable)document.getElementById("boss-tuning-hint").textContent=
        "不到 "+clock(r.goal*54)+"打完，下一場 +"+r.grow+"%。"+clock(r.goal*54)+"到 "+clock(r.goal*60)+"之間打完不變。超過才打完 −"+r.shrink+
        "%，時間到沒打完則依剩餘血量減少，最多 −"+r.shrink+"%。"+
        (r.goal>=r.duration?"目標時間不短於每場時間，打得完的場次都會加血。":"");
      if(tunable)document.getElementById("boss-rate-hint").textContent=
        "開場每人每秒最多 "+r.rateFirst+" 點，平均升到 "+r.rateRamp+" 分鐘後的 "+r.rateMax+" 點。超過的傷害不扣王的血量，也不列入排行。";
      fields.rateFirst.setCustomValidity(tunable&&r.rateFirst>r.rateMax?"開場上限不能高於最高上限。":"");
      if(boss==="world"&&"bar" in r)document.getElementById("boss-map-hint").textContent=
        "地震目標："+[1,20,50,100].map(n=>n+" 人時 "+Math.min(r.spreadMax,1+Math.floor(n/(r.spread||1)))+" 個").join("、")+
        "。血條厚度以每位正在攻擊的玩家一條為 100，越厚越久才鑽地一次，不影響總血量。";
    }
    el("repeat").hidden=!repeat;
    el("schedule-explanation").textContent=manual?"只開一場。結束後可再次套用，手動開戰。":
      repeat?"以開戰時間為基準全天循環。每場時間不能超過間隔。":"勾選開戰日，每個選定日開一場，可跨午夜。";
    if(multiple)el("schedule-explanation").textContent="每個選定日按以上時刻開放，可跨午夜。各場次不能重疊。";
    if(dual)el("schedule-explanation").textContent="台灣時間，左旗先開戰，右旗可跨午夜。兩場各自繼承原城主與開場加分。";
    fields.rightTime.setCustomValidity(dual&&r.startMinute+r.duration>r.rightMinute?"右旗開戰時間必須在左旗結束後，兩場不可重疊。":"");
    fields.rightDuration.setCustomValidity(dual&&r.rightMinute+r.rightDuration>1440+r.startMinute?"右旗不能與隔天的左旗時段重疊。":"");
    form.querySelector('[value="next"]').disabled=!canNext();
    el("at").hidden=fields.mode.value!=="at";
    fields.at.required=!el("at").hidden;
    el("effect").textContent=impact(r,fields.mode.value);
    el("effect").classList.toggle("alert",!r.enabled&&fields.mode.value!=="next");
    fields.duration.setCustomValidity(repeat&&r.duration>r.interval?"每場時間不能超過開戰間隔。":"");
    if(!boss)fields.respawnMax.setCustomValidity(r.respawnMax<r.respawn?"上限不能短於基礎復活時間。":"");
  }
  function loadDraft(r){
    fill(r);dirty=true;
    say("已載入草稿，請選擇生效時間再確認。");
    el("form").scrollIntoView({block:"start"});
  }
  function ask(cmd,title,warning,lines){
    intent=cmd;
    el("question").textContent=title;
    el("impact").textContent=warning;
    el("changes").replaceChildren(...lines.map(x=>make("li",x)));
    const danger=cmd.mode==="cancel"||!cmd.rules?.enabled;
    el("commit").className=danger?"danger":"primary";
    el("commit").textContent=cmd.mode==="cancel"?"取消排程":danger?"確認關閉":"確認套用";
    dialog.showModal();el("back").focus();
  }
  function showData(data,reset){
    state=data;
    el("open").textContent=data.open?"戰鬥中":data.rules.enabled?"等待開戰":"已關閉";
    el("open").classList.toggle("idle",!data.open);
    el("synced").textContent="台灣時間 "+display(data.now);
    const live=boss?data.event:data;
    el("round").textContent=data.open?display(live.start)+" – "+(local(live.end).slice(0,10)===local(live.start).slice(0,10)?display(live.end).slice(11):display(live.end))+"　"+live.players+" 人":
      data.nextStart?"下場 "+display(data.nextStart):"尚未安排下一場";
    if(boss){
      el("owner").textContent="蟻后　"+(data.rules.auto?"自動血量":"固定血量");
      el("hp").textContent=data.open?"全服血量　"+live.left.toLocaleString("zh-TW")+" / "+live.max.toLocaleString("zh-TW"):
        (data.rules.crowd?"預計每人血量　":"預計血量　")+data.pool.toLocaleString("zh-TW");
    }else{
      const side=data.open?data.castle:data.nextCastle;
      if(side)el("round").textContent=(side==="left"?"左旗　":"右旗　")+el("round").textContent;
      el("owner").textContent=data.castles?"左旗　"+(data.castles.left||"無")+"　／　右旗　"+(data.castles.right||"無"):"城主　"+(data.owner||"無");
      el("hp").textContent="水晶　"+(data.open?Math.ceil(data.hp).toLocaleString("zh-TW")+" / ":"")+data.rules.hp.toLocaleString("zh-TW");
    }
    if(reset||!dirty){fill(data.rules);dirty=false;}
    else if(version!==data.version)say("伺服器已有新狀態。草稿已保留，請重設或重新整理後再修改。",true);
    form.hidden=false;
    el("queue").replaceChildren(...data.queue.map(job=>{
      const item=make("div","");
      const when=job.mode==="next"?"下一場"+(job.effectiveAt?" · "+display(job.effectiveAt):""):display(job.effectiveAt);
      item.append(make("strong",when),make("p",summary(job.rules)),
        button("檢視設定",()=>loadDraft(job.rules)),
        button("取消排程",()=>ask({mode:"cancel",target:job.id,version:state.version},"取消排程？",when,[summary(job.rules)])));
      return item;
    }));
    if (!data.queue.length)el("queue").append(make("p","目前沒有待生效的設定。"));
    el("history").replaceChildren(...data.history.map(job=>{
      const item=make("div","");
      item.append(make("strong","#"+job.id+"　"+modes[job.mode]+"　"+job.actor),make("p",display(job.at)));
      if(job.id===data.activeId)item.append(make("strong","現行設定"));
      if(job.due)item.append(make("p","指定生效 "+display(job.due)));
      if(job.rules){
        const details=make("details","");
        const changed=usedLabels().filter(k=>String(job.rules[k])!==String(job.prior[k]));
        details.append(make("summary",summary(job.rules)));
        for(const k of changed)details.append(make("p",labels[k]+"　"+format(k,job.prior[k])+" → "+format(k,job.rules[k])));
        item.append(details,button("還原變更前設定",()=>loadDraft(job.prior)));
      }else item.append(make("p","已取消 #"+job.target));
      return item;
    }));
    if(!data.history.length)el("history").append(make("p","目前沒有操作紀錄。"));
  }
  async function run(cmd,reset=false){
    if(!endpoint||posting)return;
    const current=++serial;
    const write=cmd.mode!=="read";
    if(write){posting=true;form.inert=true;}
    el("refresh").disabled=true;
    try{
      const pass=await rpc("ro_war_admin_pass",{});
      if(!pass||serial!==current)return;
      const res=await fetch(endpoint,{method:"POST",cache:"no-store",credentials:"omit",redirect:"error",
        headers:{"Content-Type":"application/json"},signal:AbortSignal.timeout(10000),body:JSON.stringify({...cmd,pass})});
      if(serial!==current)return;
      const data=await res.json();
      if(serial!==current)return;
      if(!res.ok){
        if(res.status===403)return denied();
        return say(errors[data.error]??errors.unavailable,true);
      }
      showData(data,reset||write);
      if(write)say(cmd.mode==="now"?"設定已生效。":cmd.mode==="cancel"?"排程已取消。":"已排入待生效清單。");
      else if(reset)say();
    }catch(e){
      if(serial!==current)return;
      if(e.code==="42501"||e.status===401||e.status===403)return denied();
      say(errors.unavailable,true);
    }finally{
      if(current===serial){posting=false;form.inert=false;el("refresh").disabled=false;}
    }
  }
  form.oninput=()=>{dirty=true;hints();};
  form.onsubmit=e=>{
    e.preventDefault();
    if(!state||posting)return;
    if(state.version!==version)return say(errors.changed,true);
    const rules=readForm(),mode=fields.mode.value;
    if(!rules.days && ["weekly","dual"].includes(rules.schedule))return say("請至少選擇一個開戰日。",true);
    if(!rules.days)rules.days=127;
    if(boss&&rules.schedule==="weekly"&&!rules.times.length)return say("請至少填寫一個開放時刻。",true);
    if(boss&&rules.schedule==="weekly"&&new Set(rules.times).size!==rules.times.length)return say("開放時刻不可重複。",true);
    const due=mode==="at"?Date.parse(fields.at.value+"+08:00"):null;
    if(mode==="at"&&(!due||due<=state.now))return say(errors.invalid_time,true);
    const cmd={mode,version,rules,due};
    if(!rules.enabled&&mode==="now"&&state.open)cmd.confirmCancel=boss?state.event.id:state.start;
    const changed=usedLabels().filter(k=>String(rules[k])!==String(state.rules[k])).map(k=>
      labels[k]+"　"+format(k,state.rules[k])+" → "+format(k,rules[k]));
    ask(cmd,(mode==="at"?display(due)+"（台灣時間）":modes[mode])+"套用？",impact(rules,mode),
      [summary(rules),...changed,"將套用整份設定，其他已排定的變更仍會執行。"]);
  };
  // A pool for everyone and a part for each hunter are far apart: start from the right one.
  fields.crowd.onchange=()=>{fields.fixedHp.value=estimate();hints();};
  el("confirm-form").onsubmit=e=>{e.preventDefault();dialog.close();void run(intent);};
  el("back").onclick=()=>dialog.close();
  el("reset").onclick=()=>{fill(state.rules);dirty=false;say();};
  el("refresh").onclick=()=>{if(!dirty||confirm("重新整理會捨棄未儲存的修改。確定繼續？"))void run({mode:"read"},true);};
  function close(){
    slots.replaceChildren();
    serial++;clearInterval(timer);dialog.close();intent=null;endpoint=null;state=null;
    dirty=posting=false;form.inert=false;form.hidden=true;form.reset();
    for(const name of ["status","round","owner","hp","queue","history","changes","impact","question","synced"])el(name).replaceChildren();
  }
  return {close,open(url,mode=null){
    close();
    boss=mode;labels=boss?bossLabels:siegeLabels;
    const isBoss=!!boss;
    const dualOption=fields.schedule.querySelector('[value="dual"]');
    dualOption.disabled=dualOption.hidden=isBoss;
    for(const section of form.querySelectorAll(".siege-only")){
      section.hidden=isBoss;
      for(const input of section.querySelectorAll("input"))input.disabled=isBoss;
    }
    document.getElementById("boss-health").hidden=!boss;
    for(const id of ["boss-tuning","boss-rate","boss-strength","boss-map"]){
      const part=document.getElementById(id);
      part.hidden=true;
      for(const input of part.querySelectorAll("input"))input.disabled=true;
    }
    fields.crowd.disabled=!boss;
    fields.fixedHp.disabled=!boss;
    el("title").textContent=boss==="world"?"世界王管理":boss?"副本王管理":"公會戰管理";
    el("enabled").textContent=labels.enabled;
    fields.duration.min=boss?1:5;
    endpoint=url;el("open").textContent="讀取中…";
    void run({mode:"read"},true);
    timer=setInterval(()=>{if(!document.hidden&&!posting&&!dialog.open&&!el("refresh").disabled)void run({mode:"read"});},15000);
  }};
}
