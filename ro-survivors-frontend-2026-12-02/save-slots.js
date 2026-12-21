// Select a namespace in this document only. Another tab changing identity
// must never redirect a running game's writes. Portable saves keep plain keys.
const authPrefix = "ro-survivors.cloud-auth.v1:";
export const slotPrefix = "ro-survivors.slot.v1:";
const assignmentKey = slotPrefix + "legacy";

export function accountSlot(storageKey, owner) {
  return slotPrefix + encodeURIComponent(storageKey) + ":" + encodeURIComponent(owner) + ":";
}

function validBase(base) {
  return typeof base?.owner === "string" && base.owner.length > 0 &&
    typeof base.revision === "string" && base.revision.length > 0 && /^[a-f0-9]{64}$/.test(base.digest);
}

// The old game had just one local save and one history. Keep both in place.
// A pending manual import was never confirmed for the former cloud owner.
// Don't assign that copy (or an unlinked guest) to whoever logs in next.
export function legacySlot(storage) {
  const keys = Object.keys(storage).filter(key => key.startsWith(authPrefix));
  const candidates = keys.filter(key => key.endsWith(":progress"));
  if (candidates.length !== 1) return null;
  const key = candidates[0];
  if (keys.some(name => name.endsWith(":progress:import") && storage.getItem(name))) return null;
  try {
    const base = JSON.parse(storage.getItem(key));
    if (!validBase(base)) return null;
    return {id: accountSlot(key.slice(0, -":progress".length), base.owner), base};
  } catch {
    return null;
  }
}

// An older tab can still update the pre-upgrade sync markers. Pin the
// assignment once so that can never reassign an existing slot on reload.
export function bindLegacySlot(storage) {
  const saved = storage.getItem(assignmentKey);
  if (saved !== null) {
    try {
      const record = JSON.parse(saved);
      if (record === null || (record?.id?.startsWith(slotPrefix) && validBase(record.base))) return record;
    } catch { /* Recover the assignment from the old sync record. */ }
  }
  const slot = legacySlot(storage);
  try { storage.setItem(assignmentKey, JSON.stringify(slot)); }
  catch { /* At quota, keep using the original keys and retry on reload. */ }
  return slot;
}

let legacy;
if (typeof window !== "undefined") {
  try { legacy = bindLegacySlot(localStorage); } catch { /* Storage unavailable. */ }
}
export const guestPrefix = legacy ? slotPrefix + "guest:" : "";
let activePrefix = guestPrefix;

export function selectSaveSlot(storageKey, owner) {
  const id = owner ? accountSlot(storageKey, owner) : guestPrefix;
  const inherited = owner && legacy?.id === id;
  activePrefix = inherited ? "" : id;
  return {id, previous: inherited ? legacy.base : null};
}

export const savePrefix = () => activePrefix;
export const saveKey = key => activePrefix + key;

// WebKit may charge two bytes per code unit for an entire JSON value with
// even one wide character. Retry as plain JSON that older clients can read.
// Gameplay writes need the same fallback as imports and cloud restores.
export function writeSaveJSON(storage, key, json) {
  try {
    storage.setItem(key, json);
    return json;
  } catch (error) {
    if (error?.name !== "QuotaExceededError" || !/[\u0100-\uffff]/.test(json)) throw error;
    // Each escape adds five characters. Avoid expanding text-heavy saves.
    let extra = 0;
    for (let i = 0; i < json.length; i++) {
      if (json.charCodeAt(i) > 127 && (extra += 5) >= json.length) throw error;
    }
    const escaped = json.replace(/[\u0080-\uffff]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
    // String.replace can retain the input's wide backing buffer in WebKit.
    const ascii = new TextDecoder().decode(new TextEncoder().encode(escaped));
    storage.setItem(key, ascii);
    return ascii;
  }
}

export const sessionSave = {
  getItem: key => sessionStorage.getItem(saveKey(key)),
  setItem: (key, value) => sessionStorage.setItem(saveKey(key), value),
  removeItem: key => sessionStorage.removeItem(saveKey(key)),
};
