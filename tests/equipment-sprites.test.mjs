import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {fileURLToPath} from "node:url";
import {PNG} from "pngjs";
import {advancedAppearance} from "../ro-survivors-frontend-2026-12-02/standalone-advanced-outfits.js";

const assets = new URL("../ro-survivors-frontend-2026-12-02/assets/", import.meta.url);
const read = path => readFileSync(new URL(path, assets));
const {characters: {bodies}, equipment: {weapons, shields, dual}} = JSON.parse(read("manifest.json"));
const catalog = JSON.parse(execFileSync(process.execPath, [
  fileURLToPath(new URL("../scripts/equipment-catalog.mjs", import.meta.url))
]));

test("every job, outfit and mount resolves all wearable items and same-type skins", () => {
  const checked = new Set();
  for (const [job, genders] of Object.entries(bodies)) {
    for (const gender of Object.keys(genders)) {
      const playable = job.replace(/_peco$/, "");
      if (!catalog.equipment.some(item => item.jobs.includes(playable))) continue;
      const allowed = new Set(catalog.equipment.filter(item =>
        item.jobs.includes(playable) && (!item.gender || item.gender === gender)).map(item => item.wtype));
      const {bodyJob} = advancedAppearance(job,gender,bodies);
      for (const outfit of [job,bodyJob].filter(Boolean)) {
        checked.add(outfit + "/" + gender);
        for (const {id,slot,wtype} of catalog.equipment) {
          const label = outfit + "/" + gender + "/" + id;
          if (slot === "shield") {
            assert.ok(shields[outfit][gender][id], label);
          } else if (allowed.has(wtype)) {
            const file = weapons[outfit]?.[gender]?.[id];
            if (["taekwon","star_gladiator"].includes(playable) && wtype === "너클") {
              assert.equal(file, undefined, label);
            } else {
              assert.ok(file, label);
            }
          }
        }
        for (const first of catalog.offhandTypes[playable] ?? []) {
          for (const second of catalog.offhandTypes[playable]) {
            const types = [first,second].sort((a,b) => ["단검","검","도끼"].indexOf(a) - ["단검","검","도끼"].indexOf(b));
            assert.ok(dual[outfit][gender][types.join("_")]);
          }
        }
      }
    }
  }
  assert.equal(checked.size, Object.values(bodies).reduce((n,row) => n+Object.keys(row).length,0));
});

test("native variants, shared art, job-specific guard positions and gender restrictions", () => {
  for (const gender of ["m","f"]) {
    const sword = weapons.swordsman[gender];
    assert.equal(sword[1105],sword[1107]);
    assert.notEqual(sword[1128],sword[1107]);
    assert.equal(new Set([1202,1207,1216,1219].map(id => sword[id])).size,4);
    assert.equal(sword[1207],sword[1208]);
    assert.notEqual(weapons.thief[gender][1710],weapons.thief[gender][1702]);
    assert.equal(weapons.thief[gender][1710],weapons.thief[gender][1711]);
    assert.notEqual(weapons.monk[gender][1530],weapons.monk[gender][1501]);
    assert.equal(weapons.professor[gender][1557],weapons.sage[gender][1557]);
    assert.equal(weapons.high_priest[gender][1553],weapons.priest[gender][1553]);
    assert.equal(weapons.lord_knight_peco[gender][1530],weapons.knight_peco[gender][1530]);
    assert.notEqual(weapons.knight_peco[gender][1530],weapons.knight[gender][1530]);
    assert.deepEqual(dual.assassin_cross[gender],dual.assassin[gender]);
    assert.equal(new Set(Object.values(dual.assassin[gender])).size,3);
    for (const row of Object.values(shields).map(x => x[gender]).filter(Boolean)) {
      for (const [base, variants] of [[2101,[2102,2116]], [2103,[2104,2114,2124]], [2107,[2108,2110,2115]]]) {
        for (const id of variants) assert.equal(row[id],row[base]);
      }
    }
    assert.equal(new Set(Object.values(shields.swordsman[gender])).size,3);
    assert.equal(new Set(Object.values(shields.mage[gender])).size,1);
    assert.notEqual(shields.lord_knight[gender][2101],shields.knight[gender][2101]);
    assert.notEqual(shields.champion[gender][2103],shields.monk[gender][2103]);
  }
  assert.equal(shields.creator.m[2114],shields.creator.m[2101]);
  assert.notEqual(shields.creator.f[2114],shields.creator.f[2101]);
  assert.ok(weapons.clown.m[1901] && !weapons.clown.m[1958]);
  assert.ok(weapons.gypsy.f[1958] && !weapons.gypsy.f[1901]);
});

test("all mapped sheets have valid image bounds, eight directions and a visible front stance", () => {
  const files = new Set();
  for (const table of [weapons, shields, dual]) {
    for (const job of Object.values(table)) {
      for (const row of Object.values(job)) for (const file of Object.values(row)) files.add(file);
    }
  }
  for (const file of files) {
    const {frames, actions, image, palette} = JSON.parse(read(file));
    const load = name => PNG.sync.read(read(new URL(name, new URL(file,assets))));
    const atlas = load(image), colors = load(palette);
    assert.equal(colors.width,256,file);
    assert.equal(colors.height,1,file);
    for (const [x,y,w,h,ox,oy] of frames) {
      assert.ok(x>=0 && y>=0 && w>0 && h>0 && x+w<=atlas.width && y+h<=atlas.height,file);
      assert.ok(Number.isFinite(ox) && Number.isFinite(oy),file);
    }
    assert.equal(Object.keys(actions).length,13,file);
    for (const action of Object.values(actions)) {
      assert.equal(action.dirs.length,8,file);
      for (const dir of action.dirs) {
        assert.ok(dir.length,file);
        for (const [frame] of dir) assert.ok(frame===-1 || frames[frame],file);
      }
    }
    assert.ok(actions.ready.dirs[0].some(([i]) => i>=0),file);
    if (file.includes("/wpn_")) {
      assert.ok(["attack2","attack3"].some(name => actions[name].dirs.some(dir =>
        dir.some(([i]) => i>=0))),file);
    }
  }
});
