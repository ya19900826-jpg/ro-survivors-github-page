import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { poseGroup, renderCharacterSlot } from "../ro-survivors-frontend-2026-12-02/standalone-character-previews.js";
import { createEntryMedia } from "../ro-survivors-frontend-2026-12-02/standalone-entry-media.js";

const root = new URL("../ro-survivors-frontend-2026-12-02/assets/", import.meta.url);
const read = file => readFile(new URL(file,root));
const manifest = JSON.parse(await read("manifest.json"));
const {media} = JSON.parse(await read("startup-packs.json"));
const {roster,poses} = media.selection;

test("front-facing selection packs cover the manifest without full attack or combat sheets",async () => {
  const stills = new Set(), motions = new Set();
  for (const [group,pack] of Object.entries({roster,...poses})) {
    const bytes = await read(pack.file);
    assert.equal(createHash("sha256").update(bytes).digest("hex"),pack.sha256);
    assert.ok(bytes.length < (pack === roster ? 350000 : 150000));
    const {parts} = JSON.parse(gunzipSync(bytes));
    for (const [path,part] of Object.entries(parts)) {
      assert.ok(part.frames.length && part.rows > 0);
      assert.ok(Object.values(part.actions).every(action=>action.dirs.length===1));
      if (path.startsWith("parts/body_")) {
        const body = JSON.parse(await read(path));
        for (const [name, action] of Object.entries(part.actions)) {
          const expected = body.actions[name].dirs[0].slice(0, pack === roster ? 1 : undefined);
          // The preview repacks frames, but must keep body origins and head attachments.
          assert.deepEqual(
            action.dirs[0].map(([id,x,y]) => [...part.frames[id].slice(0,4),x,y]),
            expected.map(([id,x,y]) => [...body.frames[id].slice(2,6),x,y]),
            `${path} ${name} – run npm run build:startup`,
          );
        }
      }
      if (pack === roster) {
        assert.equal(part.frames.length,1);
        assert.ok(!/\/equip\/(wpn|sh)_/.test(path));
        stills.add(path);
      } else {
        assert.equal(group,poseGroup(path));
        assert.ok(Object.keys(part.actions).every(name=>["walk","ready"].includes(name)));
        motions.add(path);
      }
    }
  }
  const paths = object => JSON.stringify(object).match(/parts\/[^"]+\.json/g);
  // Full-colour parts (no palette) are drawn by the regular part loader instead.
  const fullColour = file => !JSON.parse(readFileSync(new URL(`../ro-survivors-frontend-2026-12-02/assets/${file}`,import.meta.url),"utf8")).palette;
  for (const path of paths([manifest.characters.bodies,manifest.characters.heads,manifest.equipment.headgear,manifest.carts])) {
    if (fullColour(path)) { assert.ok(!stills.has(path)&&!motions.has(path),path); continue; }
    assert.ok(stills.has(path),path);
    assert.ok(motions.has(path),path);
  }
  for (const path of paths([manifest.equipment.weapons,manifest.equipment.shields,manifest.equipment.dual])) {
    assert.ok(motions.has(path),path);
  }
});

test("roster prefetch is optional, shared, verified and retryable",async () => {
  const calls = [];
  const fetcher = async(url,options) => {
    calls.push([url,options.cache]);
    return new Response(calls.length===1 ? "truncated" : await read(roster.file));
  };
  const base = "https://example.test/game/";
  assert.equal(createEntryMedia({},base,fetcher).selection,null);
  const {selection} = createEntryMedia(media,base,fetcher);
  assert.deepEqual(calls,[]);
  const first = selection.warm();
  assert.equal(selection.warm(),first);
  assert.equal(await first,undefined);
  assert.ok((await selection.warm())["parts/body_ninja_m.json"]);
  await selection.warm();
  assert.deepEqual(calls,["default","reload"].map(cache=>[base+"assets/"+roster.file,cache]));
});

function slot() {
  const canvas = {isConnected:true,dataset:{},setAttribute(){},removeAttribute(){},
    getContext:()=>({clearRect(){}})};
  const draws = [];
  const renderer = {bounds:()=>({x0:-25,x1:25,y0:-70,y1:0}),draw:(_ctx,_parts,name)=>draws.push(name),animate(){}};
  return {canvas,draws,renderer};
}

test("missing equipment motion never clears the idle sprite or starts a full sheet", async () => {
  const {canvas,draws,renderer}=slot();
  const previews={idle(){},motion(){}}, loads=[];
  renderer.compose=async (_job,_look,_gear,loader) => {
    loads.push(loader);
    if (loader === previews.motion) throw Error("missing weapon");
    return {};
  };
  await renderCharacterSlot(canvas,true,previews,"ninja",{},{weapon:1202},renderer);
  assert.deepEqual(draws,["idle"]);
  assert.deepEqual(loads,[previews.idle,previews.motion]);
});

test("legacy and damaged packs fall back to original sheets and can drop broken gear", async () => {
  for (const previews of [null,{idle(){}}]) {
    const {canvas,draws,renderer}=slot();
    renderer.compose=async (_job,_look,gear,loader) => {
      if (loader || gear.weapon) throw Error("unavailable");
      return {};
    };
    await renderCharacterSlot(canvas,true,previews,"ninja",{},{weapon:1202},renderer);
    assert.deepEqual(draws,["idle"]);
  }
});
