import { uiText } from "./standalone-pt-br.js";
import {isDuel,DUEL_UI_ENABLED} from "./standalone-duel-protocol.js";
import {PVP_TRIP,pvpFormat,pvpRules,pvpRulesName,pvpCharacterBattle,PVP_FAIR_UI_ENABLED,PVP_MAP_NAME} from "./standalone-pvp-protocol.js";
import {openParty, partyErrorText, partyServerURL, savedParty, waitingPartyBattle, subscribeBattleCount} from "./standalone-party-client.js";
import {raidTankOption} from "./standalone-dark-lord-raid.js";
import {isRaidStage, PARTY_DEFAULT_TRIP, PARTY_SHARED_BOSS_TRIP, partyDecider, partyRoomLimit, partyRoomMinimum} from "./standalone-party-protocol.js";
import {consumePartyInvitation,partyInvitationURL} from "./standalone-party-invite.js";
import {PVP_CHALLENGE_PENDING} from "./standalone-town-pvp-protocol.js";

const HOME_NOTICE = "戰鬥結束，隊伍仍保留。全員準備後，由隊長再次出發。";
const escape = value => String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));

const loadPartyConfig=configLoader=>configLoader?configLoader():fetch(new URL("./standalone-party-config.json",import.meta.url)).then(r=>r.json());

// The central plaza asks this on entry: a party battle this tab dropped out of
// (a reload, a lost connection) that the south gate can still take it back to.
export async function waitingStandalonePartyBattle(name,{configLoader=null}={}) {
  try{
    const config=await loadPartyConfig(configLoader);
    return config?.enabled===true ? waitingPartyBattle(config.serverUrl,name) : null;
  }catch{return null;}
}

// Extends the native NPC dialog and town action row; no second window system.
export async function mountStandaloneParty({actions,profile,showDialog,hideDialog,dialogRoot,optionsRoot,canStart,onStart,onHunt=null,onError=()=>{},interactionBlocked=()=>false,configLoader,describeTrip=null,stageName=null,chooseTrip=null,pendingRun=()=>null,abandonRun=null,pvpBuild=null,onChange=()=>{},onChat,onBattleCount,onWarNotice,resume=null,beforeQuickPvp=()=>{}}) {
  let config;
  try {config=await loadPartyConfig(configLoader);}
  catch{resume?.close();return null;}
  if(config?.enabled!==true){resume?.close();return null;}
  try{partyServerURL(config.serverUrl);}catch{resume?.close();return null;}
  let quickAck=null,quickAbort=null,quickPending=false;
  let challengeLocked=false,stagedChallenge=null,challengeGeneration=0;
  const pendingStorage={getItem:()=>globalThis.sessionStorage?.getItem(PVP_CHALLENGE_PENDING)??null,setItem:(_,value)=>globalThis.sessionStorage?.setItem(PVP_CHALLENGE_PENDING,value),removeItem:()=>globalThis.sessionStorage?.removeItem(PVP_CHALLENGE_PENDING)};
  let pvpEditor=null,selectedPvpRules=PVP_FAIR_UI_ENABLED?"fair":"character";
  let client=null,room=null,opened=false,destroyed=false,starting=false,busy=false,code="",error="",connection="connecting",invited=false,notice="",more=false,focusMore=false,confirming=false;
  const button=document.createElement("button");button.id="town-party";button.type="button";button.className="ro-btn";button.textContent=uiText("組隊");
  actions.insertBefore(button,actions.querySelector("#town-exit"));
  actions.classList.add("has-party");
  const quickButton=document.createElement("button");quickButton.id="town-quick-pvp";quickButton.type="button";quickButton.className="ro-btn";quickButton.textContent=uiText("快速對戰");
  quickButton.onclick=chooseQuickPvp;
  const quickActions=actions.closest("#south-gate-town")?.querySelector(".town-quick-actions");
  if(quickActions)quickActions.append(quickButton);else actions.insertBefore(quickButton,button);
  const queueTrip=()=>room?.quickQueue?PVP_TRIP:room?.trip;
  const queueMode=()=>room?.quickQueue?"pvp":room?.mode;
  const queueRules=()=>room?.quickQueue?"character":pvpRules(room);
  function syncQuickButton(){
    quickButton.textContent=room?.quickQueue?uiText("配對中"):uiText("快速對戰");
    quickButton.disabled=challengeLocked||busy||starting||destroyed||!!room&&(room.phase!=="lobby"||!room.quickQueue&&(room.members.length>2||room.leader!==client?.me));
    quickButton.title=room?.members.length>2?uiText("2v2 最多兩人組隊排隊"):room&&!room.quickQueue&&room.leader!==client?.me?uiText("由隊長加入快速對戰"):"";
  }
  function autoReadyQuick(){
    if(!client?.online||!room?.quickQueue||quickAck===room.quickQueue.id)return;
    quickAck=room.quickQueue.id;
    const blocked=canStart(PVP_TRIP,"pvp","character");
    if(blocked){error=blocked;client.cancelQuick();render();return;}
    client.setProfile(profile("pvp","character"));client.ready(true);
  }
  function cancelQuickPvp(){
    if(quickPending){quickAbort?.abort();closeDialog();return;}
    if(!room?.quickQueue)return;
    if(room.members.length===1)leaveParty();else client?.cancelQuick();
    closeDialog();
  }
  function chooseChallenge({id,name},challenge){
    if(destroyed||starting)return;
    opened=false;
    // Check before showing the blocking dialog. request() checks again after it closes.
    const modes=[1,2].map(size=>({size,reason:challenge.eligibility(id,size)}));
    showDialog(uiText("選擇對戰模式"),`<div class="town-pvp-modes"><p>${uiText("邀請 ")}<b>${escape(name)}</b>${uiText(" 對戰")}</p></div>`,[{label:uiText("取消")}]);
    const body=dialogRoot().querySelector(".town-pvp-modes");
    for(const {size,reason} of modes){
      const action=document.createElement("button");
      action.type="button";
      action.className="ro-btn";
      action.dataset.challengeSize=String(size);
      action.textContent=uiText("{0}v{1} 送怪戰", size, size);
      action.disabled=!!reason;
      action.onclick=()=>{hideDialog();void challenge.request(id,size);};
      body.append(action);
      if(reason||size===2){
        const hint=document.createElement("small");
        hint.id=`town-challenge-note-${size}`;
        hint.textContent=reason??uiText("將邀請對方整支隊伍，由對方隊長接受。");
        action.setAttribute("aria-describedby",hint.id);
        body.append(hint);
      }
    }
  }
  function chooseQuickPvp(){
    if(destroyed||starting||busy||challengeLocked)return;
    if(room?.quickQueue){opened=true;render();return;}
    if(room&&(room.phase!=="lobby"||room.leader!==client?.me))return;
    opened=false;
    const count=room?.members.length??1;
    const specs=[{label:"1 vs 1",size:1,primary:count===1,disabled:count>1},{label:count===2?uiText("兩人一起排 2 vs 2"):"2 vs 2",size:2,primary:count===2,disabled:count>2},{label:uiText("返回南門"),run:closeDialog}];
    showDialog(uiText("快速對戰"),`<div class="standalone-party"><p>${uiText("角色裝備戰：帶入目前角色的全部配置。")}</p><p>${count===2?uiText("你們兩人會保留同隊，再配對另一隊。"):uiText("選擇人數後自動配對；單人也能排 2v2。")}${uiText("人數湊齊後自動進入對戰。等待時可取消。")}</p>${count>2?`<p class="error">${uiText("2v2 最多兩人組隊排隊，請先調整隊伍人數。")}</p>`:""}</div>`,specs.map(spec=>({...spec,run:spec.size?()=>{
      const blocked=canStart(PVP_TRIP,"pvp","character");if(blocked){error=blocked;opened=true;render();return;}
      beforeQuickPvp();opened=true;selectedPvpRules="character";
      if(client){if(client.queuePvp(spec.size))notice=uiText("正在加入快速對戰…");render();}
      else void enter(false,PVP_TRIP,"pvp",spec.size,true);
    }:spec.run})));
    for(const [i,node]of [...(optionsRoot()?.querySelectorAll("button")??[])].entries()){node.dataset.quickFormat=String(specs[i]?.size??"cancel");node.disabled=specs[i]?.disabled===true;}
  }
  // On phones the action row wraps below the place heading, whose height
  // depends on the town buttons it holds; follow its measured bottom.
  const heading=actions.parentElement?.querySelector(".town-heading");
  const placeActions=()=>{if(heading)actions.style.setProperty("--town-heading-bottom",`${Math.ceil(heading.getBoundingClientRect().bottom)}px`);};
  const headingObserver=heading&&typeof ResizeObserver==="function"?new ResizeObserver(placeActions):null;
  headingObserver?.observe(heading);window.addEventListener("resize",placeActions);placeActions();
  button.onclick=()=>{if(!challengeLocked){opened=true;render();}};
  const closeDialog=()=>{opened=false;hideDialog();};
  // Room updates can arrive while the leader is still waiting for a trip change.
  // Keep the last server room authoritative, and show the proposal separately.
  let proposal=null;
  function clearProposal(message=""){
    if(!proposal)return;
    clearTimeout(proposal.timer);
    proposal=null;
    notice=message;
  }
  function propose(trip,confirmed){
    if(challengeLocked||proposal||!client||!room||room.phase!=="lobby"||room.leader!==client.me||connection!=="online"||busy||starting||destroyed)return false;
    if(!client.setTrip(trip))return false;
    error="";
    notice=uiText("正在向伺服器確認地圖與難度…");
    const timer=setTimeout(()=>{
      clearProposal(uiText("尚未收到設定確認，請核對目前的地圖與速度。"));
      changed();render();
    },8000);
    proposal={trip,confirmed,timer};
    changed();
    return true;
  }
  // Notifies the south-gate party window; battle uses its own teammate frame.
  const readyBlocked=()=>{
    if(room?.warWaiting)return true;
    if(challengeLocked||proposal||!client||!room||room.phase!=="lobby"||connection!=="online"||busy||starting||destroyed)return true;
    try{return !!canStart(queueTrip(),queueMode(),queueRules());}catch{return true;}
  };
  // Teammates are still at the shared world boss and this member is not.
  const matesHunting=()=>!!room&&room.phase==="lobby"&&room.mode!=="pvp"&&!room.quickQueue&&!room.warWaiting
    &&!room.members.find(member=>member.mid===client?.me)?.hunting&&room.members.some(member=>member.hunting&&member.online);
  const canRejoin=()=>{
    if(!matesHunting()||challengeLocked||connection!=="online"||busy||starting||destroyed)return false;
    try{return !canStart(PARTY_SHARED_BOSS_TRIP,"coop");}catch{return false;}
  };
  // Back to their map with a new ticket; the answer arrives through onHunt.
  function rejoin(){error="";return canRejoin()&&client.rejoinHunt();}
  // Removing an offline member takes two taps, like leaving: the first arms it.
  let armedRemoval=0,armedTimer=0;
  function removeOffline(mid){
    clearTimeout(armedTimer);
    if(armedRemoval!==mid){armedRemoval=mid;armedTimer=setTimeout(()=>{armedRemoval=0;render();},4000);}
    else{armedRemoval=0;error="";client?.removeOffline(mid);}
    render();
  }
  const changed=()=>{try{onChange({room:destroyed||starting?null:room,me:client?.me??null,connection,canReady:!readyBlocked(),canRejoin:canRejoin(),proposedTrip:proposal?.trip??null,challenging:challengeLocked});}catch{}};
  let raidTank=false;
  function sendReady(value){
    client.setProfile(profile(queueMode(),queueRules()));
    return client.ready(value,isRaidStage(queueTrip()?.stage) && raidTank)!==false;
  }
  // Shared by the dialog's 準備 button and the south-gate party window.
  function toggleReady(){
    if(readyBlocked()||interactionBlocked())return false;
    const me=room.members.find(member=>member.mid===client.me);
    return sendReady(!me?.ready);
  }
  const updateButton=()=>{syncQuickButton();button.textContent=room?`${isDuel(room)?uiText("決鬥"):room.mode==="pvp"?"PVP":uiText("組隊")} ${room.members.length}/${partyRoomLimit(room)}`:uiText("組隊");changed();};
  function showFailure(reason){clearProposal();changed();error=reason==="not_ready"&&isRaidStage(room?.trip?.stage)?uiText("請確認所有隊員都已連線並準備。"):partyErrorText(reason);if(!destroyed)render();else onError(error);}
  const handlers={
    onChat:message=>onChat?.(message),
    onRoom:value=>{const wasQueued=!!room?.quickQueue;
      if(!isRaidStage(value.trip?.stage) || value.code!==room?.code || value.phase!==room?.phase)raidTank=false;
      room=value;
      if(!starting&&room.members.find(member=>member.mid===client?.me)?.hunting)client.huntOver();
      if(proposal){if(room.phase!=="lobby"||room.leader!==client?.me)clearProposal();else if(JSON.stringify(room.trip)===JSON.stringify(proposal.trip))clearProposal(proposal.confirmed);}
      if(room.mode==="pvp"&&room.phase==="finished")notice=room.pvp?.cancelled??uiText("這場對戰已結束，請返回南門重新加入。");if(wasQueued&&!room.quickQueue&&room.phase==="lobby")notice=uiText("已取消快速對戰配對，原隊伍保留。");if(!room.quickQueue)quickAck=null;updateButton();render();autoReadyQuick();},
    onStatus:value=>{connection=value;if(value!=="online"){quickAck=null;clearProposal(uiText("連線中斷，請在重連後核對隊伍設定。"));}changed();render();autoReadyQuick();},onError:showFailure,
    onStart:value=>{
      if(destroyed||starting)return;
      const blocked=canStart(value.trip,value.mode,pvpRules(value));
      if(blocked){error=blocked;client?.close();client=null;room=null;updateButton();render();return;}
      pvpEditor?.close();starting=true;opened=false;hideDialog();changed();onStart(client,value);
    },
    // The shared world boss runs outside this room, which stays in the lobby. The
    // connection waits for the return to the south gate, like for the guild war.
    onHunt:hunt=>{
      if(destroyed||starting||!client||!room)return;
      const blocked=onHunt?canStart(PARTY_SHARED_BOSS_TRIP,"coop"):uiText("請更新遊戲後再參加世界王。");
      if(blocked){error=blocked;client.huntOver();render();return;}
      const party=client;
      pvpEditor?.close();starting=true;opened=false;hideDialog();changed();
      party.rebind();onHunt(party,hunt);
    },
  };
  // After a party battle the same connection comes back here: the team stays
  // together in the lobby and can ready up for another run.
  if(resume&&!resume.closed&&resume.room){
    client=resume;room=resume.room;
    notice=uiText(HOME_NOTICE);
    resume.rebind(handlers);updateButton();
  }else{
    resume?.close();
    let saved=null;try{saved=savedParty(config.serverUrl,profile()?.name);}catch{}
    let pending=null;try{pending=savedParty(config.serverUrl,profile()?.name,pendingStorage);}catch{}
    if(pending)void recoverChallenge(pending,saved);else if(saved)void restore(saved);
  }
  // A page reload drops the connection but not the party slot: reconnect to it
  // with the saved token, keeping the same slot and role. If the slot is gone,
  // fall back quietly to the no-party menu.
  async function restore(saved){
    if(busy||client||destroyed)return;
    // Buttons stay disabled until the service answers either way.
    busy=true;let restoring=true,next=null;
    const settle=()=>{if(!restoring)return false;restoring=false;busy=false;return true;};
    try{
      next=await openParty({serverUrl:config.serverUrl,profile:profile(),saved,...handlers,
        onRoom:value=>{settle();handlers.onRoom(value);},
        onError:reason=>{
          if(!settle())return showFailure(reason);
          if(client===next){client=null;room=null;updateButton();}
          render();
        }});
      if(destroyed){next.close();return;}
      if(next.closed)settle();else client=next;
    }catch{settle();}
    render();
  }
  async function enter(join,trip=PARTY_DEFAULT_TRIP,mode="coop",teamSize=2,quick=false,rules=selectedPvpRules){
    if(busy||client||destroyed||challengeLocked)return false;
    busy=true;quickPending=quick;quickAbort=quick?new AbortController():null;const request=quickAbort,timer=quick?setTimeout(()=>request.abort(),25000):null;error="";notice="";syncQuickButton();render();
    try{
      const next=await openParty({serverUrl:config.serverUrl,profile:profile(mode,rules),code:join?code:null,trip,mode,teamSize,pvpRules:rules,quick,requestSignal:request?.signal,...Object.fromEntries(Object.entries(handlers).map(([key,fn])=>[key,(...args)=>{if(!request?.signal.aborted)fn(...args);}]))});
      if(destroyed||request?.signal.aborted){next.close();return;}
      client=next;room=next.room;if(room.mode==="pvp")client.setProfile(profile("pvp",pvpRules(room)));invited=false;more=false;updateButton();autoReadyQuick();return true;
    }catch(reason){if(!request?.signal.aborted)showFailure(reason.message);return false;}
    finally{clearTimeout(timer);busy=false;quickPending=false;quickAbort=null;syncQuickButton();render();}
  }
  // A refresh during preparation keeps the original team. Once the existing
  // server has started the match, recover that assigned PvP seat instead.
  async function recoverChallenge(pending,previous){
    busy=true;let next=null,finished=false,observed=null;
    const fallback=()=>{if(finished)return;finished=true;next?.close();pendingStorage.removeItem();busy=false;if(previous)void restore(previous);else render();};
    const receive=value=>{
      if(finished)return;
      if(destroyed){fallback();return;}
      if(!value||value.phase!=="running"){fallback();return;}
      observed=value;if(!next)return;
      finished=true;busy=false;next.persistSession();pendingStorage.removeItem();client=next;room=value;next.rebind(handlers);handlers.onStart(value);
    };
    try{
      next=await openParty({serverUrl:config.serverUrl,profile:profile("pvp","character"),saved:pending,storage:pendingStorage,onRoom:receive,onStart:receive,onError:fallback});
      if(finished)next.close();else if(observed)receive(observed);
    }catch{fallback();}
  }
  const tripName=trip=>{try{return stageName?.(trip.stage)||uiText("遠征地圖");}catch{return uiText("遠征地圖");}};
  async function stageChallenge({code=null,teamSize,rules="character",onRoom=()=>{},onStart=()=>{},onError=()=>{}}){
    if(!challengeLocked||busy||starting||destroyed||stagedChallenge&&!stagedChallenge.closed)throw Error("challenge unavailable");
    const blocked=canStart(PVP_TRIP,"pvp","character");if(blocked)throw Error(blocked);
    const generation=challengeGeneration;
    const stageStorage={getItem:pendingStorage.getItem,setItem:(key,value)=>{if(generation===challengeGeneration)pendingStorage.setItem(key,value);},removeItem:()=>{if(generation===challengeGeneration)pendingStorage.removeItem();}};
    let candidate=null,started=null;
    let discarded=false,discardTimer=null;
    const discard=()=>{
      if(discarded)return;discarded=true;
      const leave=()=>{clearTimeout(discardTimer);candidate?.close();};
      if(!candidate||candidate.online||candidate.closed){leave();return;}
      // Closing a connecting socket cannot release its HTTP-reserved seat.
      // Finish the existing hello, then leave without ever readying that seat.
      candidate.rebind({onStatus:status=>{if(status==="online"||status==="error")leave();},onRoom:()=>{if(candidate.online)leave();},onError:leave});
      if(!candidate.closed)discardTimer=setTimeout(leave,10000);
    };
    const adopt=value=>{
      if(!candidate){started=value;return;}
      if(destroyed||discarded||candidate.closed||generation!==challengeGeneration){discard();return;}
      onStart(value);
      candidate.persistSession();
      pendingStorage.removeItem();
      const old=client;client=candidate;room=value;stagedChallenge=null;challengeLocked=false;challengeGeneration++;
      old?.close();client.rebind(handlers);handlers.onStart(value);
    };
    candidate=await openParty({serverUrl:config.serverUrl,profile:profile("pvp",rules),mode:"pvp",pvpRules:rules,teamSize,code,storage:stageStorage,
      onRoom,onStatus:()=>onRoom(),onStart:adopt,onError});
    if(destroyed||generation!==challengeGeneration||!challengeLocked&&!started){discard();return null;}
    const seat={get room(){return candidate.room;},get me(){return candidate.me;},get online(){return !discarded&&candidate.online;},get closed(){return discarded||candidate.closed;},ready:value=>!discarded&&candidate.ready(value),start:()=>!discarded&&candidate.start(),close:discard};
    stagedChallenge=seat;
    if(started)adopt(started);
    return seat;
  }
  function tripSummary(trip){
    let html=null;try{html=describeTrip?.(trip);}catch{}
    return html||`<strong>${escape(tripName(trip))}</strong>`;
  }
  // The leader reuses the native stage picker and difficulty dialog; the room
  // service resets readiness whenever the trip changes.
  function pickTrip(){
    if(!chooseTrip||!client||!room||room.phase!=="lobby"||room.leader!==client.me||busy||starting||destroyed)return;
    opened=false;hideDialog();let settled=false;
    const back=()=>{if(settled||destroyed)return false;settled=true;opened=true;return true;};
    chooseTrip(trip=>{
      if(!back())return;
      if(!propose(trip,uiText("已更新地圖與難度，請所有隊員重新準備。")))error=uiText("目前無法更改地圖，請確認戰鬥連線後再試。");
      render();
    },()=>{if(back())render();});
  }
  const pending=()=>{try{return pendingRun?.()??null;}catch{return null;}};
  const clock=seconds=>`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,"0")}`;
  // An unfinished solo run blocks party battles; settle it here instead of sending the player away.
  function pendingBox(run){
    return `<div class="party-pending" role="group" aria-labelledby="party-pending-title"><div class="party-pending-text"><p id="party-pending-title"><strong>${uiText("這個角色有一局未完成的單人戰鬥")}</strong></p><p class="party-note">${escape(run.stage)} · ${clock(run.time)} · Lv ${escape(run.level)}${uiText("。放棄後會結算當時的經驗與掉落，才能加入組隊戰鬥。")}</p></div>${abandonRun?`<button type="button" class="ro-btn party-abandon" data-party-abandon>${uiText("放棄進度")}</button>`:""}</div>`;
  }
  function confirmAbandon(){
    const run=pending();
    if(!run||!abandonRun||busy||starting||destroyed)return;
    confirming=true;
    const back=()=>{confirming=false;if(destroyed)return;opened=true;render();};
    showDialog(uiText("放棄進度"),`<div class="standalone-party"><p>${uiText("確定放棄 ")}<strong>${escape(run.stage)}</strong>${uiText("（")}${clock(run.time)} · Lv ${escape(run.level)}${uiText("）這一局？")}</p><p class="party-note">${uiText("會立即結算當時獲得的經驗與掉落，這一局無法再繼續。")}</p></div>`,[
      {label:uiText("取消"),run:back},
      {label:uiText("放棄並結算"),primary:true,run:()=>{
        let result=null;
        try{result=abandonRun();}catch{error=uiText("無法放棄這一局，請稍後再試。");return back();}
        error="";
        notice=result?uiText("已放棄並結算：Base EXP +{0}、Job EXP +{1}，掉落已存入角色。", result.exp, result.jobExp):uiText("已放棄未完成的戰鬥。");
        if(client&&room?.phase==="lobby")client.setProfile(profile(queueMode(),queueRules()));
        back();
      }},
    ]);
  }
  function editPvpBuild(){
    if(!PVP_FAIR_UI_ENABLED||!pvpBuild||starting||destroyed||pvpCharacterBattle(room))return;
    const wasOpened=opened,pvp=room?.mode==="pvp";
    if(pvp)client.ready(false);
    opened=false;hideDialog();
    pvpEditor=pvpBuild.open({onApply:()=>{const currentPvp=room?.mode==="pvp";if(currentPvp){client?.ready(false);client?.setProfile(profile("pvp"));}notice=currentPvp?uiText("已套用 PVP 配置，請重新準備。"):uiText("已儲存 PVP 配置，可在建立對戰前先行準備。");},onClose:()=>{pvpEditor=null;if(destroyed||starting)return;opened=wasOpened;render();}});
  }
  function leaveParty(){clearProposal();client?.close();client=null;room=null;error="";notice="";more=false;updateButton();render();}
  function receiveInvitation(){
    const invitation=consumePartyInvitation();if(!invitation)return;
    code=invitation;invited=true;opened=!interactionBlocked();notice="";
    error=client?uiText("目前已有隊伍，請先離開隊伍，再接受新的邀請。"):"";render();
  }
  async function shareInvitation(){
    if(!room)return;
    const url=partyInvitationURL(document.baseURI,room.code);
    try {
      if(navigator.share){await navigator.share({title:uiText("RO Survivors 組隊邀請"),text:uiText("一起前往{0}！", tripName(room.trip)),url});notice=uiText("邀請已分享，等待隊友加入。");}
      else {await navigator.clipboard.writeText(url);notice=uiText("邀請連結已複製，貼給隊友即可。");}
    }catch(reason){
      if(reason?.name==="AbortError")return;
      notice=uiText("請點邀請連結欄位，全選後複製並分享給隊友。");
    }
    render();
  }
  function render(){
    if(destroyed||!opened||confirming)return;
    const focus=optionsRoot()?.querySelector(":focus")?.dataset.partyAction;
    const removeFocus=dialogRoot()?.querySelector("[data-party-remove]:focus")?.dataset.partyRemove;
    const ruleFocus=dialogRoot()?.querySelector('[name="party-pvp-rules"]:focus')?.value;
    const run=room?.mode==="pvp"?null:pending();
    let html,buttons;
    if(quickPending){
      html=`<div class="standalone-party"><p role="status">${uiText("正在加入快速對戰…")}</p></div>`;
      buttons=[{label:uiText("取消"),key:"quick-cancel",row:"main",run:cancelQuickPvp}];
    }else if(room?.quickQueue){
      const size=room.quickQueue.teamSize,me=room.members.find(m=>m.mid===client?.me);
      html=`<div class="standalone-party"><p><strong>${size} vs ${size}${uiText(" 角色裝備戰・配對中")}</strong></p><p role="status">${room.members.length===2?uiText("你們兩人會保持同隊，正在尋找對手…"):uiText("正在尋找玩家；人數湊齊後自動開戰…")}</p><ul class="party-members">${room.members.map(m=>`<li><strong>${escape(m.name)}</strong><span>${!m.online?uiText("等待連線"):m.ready?uiText("已準備"):uiText("尚未準備")}</span></li>`).join("")}</ul><p class="party-note">${room.members.length===2?uiText("取消配對會保留原本的兩人隊伍。"):uiText("取消配對會返回南門。")}${uiText("想調整角色時可先取消，再從人物面板修改後重新配對。")}</p>${error?`<p class="error">${escape(error)}</p>`:""}</div>`;
      buttons=[...me&&!me.ready?[{label:uiText("準備"),key:"ready",row:"main",run:toggleReady}]:[],{label:uiText("取消配對"),key:"quick-cancel",row:"main",run:cancelQuickPvp},{label:uiText("收起視窗"),key:"close",row:"quiet",run:closeDialog}];
    }else if(!room){
      // Direct invitations in the south gate are the main path; the room code is a folded fallback.
      const codeField=`<label for="party-room-code">${invited?uiText("受邀隊伍"):uiText("房號")}</label><input id="party-room-code" class="ro-input" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${escape(code)}">`;
      html=`<div class="standalone-party"><p>${invited?uiText("已收到隊伍邀請。使用目前選擇的角色，確認後加入隊伍。"):uiText("點南門玩家即可邀請組隊，由隊長選擇地圖與難度。")}</p>${invited?codeField:""}<p class="party-note">${uiText("各自使用自己的角色；掉落裝備、卡片與寵物蛋每人各一份，結算後存入本機。")}</p>${run?pendingBox(run):""}${notice?`<p class="party-note" role="status">${escape(notice)}</p>`:""}${invited?"":`<details class="party-more"${more?" open":""}><summary>${uiText("其他加入方式")}</summary><div class="party-more-body">${codeField}<p class="party-note">${uiText("朋友給你房號時，輸入後按「用房號加入」。")}</p></div></details>`}${busy?`<p role="status">${uiText("正在加入隊伍…")}</p>`:""}${error?`<p class="error" role="alert">${escape(error)}</p>`:""}</div>`;
      if(PVP_FAIR_UI_ENABLED)html+=`<fieldset class="party-pvp-rules"><legend>${uiText("PVP 規則")}</legend><div>${["fair","character"].map(value=>`<label><input type="radio" name="party-pvp-rules" value="${value}"${selectedPvpRules===value?" checked":""}${busy?" disabled":""}>${uiText(pvpRulesName({pvpRules:value}))}</label>`).join("")}</div><p class="party-note">${selectedPvpRules==="character"?uiText("帶入目前角色的等級、裝備、精煉、卡片、技能、寵物與帳號加成；出發時鎖定本場配置。"):uiText("統一提供 Lv 99 屬性點與滿額技能點，自行配置。")}</p></fieldset>`;
      else html+=`<p class="party-note" data-pvp-rules="character">${uiText("角色裝備戰：帶入目前角色的裝備、屬性、技能、寵物與帳號加成。")}</p>`;
      buttons=[...(invited?[{label:uiText("接受邀請並加入"),primary:true,key:"join",row:"main",run:()=>enter(true)},{label:uiText("自行建立隊伍"),key:"create",row:"main",run:()=>enter(false)}]:[{label:uiText("建立隊伍"),primary:true,key:"create",row:"main",run:()=>enter(false)},...more?[{label:uiText("用房號加入"),key:"join",row:"main",run:()=>enter(true)}]:[]]),...(DUEL_UI_ENABLED?[{label:uiText("建立 1v1 決鬥"),key:"create-duel",row:"pvp",run:()=>enter(false,PVP_TRIP,"pvp",1,false,"duel")}]:[]),{label:uiText("建立 1v1 送怪戰"),key:"create-pvp-1v1",row:"pvp",run:()=>enter(false,PVP_TRIP,"pvp",1)},{label:uiText("建立 2v2 送怪戰"),key:"create-pvp",row:"pvp",run:()=>enter(false,PVP_TRIP,"pvp",2)},{label:uiText("返回南門"),key:"close",row:"quiet",run:closeDialog}];
    }else{
      const me=room.members.find(member=>member.mid===client?.me),leader=room.leader===client?.me;
      const duel=isDuel(room),pvp=room.mode==="pvp",character=pvpCharacterBattle(room),limit=partyRoomLimit(room);
      const trip=proposal?.trip??room.trip;
      const raid=isRaidStage(trip?.stage);
      const stance=raid?raidTankOption(me?.ready?me.raidTank:raidTank,!!me?.ready||!!proposal||room.phase!=="lobby"):"";
      const blocked=canStart(trip,room.mode,pvpRules(room)),ready=!proposal&&room.members.length>=partyRoomMinimum(room)&&room.members.every(member=>member.online&&member.ready);
      const away=matesHunting(),decides=!challengeLocked&&!room.warWaiting&&room.phase==="lobby"&&connection==="online"&&partyDecider(room.leader,room.members)===client?.me;
      const rows=Array.from({length:raid?room.members.length:limit},(_,index)=>{
        const member=room.members[index];
        if(!member)return `<li class="party-empty"><span>${uiText("等待隊員加入")}</span></li>`;
        const captain=pvp?room.members.find(m=>m.team===member.team)?.mid:room.leader;
        const status=!member.online?uiText("重新連線中"):member.hunting?uiText("討伐世界王中"):!member.ready?uiText("尚未準備"):raid&&member.raidTank?uiText("坦克 · 已準備"):uiText("已準備");
        const team=pvp?uiText("[{0} 隊] ", member.team===0?"A":"B"):"";
        return `<li><strong>${team}${escape(member.name)}${member.mid===captain?` <small>${uiText("隊長")}</small>`:""}</strong><span>${status}${decides&&!member.online?` <button type="button" class="ro-btn small party-remove${armedRemoval===member.mid?" armed":""}" data-party-remove="${member.mid}" aria-label="${armedRemoval===member.mid?uiText("再按一次"):""}${uiText("將 ")}${escape(member.name)}${uiText(" 移出隊伍")}">${armedRemoval===member.mid?uiText("確定移出？"):uiText("移出隊伍")}</button>`:""}</span></li>`;
      }).join("");
      const full=room.members.length>=limit;
      const members=`<ul class="party-members">${rows}</ul>`;
      const roster=raid?`<div class="raid-roster"><div class="raid-roster-title">${uiText("隊伍成員")} ${room.members.length} / ${limit}<span>${uiText("已準備")} ${room.members.filter(m=>m.ready&&m.online).length} / ${room.members.length}</span></div>${members}</div>`:members;
      const readyHint=raid&&!full?uiText("可獨自出發，也可繼續邀請隊友。全員準備後即可出發。"):uiText("全員準備後，由隊長出發。");
      const message=away&&(!notice||notice===uiText(HOME_NOTICE))?uiText("隊友還在世界王戰場。你可以回到他們身邊再打一場，或等全員回來後一起出發。"):
        raid&&ready&&connection==="online"?uiText("全員已準備，可由隊長出發。"):notice||
        (connection!=="online"?uiText("戰鬥連線中斷，正在重連…"):room.phase==="lobby"?readyHint:uiText("隊伍正在戰鬥中，結束後可以一起再出發。"));
      html=`<div class="standalone-party${raid?" raid-lobby":""}">${full||raid?"":`<p class="party-note">${uiText("點南門玩家即可邀請入隊。")}</p>`}<div class="party-trip"><div class="party-trip-text">${duel?`<strong>${uiText("1v1 決鬥 · ")}${uiText(PVP_MAP_NAME)}</strong><p class="party-note">${uiText("兩個角色在同一張地圖直接對打。各自先選 20 次技能卡、20 次本場寶箱卡，再按準備；雙方完成後倒數三秒開戰。沿用目前角色配置與技能欄限制；不刷怪、不在場升級。倒下即結束，三分鐘逾時比較剩餘血量比例，斷線超過 25 秒判負；本場選卡不寫回存檔。")}</p>`:pvp?`<strong>${pvpFormat(room)} ${uiText(pvpRulesName(room))} · ${uiText(PVP_MAP_NAME)}${uiText(" · 十分鐘生存戰")}</strong><p class="party-note">${uiText("各隊在獸人村獨立清怪；擊殺後三秒，怪物按當下數值增加血量 10%、攻擊 5% 後出現在對手場上；每次往返都會繼續累乘，轉送不增加移速與雙防。正式開戰後每十秒每隊額外掉落一個本場寶箱，沿用原本金幣開箱費用，同隊共享抽取；擊殺掉箱照常。自然怪前兩分鐘血攻照舊，之後時間加成逐步提高，十分鐘達血量 ×2.5、攻擊 ×1.75。怪物前三分鐘原速，之後逐步加速，十分鐘最高 +50%；轉送不額外加速。自然怪經驗前兩分鐘照舊，之後放緩至開場最高 2 倍；轉送怪給同時段自然怪 50% 經驗。陣亡無法復活；一方全滅會提前結算，否則十分鐘後比生還人數，再比擊殺數。")}${character?uiText("帶入目前角色的等級、裝備、精煉、卡片、寶石、技能、寵物及帳號加成；出發時鎖定配置，重新連線也不會改變本場能力。"):uiText("不帶入裝備與原角色配點，統一提供 Lv 99 屬性點與滿額技能點。")}${uiText("這場不計遠征進度與獎勵。換隊會與對方最後一位成員互換，並取消全員準備。")}</p>`:tripSummary(trip)}</div>${!pvp&&!raid&&chooseTrip&&!leader?`<p class="party-note">${uiText("由隊長選擇地圖與難度。")}</p>`:""}</div>${stance}${roster}${pvp&&!character&&pvpBuild?`<p class="party-note">${escape(pvpBuild.summary())}</p>`:character?`<p class="party-note">${uiText("準備前可從「人物」調整原角色；出發後，本場配置固定。")}</p>`:""}<p class="party-note" role="status">${message}</p>${run?pendingBox(run):blocked?`<p class="error">${escape(blocked)}</p>`:""}${error?`<p class="error" role="alert">${escape(error)}</p>`:""}<details class="party-more"${more?" open":""}><summary>${uiText("其他加入方式")}</summary><div class="party-more-body"><label for="party-invite-link">${uiText("邀請連結")}</label><input id="party-invite-link" class="ro-input" value="${escape(partyInvitationURL(document.baseURI,room.code))}" readonly><p class="party-note">${uiText("不在南門的朋友開啟連結，選好自己的角色後就會加入。")}</p><label for="party-current-code">${uiText("房號")}</label><input id="party-current-code" class="ro-input" value="${escape(room.code)}" readonly></div></details></div>`;
      buttons=[...away?[{label:uiText("回到隊友身邊"),primary:true,key:"rejoin",row:"main",disabled:!canRejoin(),run:rejoin}]:[],
        {label:me?.ready?uiText("取消準備"):uiText("準備"),primary:!me?.ready&&!away,key:"ready",row:"main",disabled:!!proposal||connection!=="online"||!!blocked,
        run:toggleReady},
        {label:navigator.share?uiText("分享邀請連結"):uiText("複製邀請連結"),key:"share",row:"sub",run:()=>void shareInvitation()},
        ...!pvp&&leader&&chooseTrip?[{label:uiText("選擇地圖"),key:"trip",row:"sub",disabled:!!proposal||connection!=="online",run:pickTrip}]:[],
        ...PVP_FAIR_UI_ENABLED&&pvp&&!character&&pvpBuild?[{label:uiText("PVP 屬性／技能配點"),key:"build",row:"build",disabled:connection!=="online",run:editPvpBuild}]:[],
        ...pvp?[{label:uiText("換到 {0} 隊", me?.team===0?"B":"A"),key:"team",row:"sub",disabled:connection!=="online",run:()=>client.setTeam(me?.team===0?1:0)}]:[],
        ...leader?[{label:pvp?uiText("開始 PVP"):uiText("出發"),primary:true,key:"start",row:"main",disabled:!ready||connection!=="online",run:()=>client.start()}]:[],
        {label:uiText("離開隊伍"),key:"leave",row:"quiet",run:leaveParty},{label:uiText("返回南門"),key:"close",row:"quiet",run:closeDialog}];
    }
    if(!quickPending&&!room?.quickQueue&&!(isRaidStage(room?.trip?.stage)&&room.members.length>2))buttons.push({label:uiText("快速對戰"),key:"quick-pvp",row:"quick",disabled:!!room&&(room.phase!=="lobby"||room.leader!==client?.me||room.members.length>2),run:chooseQuickPvp});
    if(PVP_FAIR_UI_ENABLED&&pvpBuild&&(room||selectedPvpRules==="fair")&&!pvpCharacterBattle(room)&&!buttons.some(button=>button.key==="build"))buttons.push({label:uiText("PVP 屬性／技能配點"),key:"build",row:"build",run:editPvpBuild});
    showDialog(quickPending||room?.quickQueue?uiText("快速對戰"):isDuel(room)?uiText("1v1 決鬥"):room?.mode==="pvp"?`${pvpFormat(room)} ${uiText(pvpRulesName(room))}`:uiText("組隊"),html,buttons);
    for(const radio of dialogRoot()?.querySelectorAll('[name="party-pvp-rules"]')??[])radio.onchange=()=>{if(!busy){selectedPvpRules=radio.value;render();}};
    const tank=dialogRoot()?.querySelector("[data-raid-tank]");
    if(tank)tank.onchange=()=>{raidTank=tank.checked;};
    const input=dialogRoot()?.querySelector("#party-room-code");
    if(input){input.disabled=busy;input.oninput=()=>{code=input.value.trim().toUpperCase();};input.onkeydown=event=>{if(event.key==="Enter"){event.preventDefault();code=input.value.trim().toUpperCase();void enter(true);}};}
    const current=dialogRoot()?.querySelector("#party-current-code");if(current)current.onclick=()=>current.select();
    const invite=dialogRoot()?.querySelector("#party-invite-link");if(invite)invite.onclick=()=>invite.select();
    for(const remove of dialogRoot()?.querySelectorAll("[data-party-remove]")??[]){
      remove.onclick=()=>removeOffline(Number(remove.dataset.partyRemove));
      if(remove.dataset.partyRemove===removeFocus)remove.focus();
    }
    const abandon=dialogRoot()?.querySelector("[data-party-abandon]");
    if(abandon){abandon.disabled=busy||starting;abandon.onclick=confirmAbandon;}
    const details=dialogRoot()?.querySelector(".party-more");
    if(details){
      details.ontoggle=()=>{if(!details.isConnected||details.open===more)return;more=details.open;focusMore=true;render();};
      if(focusMore){focusMore=false;details.querySelector("summary").focus();}
    }
    // Group the native dialog buttons: main actions, then room tools, then quiet exits.
    const options=optionsRoot(),rows=new Map();
    options?.querySelector(".spacer")?.remove();
    for(const [index,node]of [...(options?.querySelectorAll("button")??[])].entries()){
      const spec=buttons[index],kind=spec.row??"sub";
      node.dataset.partyAction=spec.key;node.disabled=challengeLocked&&spec.key!=="close"||busy&&!["build","quick-cancel"].includes(spec.key)||spec.disabled===true;
      node.classList.add("party-action");node.classList.toggle("party-primary",spec.primary===true);
      if(!rows.has(kind)){const row=document.createElement("div");row.className=`party-row party-row-${kind}`;rows.set(kind,row);}
      rows.get(kind).appendChild(node);
    }
    for(const kind of ["main","quick","pvp","build","sub","quiet"])if(rows.has(kind))options.appendChild(rows.get(kind));
    const refocus=focus&&options?.querySelector(`[data-party-action="${focus}"]`);
    if(refocus&&!refocus.disabled)refocus.focus();
    if(ruleFocus)dialogRoot()?.querySelector(`[name="party-pvp-rules"][value="${ruleFocus}"]`)?.focus();
  }
  window.addEventListener("hashchange",receiveInvitation);receiveInvitation();
  const stopCounting = subscribeBattleCount(config.serverUrl,onBattleCount,globalThis.EventSource,onWarNotice);
  return Object.freeze({
    serverUrl: config.serverUrl,
    get room(){return room;},
    say:text=>!destroyed&&!starting&&room?.phase==="lobby"&&client?.online&&client.say(text),
    get working(){return busy||starting||destroyed;},
    warParty(){
      if(challengeLocked||proposal||busy||starting||destroyed)return null;
      return client?.warParty();
    },
    takeWarParty(){
      if(!client||!room||destroyed||starting)return null;
      // The siege has its own transport. Keep the lobby alive for the return
      // to town without letting a regular expedition start in the background.
      starting=true;
      client.rebind();
      return client;
    },
    get canReceiveInvite(){return !challengeLocked&&!busy&&!starting&&!destroyed&&!room&&!interactionBlocked(true);},
    get busy(){return challengeLocked||busy||starting||destroyed||!!room?.quickQueue||interactionBlocked();},
    challengeState:()=>({room,me:client?.me??null,blocked:busy||starting||destroyed||!!proposal||!!room?.quickQueue||!!client&&connection!=="online"||!challengeLocked&&interactionBlocked()}),
    lockChallenge(value){if(!value){stagedChallenge?.close();stagedChallenge=null;pendingStorage.removeItem();}challengeGeneration++;challengeLocked=!!value;if(value&&opened){opened=false;hideDialog();}button.disabled=challengeLocked;syncQuickButton();changed();render();},
    stageChallenge,
    open(){if(destroyed||challengeLocked)return;opened=true;render();},
    toggleReady,rejoin,
    configurePvp:editPvpBuild,
    quickPvp:chooseQuickPvp,
    chooseChallenge,
    // The party window's 退出: leaves and, if the menu is open, shows it without a party.
    quit(){if(challengeLocked||busy||starting||destroyed||!client)return false;leaveParty();return true;},
    hide(){opened=false;},
    leave(){if(challengeLocked||busy||starting||destroyed)return false;opened=false;leaveParty();return true;},
    get me(){return client?.me??null;},
    get canReady(){return !readyBlocked();},
    // Quick party creates its room with the matched trip and joins without
    // opening the party dialog.
    async ensureRoom(trip){if(!client)await enter(false,trip);return room;},
    async joinInvitation(value,{quiet=false}={}){
      if(client||busy||starting||destroyed||(!quiet&&interactionBlocked()))return false;
      code=value;opened=!quiet;invited=!quiet;return await enter(true);
    },
    setReady(value){
      if(readyBlocked())return false;
      const me=room.members.find(member=>member.mid===client.me);
      if(!!me?.ready===!!value)return true;
      return sendReady(!!value);
    },
    start(){
      if(challengeLocked||proposal||!client||!room||room.quickQueue||room.phase!=="lobby"||room.leader!==client.me||connection!=="online"||busy||starting||destroyed)return false;
      return client.start()!==false;
    },
    editingCharacter(){if(client&&room?.phase==="lobby")client.ready(false);},
    // Another NPC (the special dungeon's world boss) sets the party's trip for the
    // leader. Readiness resets, as with the map picker; the party window opens.
    setTrip(trip,text=uiText("已更新隊伍目標，請所有隊員重新準備。")){
      if(room?.quickQueue||!propose(trip,text))return false;
      opened=true;render();return true;
    },
    destroy(){destroyed=true;clearTimeout(armedTimer);stagedChallenge?.close();stagedChallenge=null;quickAbort?.abort();quickButton.remove();pvpEditor?.close();clearProposal();stopCounting?.();changed();window.removeEventListener("hashchange",receiveInvitation);button.remove();actions.classList.remove("has-party");headingObserver?.disconnect();window.removeEventListener("resize",placeActions);actions.style.removeProperty("--town-heading-bottom");if(!starting)client?.close();},
  });
}
