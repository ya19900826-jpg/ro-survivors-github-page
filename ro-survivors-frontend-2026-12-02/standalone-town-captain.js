import { uiText } from "./standalone-pt-br.js";
import {TOWN_PLAZA_LAYOUT,townPlazaPosition,soloLaunchBlock,requestSoloLaunch} from './standalone-town-services.js';
import {QUICK_PARTY_PACE} from './standalone-town-quick-party.js';
// A second entrance to existing expedition and party flows. The NPC is local
// map scenery, never a Presence participant or a separate copy of the rules.
// He stands in the south gate's plaza arcs beside the other service NPCs.
export function townCaptainPosition(area){
  return townPlazaPosition(area,'captain');
}

export const captainSoloBlock=soloLaunchBlock;

export function mountTownCaptain({lobby,area,getParty,onSolo,showDialog,optionsRoot,hasNewStage=()=>false,onQuick=null,getQuick=()=>null}){
  let destroyed=false;
  const position=townCaptainPosition(area);
  const stop=()=>{lobby.keys.clear();lobby.movePath=null;lobby.talkTo=null;lobby.closeMenu();};
  function decorate(keys,disabled=[],primary=[]){
    for(const [index,button]of [...(optionsRoot()?.querySelectorAll('button')??[])].entries()){
      button.dataset.captainAction=keys[index];button.classList.add('town-captain-action');button.disabled=disabled.includes(keys[index]);button.classList.toggle('town-captain-primary',primary.includes(keys[index]));
    }
  }
  function chooseSolo(){
    if(destroyed)return;
    const result=requestSoloLaunch({getParty,showDialog,title:uiText("單人遠征"),npcTitle:uiText("遠征隊長"),closeLabel:uiText("返回南門"),
      text:`<p>${uiText("你目前已有隊伍。進行單人遠征需要先離隊，隊友不會跟隨出發。")}</p>`,leaveLabel:uiText("離隊並選擇單人關卡"),onStay:open,launch:onSolo});
    if(result==='room')decorate(['cancel-solo','leave-solo'],[],['leave-solo']);
  }
  function open(){
    if(destroyed)return;stop();
    const party=getParty();party?.hide();party?.editingCharacter();
    // 快速組隊 matches players here who chose the same map.
    const quick=onQuick&&!party?.room&&!getQuick()?.seeking;
    const quickHint=quick?`<p>${uiText("快速組隊會自動配對在南門選擇相同地圖的玩家。難度固定為一般，細項採用預設值，戰鬥速度固定為 ")}${QUICK_PARTY_PACE}${uiText("x。")}</p>`:'';
    showDialog(uiText("遠征隊長"),`<div class="town-captain-menu"><p>${uiText("選擇單人遠征，或與隊友組隊遠征。")}</p><p>${uiText("單人遠征可選擇你已解鎖的關卡、劇情與難度。")}</p>${quickHint}</div>`,[
      {label:uiText("單人遠征"),primary:!party?.room,disabled:!!party?.working,run:chooseSolo},
      {label:uiText("組隊"),primary:!!party?.room,disabled:!party||party.working,run:()=>party?.open()},
      ...quick?[{label:uiText("快速組隊"),disabled:!party||party.working,run:onQuick}]:[],
      {label:uiText("返回南門")},
    ]);decorate(['solo','party',...quick?['quick']:[],'close'],party?.working?['solo','party','quick']:!party?['party','quick']:[],[party?.room?'party':'solo']);
  }
  lobby.addNpc('captain','npc_knight',uiText("遠征隊長"),uiText("與遠征隊長交談"),position.x-lobby.center.x,position.y-lobby.center.y,TOWN_PLAZA_LAYOUT.captain.dir,open);
  const npc=lobby.npcs.find(value=>value.id==='captain');
  const choose=event=>{
    if(event.type==='keydown'&&!['Enter',' '].includes(event.key))return;
    event.preventDefault();event.stopPropagation();lobby.moveTo(npc.x,npc.y);
  };
  if(npc){npc.label.classList.add('town-captain-name');npc.label.dataset.townCaptain='true';npc.label.setAttribute('role','button');npc.label.setAttribute('tabindex','0');npc.label.setAttribute('aria-label',uiText("與遠征隊長交談"));npc.label.addEventListener('click',choose);npc.label.addEventListener('keydown',choose);}
  function refresh(){if(!destroyed)lobby.setNpcAlert('captain',hasNewStage());}
  refresh();
  return {open,refresh,destroy(){destroyed=true;npc?.label.removeEventListener('click',choose);npc?.label.removeEventListener('keydown',choose);}};
}
