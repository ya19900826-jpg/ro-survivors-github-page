import { uiText } from "./standalone-pt-br.js";
import {rememberTownChat,recentTownChat,nativeTownMessage} from "./standalone-town-chat-feed.js";
import { CHAT_INTERVAL, MAX_CHAT_LENGTH, cleanText } from "./standalone-town-protocol.js";
import { keepChatAboveKeyboard } from "./standalone-chat-keyboard.js";

// Reuse the game's chat controller and existing DOM, including its tabs,
// history, expression picker, keyboard focus and mobile collapse controls.
export function createNativeTownChat({ lobby, createChat, getNetwork, name, guild, getParty, official, formatEmote = value => `/e${value}`, roomCommand = () => false }) {
  let disposed = false, composing = false, selected = null, lastIncoming = null, connected = false, mode = "general", source = null, relayState = null, chat;
  let member = null, partyKey = null, partyOnline = false, lastPartySent = -Infinity;
  const drafts = { general: "", whisper: "", party: "", guild: "" };
  const prefix = playerName => `/w ${JSON.stringify(playerName)} `;
  chat = createChat({
    send(channel, draft) {
      if (channel === "guild" || channel === "party") return sendPrivate(channel, draft);
      if (channel !== "general" && channel !== "whisper") return false;
      if (roomCommand(draft)) return true;
      if (draft.trim().startsWith("/")) {
        chat.input.value = draft;
        chat.system(uiText("無法辨識指令。密語請用 /w \"玩家名稱\" 訊息，或 /r 訊息。"));
        return true;
      }
      if (!getNetwork()?.online) return false;
      if (channel === "whisper") {
        const target = visibleRecipient();
        if (!target) {
          chat.input.value = draft;
          chat.system(uiText("請先點玩家名字選擇密語對象，或輸入 /w \"玩家名稱\" 訊息。"));
        } else void whisper(target, draft, `${prefix(target.name)}${draft}`, prefix(target.name));
        return true;
      }
      void send("general", draft);
      return true;
    },
    whisper(playerName, draft, _links, context) {
      const target = context?.reply ? lastIncoming : selected?.name === playerName ? selected : { name: playerName };
      chat.selectChannel("whisper");
      void whisper(target, draft, context?.draft ?? `${prefix(playerName)}${draft}`, prefix(playerName));
      return true;
    },
    emote(value) {
      if (mode === "guild" || mode === "party") return sendPrivate(mode, formatEmote(value));
      if (!getNetwork()?.online) return;
      if (mode === "whisper") {
        const target = visibleRecipient();
        if (target) void whisper(target, formatEmote(value), `${prefix(target.name)}${formatEmote(value)}`, prefix(target.name));
        else chat.system(uiText("請先點玩家名字選擇密語對象。"));
        return;
      }
      void getNetwork().sendEmote(value).then(ok => {
        if (ok && !disposed) lobby.showEmote(lobby.myId, value);
      }).catch(() => {});
    },
    command(text) { return roomCommand(text) || lobby.command(text); },
    onFocus() { lobby.keys.clear(); lobby.movePath = null; },
    pick(peerId, playerName) { whisperTo(peerId, playerName); },
    channelChanged,
    setLang() {},
  });
  const { root, input, log, form } = chat;
  function privateChat(id) {
    input.blur();
    lobby.keys.clear();
    lobby.movePath = null;
    void official.whisper(id);
  }
  if (official) {
    official.unread = entries => {
      if (entries.length) chat.fresh.add("whisper");
      else chat.fresh.delete("whisper");
      chat.showTabs();
    };
    chat.whisperTo = () => privateChat();
  }
  // The native controller rebuilds tabs after each selection and unread change.
  const nativeTabs = chat.showTabs.bind(chat);
  chat.showTabs = () => {
    nativeTabs();
    const privateTab = chat.tabs.querySelector(".whisper");
    if (official && privateTab) privateTab.onclick = () => privateChat();
    const guildTab = chat.tabs.querySelector(".guild");
    if (guildTab) {
      guildTab.id = "town-guild-chat";
      guildTab.title = uiText("僅限公會成員，保留入會後最近 100 則訊息（Alt + Enter）");
    }
    const partyTab = chat.tabs.querySelector(".party");
    if (partyTab) {
      partyTab.textContent = uiText("組隊");
      partyTab.title = uiText("僅限隊友（Ctrl + Enter）");
      if (chat.currentChannel === "party") chat.chBtn.textContent = uiText("組隊");
    }
  };
  root.lang = uiText("zh-Hant");
  root.setAttribute("aria-label", uiText("南門組隊聊天"));
  input.maxLength = MAX_CHAT_LENGTH;
  input.setAttribute("aria-label", uiText("聊天訊息"));
  log.setAttribute("role", "log");
  log.setAttribute("aria-live", "polite");
  log.setAttribute("aria-relevant", "additions");
  log.setAttribute("aria-label", uiText("聊天紀錄"));
  const startComposition = () => { composing = true; };
  const endComposition = () => { composing = false; };
  function privateCommand() {
    if (!official || composing) return false;
    const command = /^\s*\/(w|whisper|r)(?:\s|$)/i.exec(input.value);
    if (!command) return false;
    // Never copy text from the public chat into a private conversation.
    input.value = "";
    privateChat(command[1].toLowerCase() === "r" ? "reply" : undefined);
    return true;
  }
  const edit = () => {
    if (/^\s*\/(?:w|whisper|r)\s/i.test(input.value) && privateCommand()) return;
    if (mode === "whisper" && selected && !input.value.startsWith(prefix(selected.name))) selected = null;
  };
  function block(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  function guardComposition(event) {
    if (composing && event.target.closest("#chat-tabs button,#chat-channel")) block(event);
  }
  // Intercept before the public command, whisper and overhead emote handlers.
  function submitPrivate(event, target, draft) {
    block(event);
    if (!draft || composing || event.isComposing || event.repeat) return;
    if (/^\/(?:w|whisper|r)(?:\s|$)/i.test(draft)) {
      chat.system(uiText("請切換到密語頻道再傳送密語。"));
      return;
    }
    if (target === "guild" ? !member : !partyKey) {
      // Keep Enter from turning a rejected guild shortcut into a public post.
      if (target === "guild" && !input.value.trimStart().startsWith("$")) input.value = "$" + input.value;
      chat.system(target === "guild" ? uiText("請先加入公會。") : uiText("請先加入隊伍。"));
      return;
    }
    input.value = "";
    sendPrivate(target, draft);
  }
  function submit(event) {
    if (composing) return block(event);
    if (privateCommand()) return block(event);
    const draft = input.value.trim();
    if (mode === "guild" || mode === "party") submitPrivate(event, mode, draft);
    else if (mode === "general" && draft.startsWith("$")) submitPrivate(event, "guild", draft.slice(1).trim());
  }
  function shortcut(event) {
    if (composing || event.isComposing) {
      if (event.key === "Tab") block(event);
      return;
    }
    if (event.key !== "Enter" || mode !== "general") return;
    if (event.altKey) submitPrivate(event, "guild", input.value.trim().replace(/^\$\s*/, ""));
    else if (event.ctrlKey) submitPrivate(event, "party", input.value.trim());
  }
  root.addEventListener("pointerdown", guardComposition, true);
  root.addEventListener("click", guardComposition, true);
  input.addEventListener("keydown", shortcut, true);
  input.addEventListener("compositionstart", startComposition);
  input.addEventListener("compositionend", endComposition);
  input.addEventListener("input", edit);
  form.addEventListener("submit", submit, true);
  const releaseKeyboard = keepChatAboveKeyboard({ root, input });
  function visibleRecipient() {
    return selected && input.value.startsWith(prefix(selected.name)) ? selected : null;
  }
  function refreshInput() {
    const online = mode === "guild" ? !!member : mode === "party" ? partyOnline : connected;
    input.disabled = chat.emoteBtn.disabled = !online;
    chat.chBtn.disabled = !connected && !member && !partyKey;
    input.setAttribute("aria-label", mode === "guild" ? uiText("公會聊天訊息") : mode === "party" ? uiText("組隊聊天訊息") : uiText("聊天訊息"));
    input.placeholder = mode === "guild" ? uiText("傳給公會成員…") : mode === "party" ? (online ? uiText("傳給隊友…") : uiText("隊伍重新連線中…"))
      : !connected ? uiText("正在連線，請稍候…") : mode === "whisper" ? uiText("點玩家名字，或用 /w \"玩家名稱\" 訊息") : uiText("Enter 聊天，寫下想說的話…");
  }
  function channelChanged(channel) {
    if (!chat) return;
    if (official && channel === "whisper") {
      chat.selectChannel("general");
      privateChat();
      return;
    }
    if (mode !== channel) {
      const wasGuild = mode === "guild";
      drafts[mode] = chat.input.value;
      mode = channel;
      let draft = drafts[mode] ?? "";
      if (mode === "whisper" && !draft) {
        selected ??= lastIncoming;
        if (selected) draft = prefix(selected.name);
      }
      chat.input.value = draft;
      chat.togglePanel(false);
      if (wasGuild || mode === "guild") guild?.readingChanged();
    }
    refreshInput();
  }
  function restoreDraft(channel, value, emptyPrefix = "") {
    if (mode === channel) {
      if (!input.value || input.value === emptyPrefix) input.value = value;
    } else if (!drafts[channel] || drafts[channel] === emptyPrefix) drafts[channel] = value;
  }
  function sendPrivate(channel, draft) {
    if (disposed || composing) return true;
    if (channel === "guild" && member) {
      const current = member;
      void guild.sendChat(current, draft).then(error => {
        if (!error || disposed || member !== current) return;
        restoreDraft("guild", draft);
        chat.system(error);
      });
    } else if (channel === "party" && partyKey) {
      const now = performance.now(), waiting = now - lastPartySent < CHAT_INTERVAL;
      if (!waiting && partyOnline && getParty()?.say(draft)) lastPartySent = now;
      else {
        restoreDraft("party", draft);
        chat.system(waiting ? uiText("傳送過於頻繁，請稍後再試。") : uiText("隊伍連線中斷，訊息尚未送出。"));
      }
    }
    return true;
  }
  // The native history is shared across lobby visits. Never carry private
  // messages or drafts into another membership, room or game screen.
  function forget(channel) {
    if (mode === channel) {
      input.blur();
      input.value = "";
      chat.shownTab = null;
    }
    drafts[channel] = "";
    chat.fresh.delete(channel);
    for (let i = chat.history.length - 1; i >= 0; --i) {
      if (chat.history[i].ch === channel) chat.history.splice(i, 1);
    }
  }
  function refreshChannels() {
    chat.options.channels = ["general", "whisper", "party"];
    if (member) chat.options.channels.push("guild");
    // setParty(true) would switch channels while the player is typing.
    chat.inParty = !!partyKey;
    chat.fixChannel();
  }
  function syncGuild(snapshot, playerId, unread) {
    if (disposed) return;
    const next = snapshot?.member_id ?? null;
    const switched = member !== next;
    if (switched) {
      forget("guild");
      member = next;
      refreshChannels();
    }
    if (!member) return;
    const messages = snapshot.messages;
    const ids = new Set(messages.map(item => item.id));
    const known = new Set();
    for (let i = chat.history.length - 1; i >= 0; --i) {
      const item = chat.history[i];
      if (item.ch !== "guild") continue;
      if (ids.has(item.guildId)) known.add(item.guildId);
      else {
        chat.history.splice(i, 1);
        log.querySelector(".chat-line.guild")?.remove();
      }
    }
    for (const item of messages) {
      if (known.has(item.id)) continue;
      const time = new Date(item.at).toLocaleTimeString("zh-TW", {hour:"2-digit", minute:"2-digit", hour12:false});
      const line = {ch:"guild", guildId:item.id, name:time+" "+item.sender, text:item.body, self:item.sender === playerId};
      if (switched && mode !== "guild") chat.history.push(line);
      else chat.push(line);
    }
    if (unread && mode !== "guild") {
      chat.fresh.add("guild");
      chat.showTabs();
    }
  }
  function syncParty({room, me, connection}) {
    if (disposed) return;
    const seat = room?.phase === "lobby" && room.members.find(m => m.mid === me);
    const next = seat ? [room.id ?? room.code, me, seat.team].join(":") : null;
    partyOnline = connection === "online";
    if (partyKey !== next) {
      forget("party");
      partyKey = next;
      lastPartySent = -Infinity;
      refreshChannels();
    } else if (mode === "party") refreshInput();
  }
  async function send(channel, draft) {
    if (!cleanText(draft)) return;
    try {
      const result = await getNetwork().sendChat(draft, channel);
      if (disposed) return;
      if (result.ok) {
        const message={id:lobby.myId,name,text:result.text,messageId:result.messageId,self:true,source:result.source??source,origin:"town"};
        rememberTownChat(message);chat.push(nativeTownMessage(message));
        lobby.bubble(lobby.myId, result.text);
        return;
      }
      restoreDraft("general", draft);
      chat.system(result.reason === "wait" ? uiText("請稍候片刻再傳送。") : uiText("訊息尚未送出，請重新連線後再試。"));
    } catch {
      if (disposed) return;
      restoreDraft("general", draft);
      chat.system(uiText("訊息尚未送出，請稍後重試。"));
    }
  }
  function whisperTo(peerId, playerName) {
    if (official) return privateChat(peerId);
    const peer = getNetwork()?.peer(peerId);
    if (!peer) { chat.system(uiText("{0} 已離開廣場，無法密語。", playerName)); return; }
    selected = { id: peer.id, name: peer.name };
    chat.whisperTo(peer.name);
  }
  async function whisper(target, draft, original, emptyPrefix) {
    if (official) return privateChat(target?.id);
    const result = target ? await getNetwork()?.sendWhisper(target, draft).catch(() => ({ ok: false, reason: "offline" })) : { ok: false, reason: "missing" };
    if (disposed) return;
    if (result?.ok) {
      chat.whisper(true, result.name, result.text, result.id);
      if (mode === "whisper" && input.value === emptyPrefix) {
        selected = { id: result.id, name: result.name };
        input.value = prefix(result.name);
      }
      return;
    }
    restoreDraft("whisper", original, emptyPrefix);
    chat.system(({
      ambiguous: uiText("同名玩家不只一位，請點聊天紀錄或地圖上的玩家名字來密語。"),
      missing: uiText("對方已離開廣場或找不到這個名字，密語未送出。"),
      unsupported: uiText("對方的版本尚不支援密語，請對方重新整理遊戲後再試。"),
      wait: uiText("請稍候片刻再傳送密語。"),
      timeout: uiText("尚未收到對方的收件確認，密語可能未送達，請稍後重試。"),
    })[result?.reason] ?? uiText("連線中斷，密語未送出。請重新連線後再試。"));
  }
  return {
    chat, input, syncGuild, syncParty,
    partyMessage(message) {
      if (disposed || !partyKey) return;
      chat.push({ch:"party", name:message.name, text:message.text, self:message.id === getParty()?.me});
    },
    status(online) {
      connected = online;
      refreshInput();
    },
    source(value){
      source=value;const ids=new Set(chat.history.map(message=>message.messageId));
      for(const message of recentTownChat(value))if(!ids.has(message.messageId))chat.push(nativeTownMessage(message));
    },
    relayStatus(value){
      if(value===relayState)return;const previous=relayState;relayState=value;
      if(previous==="online"&&value!=="online")chat.system(uiText("出團聊天暫時中斷，南門聊天仍可使用。"));
    },
    message(message) {
      if(rememberTownChat({...message,source:message.source??source}))chat.push(nativeTownMessage(message));
    },
    whisper(message) {
      lastIncoming = { id: message.id, name: message.name };
      chat.whisper(false, message.name, message.text, message.id);
    },
    whisperTo,
    system(text) { chat.system(text); },
    destroy() {
      if (disposed) return;
      disposed = true;
      if (official) official.unread = null;
      forget("guild");
      forget("party");
      root.removeEventListener("pointerdown", guardComposition, true);
      root.removeEventListener("click", guardComposition, true);
      input.removeEventListener("keydown", shortcut, true);
      input.removeEventListener("compositionstart", startComposition);
      input.removeEventListener("compositionend", endComposition);
      input.removeEventListener("input", edit);
      form.removeEventListener("submit", submit, true);
      releaseKeyboard();
      root.removeAttribute("aria-label");
      chat.destroy();
    },
  };
}
