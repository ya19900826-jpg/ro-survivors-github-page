import assert from "node:assert/strict";
import test from "node:test";

// Load the shipped skill factories without starting the renderer.
globalThis.document = {
  createElement: () => ({ relList: { supports: () => true }, getContext: () => ({}) }),
  addEventListener() {}, querySelectorAll: () => [],
};
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.localStorage = { getItem() {}, setItem() {} };
globalThis.location = new URL("http://localhost/");
const { g: skills } = await import("../ro-survivors-frontend-2026-12-02/build/soul_linker-JI7_ZzFw.js");

const straight = ["venom_knife", "acid_terror", "arrow_repel", "shuriken", "kunai", "triple_action",
  "rapid_shower", "jupitel_thunder", "beast_strafing", "phantasmic_arrow", "arrow_vulcan",
  "finger_offensive", "atk_bow", "atk_gun", "atk_shuriken", "atk_rod", "atk_instrument", "atk_infused"];
const returning = ["huuma", "spear_boomerang", "shield_boomerang", "axe_boomerang"];
// The four rarities a single card can have, with the speed each one carries.
const rarities = [[0, .15], [1, .1875], [2, .225], [3, .3], [4, .45]];

test("straight projectiles raise speed with damage instead of offering a speed card", () => {
  for (const id of straight) {
    const skill = skills[id].create();
    assert.ok(!skill.upgradeAspects().includes("speed"), id);
    for (const [rarity, speed] of rarities) {
      const card = skill.withDmgSpeed({ aspect: "dmg", rarity, amount: .2 });
      assert.deepEqual(card.parts.map(part => part.aspect), ["dmg", "speed"], id);
      assert.ok(Math.abs(card.parts[1].amount - speed) < 1e-9, `${id} rarity ${rarity}`);
    }
    const other = { aspect: "cd", rarity: 0, amount: .06 };
    assert.equal(skill.withDmgSpeed(other), other, id);
  }
});

test("the bundled speed stops at the old speed card cap", () => {
  const skill = skills.venom_knife.create();
  skill.up.speed = 1.9;
  const card = skill.withDmgSpeed({ aspect: "dmg", rarity: 4, amount: .6 });
  assert.ok(Math.abs(card.parts[1].amount - .1) < 1e-9);
  skill.up.speed = 2;
  const capped = { aspect: "dmg", rarity: 0, amount: .2 };
  assert.equal(skill.withDmgSpeed(capped), capped);
});

test("returning weapons keep their own speed card", () => {
  for (const id of returning) {
    const skill = skills[id].create();
    assert.ok(skill.upgradeAspects().includes("speed"), id);
    const card = { aspect: "dmg", rarity: 0, amount: .2 };
    assert.equal(skill.withDmgSpeed(card), card, id);
  }
});
