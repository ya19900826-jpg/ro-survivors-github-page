import {bindLegacySlot, slotPrefix} from "./save-slots.js";

// Only portable progress moves. Auth, sync markers, preferences and session
// data belong to other subsystems, even if they share an account prefix.
export const mailKey = "ro-survivors.mail.v1";
export const validLetterId = id => typeof id === "string" && /^[a-z0-9][a-z0-9-]{0,79}$/.test(id) && id !== "constructor" && id !== "prototype";
export const validMailState = state => state !== null && typeof state === "object" && !Array.isArray(state)
  && Object.entries(state).every(([id, status]) => validLetterId(id) && (status === "read" || status === "deleted"));
export const isProgressKey = key => key === mailKey ||
  /^ro-survivors\.(?:(?:characters|account|pets|achievements|cosmetics)\.v1|(?:run|stages-seen)\.v1\.[\w-]{1,40})$/.test(key);

function prefixOf(key) {
  const prefix = key.slice(0, key.lastIndexOf(":") + 1);
  if (prefix && (!prefix.startsWith(slotPrefix) ||
      !/^(?:guest|[^:]+:[^:]+):$/.test(prefix.slice(slotPrefix.length)))) return null;
  return isProgressKey(key.slice(prefix.length)) ? prefix : null;
}

const database = "ro-survivors.progress.v1";
const storeName = "progress";
const migrated = slotPrefix + "indexeddb";

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    let canceled = false;
    const fail = () => {
      canceled = true;
      clearTimeout(timer);
      reject(new Error("Cannot open local progress"));
    };
    const timer = setTimeout(fail, 10000);
    request.onblocked = request.onerror = fail;
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => {
      clearTimeout(timer);
      if (canceled) return request.result.close();
      resolve(request.result);
    };
  });
}

// A synchronous exception from put() must also roll back earlier requests.
function transaction(db, mode, run) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode, {durability: "strict"});
    const store = tx.objectStore(storeName);
    let failure;
    const guard = callback => () => {
      try { callback(); }
      catch (error) {
        failure = error;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(failure ?? tx.error ?? new Error("Local save aborted"));
    guard(() => run(store, guard))();
  });
}

async function loadProgress(db, storage) {
  const old = new Map();
  for (const key of Object.keys(storage)) {
    if (prefixOf(key) === null) continue;
    const value = storage.getItem(key);
    if (value !== null) old.set(key, value);
  }
  // A prefix has a revision even when its last key was deleted. Never merge
  // old localStorage entries into an existing slot on retry or in another tab.
  const copied = new Set();
  if (old.size) await transaction(db, "readwrite", (store, guard) => {
    for (const prefix of new Set([...old.keys()].map(prefixOf))) {
      const current = store.get(prefix);
      current.onsuccess = guard(() => {
        if (current.result !== undefined) return;
        for (const [key, value] of old) if (prefixOf(key) === prefix) store.add(value, key);
        store.add(1, prefix);
        copied.add(prefix);
      });
    }
  });

  // Verify raw strings after commit, including malformed JSON. Do not remove
  // anything an older tab changed while the migration was in flight.
  let keys, values;
  await transaction(db, "readonly", store => {
    keys = store.getAllKeys();
    values = store.getAll();
  });
  const records = new Map(keys.result.map((key, i) => [key, values.result[i]]));
  for (const [key, value] of old) {
    if (copied.has(prefixOf(key)) && records.get(key) !== value) {
      throw new Error("Could not verify migrated progress");
    }
  }
  for (const [key, value] of old) {
    if (records.get(key) === value && storage.getItem(key) === value) storage.removeItem(key);
  }
  // A full old store can prevent pinning the legacy owner before migration.
  bindLegacySlot(storage);
  try {
    if (!storage.getItem(migrated)) storage.setItem(migrated, "1");
  } catch { /* Unrelated site data can still fill the old quota. */ }
  return records;
}

function warning(blocked) {
  const zh = navigator.language.startsWith("zh");
  const notice = document.createElement("div");
  notice.setAttribute("role", "alert");
  notice.style.cssText = "position:fixed;inset:0 0 auto;z-index:2147483647;padding:18px;background:#802419;color:white;text-align:center;font:16px/1.5 sans-serif";
  if (blocked) {
    notice.textContent = zh ? "無法讀取本機存檔，已暫停載入。請確認網站儲存權限與剩餘空間後再試。 "
      : "Cannot read local progress. Check site storage permissions and free space before retrying. ";
    const retry = document.createElement("button");
    retry.textContent = zh ? "重試" : "Retry";
    retry.onclick = () => location.reload();
    notice.append(retry);
  } else {
    notice.textContent = zh ? "本機存檔寫入失敗。請先匯出備份，並檢查剩餘空間或其他分頁。"
      : "Local save failed. Export a backup before leaving. Check free space and other tabs.";
  }
  document.body.append(notice);
  return notice;
}

// Another tab saved first, or a restore was cancelled. Never retry these.
class ProgressConflict extends Error {}

// The battle loop reads its own writes synchronously. Group changes made in
// the same turn so a character and the corresponding inventory commit together.
class ProgressStorage {
  #db;
  #records;
  #pending = new Map();
  #writing;
  #notice;
  #channel;

  constructor(db, records) {
    this.#connect(db);
    this.#records = records;
    if (typeof BroadcastChannel === "function") {
      this.#channel = new BroadcastChannel(database);
      this.#channel.onmessage = ({data: {prefix, revision, changes}}) => {
        if (revision !== (records.get(prefix) ?? 0) + 1) return;
        for (const key of this.#pending.keys()) if (prefixOf(key) === prefix) return;
        this.#apply(changes);
        records.set(prefix, revision);
      };
    }
  }

  #connect(db) {
    this.#db = db;
    db.onversionchange = () => { db.close(); this.#notice ??= warning(false); };
  }

  // Mobile browsers can drop the connection while the tab is in the
  // background. Every later write on it fails, so open a new one and retry.
  async #write(run) {
    try {
      await transaction(this.#db, "readwrite", run);
    } catch (error) {
      // A new connection has no more space than the old one.
      if (error instanceof ProgressConflict || error?.name === "QuotaExceededError") throw error;
      console.warn("Reopen local progress", error);
      const db = await openDatabase();
      try { this.#db.close(); } catch { /* Already closed. */ }
      this.#connect(db);
      await transaction(db, "readwrite", run);
    }
  }

  // Changes the game already shows but the disk does not have yet.
  get unsaved() { return this.#pending.size > 0; }

  *keys() {
    for (const key of this.#records.keys()) if (prefixOf(key) !== null) yield key;
  }
  getItem(key) { return this.#records.get(key) ?? null; }
  setItem(key, value) { this.#change(key, String(value)); }
  removeItem(key) { this.#change(key, null); }

  #apply(changes) {
    for (const [key, value] of changes) {
      if (value === null) this.#records.delete(key);
      else this.#records.set(key, value);
    }
  }

  #change(key, value) {
    if (prefixOf(key) === null) throw new Error("Invalid progress key");
    if (this.getItem(key) === value) return;
    this.#apply([[key, value]]);
    this.#pending.set(key, value);
    if (!this.#writing) this.flush().catch(() => {});
  }

  async #commit(changes, check) {
    const versions = new Map();
    for (const key of changes.keys()) {
      const prefix = prefixOf(key);
      if (prefix === null) throw new Error("Invalid progress key");
      versions.set(prefix, this.#records.get(prefix) ?? 0);
    }
    await this.#write((store, guard) => {
      for (const [prefix, expected] of versions) {
        const version = store.get(prefix);
        version.onsuccess = guard(() => {
          if ((version.result ?? 0) !== expected || (check && !check())) {
            throw new ProgressConflict("Local progress changed during save");
          }
          for (const [key, value] of changes) {
            if (prefixOf(key) !== prefix) continue;
            if (value === null) store.delete(key);
            else store.put(value, key);
          }
          store.put(expected + 1, prefix);
        });
      }
    });
    for (const [prefix, expected] of versions) {
      const revision = expected + 1;
      this.#records.set(prefix, revision);
      // A closing tab can lose its channel after a successful disk commit.
      try {
        this.#channel?.postMessage({prefix, revision,
          changes: [...changes].filter(([key]) => prefixOf(key) === prefix)});
      } catch (error) { console.warn("Notify other save tabs", error); }
    }
  }

  flush() {
    if (!this.#writing) this.#writing = Promise.resolve().then(async () => {
      try {
        while (this.#pending.size) {
          const changes = new Map(this.#pending);
          await this.#commit(changes);
          for (const [key, value] of changes) {
            if (this.#pending.get(key) === value) this.#pending.delete(key);
          }
        }
        this.#notice?.remove();
        this.#notice = null;
      } catch (error) {
        this.#notice ??= warning(false);
        console.error("Persist local progress", error);
        throw error;
      } finally {
        this.#writing = null;
      }
    });
    return this.#writing;
  }

  // Imports and cloud restores must not become visible until durable. Return
  // any transaction error to the existing backup and confirmation flow.
  async replace(changes, check) {
    await this.flush();
    if (!check()) throw new Error("Local progress changed before restore");
    if (!changes.size) return;
    if (this.#writing) throw new Error("Local progress is busy");
    this.#writing = this.#commit(changes, check);
    try {
      await this.#writing;
      this.#apply(changes);
      // Gameplay can enqueue another edit in the time between the last
      // transaction callback and oncomplete. Keep it visible and persist next.
      this.#apply(this.#pending);
    } finally {
      this.#writing = null;
      if (this.#pending.size) this.flush().catch(() => {});
    }
  }
}

async function initialize() {
  // Every module has arrived. From here this file reports its own delays.
  globalThis.roBoot?.loaded();
  let db, notice, timer;
  try {
    const storage = localStorage;
    if (!globalThis.indexedDB && !storage.getItem(migrated)) return storage;
    db = await openDatabase();
    // An interrupted browser session can leave a transaction stalled.
    timer = setTimeout(() => { notice = warning(true); }, 15000);
    const progress = new ProgressStorage(db, await loadProgress(db, storage));
    notice?.remove();
    const flush = () => progress.flush().catch(() => {});
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return progress;
  } catch (error) {
    // Never let a failed database read look like an empty save to cloud sync.
    console.error("Load local progress", error);
    db?.close();
    if (!notice) warning(true);
    return new Promise(() => {});
  } finally {
    clearTimeout(timer);
  }
}

// Reloading drops whatever only this page still holds. A stalled database may
// never answer, so report that as a failure too instead of waiting forever.
export async function progressSaved(storage = progressStorage, limit = 10000) {
  if (!storage?.flush) return true;
  let timer;
  try {
    return await Promise.race([
      storage.flush().then(() => !storage.unsaved),
      new Promise(resolve => { timer = setTimeout(resolve, limit, false); }),
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// Hydrate before the first character read or authentication callback.
export const progressStorage = globalThis.window === globalThis ? await initialize() : undefined;
