import { uiText } from "./standalone-pt-br.js";
import { createTownRoomClient, ROOM_ERRORS } from './standalone-town-rooms-client.js';

const lockIcon='<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
const button=(text,primary=false)=>{
  const el=document.createElement('button');el.type='button';el.className='ro-btn'+(primary?' primary':'');el.textContent=text;return el;
};
const errorText=error=>error?.message??ROOM_ERRORS.server_error;

export function createTownRooms({lobby,root,identity,name,stop,notify}) {
  let disposed=false,client=null,current=null,catalog=new Map(),connection='connecting',form=null;
  const signs=new Map();
  const opener=button(uiText("聊天室連線中…"));opener.id='town-room-open';opener.disabled=true;
  opener.setAttribute('aria-keyshortcuts','Alt+C');opener.title=uiText("開啟玩家聊天室（Alt+C，也可輸入 /chat）");
  const openerSlot=root.querySelector('.town-heading-tools');
  if(openerSlot)openerSlot.prepend(opener);else root.querySelector('.town-place-body').append(opener);
  const layer=document.createElement('div');layer.className='town-rooms-layer';root.append(layer);
  const panel=document.createElement('section');panel.className='ro-window town-room-panel';panel.hidden=true;
  panel.setAttribute('role','dialog');panel.setAttribute('aria-labelledby','town-room-title');
  panel.innerHTML=`<div class="ro-title town-room-titlebar"><h2 id="town-room-title"></h2><span id="town-room-count"></span></div>
    <div class="town-room-content"><div class="town-room-conversation"><div id="town-room-log" role="log" aria-live="polite" aria-relevant="additions" aria-label="${uiText("房內聊天紀錄")}"></div>
    <form id="town-room-chat"><label class="town-room-input-label" for="town-room-message">${uiText("房內發言")}</label><div class="town-room-compose"><input id="town-room-message" autocomplete="off" maxlength="160" placeholder="${uiText("只傳給房內成員…")}"><button class="ro-btn primary" type="submit">${uiText("傳送")}</button></div><span id="town-room-chat-status" role="status"></span></form></div>
    <aside class="town-room-member-panel" aria-label="${uiText("房內成員")}"><h3>${uiText("房內成員")}</h3><ul id="town-room-members"></ul></aside></div>
    <div class="town-room-footer"><span id="town-room-privacy"></span><button class="ro-btn" id="town-room-settings" type="button">${uiText("房間設定")}</button><button class="ro-btn" id="town-room-leave" type="button">${uiText("離開聊天室")}</button></div>`;
  layer.append(panel);
  const $=selector=>panel.querySelector(selector),log=$('#town-room-log'),input=$('#town-room-message');
  let composing=false,sending=false,fieldSerial=0;
  const nativeMenuOpen=lobby.menuOpen;
  lobby.menuOpen=function(){return !!current||nativeMenuOpen.call(lobby);};
  const refreshOpener=()=>{
    // Phones hide .town-long: 聊天室 / 聊天室… keep the heading row short.
    opener.innerHTML=current?`<span class="town-long">${uiText("我的")}</span>${uiText("聊天室")}`:connection==='online'?`<span class="town-long">${uiText("開")}</span>${uiText("聊天室")}`:connection==='connecting'?`${uiText("聊天室")}<span class="town-long">${uiText("連線中")}</span>…`:`${uiText("聊天室")}<span class="town-long">${uiText("重新連線")}</span>`;
    opener.disabled=connection==='connecting';
  };
  function appendMessage(message){
    const row=document.createElement('p'),who=document.createElement('b'),text=document.createElement('span');
    row.className=message.id===identity.id?'self':'';who.textContent=message.name+'：';text.textContent=message.text;
    row.append(who,text);log.append(row);while(log.children.length>100)log.firstElementChild.remove();log.scrollTop=log.scrollHeight;
  }
  function setRoom(room,reason){
    if(disposed)return;
    const previous=current;current=room;refreshOpener();
    if(!room){
      panel.hidden=true;
      if(previous){
        closeForm();
        if(reason==='kicked')notify(ROOM_ERRORS.kicked);
        else if(reason==='owner_left')notify(uiText("房主已離開，聊天室已關閉。"));
        else if(reason==='offline')notify(uiText("聊天室連線中斷，已離開房間；你仍留在南門廣場。"));
        opener.focus();
      }
      return;
    }
    stop();
    $('#town-room-title').textContent=room.title;$('#town-room-count').textContent=`${room.count}/${room.limit}`;
    $('#town-room-privacy').textContent=room.locked?uiText("密碼房・僅房內發言"):uiText("公開房・僅房內發言");
    const isOwner=room.ownerId===identity.id;
    $('#town-room-settings').hidden=!isOwner;$('#town-room-leave').textContent=isOwner?uiText("關閉聊天室"):uiText("離開聊天室");
    const list=$('#town-room-members');list.replaceChildren();
    for(const member of room.members){
      const item=document.createElement('li'),label=document.createElement('span');item.dataset.peerId=member.id;
      label.className='town-room-member-name';const memberName=document.createElement('span');memberName.textContent=member.name;label.append(memberName);
      const roles=[member.id===identity.id?uiText("你"):'',member.id===room.ownerId?uiText("房主"):''].filter(Boolean);
      if(roles.length){const role=document.createElement('small');role.textContent=roles.join('・');label.append(role);}item.append(label);
      if(isOwner&&member.id!==identity.id){const kick=button(uiText("移出"));kick.classList.add('small');kick.setAttribute('aria-label',uiText("移出 {0}", member.name));kick.onclick=async()=>{kick.disabled=true;try{await client.kick(member.id);}catch(error){$('#town-room-chat-status').textContent=errorText(error);kick.disabled=false;}};item.append(kick);}
      list.append(item);
    }
    panel.hidden=false;
    if(previous?.id!==room.id){
      closeForm();log.replaceChildren();const welcome=document.createElement('p');welcome.className='town-room-system';welcome.textContent=uiText("已加入聊天室，發言只會傳給房內成員。");log.append(welcome);
      $('#town-room-chat-status').textContent='';input.value='';input.focus();
    }
  }
  function closeForm(){
    if(!form)return;
    const restore=form.restore;form.overlay.remove();form=null;
    if(restore?.isConnected&&!restore.disabled)restore.focus();
  }
  function openForm(title){
    stop();closeForm();
    const overlay=document.createElement('div');overlay.className='overlay town-room-form-overlay';
    overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby','town-room-form-title');
    overlay.innerHTML=`<section class="ro-window town-room-form-window"><div class="ro-title"><h2 id="town-room-form-title"></h2></div><form class="town-room-form"><div class="town-room-fields"></div><p class="town-room-error" role="alert"></p><div class="town-room-form-actions"></div></form></section>`;
    const fields=overlay.querySelector('.town-room-fields'),actions=overlay.querySelector('.town-room-form-actions'),error=overlay.querySelector('.town-room-error');
    overlay.querySelector('h2').textContent=title;
    const cancel=button(uiText("取消"));cancel.onclick=()=>{if(!form?.busy)closeForm();};actions.append(cancel);
    const state=form={overlay,fields,actions,error,cancel,busy:false,restore:document.activeElement};layer.append(overlay);
    return state;
  }
  function field(parent,labelText,control){
    const wrapper=document.createElement('div');wrapper.className='town-room-field';
    const label=document.createElement('label');label.textContent=labelText;
    control.id ||= `town-room-field-${++fieldSerial}`;label.htmlFor=control.id;
    wrapper.append(label,control);parent.append(wrapper);return control;
  }
  function submitForm(state,text,action){
    const submit=button(text,true);submit.type='submit';state.actions.append(submit);
    state.overlay.querySelector('form').onsubmit=async event=>{
      event.preventDefault();event.stopPropagation();if(state.busy||event.isComposing)return;
      state.busy=true;state.error.textContent='';
      const controls=[...state.overlay.querySelectorAll('button')];for(const c of controls)c.disabled=true;
      const original=submit.textContent;submit.textContent=uiText("處理中…");
      try{await action();if(form===state)closeForm();}
      catch(error){if(form===state)state.error.textContent=errorText(error);}
      finally{state.busy=false;if(form===state){for(const c of controls)c.disabled=false;submit.textContent=original;}}
    };
  }
  function settings(edit=false){
    if(!client?.online)return serviceNotice();
    if(current&&!edit){panel.hidden=false;input.focus();return;}
    const room=edit?current:null,state=openForm(edit?uiText("聊天室設定"):uiText("開啟聊天室"));
    const title=document.createElement('input');title.type='text';title.maxLength=32;title.required=true;title.value=room?.title??'';title.name='title';title.autocomplete='off';field(state.fields,uiText("聊天室名稱"),title);
    const limit=document.createElement('select');limit.name='limit';
    for(let n=2;n<=20;n++){const option=document.createElement('option');option.value=String(n);option.textContent=uiText("{0} 人", n);limit.append(option);}limit.value=String(room?.limit??20);field(state.fields,uiText("人數上限（包含房主）"),limit);
    const locked=document.createElement('input');locked.type='checkbox';locked.checked=!!room?.locked;locked.name='locked';
    const toggle=document.createElement('label');toggle.className='town-room-lock-toggle';toggle.append(locked,document.createTextNode(uiText("密碼房")));state.fields.append(toggle);
    const password=document.createElement('input');password.type='password';password.name='password';password.maxLength=32;password.autocomplete='new-password';
    const passwordField=document.createElement('div');state.fields.append(passwordField);field(passwordField,edit&&room?.locked?uiText("新密碼（留空保留原密碼）"):uiText("密碼（4–32 字）"),password);
    const refreshPassword=()=>{passwordField.hidden=!locked.checked;password.required=locked.checked&&!(edit&&room?.locked);};locked.onchange=refreshPassword;refreshPassword();
    const note=document.createElement('p');note.className='town-room-help';note.textContent=uiText("房主離開或斷線時，聊天室會關閉。");state.fields.append(note);
    submitForm(state,edit?uiText("儲存設定"):uiText("開啟聊天室"),()=>{
      const values={title:title.value,limit:Number(limit.value)};
      if(edit)return client.edit({...values,passwordMode:!locked.checked?'clear':password.value?'set':'keep',password:password.value});
      return client.create({...values,...locked.checked?{password:password.value}:{}});
    });title.focus();
  }
  function serviceNotice(){
    const state=openForm(uiText("玩家聊天室"));const note=document.createElement('p');note.textContent=connection==='connecting'?uiText("正在連線，請稍候…"):ROOM_ERRORS.offline;state.fields.append(note);
    state.cancel.textContent=uiText("關閉");const retry=button(uiText("重新連線"),true);retry.onclick=()=>{client?.reconnect();closeForm();};state.actions.append(retry);retry.focus();
  }
  function join(room){
    if(!client?.online)return serviceNotice();
    if(current){if(current.id===room.id){panel.hidden=false;input.focus();}else notify(uiText("請先離開目前的聊天室。"));return;}
    const state=openForm(uiText("加入「{0}」", room.title));
    if(room.locked){
      const password=document.createElement('input');password.type='password';password.name='password';password.maxLength=32;password.required=true;password.autocomplete='current-password';field(state.fields,uiText("聊天室密碼"),password);
      submitForm(state,uiText("加入聊天室"),()=>client.join(room.id,password.value));password.focus();
    }else{
      const note=document.createElement('p');note.textContent=uiText("正在加入聊天室…");state.fields.append(note);
      state.busy=true;state.cancel.disabled=true;
      void client.join(room.id).then(()=>{if(form===state)closeForm();}).catch(error=>{if(form===state){state.error.textContent=errorText(error);note.remove();state.busy=false;state.cancel.disabled=false;state.cancel.textContent=uiText("關閉");}});
    }
  }
  function leave(){
    if(!current)return;
    if(current.ownerId===identity.id&&current.count>1){
      const state=openForm(uiText("關閉聊天室"));const note=document.createElement('p');note.textContent=uiText("房內還有 {0} 位玩家。關閉後，所有成員都會離開這個房間。", current.count-1);state.fields.append(note);
      submitForm(state,uiText("關閉聊天室"),()=>client.leave());
    }else void client.leave().catch(error=>{$('#town-room-chat-status').textContent=errorText(error);});
  }
  function refreshCatalog(next){
    if(disposed)return;catalog=new Map(next);
    for(const [id,sign]of signs)if(!catalog.has(id)){sign.remove();signs.delete(id);}
    for(const room of catalog.values()){
      let sign=signs.get(room.id);
      if(!sign){sign=button('');sign.hidden=true;sign.className='ro-btn town-room-sign';sign.dataset.roomId=room.id;
        sign.addEventListener('keydown',keepButtonKey);
        sign.onclick=event=>{event.preventDefault();event.stopPropagation();const latest=catalog.get(room.id);if(latest)join(latest);};
        root.append(sign);signs.set(room.id,sign);}
      sign.replaceChildren();if(room.locked){const lock=document.createElement('span');lock.innerHTML=lockIcon;sign.append(lock);}
      const title=document.createElement('span'),count=document.createElement('small');title.className='town-room-sign-title';title.textContent=room.title;count.textContent=`${room.count}/${room.limit}`;sign.append(title,count);
      sign.setAttribute('aria-label',uiText("加入{0}聊天室「{1}」，{2}/{3} 人", room.locked?uiText('密碼'):'', room.title, room.count, room.limit));
    }
  }
  const keepButtonKey=event=>{if(['Enter',' '].includes(event.key)&&event.target.closest('button'))event.stopPropagation();};
  opener.addEventListener('keydown',keepButtonKey);layer.addEventListener('keydown',keepButtonKey);
  opener.onclick=()=>settings();$('#town-room-settings').onclick=()=>settings(true);$('#town-room-leave').onclick=leave;
  input.addEventListener('compositionstart',()=>{composing=true;});input.addEventListener('compositionend',()=>{composing=false;});
  $('#town-room-chat').onsubmit=async event=>{
    event.preventDefault();event.stopPropagation();if(composing||sending||!input.value.trim())return;
    if(input.value.trim()==='/q'){leave();return;}
    const draft=input.value;sending=true;const submit=$('#town-room-chat button');submit.disabled=true;$('#town-room-chat-status').textContent='';
    try{await client.send(draft);if(input.value===draft)input.value='';}
    catch(error){$('#town-room-chat-status').textContent=errorText(error);}
    finally{sending=false;submit.disabled=false;if(!panel.hidden)input.focus();}
  };
  const keydown=event=>{
    if(event.altKey&&!event.ctrlKey&&!event.metaKey&&(event.code==='KeyC'||event.key.toLowerCase()==='c')){
      event.preventDefault();event.stopImmediatePropagation();settings();return;
    }
    if(form&&event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();if(!form.busy)closeForm();return;}
    if(form&&event.key==='Tab'){
      const controls=[...form.overlay.querySelectorAll('input,select,button')].filter(el=>!el.disabled&&el.getClientRects().length);
      const first=controls[0],last=controls.at(-1);
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    }
  };
  const offline=()=>client?.suspend(),online=()=>client?.resume();
  window.addEventListener('keydown',keydown,true);window.addEventListener('offline',offline);window.addEventListener('online',online);
  return Object.freeze({
    get current(){return current;},
    connect(config){
      if(disposed||client)return;
      if(!config.roomsUrl){connection='error';refreshOpener();return;}
      let url;try{url=new URL(config.roomsUrl);}catch{connection='error';refreshOpener();return;}
      if(url.protocol!=='wss:'&&!(url.protocol==='ws:'&&['127.0.0.1','localhost'].includes(url.hostname)&&['127.0.0.1','localhost'].includes(location.hostname))){connection='error';refreshOpener();return;}
      client=createTownRoomClient({url:url.href,scope:config.room,name,identity,
        onStatus:value=>{if(!disposed){connection=value;refreshOpener();}},onCatalog:refreshCatalog,onRoom:setRoom,onChat:appendMessage});
    },
    open:()=>settings(),
    command(text){const cmd=text.trim().toLowerCase();if(cmd==='/chat'){settings();return true;}if(cmd==='/q'){if(current)leave();else notify(uiText("你目前沒有加入聊天室。"));return true;}return false;},
    frame(){for(const room of catalog.values()){
      const sign=signs.get(room.id),player=room.ownerId===identity.id?lobby.player:lobby.others.get(room.ownerId)?.player;
      sign.hidden=!player;if(player)lobby.placeAbove(sign,player.x,player.y,90);
    }},
    dispose(){if(disposed)return;disposed=true;client?.close();lobby.menuOpen=nativeMenuOpen;
      window.removeEventListener('keydown',keydown,true);window.removeEventListener('offline',offline);window.removeEventListener('online',online);
      for(const sign of signs.values())sign.remove();signs.clear();opener.remove();layer.remove();},
  });
}
