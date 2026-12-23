import test from "node:test";
import assert from "node:assert/strict";
import { createStandaloneJeweler } from "../ro-survivors-frontend-2026-12-02/standalone-jeweler.js";

const rules = {
  craftDust: 100,
  craftKafra: 1000,
  craftWeights: [35, 30, 20, 11.5, 3.5],
  breakDust: [20, 40, 70, 100, 160],
};
const parseJewel = (key) => {
  const match = /^(g\.str|o\.crit|b\.hp|r\.bash|y\.shield_bash\.(?:haste|pierce))\.([0-4])$/.exec(key);
  if (!match) return null;
  const [color, what, util] = match[1].split(".");
  return { color, what, ...(util ? { util } : {}), quality: Number(match[2]) };
};
const jewelKey = (jewel) =>
  [jewel.color, jewel.what, ...(jewel.util ? [jewel.util] : []), jewel.quality].join(".");

function fixture(initial = {}, overrides = {}) {
  let stash = {
    dust: 1000,
    kafra: 10_000,
    jewels: {},
    inventory: [{ uid: "equipped", jewels: ["g.str.4"] }],
    ...structuredClone(initial),
  };
  let writes = 0;
  const jeweler = createStandaloneJeweler({
    readStash: () => stash,
    writeStash: (next) => { stash = next; writes++; },
    parseJewel,
    jewelKey,
    canCraftJewel: (jewel) => jewel.util !== "pierce",
    rules,
    random: () => 0,
    ...overrides,
  });
  return { jeweler, read: () => stash, writes: () => writes };
}

test("crafting charges both exact costs, grants the jewel and preserves fitted jewels", () => {
  const f = fixture({ jewels: { "g.str.0": 2 } });
  const previous = structuredClone(f.read());
  const original = f.read();
  assert.equal(f.jeweler.craft("g.str"), "g.str.0");
  assert.equal(f.read().dust, 900);
  assert.equal(f.read().kafra, 9000);
  assert.deepEqual(f.read().jewels, { "g.str.0": 3 });
  assert.deepEqual(f.read().inventory, previous.inventory);
  assert.deepEqual(original, previous);
  assert.equal(f.writes(), 1);
});

test("quality uses the published weighted boundaries", () => {
  for (const [roll, expected] of [
    [0, 0], [0.349999, 0], [0.35, 1], [0.649999, 1],
    [0.65, 2], [0.849999, 2], [0.85, 3], [0.964999, 3],
    [0.965, 4], [0.999999, 4],
  ]) {
    const f = fixture({}, { random: () => roll });
    assert.equal(f.jeweler.craft("g.str"), `g.str.${expected}`, String(roll));
  }
});

test("breaking mixed qualities aggregates duplicates and returns only newly earned dust", () => {
  const f = fixture({ jewels: { "g.str.0": 3, "o.crit.4": 1 } });
  assert.equal(f.jeweler.breakJewels([
    ["g.str.0", 1], ["o.crit.4", 1], ["g.str.0", 2],
  ]), 220);
  assert.equal(f.read().dust, 1220);
  assert.equal(f.read().kafra, 10_000);
  assert.deepEqual(f.read().jewels, {});
  assert.equal(f.writes(), 1);
});

test("fitted jewels are never available for breaking or changed by breaking loose copies", () => {
  const f = fixture({ jewels: { "g.str.4": 1 } });
  assert.throws(() => f.jeweler.breakJewels([["g.str.4", 2]]), { code: "missing" });
  assert.equal(f.writes(), 0);
  assert.equal(f.jeweler.breakJewels([["g.str.4", 1]]), 160);
  assert.deepEqual(f.read().inventory[0].jewels, ["g.str.4"]);
  assert.throws(() => f.jeweler.breakJewels([["g.str.4", 1]]), { code: "missing" });
});

test("insufficient wallets reject before rolling and write nothing", () => {
  for (const initial of [{ dust: 99 }, { kafra: 999 }, { dust: 0, kafra: 0 }]) {
    const f = fixture(initial, { random: () => assert.fail("must not roll") });
    const before = structuredClone(f.read());
    assert.throws(() => f.jeweler.craft("g.str"), { code: "missing" });
    assert.deepEqual(f.read(), before);
    assert.equal(f.writes(), 0);
  }
});

test("invalid, retired and malformed craft recipes are rejected, but retired jewels can be broken", () => {
  const f = fixture({ jewels: { "y.shield_bash.pierce.2": 1 } });
  for (const recipe of [null, "g.str.0", "g.unknown", "y.shield_bash.pierce", "g.__proto__"]) {
    assert.throws(() => f.jeweler.craft(recipe), { code: "invalid" });
  }
  assert.equal(f.writes(), 0);
  assert.equal(f.jeweler.breakJewels([["y.shield_bash.pierce.2", 1]]), 70);
});

test("negative, fractional, unsafe and malformed break requests cannot grant dust", () => {
  const f = fixture({ jewels: { "g.str.0": 10 } });
  const before = structuredClone(f.read());
  for (const selection of [
    [], null, [["g.str.0", -1]], [["g.str.0", 0]], [["g.str.0", 0.5]],
    [["g.str.0", NaN]], [["g.str.0", Number.MAX_SAFE_INTEGER + 1]],
    [["g.str.0", "1"]], [["unknown", 1]], [["g.str.0", 1, 2]],
  ]) {
    assert.throws(() => f.jeweler.breakJewels(selection), { code: "invalid" });
  }
  assert.deepEqual(f.read(), before);
  assert.equal(f.writes(), 0);
});

test("a failing batch is atomic even when its first selection is valid", () => {
  const f = fixture({ jewels: { "g.str.0": 1, "b.hp.1": 1 } });
  const before = structuredClone(f.read());
  assert.throws(() => f.jeweler.breakJewels([["g.str.0", 1], ["b.hp.1", 2]]), { code: "missing" });
  assert.throws(() => f.jeweler.breakJewels([["g.str.0", 1], ["g.str.0", 1]]), { code: "missing" });
  assert.deepEqual(f.read(), before);
  assert.equal(f.writes(), 0);
});

test("transactions read current quantities and wallets instead of retaining a stale snapshot", () => {
  const f = fixture({ dust: 200, kafra: 2000 });
  f.jeweler.craft("g.str");
  f.jeweler.craft("g.str");
  assert.equal(f.read().jewels["g.str.0"], 2);
  assert.throws(() => f.jeweler.craft("g.str"), { code: "missing" });
  assert.equal(f.writes(), 2);
});

test("overflow and malformed stored amounts fail without committing", () => {
  const overflow = fixture({ dust: Number.MAX_SAFE_INTEGER, jewels: { "g.str.0": 1 } });
  assert.throws(() => overflow.jeweler.breakJewels([["g.str.0", 1]]), { code: "overflow" });
  const inventoryOverflow = fixture({ jewels: { "g.str.0": Number.MAX_SAFE_INTEGER } });
  assert.throws(() => inventoryOverflow.jeweler.craft("g.str"), { code: "overflow" });
  for (const amount of [-1, 0.5, "1000", NaN, Infinity]) {
    const f = fixture({ dust: amount });
    assert.throws(() => f.jeweler.craft("g.str"), { code: "invalid" });
    assert.equal(f.writes(), 0);
  }
  assert.equal(overflow.writes(), 0);
  assert.equal(inventoryOverflow.writes(), 0);
});

test("reentrant transactions are blocked and the lock releases after failure", () => {
  let f;
  let reenter = true;
  f = fixture({}, { random: () => {
    if (reenter) f.jeweler.craft("g.str");
    return 0;
  } });
  assert.throws(() => f.jeweler.craft("g.str"), { code: "busy" });
  assert.equal(f.writes(), 0);
  reenter = false;
  assert.equal(f.jeweler.craft("g.str"), "g.str.0");
  assert.equal(f.writes(), 1);
});

test("invalid random values and persistence failures do not mutate the source stash", () => {
  for (const roll of [-1, 1, NaN, Infinity]) {
    const f = fixture({}, { random: () => roll });
    const before = structuredClone(f.read());
    assert.throws(() => f.jeweler.craft("g.str"), { code: "invalid" });
    assert.deepEqual(f.read(), before);
    assert.equal(f.writes(), 0);
  }
  const f = fixture({}, { writeStash: () => { throw new Error("storage failed"); } });
  const before = structuredClone(f.read());
  assert.throws(() => f.jeweler.craft("g.str"), /storage failed/);
  assert.deepEqual(f.read(), before);
});

test("a batch charges every gem, rolls each quality and saves once", () => {
  const rolls = [0, 0.35, 0.965, 0];
  const f = fixture({ jewels: { "g.str.0": 2 } }, { random: () => rolls.shift() });
  const previous = structuredClone(f.read());
  assert.deepEqual(f.jeweler.craftMany("g.str", undefined, 4), [
    "g.str.0", "g.str.1", "g.str.4", "g.str.0",
  ]);
  assert.equal(f.read().dust, 600);
  assert.equal(f.read().kafra, 6000);
  assert.deepEqual(f.read().jewels, { "g.str.0": 4, "g.str.1": 1, "g.str.4": 1 });
  assert.deepEqual(f.read().inventory, previous.inventory);
  assert.equal(f.writes(), 1);
});

test("a batch that cannot complete changes nothing", () => {
  const rolls = [0, 0, Number.NaN];
  for (const [f, count] of [
    [fixture(), 11],
    [fixture({ kafra: 2999 }), 3],
    [fixture({}, { random: () => rolls.shift() }), 3],
    [fixture(), 0],
    [fixture(), 1.5],
    [fixture(), 10_000],
  ]) {
    const before = structuredClone(f.read());
    assert.throws(() => f.jeweler.craftMany("g.str", undefined, count));
    assert.deepEqual(f.read(), before);
    assert.equal(f.writes(), 0);
  }
});
