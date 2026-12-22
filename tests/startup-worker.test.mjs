import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

test('normal worker installation bounds concurrent downloads and retains all offline shell files',async()=>{
 const files=Array.from({length:13},(_,i)=>['file-'+i+'.js',4]);
 const source=(await readFile(new URL('../ro-survivors-frontend-2026-12-02/sw.js',import.meta.url),'utf8')).replace("JSON.parse(atob('__PRECACHE__'))",JSON.stringify([...files, ["build/collision.wasm", 3000]]));
 const handlers={},stored=new Map();let active=0,max=0;
 const self={registration:{scope:'https://game.test/fork/'},addEventListener:(name,handler)=>{handlers[name]=handler;},clients:{matchAll:async()=>[]}};
 class BrowserRequest extends Request{constructor(input,options){super(new URL(input,self.registration.scope),options);}}
 vm.runInNewContext(source,{self,URL,Request:BrowserRequest,Response,Map,Date,Promise,AbortController,
   caches:{open:async()=>({put:async(file,response)=>stored.set(file,await response.text())})},
   fetch:async request=>{active++;max=Math.max(max,active);await new Promise(resolve=>setTimeout(resolve,2));active--;return new Response('code');},
 });
 let installed;handlers.install({waitUntil:promise=>{installed=promise;}});await installed;
 assert.equal(max,4);assert.equal(stored.size,files.length);for(const [file]of files)assert.equal(stored.get(file),'code');
 assert.ok(!stored.has("build/collision.wasm"), "the optional accelerator is excluded from install");
});

test('install verifies cached bytes, reloads stale names and seeds the first offline startup', async () => {
  const { createHash } = await import('node:crypto');
  const hash = createHash('sha256').update('fresh').digest('hex');
  const files = ['build/game.js', 'extensions/mod.js', 'assets/manifest.json', 'assets/startup-packs.json', 'assets/packs/startup-0000000000000000.bin'];
  const source = (await readFile(new URL('../ro-survivors-frontend-2026-12-02/sw.js', import.meta.url), 'utf8'))
    .replace("JSON.parse(atob('__PRECACHE__'))", JSON.stringify(files.map(file => [file, 5, hash])));
  const self = {
    registration: { scope: 'https://game.test/fork/' },
    addEventListener(name, handler) { this[name] = handler; },
    clients: { matchAll: async () => [] },
  };
  class BrowserRequest extends Request {
    constructor(input, options) { super(new URL(input, self.registration.scope), options); }
  }
  const written = new Map(), calls = [];
  let stale = false, unavailable, newerManifest = false;
  vm.runInNewContext(source, {
    self, URL, Request: BrowserRequest, Response, crypto, AbortController,
    caches: { open: async name => ({
      put: async (file, response) => written.set(file, [name, await response.text()]),
      match: async request => {
        const entry = written.get(new URL(request.url).pathname.slice('/fork/'.length));
        return entry?.[0] === name ? new Response(entry[1]) : undefined;
      },
    }) },
    fetch: async request => {
      const file = new URL(request.url).pathname.slice('/fork/'.length);
      calls.push([file, request.cache]);
      if (file === unavailable) return new Response('', { status: 503 });
      if (newerManifest && file === files[2]) return new Response('unpublished');
      if (file === files[1] && (request.cache === 'force-cache' || stale)) return new Response('stale');
      return new Response('fresh');
    },
  });
  const install = () => {
    let promise;
    self.install({ waitUntil: value => { promise = value; } });
    return promise;
  };
  await install();
  assert.equal(written.size, files.length);
  assert.deepEqual(written.get(files[1]), ['ro-shell-__SHELL__', 'fresh']);
  assert.deepEqual(written.get(files[2]), ['ro-assets-__ASSETS__', 'fresh']);
  assert.deepEqual(calls.filter(([file]) => file === files[0]).map(row => row[1]), ['force-cache']);
  assert.deepEqual(calls.filter(([file]) => file === files[1]).map(row => row[1]), ['force-cache', 'reload']);
  for (const file of files.slice(2)) {
    unavailable = file;
    await assert.rejects(install(), /503/, file + ' must block activation');
  }
  unavailable = 'assets/manifest.json';
  let fallback;
  self.fetch({ request: new BrowserRequest(unavailable), respondWith: value => { fallback = value; } });
  assert.equal(await (await fallback).text(), 'fresh', 'existing worker can still boot during a failed deployment');
  unavailable = undefined;
  newerManifest = true;
  self.fetch({ request: new BrowserRequest(files[2]), respondWith: value => { fallback = value; } });
  assert.equal(await (await fallback).text(), 'fresh', 'another deployment cannot overwrite the active manifest');
  newerManifest = false;
  stale = true;
  await assert.rejects(install(), /Stale deployment/);
});

test("map decoder retry bypasses cached HTTP 200 data and refreshes the asset cache", async () => {
  const source = (await readFile(new URL('../ro-survivors-frontend-2026-12-02/sw.js', import.meta.url), 'utf8'))
    .replace("JSON.parse(atob('__PRECACHE__'))", "[]");
  const self = { registration: {scope: 'https://game.test/game/'}, addEventListener(name, handler) { this[name] = handler; } };
  let data = "bad", stored;
  const cache = { match: async () => new Response(data), put: (_, response) => stored = response.text().then(body => { data = body; }) };
  const calls = [];
  vm.runInNewContext(source, {
    self, URL, Request, Response, crypto, AbortController,
    caches: { open: async () => cache },
    fetch: async (_, options) => { calls.push(options?.cache); return new Response("fresh"); },
  });
  const load = async mode => {
    let response;
    self.fetch({ request: new Request("https://game.test/game/assets/maps/endless/walk.bin", { cache: mode }),
      respondWith: value => { response = value; } });
    return (await response).text();
  };
  assert.equal(await load("default"), "bad");
  assert.equal(await load("reload"), "fresh");
  await stored;
  assert.equal(await load("default"), "fresh");
  assert.deepEqual(calls, ["reload"]);
});

test("a damaged optional module is discarded and only the deployed bytes may replace it", async () => {
  const { createHash } = await import("node:crypto");
  const file = "build/collision.wasm";
  const hash = createHash("sha256").update("valid").digest("hex");
  const source = (await readFile(new URL("../ro-survivors-frontend-2026-12-02/sw.js", import.meta.url), "utf8"))
    .replace("JSON.parse(atob('__PRECACHE__'))", JSON.stringify([[file, 5, hash]]));
  const scope = "https://game.test/fork/";
  const self = {
    registration: {scope},
    addEventListener(name, handler) { this[name] = handler; },
    clients: { matchAll: async () => [] },
  };
  const request = new Request(new URL(file, scope));
  let stored = "old!!", downloads = 0, offline = false;
  const cache = {
    match: async () => stored ? new Response(stored) : undefined,
    delete: async () => { stored = null; },
    put: async (_, response) => { stored = await response.text(); },
  };
  vm.runInNewContext(source, {
    self, URL, Request, Response, crypto, AbortController,
    caches: { open: async () => cache },
    fetch: async (url, options) => {
      assert.equal(new URL(url).searchParams.get("v"), "ro-shell-__SHELL__");
      assert.equal(options.cache, "no-store");
      downloads++;
      if (offline) throw Error("offline");
      return new Response(downloads === 1 ? "wrong" : "valid");
    },
  });
  const load = (cache = "default") => {
    let response;
    self.fetch({ request: new Request(request, { cache }), respondWith: value => { response = value; } });
    return response;
  };
  assert.equal((await load()).type, "error", "a same-size but wrong HTTP 200 must be rejected");
  assert.equal(stored, null);
  assert.equal(await (await load()).text(), "valid");
  assert.equal(stored, "valid");
  assert.equal(await (await load()).text(), "valid");
  assert.equal(downloads, 2);
  offline = true;
  assert.equal(await (await load("reload")).text(), "valid", "a failed refresh can reuse verified bytes");
  assert.equal(downloads, 3);
  stored = "old!!";
  assert.equal((await load("reload")).type, "error", "offline must never serve damaged bytes");
  assert.equal(stored, null);
});

test("new public letters arrive without a worker update and survive an offline visit", async () => {
  const source = (await readFile(new URL("../ro-survivors-frontend-2026-12-02/sw.js", import.meta.url), "utf8"))
    .replace("JSON.parse(atob('__PRECACHE__'))", "[]");
  const scope = "https://game.test/fork/";
  const self = {registration:{scope}, addEventListener(name, handler) { this[name] = handler; }};
  let cached = "[]", response = '[{"id":"event"}]';
  vm.runInNewContext(source, {
    self, URL, Response, AbortController, setTimeout, clearTimeout, caches:{open:async () => ({
      match:async () => new Response(cached),
      put:async (_, res) => { cached = await res.text(); },
    })},
    fetch:async () => {
      if (!response) throw Error("offline");
      return new Response(response);
    },
  });
  async function load() {
    let result;
    self.fetch({request:new Request(new URL("mail.json",scope)),respondWith:value => { result = value; }});
    return (await result).text();
  }
  const expected = response;
  assert.equal(await load(),expected);
  response = "<html>error</html>";
  assert.equal(await load(),expected);
  response = null;
  assert.equal(await load(),expected);
});

test("a stalled network cannot hold up files that are already cached", async () => {
  const { createHash } = await import("node:crypto");
  const hash = createHash("sha256").update("fresh").digest("hex");
  const source = (await readFile(new URL("../ro-survivors-frontend-2026-12-02/sw.js", import.meta.url), "utf8"))
    .replace("JSON.parse(atob('__PRECACHE__'))", JSON.stringify([["assets/manifest.json", 5, hash]]));
  const scope = "https://game.test/fork/";
  const self = {registration: {scope}, addEventListener(name, handler) { this[name] = handler; }};
  let body = "fresh", requests = 0;
  const waits = [];
  vm.runInNewContext(source, {
    self, URL, Response, crypto, AbortController, clearTimeout,
    setTimeout: (callback, ms) => { waits.push(ms); return setTimeout(callback, 0); },
    caches: {open: async () => ({match: async () => new Response(body), put: async () => {}})},
    fetch: (_, {signal}) => {
      requests++;
      return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    },
  });
  async function load(file) {
    let result;
    self.fetch({request: new Request(new URL(file, scope)), respondWith: value => { result = value; }});
    return (await result).text();
  }
  assert.equal(await load("assets/manifest.json"), "fresh");
  assert.equal(requests, 0, "a verified manifest needs no request");
  body = "[]";
  assert.equal(await load("mail.json"), "[]");
  assert.equal(requests, 1);
  assert.deepEqual(waits, [3000]);
});
