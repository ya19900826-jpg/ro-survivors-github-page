import {WHISPER_LIMIT,hasMessage,mergeWhispers} from "./standalone-whisper-history.js";

const labels={
  me:["Yo", "Me", "我", "Eu", "自分"],
  friends:["Volver a amigos", "Back to friends", "返回好友名單", "Voltar aos amigos", "フレンドに戻る"],
  members:["Volver a miembros", "Back to members", "返回成員名單", "Voltar aos membros", "メンバーに戻る"],
  unread:["Mensajes sin leer", "Unread messages", "有未讀密語", "Mensagens não lidas", "未読あり"],
  close:["Cerrar", "Close", "關閉", "Fechar", "閉じる"],
  online:["En línea", "Online", "在線", "Online", "オンライン"],
  offline:["Desconectado", "Offline", "離線", "Offline", "オフライン"],
  log:["Mensajes privados", "Whisper history", "密語紀錄", "Mensagens privadas", "会話履歴"],
  send:["Enviar", "Send", "傳送", "Enviar", "送信"],
  sent:["Enviado", "Sent", "已傳送", "Enviada", "送信済み"],
  delivered:["Entregado", "Delivered", "已送達", "Entregue", "配信済み"],
  sending:["Enviando", "Sending", "傳送中", "Enviando", "送信中"],
  latest:["% mensajes nuevos", "% new messages", "% 則新訊息", "% novas mensagens", "新着 % 件"],
  empty:["Sin mensajes", "No messages yet", "還沒有密語", "Nenhuma mensagem", "メッセージはありません"],
  history:["El servidor guarda los últimos 100 mensajes.", "The server saves the last 100 messages across devices.", "伺服器保留最近 100 則，可跨裝置查看。", "O servidor salva as últimas 100 mensagens.", "最新100件をサーバーに保存し、他の端末でも確認できます。"],
  temp:["Últimos 100 mensajes hasta recargar.", "Last 100 messages in this tab until reload.", "本分頁保留最近 100 則，重整後會清除。", "Últimas 100 mensagens até recarregar.", "このタブに最新100件を一時保存します。"],
  prompt:["Escribe un mensaje", "Type a whisper", "輸入密語", "Escreva uma mensagem", "メッセージを入力"],
  unavailable:["No disponible", "Unavailable", "暫時無法密語", "Indisponível", "現在送信できません"],
  away:["El jugador está desconectado", "Player is offline", "對方已離線", "Jogador offline", "相手はオフラインです"],
  loadError:["Vuelve a abrir el chat para cargar el historial.", "Could not load history. Reopen the conversation to retry.", "無法載入密語紀錄，請稍後重新開啟對話。", "Reabra a conversa para carregar o histórico.", "履歴を読み込めませんでした。会話を開き直してください。"],
  failure:["Sin confirmación. Reintenta.", "Delivery not confirmed. Try again later.", "尚未確認送達，請稍後再試。", "Sem confirmação. Tente novamente.", "配信を確認できません。後でもう一度お試しください。"],
};

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

// Each roster authorizes its own sends. Both show the same account-pair thread.
// On servers without the migration, retain the original relationship-scoped IDs.
const key=peer=>peer.application_id ? peer.application_id+":"+peer.reviewer_id
  : peer.whisper_id ?? peer.request_id ?? peer.member_id;

export function createWhispers({getLease,getClient,translate,place,delegated=false,onUnread,onExit}) {
  const panels=[];
  const t=name=>translate(...labels[name]);
  const ready=()=>!!getLease();
  let active=null, dialog, content;
  const whisper = document.querySelector("#guild-whisper");
  const draft = whisper.querySelector("input");
  const log = whisper.querySelector('[role="log"]');
  const back = whisper.querySelector("#guild-whisper-back");
  const latest = whisper.querySelector("#guild-whisper-latest");
  const send = whisper.querySelector('[type="submit"]');
  const locale=translate("es","en","zh-TW","pt","ja");
  const clock = new Intl.DateTimeFormat(locale,{hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  const day = new Intl.DateTimeFormat(locale,{month:"long",day:"numeric",weekday:"short"});
  const threads = new Map(), unseen = new Map();
  let lastUnread = "";
  let talking, rosterScroll, composing = false;

  const status=whisper.querySelector('[role="status"]');
  function message(text="") { status.textContent=text; }
  function indicators() {
    for (const panel of panels) {
      for (const node of panel.content.querySelectorAll("[data-whisper]")) {
        const count=unseen.get(node.dataset.whisper);
        if (count) node.dataset.unread=count;
        else delete node.dataset.unread;
        node.classList.toggle("primary",!!count);
      }
      panel.badge();
    }
    if (onUnread) {
      const counts = panels.map(panel=>[panel.dialog.id,[...unseen].filter(([id])=>panel.contacts.has(id))]);
      const next = JSON.stringify(counts);
      if (next!==lastUnread) {
        lastUnread=next;
        onUnread(Object.fromEntries(counts));
      }
    }
    const other=[...unseen.keys()].some(id=>id!==talking && active?.contacts.has(id));
    back.toggleAttribute("data-unread",other);
    back.ariaLabel=other ? back.title+" · "+t("unread") : back.title;
  }

  function threadFor(id) {
    if (!threads.has(id)) threads.set(id,{lines:[],draft:"",sending:false,failed:false,read:0});
    return threads.get(id);
  }
  function closeWhisper(exit = false) {
    if (!talking) return;
    const thread=threads.get(talking);
    if (thread) thread.read++;
    talking = undefined;
    composing = false;
    draft.value = "";
    log.replaceChildren();
    const title = whisper.querySelector("#guild-whisper-title");
    title.removeAttribute("title");
    title.querySelector("bdi").textContent = title.querySelector("small").textContent = "";
    whisper.querySelector(".whisper-presence").textContent = "";
    latest.hidden = true;
    whisper.hidden = true;
    dialog.classList.remove("in-whisper");
    dialog.setAttribute("aria-labelledby",active.title);
    message();
    active=null;
    content.scrollTop = rosterScroll;
    onExit?.(exit);
  }
  function clearWhispers() {
    closeWhisper();
    threads.clear();
    unseen.clear();
  }
  function updateSend() {
    send.disabled = draft.disabled || draft.readOnly || !draft.value.trim();
  }
  function updateWhisper() {
    if (!talking) return;
    const member = active.contacts.get(talking);
    if (!member || !dialog.open) return closeWhisper();
    const thread = threads.get(talking);
    whisper.querySelector(".whisper-empty span").textContent = "has_whispers" in member
      ? t("history")
      : t("temp");
    const title = whisper.querySelector("#guild-whisper-title");
    title.querySelector("bdi").textContent = member.display_name || member.handle;
    title.querySelector("small").textContent = member.display_name ? "ID · "+member.handle : "";
    title.title = member.display_name ? member.display_name+" ("+member.handle+")" : member.handle;
    const presence = whisper.querySelector(".whisper-presence");
    const online=member.online ?? !!member.presence;
    presence.classList.toggle("on",online);
    presence.textContent = online
      ? [t("online"),member.presence?.name,member.presence?.place && place(member.presence.place)].filter(Boolean).join(" · ")
      : t("offline");
    draft.disabled = !member.presence;
    draft.readOnly = thread.sending;
    draft.placeholder = member.presence ? t("prompt") : online ? t("unavailable") : t("away");
    updateSend();
  }
  function appendLine(line,previous) {
    if (previous?.at.toDateString()!==line.at.toDateString()) {
      log.append(el("div",day.format(line.at),"whisper-day"));
    }
    const item = el("div",null,line.mine ? "whisper-line mine" : "whisper-line");
    item.setAttribute("role","group");
    item.setAttribute("aria-label",line.mine ? t("me") : line.sender);
    const bubble = el("div",line.text,"whisper-bubble");
    bubble.dir = "auto";
    const stamp = el("time",clock.format(line.at));
    stamp.dateTime = line.at.toISOString();
    if (line.mine) {
      const delivery = el("span",line.pending ? t("sending") : line.archived ? t("sent") : t("delivered"));
      delivery.toggleAttribute("data-pending",line.pending);
      stamp.prepend(delivery);
    }
    item.append(bubble,stamp);
    log.append(item);
  }
  function atBottom() {
    return log.scrollHeight - log.scrollTop - log.clientHeight < 24;
  }
  function readLatest() {
    if (document.hidden) return;
    latest.hidden = true;
    if (unseen.delete(talking)) indicators();
  }
  function scrollLatest() {
    readLatest();
    log.scrollTop = log.scrollHeight;
  }
  function showThread(thread) {
    log.replaceChildren();
    thread.lines.forEach((line,i)=>appendLine(line,thread.lines[i-1]));
  }
  log.onscroll = () => { if (talking && atBottom()) readLatest(); };
  document.addEventListener("visibilitychange",()=>{
    if (talking && dialog.open && atBottom()) readLatest();
  });
  latest.onclick = () => { scrollLatest(); log.focus({preventScroll:true}); };

  function fitWhisper() {
    const view = window.visualViewport;
    if (!view || !talking) return;
    const follow = atBottom();
    dialog.style.setProperty("--view-height",view.height+"px");
    dialog.style.setProperty("--view-top",view.offsetTop+"px");
    if (follow) scrollLatest();
  }
  window.visualViewport?.addEventListener("resize",fitWhisper);
  window.visualViewport?.addEventListener("scroll",fitWhisper);
  async function restoreWhispers(member,thread) {
    if (!member.whisper_id || !ready()) return;
    const id=key(member), read=++thread.read, lease=getLease();
    const atStart=new Set(thread.lines.filter(line=>!line.pending));
    const current=()=>talking===id && dialog.open && threads.get(id)===thread &&
      thread.read===read && ready() && getLease()===lease;
    try {
      const {data:stored,error}=await getClient().rpc("ro_whisper_history",{p_lease:lease,p_thread:id});
      if (error) throw error;
      if (!current()) return;
      if (!Array.isArray(stored)) {
        const panel=active;
        threads.delete(id);
        unseen.delete(id);
        closeWhisper();
        indicators();
        void panel.refresh();
        return;
      }
      const follow=atBottom(), height=log.scrollHeight, top=log.scrollTop;
      thread.lines=mergeWhispers(stored,thread.lines,member.display_name || member.handle,atStart);
      showThread(thread);
      if (follow) scrollLatest();
      else log.scrollTop=top + log.scrollHeight-height;
    } catch {
      if (current() && !thread.failed) message(t("loadError"));
    }
  }
  function startWhisper(panel,id) {
    const member=panel.contacts.get(id);
    if (!member || !panel.dialog.open) return;
    closeWhisper();
    active=panel;
    ({dialog,content}=panel);
    const friend=dialog.id==="game-friends";
    whisper.id=friend?"friend-chat":"guild-whisper";
    draft.id=friend?"friend-message":"guild-message";
    dialog.append(whisper);
    back.title=friend?t("friends"):member.application_id ? "返回申請與邀請" : t("members");
    const close=whisper.querySelector("#guild-whisper-close");
    close.title=close.ariaLabel=t("close");
    if (dialog.id==="town-whispers") back.title="返回南門名單";
    log.ariaLabel=t("log");
    draft.ariaLabel=t("prompt");
    send.textContent=t("send");
    whisper.querySelector(".whisper-empty strong").textContent=t("empty");
    const thread = threadFor(id);
    rosterScroll = content.scrollTop;
    talking = id;
    dialog.classList.add("in-whisper");
    dialog.setAttribute("aria-labelledby","guild-whisper-title");
    whisper.hidden = false;
    draft.value = thread.sending ? "" : thread.draft;
    message(thread.failed ? t("failure") : "");
    updateWhisper();
    fitWhisper();
    showThread(thread);
    scrollLatest();
    indicators();
    (draft.disabled ? back : draft).focus({preventScroll:true});
    void restoreWhispers(member,thread);
  }
  function trimThread(id,thread) {
    // A pending bubble must not evict a delivered message if the send fails.
    const {lines} = thread;
    if (lines.length <= WHISPER_LIMIT + Number(thread.sending)) return;
    const dropped = lines.shift();
    if (talking===id && dialog.open) {
      log.querySelector(".whisper-line").remove();
      if (dropped.at.toDateString()!==lines[0].at.toDateString()) log.firstElementChild.remove();
    }
  }
  function addWhisper(member,text,mine=false,messageId=crypto.randomUUID()) {
    const id = key(member), thread = threadFor(id), {lines} = thread;
    if (hasMessage(lines,mine,messageId)) return;
    const line = {mine,text,messageId,at:new Date(),sender:member.display_name || member.handle,pending:mine};
    const active = talking===id && dialog.open;
    const follow = active && (mine || atBottom());
    lines.push(line);
    if (active) appendLine(line,lines.at(-2));
    trimThread(id,thread);
    if (follow) scrollLatest();
    if (!mine && (!follow || document.hidden)) {
      const count = (unseen.get(id) ?? 0)+1;
      unseen.set(id,count);
      if (active && !follow) {
        latest.querySelector("span").textContent = t("latest").replace("%",count);
        latest.hidden = false;
      }
    }
    indicators();
    return line;
  }
  function returnToMembers() {
    const trigger=content.querySelector('[data-whisper="'+talking+'"]');
    closeWhisper();
    indicators();
    trigger?.focus({preventScroll:true});
  }
  back.onclick=returnToMembers;
  whisper.querySelector("#guild-whisper-close").onclick=()=>{
    if (onExit) closeWhisper(true);
    else dialog.close();
  };
  draft.addEventListener("compositionstart",()=>{composing=true;});
  draft.addEventListener("compositionend",()=>{composing=false;});
  draft.oninput=()=>{
    const thread = threads.get(talking);
    if (!thread) return;
    thread.draft = draft.value;
    if (thread.failed) { thread.failed=false; message(); }
    updateSend();
  };
  whisper.onsubmit=async event=>{
    event.preventDefault();
    const id=talking, thread=threads.get(id), member=active?.contacts.get(id);
    const value=draft.value.trim(), panel=active;
    if (!value || composing || !member?.presence || !thread || thread.sending || !ready()) return;
    thread.sending=true;
    thread.failed=false;
    draft.value="";
    message();
    updateWhisper();
    // Place the outgoing bubble before a fast reply, even when its receipt is delayed.
    const line=addWhisper(member,value,true);
    let ok=false;
    try { ok=await panel.send(member,value,line.messageId); } catch { /* Keep the draft for retry. */ }
    // The acknowledgement can arrive after switching contacts or losing membership.
    if (threads.get(id)!==thread) return;
    thread.sending=false;
    thread.failed=!ok;
    line.pending=false;
    if (ok) {
      thread.draft="";
      line.archived=ok==="stored";
      line.synced=!!member.whisper_id;
      trimThread(id,thread);
      if (talking===id) {
        const delivery=log.querySelector("[data-pending]");
        if (delivery) { delivery.textContent=line.archived?t("sent"):t("delivered"); delivery.removeAttribute("data-pending"); }
      }
    } else {
      thread.lines=thread.lines.filter(entry=>entry!==line);
      void panel.refresh();
    }
    if (talking!==id) return;
    if (!ok) {
      const follow=atBottom();
      draft.value=thread.draft;
      message(t("failure"));
      showThread(thread);
      if (follow) scrollLatest();
    }
    updateWhisper();
    if (document.activeElement===dialog || document.activeElement===document.body) draft.focus({preventScroll:true});
  };

  function register({dialog,content,send,badge,refresh,notify}) {
    const panel={dialog,content,send,badge,refresh,notify,contacts:new Map(),title:dialog.getAttribute("aria-labelledby")};
    panels.push(panel);
    dialog.addEventListener("cancel",event=>{
      if (active!==panel) return;
      event.preventDefault();
      returnToMembers();
    });
    const close=()=>{
      if (delegated) getClient()?.closeWhisper(dialog);
      else if (active===panel) closeWhisper(!dialog.open);
    };
    dialog.addEventListener("close",()=>{ if (!dialog.open) close(); });
    return {
      close,
      open(peer) {
        if (delegated) {
          if (ready() && dialog.open) getClient()?.openWhisper(dialog,key(peer));
          return;
        }
        startWhisper(panel,key(peer));
      },
      id:key,
      has(peer) {
        const thread=threads.get(key(peer));
        return !!(peer.has_whispers || unseen.has(key(peer)) || thread?.lines.length || thread?.draft);
      },
      unread() { return !!panel.remoteUnread || [...unseen.keys()].some(id=>panel.contacts.has(id)); },
      update:indicators,
      sync(peers) {
        panel.contacts=new Map(peers.map(peer=>[key(peer),peer]));
        for (const id of threads.keys()) {
          if (!panels.some(other=>other.contacts.has(id))) {
            threads.delete(id);
            unseen.delete(id);
          }
        }
        if (active===panel) updateWhisper();
        indicators();
      },
      receive(peer,text,messageId) {
        if (delegated) return false;
        const line=addWhisper(peer,text,false,messageId);
        return line && unseen.has(key(peer));
      },
    };
  }
  window.addEventListener("online",()=>{
    if (talking && active?.contacts.has(talking)) void restoreWhispers(active.contacts.get(talking),threads.get(talking));
  });
  function setUnread(counts) {
    if (!delegated || !ready()) return;
    const previous = new Map(unseen);
    unseen.clear();
    for (const panel of panels) {
      const entries=counts[panel.dialog.id] ?? [];
      panel.remoteUnread=entries.length>0;
      for (const [id,count] of entries) {
        unseen.set(id,count);
        if (count > (previous.get(id) ?? 0)) panel.notify?.(panel.contacts.get(id));
      }
      if (entries.some(([id])=>!panel.contacts.has(id))) void panel.refresh();
    }
    indicators();
  }
  return {register,setUnread,clear(){
    clearWhispers();
    for (const panel of panels) {
      if (delegated) getClient()?.closeWhisper(panel.dialog);
      panel.remoteUnread=false;
      panel.contacts.clear();
    }
    indicators();
  }};
}
