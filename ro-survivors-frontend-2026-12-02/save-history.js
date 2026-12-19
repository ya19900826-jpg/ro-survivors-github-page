import {saveKey} from "./save-slots.js";

// Use a separate quota from the active localStorage save. Update the full list
// in one transaction so a failed write cannot drop the oldest backup.
const database = "ro-survivors.save-history.v1";
const storeName = "snapshots";

export function prependSnapshot(previous, snapshot) {
  return [snapshot, ...previous.filter(row => row.content !== snapshot.content)].slice(0, 3);
}

export function saveHistory(snapshot) {
  const upgrading = snapshot?.reason === "upgrade";
  const key = upgrading ? "recent" : saveKey("recent");
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(database, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(storeName);
    open.onerror = () => reject(open.error);
    let blocked = false;
    open.onblocked = () => {
      blocked = true;
      reject(new Error("History database blocked"));
    };
    open.onsuccess = () => {
      const db = open.result;
      if (blocked) return db.close();
      try {
        const tx = db.transaction(storeName, snapshot ? "readwrite" : "readonly", {durability: "strict"});
        const store = tx.objectStore(storeName);
        let rows;
        tx.oncomplete = () => resolve(rows);
        tx.onabort = () => reject(tx.error ?? new Error("History transaction aborted"));
        // The old shared save belongs with its original history. Preserve it
        // separately so upgrading never evicts any of the three rotating rows.
        const original = key === "recent" ? store.get("beforeSlots") : null;
        const request = store.get(key);
        request.onsuccess = () => {
          rows = request.result ?? [];
          if (!Array.isArray(rows)) return tx.abort();
          // A malformed row must not hide the other recovery points.
          rows = rows.filter(row => row && typeof row.content === "string").slice(0, 3);
          if (upgrading) {
            if (!original.result) store.put(snapshot, "beforeSlots");
          } else if (snapshot) {
            rows = prependSnapshot(rows, snapshot);
            store.put(rows, key);
          }
          if (original?.result) rows.push(original.result);
        };
      } catch (error) {
        reject(error);
      } finally {
        // Existing transactions finish before close takes effect.
        db.close();
      }
    };
  });
}
