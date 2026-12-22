import {mailKey, progressStorage, validLetterId, validMailState} from "./save-storage.js";
import {createSupportMailbox} from "./standalone-support-mail.js";
import {saveKey} from "./save-slots.js";

// mail.json is public. Only plain text notices are accepted, never account
// data, HTML or instructions for changing the inventory.
export function publicLetters(entries, language) {
  const ids = new Set();
  const localized = text => {
    const value = text?.[language] ?? text?.en ?? text?.["zh-TW"];
    if (typeof value !== "string" || !value.trim()) throw Error("Invalid mail text");
    return value;
  };
  return entries.map(({id, date, title, body}) => {
    if (!validLetterId(id) || ids.has(id) || typeof date !== "string" || !/^\d{4}-\d\d-\d\d$/.test(date)
        || new Date(date).toISOString().slice(0, 10) !== date) throw Error("Invalid letter");
    ids.add(id);
    return {id, date, title: localized(title), body: localized(body)};
  }).sort((a, b) => b.date.localeCompare(a.date));
}

export function mailStore(storage = progressStorage) {
  // Bind the whole visit to the original save, even if a request or
  // confirmation finishes after a sign-out.
  const key = saveKey(mailKey);
  function read() {
    if (key !== saveKey(mailKey)) throw Error("Save changed");
    const state = JSON.parse(storage.getItem(key) ?? "{}");
    if (!validMailState(state)) throw Error("Invalid mail status");
    return state;
  }
  function mark(id, status) {
    const state = read();
    if (!validLetterId(id)) throw Error("Invalid letter ID");
    if (state[id] === "deleted" || state[id] === status) return false;
    state[id] = status;
    storage.setItem(key, JSON.stringify(state));
    return true;
  }
  return {
    list(letters) {
      const state = read();
      return letters.filter(letter => state[letter.id] !== "deleted")
        .map(letter => ({...letter, read: state[letter.id] === "read"}));
    },
    read: id => mark(id, "read"),
    remove: id => mark(id, "deleted"),
  };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createPostman({lobby, language, translate, message, confirmDelete, checkpoint}) {
  const store = mailStore();
  const panel = document.getElementById("mailbox");
  const list = panel.querySelector("#mb-list"), detail = panel.querySelector("#mb-read");
  const remove = panel.querySelector("#mb-delete"), close = panel.querySelector("#mb-close");
  const note = panel.querySelector("#mb-note");
  detail.setAttribute("aria-live", "polite");
  note.setAttribute("role", "status");
  const date = new Intl.DateTimeFormat(language, {dateStyle:"medium", timeZone:"UTC"});
  let letters, loading, selected, opened = false, destroyed = false;

  let hasPublic = false, hasPrivate = false;
  const support = createSupportMailbox({panel,translate,language,onPublic() {
    if (!selected && !loading) refresh();
  },alert(value) {
    hasPrivate = value;
    if (!destroyed) lobby.setNpcAlert("postman",hasPublic || hasPrivate);
  }});
  function updateAlert(items) {
    hasPublic = items.some(item => !item.read);
    lobby.setNpcAlert("postman", hasPublic || hasPrivate);
  }
  function displayNote(text) {
    list.replaceChildren(element("div", "empty-note", text));
    detail.replaceChildren();
    remove.hidden = true;
    selected = null;
  }
  async function refresh() {
    if (destroyed) return;
    support?.refresh();
    if (loading) return;
    loading = true;
    try {
      const response = await fetch(new URL("./mail.json", import.meta.url), {cache:"no-cache", signal:AbortSignal.timeout(8000)});
      if (response.ok) letters = publicLetters(await response.json(), language);
    } catch {
      // A second request can fail after the first visit, before the offline
      // worker is active. Keep the last successful delivery for this visit.
    } finally { loading = false; }
    if (destroyed) return;
    if (!letters) {
      if (opened) displayNote(message("No se ha podido abrir el buzón. Comprueba la conexión."));
      return;
    }
    let items;
    try { items = store.list(letters); }
    catch {
      if (opened) displayNote(translate("No se pudo leer la partida.", "Could not read this save.",
        "無法讀取目前存檔。", "Não foi possível ler o arquivo salvo.", "セーブデータを読み込めませんでした。"));
      return;
    }
    updateAlert(items);
    if (opened && !panel.classList.contains("private-mail")) render(items);
  }
  function change(operation) {
    try {
      if (operation()) checkpoint();
      note.textContent = "";
      return true;
    } catch {
      note.textContent = translate("No se pudo guardar el cambio.", "Could not save the change.",
        "無法儲存信件狀態，請稍後再試。", "Não foi possível salvar a alteração.", "変更を保存できませんでした。");
      return false;
    }
  }
  function show(letter, row) {
    selected = letter;
    for (const other of list.children) {
      other.classList.toggle("sel", other === row);
      other.setAttribute("aria-pressed", String(other === row));
    }
    detail.replaceChildren(element("div", "mb-title", letter.title),
      element("div", "mb-meta", message("Del equipo de RO Survivors") + " · " + date.format(new Date(letter.date))),
      element("div", "mb-body", letter.body));
    detail.scrollTop = 0;
    remove.hidden = false;
    if (!letter.read && change(() => store.read(letter.id))) {
      letter.read = true;
      row.classList.add("done");
      row.querySelector(".mb-tag")?.remove();
      updateAlert(store.list(letters));
    }
  }
  function render(items) {
    if (!items.length) return displayNote(message("No tienes cartas."));
    list.replaceChildren();
    const first = items.find(item => !item.read) ?? items[0];
    for (const letter of items) {
      const row = element("button", "chr-ach mb-row" + (letter.read ? " done" : ""));
      row.type = "button";
      row.dataset.id = letter.id;
      const info = element("span", "chr-info");
      info.append(element("b", "", letter.title), element("small", "", date.format(new Date(letter.date))));
      row.append(element("span", "pk-icon mb-icon", "✉"), info);
      if (!letter.read) row.append(element("span", "mb-tag", message("Nuevo")));
      row.onclick = () => show(letter, row);
      list.append(row);
    }
    const row = list.children[items.indexOf(first)];
    show(first, row);
    row.scrollIntoView({block:"nearest"});
  }
  function discard() {
    const letter = selected;
    if (!letter) return;
    confirmDelete(letter.title, () => {
      if (!opened || selected !== letter || !change(() => store.remove(letter.id))) return;
      const items = store.list(letters);
      updateAlert(items);
      render(items);
    });
  }
  function hide() {
    if (!opened) return;
    opened = false;
    support?.close();
    window.removeEventListener("keydown", keydown);
    panel.classList.add("hidden");
    close.onclick = remove.onclick = null;
    displayNote("");
  }
  function keydown(event) {
    if (event.key === "Escape" && document.getElementById("npc-dialog").classList.contains("hidden")) hide();
  }
  function open() {
    if (destroyed || opened) return;
    opened = true;
    panel.querySelector("#mb-claim").hidden = true;
    remove.onclick = discard;
    close.onclick = hide;
    window.addEventListener("keydown", keydown);
    note.textContent = "";
    panel.classList.remove("hidden");
    displayNote(message("Buscando tus cartas…"));
    refresh();
  }
  return {
    id:"postman", sheet:"npc_postman", name:message("Cartero"), action:message("Mirar el correo"),
    open, refresh, destroy() { destroyed = true; hide(); support?.destroy(); },
  };
}
