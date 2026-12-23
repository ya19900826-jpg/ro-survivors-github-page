import { uiText } from "./standalone-pt-br.js";
import {CHAT_INTERVAL} from "./standalone-town-protocol.js";
import {createTownChatFeed,rememberTownChat,recentTownChat,nativeTownMessage} from './standalone-town-chat-feed.js';
import {keepChatAboveKeyboard} from './standalone-chat-keyboard.js';

// Native chrome, separate drafts and transports for public and private chat.
export function createNativePartyChat({createChat,send,name,releaseKeys,formatEmote,configLoader,privateOnly=false,
  root=document.getElementById('lobby-chat'),toggle=document.getElementById('chat-toggle'),hud=document.getElementById('hud')}){
  const placements=[root,toggle].map(node=>({node,parent:node.parentNode,next:node.nextSibling})),originalTop=root.style.top,originalHeight=toggle.style.getPropertyValue('--party-chat-height');
  const bars=['skillbar','runitems'].map(id=>document.getElementById(id)).filter(Boolean);
  for(const {node}of placements)hud.append(node);
  let composing=false,disposed=false,partyOnline=false,publicState='connecting',channel='party',feed=null,chat,lastPartySent=-Infinity;
  const drafts={party:'',general:''};
  const note=document.createElement('div');note.id='party-chat-status';note.setAttribute('role','status');
  function restoreDraft(target,text){
    if(disposed)return;
    if(channel===target){if(!chat.input.value)chat.input.value=text;}
    else if(!drafts[target])drafts[target]=text;
  }
  function partySend(text,restore=true){
    if(composing)return true;
    const now=performance.now(),waiting=now-lastPartySent<CHAT_INTERVAL;
    if(!partyOnline||waiting){
      if(restore)restoreDraft('party',text);
      chat.push({ch:'party',name:uiText("系統"),text:waiting?uiText("傳送過於頻繁，請稍後再試。"):uiText("隊伍連線中斷，訊息尚未送出。"),self:true});return true;
    }
    const sent=send(text);
    if(sent){lastPartySent=now;chat.input.blur();}
    else if(restore)restoreDraft('party',text);
    return true;
  }
  function publicSend(text,restore=true){
    if(composing)return true;
    if(!feed?.online){if(restore)restoreDraft('general',text);chat.push({ch:'general',name:uiText("系統"),text:uiText("南門聊天連線中斷，訊息尚未送出。"),self:true});return true;}
    void feed.send(name(),text).then(result=>{
      if(result.ok||disposed)return;
      if(restore)restoreDraft('general',text);
      const error={wait:uiText("傳送過於頻繁，請稍後再試。"),timeout:uiText("未確認送達，請查看聊天紀錄後再決定是否重送。")}[result.reason]??uiText("南門訊息尚未送出，請稍後再試。");
      chat.push({ch:'general',name:uiText("系統"),text:error,self:true});
    });return true;
  }
  function refresh(){
    if(!chat||disposed)return;
    const online=channel==='party'?partyOnline:publicState==='online';
    chat.input.disabled=!online;chat.emoteBtn.disabled=!online;chat.chBtn.disabled=privateOnly;
    chat.input.setAttribute('aria-label',channel==='party'?uiText("隊伍聊天訊息"):uiText("南門公開聊天訊息"));
    chat.input.placeholder=channel==='party'?(online?uiText("輸入隊伍訊息…"):uiText("隊伍重新連線中…")):(online?uiText("輸入南門訊息（公開）…"):uiText("南門聊天重新連線中…"));
    const value=privateOnly?(partyOnline?'':uiText("等待隊伍連線…")):channel==='general'?(online?uiText("南門一般聊天 · 公開"):publicState==='connecting'?uiText("南門聊天連線中…"):(partyOnline?uiText("南門聊天暫時中斷；隊伍聊天仍可使用"):uiText("南門聊天重新連線中…"))):(online?'':publicState==='online'?uiText("隊伍重新連線中；可使用南門聊天"):uiText("隊伍重新連線中…"));
    note.hidden=!value;if(note.textContent!==value)note.textContent=value;
  }
  chat=createChat({
    send(selected,text){
      if(composing)return true;
      if(selected==='general')return publicSend(text);
      return partySend(text);
    },
    emote:value=>channel==='general'?publicSend(formatEmote(value),false):partySend(formatEmote(value),false),
    command:()=>false,whisper:()=>false,pick(){},setLang(){},onFocus:releaseKeys,
    channelChanged(next){
      if(!chat)return;
      if(next!==channel){drafts[channel]=chat.input.value;channel=next;chat.input.value=drafts[next]??'';chat.togglePanel(false);}
      refresh();
    },
  });
  const nativeTabs=chat.showTabs.bind(chat);
  chat.showTabs=()=>{nativeTabs();const tab=chat.tabs.querySelector('.general');if(tab){tab.textContent=uiText("南門");tab.title=uiText("南門一般聊天（公開）");}if(chat.currentChannel==='general')chat.chBtn.textContent=uiText("南門");};
  // On touch screens the native chat pins itself under the lobby sign whenever it
  // opens or the window resizes; in battle it belongs at the bottom.
  chat.placeBelowSign=()=>{};
  chat.setParty(true);chat.selectChannel('party');
  root.insertBefore(note,chat.form);root.style.top='auto';root.lang = uiText("zh-Hant");root.setAttribute('aria-label',privateOnly?uiText("私人隊伍聊天"):uiText("隊伍與南門組隊聊天"));
  chat.log.setAttribute('role','log');chat.log.setAttribute('aria-live','polite');chat.log.setAttribute('aria-label',uiText("聊天紀錄"));
  // Lift the chat and its toggle clear of the skill bar and run items only where
  // they share columns: beside a centred bar on desktop the chat stays at the bottom.
  const clearBars=()=>{
    const boxes=[root,toggle].map(node=>node.getBoundingClientRect()).filter(box=>box.width&&box.height),floor=hud.getBoundingClientRect().bottom;
    let top=floor;
    for(const bar of bars){
      if(!bar.getClientRects().length)continue;const r=bar.getBoundingClientRect();
      if(r.width&&r.height&&boxes.some(box=>r.left<box.right&&r.right>box.left))top=Math.min(top,r.top);
    }
    const value=top<floor?`${Math.ceil(floor-top+8)}px`:'0px';
    for(const node of [root,toggle])if(node.style.getPropertyValue('--party-chat-clear')!==value)node.style.setProperty('--party-chat-clear',value);
    // Park the toggle in the bottom-left corner beside a centred skill bar (under a
    // lifted chat, or across from a chat on the right) unless it would touch either.
    toggle.classList.add('party-chat-corner');
    const t=toggle.getBoundingClientRect(),hit=r=>r.width&&r.height&&r.left<t.right+4&&r.right>t.left-4&&r.top<t.bottom+4&&r.bottom>t.top-4;
    const corner=t.width&&t.height&&t.bottom<=floor&&!hit(root.getBoundingClientRect())&&!bars.some(bar=>bar.getClientRects().length&&hit(bar.getBoundingClientRect()));
    if(!corner)toggle.classList.remove('party-chat-corner');
  };
  const measure=()=>{if(disposed)return;toggle.style.setProperty('--party-chat-height',`${root.getBoundingClientRect().height}px`);clearBars();};
  const resizer=globalThis.ResizeObserver?new ResizeObserver(measure):null;for(const node of [root,toggle,...bars])resizer?.observe(node);measure();
  window.addEventListener('resize',measure);
  const releaseKeyboard=keepChatAboveKeyboard({root,input:chat.input});
  const feedAbort=new AbortController();
  let source=null;
  const feedTask=privateOnly?null:createTownChatFeed({configLoader,signal:feedAbort.signal,
    onSource(value){if(disposed)return;source=value;const ids=new Set(chat.history.map(message=>message.messageId));for(const message of recentTownChat(value))if(!ids.has(message.messageId))chat.history.push(nativeTownMessage(message));if(chat.currentChannel==='general'){chat.shownTab=null;chat.showChannel();}},
    onMessage(message){if(!disposed&&rememberTownChat(message))chat.push(nativeTownMessage(message));},
    onStatus(value){if(!disposed){publicState=value;refresh();}},
  }).then(value=>{if(disposed)void value?.close();else{feed=value;refresh();}}).catch(()=>{if(!disposed){publicState='unavailable';refresh();}});
  const start=()=>{composing=true;},end=()=>{composing=false;};
  const submit=event=>{if(composing){event.preventDefault();event.stopImmediatePropagation();}};
  const compositionTab=event=>{if(composing&&(event.key==='Tab'||event.target?.closest?.('#chat-tabs button,#chat-channel'))){if(event.type!=='keydown')event.preventDefault();event.stopImmediatePropagation();}};
  const stop=event=>event.stopPropagation();
  const keyboard=event=>{
    if(event.key!=='Enter'||chat.typing||event.target?.closest?.('input,textarea,[contenteditable=true]')||document.querySelector('.overlay:not(.hidden)'))return;
    event.preventDefault();chat.focus();
  };
  chat.input.addEventListener('compositionstart',start);chat.input.addEventListener('compositionend',end);chat.form.addEventListener('submit',submit,true);chat.input.addEventListener('keydown',compositionTab,true);root.addEventListener('pointerdown',compositionTab,true);root.addEventListener('click',compositionTab,true);
  for(const type of ['keydown','keyup','pointerdown','pointerup'])root.addEventListener(type,stop);
  window.addEventListener('keydown',keyboard);refresh();
  return {
    get root(){return root;},get input(){return chat.input;},get typing(){return chat.typing;},get publicSource(){return source;},
    open(){chat.focus();},close(){chat.input.blur();},
    add(name,text,self){if(!disposed)chat.push({ch:'party',name,text,self});},system(text){if(!disposed)chat.system(text);},status(value){if(!disposed){partyOnline=value;refresh();}},
    destroy(){
      if(disposed)return;disposed=true;feedAbort.abort();void feed?.close();void feedTask;
      chat.input.removeEventListener('compositionstart',start);chat.input.removeEventListener('compositionend',end);chat.form.removeEventListener('submit',submit,true);chat.input.removeEventListener('keydown',compositionTab,true);root.removeEventListener('pointerdown',compositionTab,true);root.removeEventListener('click',compositionTab,true);
      for(const type of ['keydown','keyup','pointerdown','pointerup'])root.removeEventListener(type,stop);
      window.removeEventListener('keydown',keyboard);window.removeEventListener('resize',measure);releaseKeyboard();resizer?.disconnect();for(const node of [root,toggle])node.style.removeProperty('--party-chat-clear');toggle.classList.remove('party-chat-corner');if(originalHeight)toggle.style.setProperty('--party-chat-height',originalHeight);else toggle.style.removeProperty('--party-chat-height');note.remove();chat.destroy();root.removeAttribute('aria-label');root.style.top=originalTop;
      for(const {node,parent,next}of placements)parent.insertBefore(node,next?.parentNode===parent?next:null);
    },
  };
}
