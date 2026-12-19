import assert from "node:assert/strict";
import {test} from "node:test";
import {accountSlot, bindLegacySlot, legacySlot, saveKey, selectSaveSlot} from "../ro-survivors-frontend-2026-12-02/save-slots.js";

const project = "ro-survivors.cloud-auth.v1:https://saves.example:/game/";
const key = project + ":progress";
const previous = {owner: "player", revision: "r1", digest: "a".repeat(64)};
const data = values => Object.defineProperties({...values}, {
  getItem: {value(name) { return this[name] ?? null; }},
  setItem: {value(name, value) { this[name] = value; }},
});

test("guest and every project, account and save key have distinct storage", () => {
  const keys = ["characters.v1","account.v1","achievements.v1","cosmetics.v1","pets.v1",
    "run.v1.same-id","stages-seen.v1.same-id","presets.v1","pvp-builds.v1","profile.v1",
    "party-run","duel-draft.v1","world-boss.v1","pvp-character-match.v1"].map(s => "ro-survivors." + s);
  keys.push("recent");
  const addresses = new Set();
  for (const [site, owner] of [[project, null], [project, "alice"], [project, "bob"], [project+"other/", "alice"]]) {
    selectSaveSlot(site, owner);
    for (const name of keys) addresses.add(saveKey(name));
  }
  assert.equal(addresses.size, keys.length * 4);
  selectSaveSlot(project, "alice");
  assert.equal(saveKey(keys[0]), accountSlot(project, "alice") + keys[0]);
  selectSaveSlot(project, null);
  assert.equal(saveKey(keys[0]), keys[0]);
});

test("a linked old save stays with its previous owner, never the first new login", () => {
  const raw = {[key]: JSON.stringify(previous), "ro-survivors.characters.v1": "untouched"};
  const storage = data(raw);
  const record = legacySlot(storage);
  assert.deepEqual(record, {id: accountSlot(project,"player"), base: previous});
  assert.notEqual(record.id, accountSlot(project, "other"));
  assert.deepEqual({...storage}, raw);
  assert.equal(legacySlot(data({...raw, [key+":import"]: "unconfirmed"})), null);
  assert.equal(legacySlot(data({...raw, [key]: "broken"})), null);
  assert.equal(legacySlot(data({...raw, [key]: JSON.stringify({...previous, digest: null})})), null);
  assert.equal(legacySlot(data({...raw, [project+"other/:progress"]: raw[key]})), null);
  assert.equal(legacySlot(data({[accountSlot(project, "player")+"progress"]: raw[key]})), null);
});

test("edits by an older tab cannot reassign the old progress or history on reload", () => {
  const storage = data({[key]: JSON.stringify(previous)});
  const slot = bindLegacySlot(storage);
  assert.equal(slot.id, accountSlot(project, "player"));
  storage.setItem(key, JSON.stringify({...previous, owner: "bob"}));
  assert.deepEqual(bindLegacySlot(storage), slot);
  const guest = data({[key]: JSON.stringify(previous), [key + ":import"]: "pending"});
  assert.equal(bindLegacySlot(guest), null);
  delete guest[key + ":import"];
  assert.equal(bindLegacySlot(guest), null);
  const full = data({[key]: JSON.stringify(previous)});
  Object.preventExtensions(full);
  assert.deepEqual(bindLegacySlot(full), slot);
});
