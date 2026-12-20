// Only the official frame uses this storage. Both the exact parent origin
// and a new random ID per consent isolate sessions, even in browsers that
// share embedded storage across sites. A fork cannot choose an Auth key.
export function siteSessions(site) {
  const prefix = "ro-fork.v1:" + encodeURIComponent(site) + ":";
  const pointer = prefix + "active";
  const read = key => {
    try { return localStorage.getItem(key); } catch { return null; }
  };
  const remove = key => {
    try { localStorage.removeItem(key); } catch {}
  };
  function session(id) {
    const key = prefix + id;
    const active = () => read(pointer) === id;
    return {
      id, key, active,
      forget() { if (active()) remove(pointer); },
      clearSession() { remove(key); },
      activate() {
        if (!read(key)) return false;
        try {
          localStorage.setItem(pointer, id);
          return active();
        } catch { return false; }
      },
      watch(disconnect) {
        window.addEventListener("storage", event => {
          if ((event.key === pointer || event.key === key || !event.key) && (!active() || !read(key))) disconnect();
        });
      },
    };
  }
  function available() {
    const test = prefix + crypto.randomUUID();
    try {
      localStorage.setItem(test, "1");
      return read(test) === "1";
    } catch { return false; }
    finally { remove(test); }
  }
  return {
    available,
    create() { return session(crypto.randomUUID()); },
    restore(id) {
      if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id) || read(pointer) !== id) return;
      const saved = session(id);
      if (read(saved.key)) return saved;
      saved.forget();
    },
    forgetPrevious() {
      const id = read(pointer);
      if (!id) return;
      remove(pointer);
      remove(prefix + id);
    },
  };
}
