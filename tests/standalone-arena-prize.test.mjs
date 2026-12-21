import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { isProgressKey } from "../ro-survivors-frontend-2026-12-02/save-storage.js";
import { writeSaveJSON } from "../ro-survivors-frontend-2026-12-02/save-slots.js";

const root = new URL("../ro-survivors-frontend-2026-12-02/", import.meta.url);
const bundle = readFileSync(new URL("build/main-B5fPZH1M.js", root), "utf8");
const transfer = readFileSync(new URL("save-transfer.js", root), "utf8");
function extract(source, start, end) {
  assert.equal(source.split(start).length - 1, 1, `unique start: ${start}`);
  const from = source.indexOf(start), to = source.indexOf(end, from + start.length);
  assert.ok(to > from, `following boundary: ${end}`);
  return source.slice(from, to);
}

// The shipped prize grant, claimed check and save-transfer helpers run against
// a fake localStorage; only the account read/write helpers are fixtures.
const prizeCode = [
  extract(bundle, "const STANDALONE_ARENA_PRIZE_UNLOCK=", "function awardStandaloneShadowDyeForKill("),
  extract(bundle, "function specialDungeonPrizeClaimed(", "function openSpecialDungeons("),
].join("\n");
const transferCode = extract(transfer, "const format =", "function validGear(")
  + extract(transfer, "function replaceProgress(", "function prepareDownload(");
const accountKey = "ro-survivors.account.v1";
const charactersKey = "ro-survivors.characters.v1";

function memoryStorage(entries = {}) {
  const storage = {};
  Object.defineProperties(storage, {
    getItem: { value: key => Object.hasOwn(storage, key) ? storage[key] : null },
    setItem: { value: (key, value) => { storage[key] = String(value); } },
    removeItem: { value: key => { delete storage[key]; } },
  });
  for (const [key, value] of Object.entries(entries)) storage.setItem(key, value);
  return storage;
}

function game(storage = memoryStorage(), { standalone = true, prefix = "" } = {}) {
  const context = {
    savePrefix: () => prefix,
    writeSaveJSON, isProgressKey,
    isStandaloneGame: () => standalone,
    Pt: () => {
      const account = JSON.parse(storage.getItem(prefix + accountKey) ?? "{}");
      return { inventory: [], cards: {}, kafra: 0, materials: {}, ...account, unlocks: account.unlocks ?? [] };
    },
    Yo: account => storage.setItem(prefix + accountKey, JSON.stringify(account)),
  };
  vm.createContext(context);
  vm.runInContext(prizeCode + "\n" + transferCode, context);
  return {
    storage,
    grant: (character = { id: "hero" }) => context.grantStandaloneArenaPrize(character),
    claimed: () => context.specialDungeonPrizeClaimed(),
    account: () => JSON.parse(storage.getItem(prefix + accountKey) ?? "{}"),
    exportSave: () => JSON.parse(JSON.stringify(context.makeSave(context.readProgress(storage)))),
    importSave: save => context.replaceProgress(storage, context.readProgress(storage), save.data),
  };
}

test("first Ms008 clear records the prize in account unlocks and grants one card", () => {
  const g = game(memoryStorage({ [accountKey]: JSON.stringify({ cards: { 4001: 2 }, unlocks: ["other"] }) }));
  const hero = { id: "hero" };
  assert.equal(g.claimed(), false);
  assert.equal(g.grant(hero), "sent");
  assert.deepEqual(g.account().unlocks, ["other", "ms008-prize"]);
  assert.deepEqual(g.account().cards, { 4001: 2, 94147: 1 });
  assert.deepEqual({ ...hero.cards }, { 4001: 2, 94147: 1 });
  assert.equal(g.claimed(), true);
  assert.equal(g.storage.getItem("ro-survivors.arena-prize.v1"), null);
});

test("the prize is once per save, not per character", () => {
  const g = game();
  assert.equal(g.grant({ id: "first" }), "sent");
  assert.equal(g.grant({ id: "second" }), "had");
  assert.equal(g.grant({ id: "first" }), "had");
  assert.equal(g.account().cards[94147], 1);
  assert.equal(g.account().unlocks.filter(id => id === "ms008-prize").length, 1);
});

test("dev characters and online mode never use the local grant", () => {
  for (const [g, character] of [
    [game(), { id: "dev" }],
    [game(), { id: "x", dev: true }],
    [game(), null],
    [game(memoryStorage(), { standalone: false }), { id: "hero" }],
  ]) {
    assert.equal(g.grant(character), null);
    assert.deepEqual(g.account(), {});
  }
});

test("the claimed state travels with save export and import", () => {
  const source = game(memoryStorage({ [charactersKey]: "[]" }));
  assert.equal(source.grant(), "sent");
  const save = source.exportSave();
  assert.deepEqual(save.data[accountKey].unlocks, ["ms008-prize"]);

  const fresh = game(memoryStorage());
  fresh.importSave(save);
  assert.equal(fresh.claimed(), true);
  assert.equal(fresh.grant(), "had");
  assert.equal(fresh.account().cards[94147], 1);

  const unclaimed = game(memoryStorage({ [charactersKey]: "[]" })).exportSave();
  source.importSave(unclaimed);
  assert.equal(source.claimed(), false);
  assert.equal(source.grant(), "sent");
});

test("export and import only touch the selected player's logical save keys", () => {
  const keys = [charactersKey, accountKey, "ro-survivors.achievements.v1", "ro-survivors.pets.v1",
    "ro-survivors.cosmetics.v1", "ro-survivors.run.v1.hero", "ro-survivors.stages-seen.v1.hero"];
  const storage = memoryStorage();
  for (const prefix of ["", "alice:", "bob:"]) {
    for (const key of keys) storage.setItem(prefix + key, JSON.stringify([prefix + key]));
  }
  const alice = game(storage, {prefix: "alice:"});
  const save = alice.exportSave();
  assert.deepEqual(Object.keys(save.data).sort(), [...keys].sort());
  for (const key of keys) assert.deepEqual(save.data[key], ["alice:" + key]);
  alice.importSave({data: {[charactersKey]: []}});
  for (const key of keys) {
    assert.equal(storage.getItem("alice:" + key), key === charactersKey ? "[]" : null);
    for (const prefix of ["", "bob:"]) assert.equal(storage.getItem(prefix + key), JSON.stringify([prefix + key]));
  }
});
