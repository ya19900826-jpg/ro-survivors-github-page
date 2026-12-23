import { paradeRoster, profilePortraits } from "../ro-survivors-frontend-2026-12-02/standalone-parade.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { startupModules } from "../scripts/build-startup-packs.mjs";
import { createEntryMedia, loadPortrait } from "../ro-survivors-frontend-2026-12-02/standalone-entry-media.js";
import { createMapReader } from "../ro-survivors-frontend-2026-12-02/standalone-map-assets.js";

const root = new URL("../ro-survivors-frontend-2026-12-02/", import.meta.url);
const assets = new URL("assets/", root);
const base = "https://game.test/fork/";
const read = file => readFile(new URL(file, assets));
const index = JSON.parse(await read("startup-packs.json"));
const manifest = JSON.parse(await read("manifest.json"));
const body = url => read(new URL(url).pathname.slice("/fork/assets/".length));

test("HTML preloads exactly the current startup packs, never the combat or map packs", async () => {
  const html = await readFile(new URL("index.html", root),"utf8");
  const hints = [...html.matchAll(/<link data-startup-pack .*?href="\.\/assets\/([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual(hints,index.startup.packs.map(p=>p.file));
  const imports = [...html.matchAll(/<link data-startup-module .*?href="\.\/([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual(imports,await startupModules(fileURLToPath(root),html));
  assert.ok(!imports.includes("extensions/local.js") && !imports.includes("standalone-town.js"));
  assert.ok(imports.includes("standalone-startup-assets.js"));
});

test("all optional media match the shipped index, use independent keys and reduce map transfer", async () => {
  for (const [id, list] of Object.entries({ faces:[index.media.portraits,...index.media.morePortraits], ...index.media.maps })) {
    const used = new Set();
    let original = 0, packed = 0;
    for (const pack of list) {
      const bytes = await read(pack.file);
      assert.equal(createHash("sha256").update(bytes).digest("hex"), pack.sha256);
      assert.ok(pack.file.endsWith(pack.sha256.slice(0,16)+".bin"));
      const data = JSON.parse(gunzipSync(bytes));
      assert.deepEqual(Object.keys(data), pack.keys);
      packed += bytes.length;
      for (const key of pack.keys) {
        assert.ok(!used.has(key));
        used.add(key);
        if (id === "faces") {
          const sprite = JSON.parse(await read(manifest.sprites[key]));
          const frame = sprite.frames[(sprite.actions.idle ?? Object.values(sprite.actions)[0]).dirs[0][0]];
          const webp = Buffer.from(data[key],"base64");
          assert.equal(webp.toString("ascii",12,16),"VP8L");
          const bits = webp.readUInt32LE(21);
          assert.equal(1+(bits & 16383),frame[2]);
          assert.equal(1+((bits >>> 14) & 16383),frame[3]);
        } else {
          original += (await read("maps/"+id+"/"+key)).length;
          assert.match(data[key],/^(webp|png|jpeg):[A-Za-z0-9+/]+=*$/);
        }
      }
    }
    if(id==="faces") {
      const expected=Object.keys(manifest.sprites).filter(key=>!/^(fx|ui|chest)_/.test(key));
      assert.deepEqual([...used].sort(),expected.sort());
      assert.ok(index.media.portraits.keys.includes("maya"));
      assert.ok(packed < 400000);
    }
    else assert.ok(packed < original * 0.85 && list.length < used.size / 5);
  }
});

test("requests start lazily, reuse one chunk, and keep identical images owned by different scenes separate", async () => {
  const calls = [];
  const media = createEntryMedia(index.media,base,async url=>{calls.push(url);return new Response(await body(url))});
  const one = media.textures("prontera_plaza"), two = media.textures("prt_fild08");
  assert.equal(media.textures("unknown"), null);
  assert.equal(await media.portrait("mod_only"), null);
  assert.equal(await one("not-packed.png"),null);
  assert.equal(calls.length,0);
  const results = await Promise.all(["eddga","mastering","dark_lord"].map(key=>media.portrait(key)));
  assert.ok(results.every(r=>r.startsWith("data:image/webp;base64,")));
  assert.equal(calls.length,1);
  const [a,b] = await Promise.all([one("models/t32.png"),two("models/t14.png")]);
  assert.notEqual(a,b);
  assert.equal(a.split("#")[0],b.split("#")[0]);
  await one("models/t32.png");
  assert.equal(calls.length,3);
});

test("broken packs, unsupported image decoding and legacy manifests retain original texture URLs", async () => {
  assert.equal(createEntryMedia(undefined,base,fetch),null);
  const modes = [];
  const media = createEntryMedia(index.media,base,async (url,opts)=>{
    modes.push(opts.cache);
    return new Response(modes.length === 1 ? "truncated" : await body(url));
  });
  const bad = media.textures("prontera_plaza");
  assert.equal(await bad("atlas.png"),null);
  assert.ok((await media.textures("prontera_plaza")("atlas.png")).startsWith("data:image/webp;"));
  assert.deepEqual(modes,["default","reload"]);
  const readMap = createMapReader(async file=>new Response(await read(file)));
  const seen = [];
  const {urls,map} = await readMap("prontera_plaza",manifest.maps.prontera_plaza,url=>{
    if(url.startsWith("data:"))throw Error("unsupported");
    seen.push(url);
    return url;
  },false,media);
  assert.deepEqual(urls.sort(),seen.sort());
  assert.equal(map.atlas,"maps/prontera_plaza/atlas.png");
  assert.ok(seen.every(url=>url.startsWith("maps/prontera_plaza/")));
});

test("a portrait decode failure falls back to the original frame and scale", async t=>{
  const requests=[];
  class MockImage {
    set src(url){requests.push(url);if(url==="bad")this.onerror();else this.onload()}
  }
  const prev=Object.getOwnPropertyDescriptor(globalThis,"Image");
  Object.defineProperty(globalThis,"Image",{configurable:true,value:MockImage});
  t.after(()=>{if(prev)Object.defineProperty(globalThis,"Image",prev);else delete globalThis.Image});
  const frame={x:20,y:30,width:40,height:50};
  const result=await new Promise((resolve,reject)=>loadPortrait({portrait:async()=>"bad"},
    {id:"a",url:"sprite.png"},frame,2,(_,rect,scale)=>({rect,scale}),resolve,reject));
  assert.deepEqual(result,{rect:frame,scale:2});
  assert.deepEqual(requests,["bad","sprite.png"]);
});

test("only three scene chunks can run at once, and each gets a fresh download deadline", async () => {
  let active = 0, peak = 0;
  const signals = new Set();
  const media = createEntryMedia(index.media,base,async (url, options) => {
    active++;
    peak = Math.max(active,peak);
    signals.add(options.signal);
    await new Promise(resolve=>setTimeout(resolve,5));
    active--;
    return new Response("not available",{status:503});
  });
  const texture = media.textures("prontera_plaza");
  const packs = index.media.maps.prontera_plaza;
  const values = await Promise.all(packs.map(pack=>texture(pack.keys[0])));
  assert.equal(peak,3);
  assert.equal(signals.size,packs.length);
  assert.ok(values.every(value=>value===null));
});

test("assets can stream longer than the idle limit, while a stalled download aborts",async t=>{
  const {fetchAsset}=await import("../ro-survivors-frontend-2026-12-02/standalone-asset-timeout.js");
  t.mock.timers.enable({apis:["setTimeout"]});
  let stream,signal;
  const fetcher=async (url, options)=>{
    signal=options.signal;
    return new Response(new ReadableStream({start(output){
      stream=output;
      signal.addEventListener("abort",()=>output.error(signal.reason),{once:true});
    }}));
  };
  const response=await fetchAsset(fetcher,"map.bin",{},1000);
  const reader=response.body.getReader();
  for(let i=0;i<4;i++){
    t.mock.timers.tick(750);
    assert.equal(signal.aborted,false);
    stream.enqueue(Uint8Array.of(i));
    assert.deepEqual((await reader.read()).value,Uint8Array.of(i));
  }
  stream.close();
  assert.equal((await reader.read()).done,true);
  t.mock.timers.tick(2000);
  assert.equal(signal.aborted,false);
  const stalled=await fetchAsset(fetcher,"map.bin",{},1000);
  const rejected=assert.rejects(stalled.arrayBuffer(),{name:"AbortError"});
  t.mock.timers.tick(1000);
  await rejected;
});

test("each icon and 96x128 card thumbnail ships once outside the combat packs", async () => {
  const { rewards, items, cards } = index.media;
  const originals = new Set(Object.values(manifest.items).map(item => item.icon));
  const art = new Set(Object.values(manifest.cards).map(card => card.image));
  let size = 0;
  for (const pack of [rewards, items, ...cards]) {
    const bytes = await read(pack.file);
    size += bytes.length;
    assert.equal(createHash("sha256").update(bytes).digest("hex"), pack.sha256);
    const data = JSON.parse(gunzipSync(bytes));
    assert.deepEqual(Object.keys(data), pack.keys);
    for (const key of pack.keys) {
      const image = Buffer.from(data[key],"base64");
      if (originals.delete(key)) assert.deepEqual(image, await read(key));
      else {
        assert.ok(art.delete(key), key);
        assert.equal(image.toString("ascii",12,16), "VP8 ");
        assert.equal(image.readUInt16LE(26) & 16383, 96);
        assert.equal(image.readUInt16LE(28) & 16383, 128);
      }
    }
  }
  assert.equal(originals.size + art.size, 0);
  // 850 000 bytes until the nine Abyss Lake cards.
  assert.ok(size < 880000, "media packs hold " + size + " bytes");
  for (const pack of index.battle.packs) {
    const data = JSON.parse(gunzipSync(await read(pack.file)));
    assert.ok(Object.keys(data).every(key => !key.startsWith("items/")));
  }
});

test("plaza loads share in-flight requests, pause on exit and resume without repeating packs", async () => {
  const calls = [], release = [];
  let active = 0, peak = 0;
  const media = createEntryMedia(index.media, base, async (url, opts) => {
    calls.push([url, opts.priority]);
    peak = Math.max(peak, ++active);
    if (calls.length <= 2) await new Promise(resolve => release.push(resolve));
    const data = await body(url);
    active--;
    return new Response(data);
  });
  assert.equal(calls.length, 0);
  const warm = media.warmMenu();
  const maya = media.portrait("maya");
  assert.equal(media.warmMenu(), warm);
  const { portraits, rewards, items, banners, morePortraits, cards } = index.media;
  assert.deepEqual(calls.map(([url]) => url), [portraits, rewards].map(p => base+"assets/"+p.file));
  media.pauseMenu();
  release.forEach(fn => fn());
  await warm;
  assert.ok((await maya).startsWith("data:image/webp;base64,"));
  assert.equal(calls.length, 2);
  for (const id of ["items/9009.png","items/2234.png","items/2235.png","items/2615.png","cards/4146.png"]) {
    assert.ok(media.thumbnail("assets/"+id).startsWith("data:image/"));
  }
  await media.warmMenu();
  await media.warmMenu();
  await media.loadItems();
  assert.equal(peak, 2);
  const packs = [portraits, rewards, items, banners, ...morePortraits, ...cards];
  assert.deepEqual(banners.keys, ["stages/prontera.jpg","stages/ant_hell.jpg"]);
  assert.ok((await read(banners.file)).length < 105000);
  for (const key of banners.keys) assert.match(media.thumbnail("assets/"+key), /^data:image\/webp/);
  assert.equal(media.thumbnail("assets/stages/geffen.jpg"), "assets/stages/geffen.jpg");
  assert.deepEqual(calls.map(([url]) => url).sort(), packs.map(p => base+"assets/"+p.file).sort());
  assert.ok(calls.every(([,priority]) => priority === "low"));
  assert.equal(media.thumbnail("assets/mod/foo.png"), "assets/mod/foo.png");
});

test("an early card picker requests its queued pack once and falls back if unavailable", async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis,"document");
  const images = [];
  Object.defineProperty(globalThis,"document",{configurable:true,value:{images}});
  t.after(() => {
    if (original) Object.defineProperty(globalThis,"document",original);
    else delete globalThis.document;
  });
  const card = index.media.cards.at(-1), path = "assets/" + card.keys[0];
  for (const ok of [true,false]) {
    let release;
    const held = new Promise(resolve => { release = resolve; });
    const calls = [];
    const media = createEntryMedia(index.media, base, async url => {
      calls.push(url);
      if (!url.endsWith(card.file)) await held;
      else if (!ok) return new Response(null, { status: 503 });
      return new Response(await body(url));
    });
    const warm = media.warmMenu();
    let finish;
    const done = new Promise(resolve => { finish = resolve; });
    const placeholder = media.menuImage(path);
    assert.match(placeholder, /^data:image\/svg/);
    assert.equal(media.menuImage(path), placeholder);
    assert.equal(calls.length,3);
    assert.equal(calls.at(-1),base + "assets/" + card.file);
    images.push({ getAttribute: () => placeholder, set src(value) { finish(value); } });
    const src = await done;
    if (ok) assert.match(src, /^data:image\/webp/);
    else assert.equal(src, path);
    assert.equal(media.menuImage(path), src);
    images.pop();
    media.pauseMenu();
    release();
    await warm;
    assert.equal(calls.length,3);
  }
});

test("a failed banner pack keeps the original image under the game root, including on nested sites", async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  let current;
  const rendered = new Promise(resolve => {
    const style = {getPropertyValue: () => current, setProperty: (_, value) => resolve(value)};
    Object.defineProperty(globalThis, "document", {configurable:true, value:{
      baseURI: base, querySelectorAll: () => [{style}],
    }});
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis,"document",original);
    else delete globalThis.document;
  });
  const media = createEntryMedia(index.media,base,async () => new Response(null,{status:503}));
  const warming = media.warmMenu();
  current = media.menuImage("assets/stages/ant_hell.jpg");
  assert.match(current, /^data:image\/svg/);
  assert.equal(await rendered, 'url("' + base + 'assets/stages/ant_hell.jpg")');
  await warming;
});

test("title artwork uses only the visible walk direction and profile frames", async () => {
  for (const id of new Set([...paradeRoster.map(m => m.id), ...profilePortraits])) {
    const source = JSON.parse(await read(manifest.sprites[id]));
    const title = JSON.parse(await read("parade/"+id+".json"));
    assert.equal(title.frames.length, title.images.length);
    assert.ok(title.frames.length < source.frames.length, id);
    if (title.actions.walk) {
      const walk = source.actions.walk ?? source.actions.idle;
      const dir = walk.dirs[id==="poring" ? 0 : 6 % walk.dirs.length];
      assert.deepEqual(title.actions.walk.dirs[0].map(i => title.frames[i].slice(2)), dir.map(i => source.frames[i].slice(2)));
    }
    if (profilePortraits.includes(id)) assert.equal(title.actions.idle.dirs[0].length, 1);
  }
});
