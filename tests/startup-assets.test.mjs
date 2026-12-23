import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {startupEntries,digest} from '../scripts/build-startup-packs.mjs';
import {loadStartupAssets} from '../ro-survivors-frontend-2026-12-02/standalone-startup-assets.js';

import { gunzipSync, gzipSync } from 'node:zlib';
import { battleIcons, prepareAssets } from '../ro-survivors-frontend-2026-12-02/standalone-startup-assets.js';
import { createParadePool } from '../ro-survivors-frontend-2026-12-02/standalone-parade.js';

const assets = new URL('../ro-survivors-frontend-2026-12-02/assets/', import.meta.url);
const index = JSON.parse(await readFile(new URL('startup-packs.json', assets)));

test('both compressed phases preserve original files and stay within transfer budgets', async () => {
  const generated = await startupEntries();
  assert.equal(index.version, 2);
  assert.equal(index.manifestHash, digest(JSON.stringify(generated.manifest)), 'Run npm run build:startup');
  assert.deepEqual(index.silentMaps, generated.silentMaps, 'Rebuild after adding or removing ambient audio');
  const seen = new Set();
  // Every stage's monster sheet metadata ships at startup; the Snow Festival (14 monsters and
  // the plaza's Santa) raised the startup budget from 550 000 to 556 000 bytes, and the
  // Glast Heim Underprison's six native residents to 562 000 and its six cards to 563 000.
  // Abyss Lake's nine dragons, each with eight directions, and their nine cards take it to 573 000.
  for (const [phase, budget] of [['startup', 573000], ['battle', 1200000]]) {
    const actual = new Map();
    let total = 0;
    for (const pack of index[phase].packs) {
      const body = await readFile(new URL(pack.file, assets));
      assert.ok(body.length <= 250000);
      total += body.length;
      assert.equal(digest(body), pack.sha256);
      assert.equal(pack.file, 'packs/startup-' + pack.sha256.slice(0, 16) + '.bin');
      for (const [file, value] of Object.entries(JSON.parse(gunzipSync(body)))) {
        assert.ok(!seen.has(file), file);
        seen.add(file);
        actual.set(file, value);
      }
    }
    assert.ok(total <= budget, phase);
    assert.equal(actual.size, generated[phase].length);
    assert.equal(actual.size, index[phase].entries);
    assert.ok(index[phase].packs.length <= 32);
    for (const [file, value] of generated[phase]) {
      assert.deepEqual(actual.get(file), value, file);
      if (value.base64) assert.deepEqual(Buffer.from(value.base64, 'base64'), await readFile(new URL(file, assets)), file);
    }
  }
});

test('real scene loads all sheets first and shares a single retriable battle load', async () => {
  const scene = Object.fromEntries(['sheets', 'icons', 'sounds', 'bgm', 'strs', 'itemTextures', 'iconTextures', 'fxTextures'].map(key => [key, new Map()]));
  const requests = [], progress = [];
  let fail = false;
  const load = await prepareAssets(scene, {
    base: 'https://game.test/fork/', manifestUrl: 'assets/manifest.json',
    fetcher: async input => {
      const url = new URL(input);
      assert.ok(url.href.startsWith('https://game.test/fork/assets/'));
      const file = url.pathname.slice('/fork/assets/'.length);
      requests.push(file);
      return new Response(await readFile(new URL(file, assets)));
    },
    createSheet: (id, source, data) => ({ id, source, data }),
    progress: value => progress.push(value),
    loadTexture: async url => {
      if (fail) throw Error('simulated decode failure');
      assert.match(url, /^data:image\/png;base64,/);
      return { source: {} };
    },
  });
  assert.equal(requests.length, index.startup.packs.length + 2);
  assert.equal(progress.at(-1), 1);
  assert.equal(scene.sheets.size, Object.keys(scene.manifest.sprites).length);
  assert.equal(scene.icons.size, Object.keys(scene.manifest.icons).length);
  assert.deepEqual([...scene.silentMaps], index.silentMaps);
  assert.equal(scene.sheets.get('poring').source, 'assets/sprites/poring.png');
  assert.equal(typeof scene.sheets.get('npc_knight').source, 'object');
  assert.equal(scene.itemTextures.size + scene.iconTextures.size + scene.strs.size + scene.fxTextures.size, 0);

  fail = true;
  const warm = scene.entryMedia.warmMenu();
  assert.equal(scene.entryMedia.warmMenu(), warm);
  await warm;
  assert.equal(requests.filter(url=>index.battle.packs.some(pack=>pack.file===url)).length,0);
  await assert.rejects(load(), /decode failure/);
  fail = false;
  const retry = load();
  assert.equal(load(), retry);
  await retry;
  await load();
  assert.equal(requests.length, 2 + index.startup.packs.length + index.battle.packs.length +
    4 + index.media.morePortraits.length + index.media.cards.length);
  assert.equal(requests.filter(url=>url===index.media.items.file).length,1);
  assert.deepEqual([...scene.iconTextures.keys()].sort(), [...battleIcons].sort());
  assert.equal(scene.itemTextures.size, Object.keys(scene.manifest.items).length);
  assert.equal(scene.strs.size, Object.keys(scene.manifest.str).length);
  assert.equal(scene.fxTextures.size, Object.keys(scene.manifest.fxTextures).length);
  assert.equal(scene.itemTextures.get(1301).source.scaleMode, 'nearest');
  for (const str of scene.strs.values()) {
    assert.equal(str.data.ready, false);
    assert.ok(str.urls.flat().every(url => url.startsWith('assets/str/')));
  }
});

test('a JSON null index uses the original URLs for both phases without refetching the index', async () => {
  const scene = Object.fromEntries(['sheets', 'icons', 'sounds', 'bgm', 'strs', 'itemTextures', 'iconTextures', 'fxTextures'].map(key => [key, new Map()]));
  const manifest = {
    sprites: { poring: 'sprites/poring.json' }, sounds: {}, bgm: {},
    icons: Object.fromEntries(battleIcons.map(id => [id, 'icons/' + id + '.png'])),
    str: { effect: 'str/effect.json' },
  };
  const calls = [];
  const files = { 'manifest.json': manifest, 'startup-packs.json': null, 'sprites/poring.json': { image: 'poring.png' },
    'str/effect.json': { fps: 24, layers: [] } };
  const load = await prepareAssets(scene, {
    base: 'https://game.test/fork/', manifestUrl: 'assets/manifest.json',
    fetcher: async url => {
      const file = url.pathname.slice('/fork/assets/'.length);
      calls.push(file);
      return Response.json(files[file]);
    },
    createSheet: (id, source) => ({ id, source }),
    loadTexture: async url => ({ url, source: {} }),
  });
  await load();
  assert.equal(scene.sheets.get('poring').source, 'assets/sprites/poring.png');
  assert.equal(scene.iconTextures.get('card').url, 'assets/icons/card.png');
  assert.equal(scene.strs.get('effect').data.fps, 24);
  assert.deepEqual(calls, Object.keys(files));
});

test('compressed loader rejects tampering, malformed archives and nonlocal paths independently', async () => {
  const payload = file => gzipSync(JSON.stringify({ [file]: { json: { frames: [] } } }));
  const bodies = [payload('sprites/a.json'), payload('sprites/b.json'), Buffer.from('bad'),
    payload('https://invalid.test/file.json'), payload('sprites/%2e%2e/skip.json'), payload('sprites/c.json')];
  const packs = bodies.map(body => ({ file: 'packs/startup-' + digest(body).slice(0, 16) + '.bin', sha256: digest(body) }));
  bodies[1] = payload('sprites/changed.json');
  const catalog = await loadStartupAssets({}, {
    base: 'https://game.test/fork/',
    index: { version: 2, manifestHash: digest('{}'), startup: { entries: 6, packs } },
    fetcher: async url => {
      const i = packs.findIndex(p => url.href.endsWith(p.file));
      return i < 0 ? Response.json({ fallback: true }) : new Response(bodies[i]);
    },
  });
  assert.equal(catalog.packed, 2);
  assert.deepEqual(await catalog.json('assets/sprites/a.json'), { frames: [] });
  assert.deepEqual(await catalog.json('assets/sprites/b.json'), { fallback: true });
  assert.deepEqual(await catalog.json('assets/sprites/c.json'), { frames: [] });
});

test('parade loads one sheet at a time and can recover from missing decoration', async () => {
  const calls = [];
  const pool = createParadePool([{id:'a'}, {id:'b'}, {id:'c'}], async id => {
    calls.push(id);
    if (id === 'a') throw Error('missing');
    return id;
  }, () => 0);
  await Promise.all([pool.extend(), pool.extend()]);
  assert.deepEqual(calls, ['a','b']);
  assert.deepEqual([...pool.sheets.keys()], ['b']);
  await pool.extend();
  await pool.extend();
  assert.deepEqual(calls, ['a','b','c']);
});

test('loader bounds pack concurrency and supplies PNGs/metadata without original-file requests',async()=>{
 const manifest={sprites:{npc:'sprites/npc.json'}},payloads=Array.from({length:6},(_,i)=>JSON.stringify({['icons/'+i+'.png']:{type:'image/png',base64:'cGl4ZWw='},['sprites/'+i+'.json']:{json:{frames:[i]}}}));
 const packs=payloads.map((body,i)=>({file:`packs/startup-${String(i).padStart(16,'0')}.json`,sha256:digest(body)}));
 let active=0,max=0;const calls=[];
 const loader=await loadStartupAssets(manifest,{base:'https://game.test/fork/',maxConcurrent:2,fetcher:async url=>{
  calls.push(String(url));if(String(url).endsWith('startup-packs.json'))return Response.json({version:1,manifestHash:digest(JSON.stringify(manifest)),entries:12,packs});
  const i=packs.findIndex(p=>String(url).endsWith(p.file));assert.ok(i>=0);active++;max=Math.max(max,active);await new Promise(resolve=>setTimeout(resolve,3));active--;return new Response(payloads[i]);
 }});
 assert.equal(max,2);assert.equal(loader.packed,12);assert.equal(calls.length,7);
 assert.equal(loader.image('assets/icons/2.png'),'data:image/png;base64,cGl4ZWw=');assert.deepEqual(await loader.json('assets/sprites/2.json'),{frames:[2]});assert.equal(calls.length,7);
 assert.equal(loader.image('assets/maps/other.png'),'assets/maps/other.png');
});

test('stale, corrupt or missing packs fall back to original URLs without using unverified data',async()=>{
 const warn=console.warn;console.warn=()=>{};
 try{for(const mode of ['stale','corrupt','offline']){
  const manifest={icons:{}},body=JSON.stringify({'icons/a.png':{type:'image/png',base64:'cA=='}});
  const loader=await loadStartupAssets(manifest,{base:'https://game.test/game/',fetcher:async url=>{
    if(String(url).endsWith('startup-packs.json')){if(mode==='offline')throw Error('offline');return Response.json({version:1,manifestHash:mode==='stale'?'old':digest(JSON.stringify(manifest)),entries:1,packs:[{file:'packs/startup-1234567890abcdef.json',sha256:mode==='corrupt'?'wrong':digest(body)}]});}
    if(String(url).includes('/packs/'))return new Response(body);
    assert.ok(String(url).endsWith('/sprites/a.json'));return Response.json({original:true});
  }});
  assert.equal(loader.packed,0);assert.equal(loader.image('assets/icons/a.png'),'assets/icons/a.png');assert.deepEqual(await loader.json('assets/sprites/a.json'),{original:true});
 }}finally{console.warn=warn;}
});

test('one failed or unsafe pack preserves verified packs and later workers continue',async()=>{
 const warn=console.warn;console.warn=()=>{};
 try{for(const failure of ['offline','unsafe']){
  const manifest={icons:{}},bodies=[JSON.stringify({'icons/good.png':{type:'image/png',base64:'cA=='}}),JSON.stringify({'icons/bad.png':{type:'image/png',base64:'YmFk'},'../unsafe.json':{json:{unsafe:true}}}),JSON.stringify({'sprites/last.json':{json:{frames:[3]}}})];
  const packs=bodies.map((body,i)=>({file:`packs/startup-${String(i).padStart(16,'0')}.json`,sha256:digest(body)})),calls=[];
  const loader=await loadStartupAssets(manifest,{base:'https://game.test/',maxConcurrent:1,fetcher:async url=>{
   calls.push(String(url));if(String(url).endsWith('startup-packs.json'))return Response.json({version:1,manifestHash:digest(JSON.stringify(manifest)),entries:4,packs});
   const i=packs.findIndex(p=>String(url).endsWith(p.file));if(i===1&&failure==='offline')return new Response('unavailable',{status:503});if(i>=0)return new Response(bodies[i]);return Response.json({original:true});
  }});
  assert.equal(loader.packed,2);assert.equal(loader.image('assets/icons/good.png'),'data:image/png;base64,cA==');assert.equal(loader.image('assets/icons/bad.png'),'assets/icons/bad.png');assert.deepEqual(await loader.json('assets/sprites/last.json'),{frames:[3]});assert.equal(calls.length,4,'one unavailable pack cannot stop the queue or re-fetch good files');
 }}finally{console.warn=warn;}
});
