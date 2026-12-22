// generado por game/pwa-plugin.ts: no editar a mano
// SHELL, ASSETS, RELEASE y PRECACHE se rellenan al servir o publicar el juego (scripts/precache.py): no guardes aquí sus valores
const SHELL = 'ro-shell-__SHELL__';
const ASSETS = 'ro-assets-__ASSETS__';
const FONTS = 'ro-fonts';
// versión de release.json: la página solo avisa al jugador cuando cambia
const RELEASE = '__RELEASE__';
// Optional accelerator: version with the shell but fetch only for a battle.
// A missing WASM binary must never block installation of the JS game.
const COLLISION = 'build/collision.wasm';
const FILES = JSON.parse(atob('__PRECACHE__'));
const COLLISION_HASH = FILES.find(([file]) => file === COLLISION)?.[2];
const PRECACHE = FILES.filter(([file]) => file !== COLLISION);
const SCOPE = new URL(self.registration.scope);
const INDEX = new URL('index.html', SCOPE).href;

const TOTAL = PRECACHE.reduce((n, [, size]) => n + size, 0) || 1;

// lo que lleva bajado, a las páginas abiertas (como mucho cada 100 ms): la portada enseña «Actualizando… X%» (pwa.ts)
let loaded = 0;
let lastReport = 0;
async function report(force) {
  const now = Date.now();
  if (!force && now - lastReport < 100) return;
  lastReport = now;
  const p = Math.min(1, loaded / TOTAL);
  for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) c.postMessage({ t: 'sw-progress', p });
}

async function matchesHash(response, expected) {
  if (!expected) return true;
  const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
  const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return actual === expected;
}

// A first visit has just requested most of the shell. A URL alone does not
// establish freshness (even a build/*.js path may keep its old name).
async function verifiedResponse(url, expected) {
  for (const cache of expected ? ['force-cache', 'reload'] : ['reload']) {
    const response = await fetch(new Request(url, { cache, priority: 'low' }));
    if (!response.ok) {
      if (cache === 'reload') throw new Error(url + ': ' + response.status);
      continue;
    }
    if (await matchesHash(response, expected)) return response;
  }
  throw new Error('Stale deployment: ' + url);
}

async function precache() {
  const shell = await caches.open(SHELL);
  const assets = await caches.open(ASSETS);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, PRECACHE.length) }, async () => {
    while (next < PRECACHE.length) {
      const [url, size, hash] = PRECACHE[next++];
      // Original-file fallback requires a network. Never replace a working
      // offline version until the entire startup set has been stored.
      const cache = url.startsWith('assets/') ? assets : shell;
      const response = await verifiedResponse(url, hash);
      await cache.put(url, response);
      loaded += size;
      void report(false);
    }
  }));
  await report(true);
}

self.addEventListener('install', (e) => {
  e.waitUntil(precache());
});

self.addEventListener('activate', (e) => {
  const keep = [SHELL, ASSETS, FONTS];
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('ro-') && !keep.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// la página manda 'skip-waiting' cuando el jugador acepta la versión nueva
self.addEventListener('message', (e) => {
  const d = e.data;
  if (d === 'skip-waiting') self.skipWaiting();
  else if (d && d.t === 'release?') e.ports[0]?.postMessage({ t: 'release', release: RELEASE });
});

// ignoreVary: el servidor puede mandar "Vary: Origin" y los módulos JS/CSS se piden con cabecera Origin
// version: se añade a la URL al bajarlo (?v=) para que la CDN (Cloudflare) no devuelva la copia de antes del despliegue
// la caché puede fallar (borrados los datos del sitio con el worker aún vivo, almacenamiento lleno o bloqueado): entonces
// se va a la red como sin worker, en vez de dejar la página sin sus archivos
const openCache = (name) => caches.open(name).catch(() => null);
const cached = (cache, req, opts) => (cache ? cache.match(req, opts).catch(() => undefined) : undefined);
const store = (cache, req, res) => void cache?.put(req, res).catch(() => {});

async function cacheFirst(req, cacheName, version) {
  const cache = await openCache(cacheName);
  // The map decoder can reject a truncated body even after HTTP 200.
  const reload = req.cache === 'reload';
  const hit = !reload && await cached(cache, req, { ignoreVary: true });
  if (hit) return hit;
  let net = req;
  if (version) {
    const u = new URL(req.url);
    u.searchParams.set('v', version);
    net = u.href;
  }
  const res = await fetch(net, reload ? { cache: 'reload' } : undefined);
  if (res.status === 200 && cache) {
    if (reload) {
      // The renderer immediately requests the same URL after a repair.
      await cache.put(req, res.clone()).catch(() => cache.delete(req, { ignoreVary: true }).catch(() => {}));
    } else store(cache, req, res.clone());
  }
  return res;
}

// Older workers could cache a truncated 200 response. Check existing entries
// as well as new downloads, without making WASM a prerequisite for startup.
async function collisionModule(req) {
  if (!COLLISION_HASH) return Response.error();
  const cache = await openCache(SHELL);
  const hit = await cached(cache, req, { ignoreVary: true });
  const valid = hit?.status === 200 && await matchesHash(hit, COLLISION_HASH).catch(() => false);
  if (valid && req.cache !== 'reload') return hit;
  if (hit && !valid) await cache.delete(req, { ignoreVary: true }).catch(() => {});
  const url = new URL(req.url);
  url.searchParams.set('v', SHELL);
  // A forced refresh may fail offline. Only the current verified build is safe to reuse.
  const response = await fetch(url.href, { cache: 'no-store' }).catch(() => null);
  if (response?.status !== 200 || !await matchesHash(response, COLLISION_HASH).catch(() => false)) {
    return valid ? hit : Response.error();
  }
  await cache?.put(req, response.clone()).catch(() => {});
  return response;
}

// While another deployment installs, keep this worker's manifest paired with
// its verified packs. An incomplete deployment must not poison offline reload.
const MANIFEST_HASH = PRECACHE.find(([file]) => file === 'assets/manifest.json')?.[2];
async function manifest(req) {
  // Only these exact bytes are accepted, so a verified copy needs no request.
  const hit = await cached(await openCache(ASSETS), req, { ignoreVary: true });
  if (MANIFEST_HASH && hit && await matchesHash(hit, MANIFEST_HASH).catch(() => false)) return hit;
  return networkFirst(req, ASSETS, res => matchesHash(res, MANIFEST_HASH));
}

// A stalled mobile request neither fails nor finishes. Reloading while it is
// pending makes WebKit bypass this worker and download the whole game again.
const NETWORK_WAIT = 3000;
async function networkFirst(req, cacheName, valid) {
  const cache = await openCache(cacheName);
  const hit = await cached(cache, req, { ignoreVary: true });
  const controller = new AbortController();
  const timer = hit && setTimeout(() => controller.abort(), NETWORK_WAIT);
  try {
    const res = await fetch(req, { cache: 'no-store', signal: controller.signal });
    if (res.status !== 200 || !await valid(res)) return hit || res;
    store(cache, req, res.clone());
    return res;
  } catch (err) {
    if (hit) return hit;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function staleWhileRevalidate(req, cacheName) {
  const cache = await openCache(cacheName);
  const hit = await cached(cache, req, { ignoreVary: true });
  const net = fetch(req).then((res) => {
    if (res.ok || res.type === 'opaque') store(cache, req, res.clone());
    return res;
  });
  return hit || net;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  // la música va por <audio>, que pide trozos (Range): esa la sirve la red tal cual
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);

  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(staleWhileRevalidate(req, FONTS));
    return;
  }
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;

  // solo la portada es el juego; otras páginas (legal.html) van a la red como cualquier web
  if (req.mode === 'navigate' && (url.pathname === SCOPE.pathname || url.pathname === SCOPE.pathname + 'index.html')) {
    e.respondWith(caches.match(INDEX, { cacheName: SHELL, ignoreVary: true }).catch(() => undefined).then((r) => r || fetch(req)));
    return;
  }
  if (url.pathname === SCOPE.pathname + 'assets/manifest.json') {
    e.respondWith(manifest(req));
    return;
  }
  // Public letters can arrive between game releases. Fall back to the last
  // list when offline or when a host returns an HTML error page.
  if (url.pathname === SCOPE.pathname + 'mail.json') {
    e.respondWith(networkFirst(req, SHELL, async res => Array.isArray(await res.clone().json())));
    return;
  }
  if (url.pathname === SCOPE.pathname + COLLISION) {
    e.respondWith(collisionModule(req));
    return;
  }
  if (url.pathname.startsWith(SCOPE.pathname + 'assets/')) {
    e.respondWith(cacheFirst(req, ASSETS, ASSETS));
    return;
  }
  e.respondWith(caches.match(req, { cacheName: SHELL, ignoreSearch: true, ignoreVary: true }).catch(() => undefined).then((r) => r || fetch(req)));
});
