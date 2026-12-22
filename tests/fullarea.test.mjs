import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createRegistry } from "../ro-survivors-frontend-2026-12-02/extensions/registry.js";
import { loadLocalExtensions } from "../ro-survivors-frontend-2026-12-02/extensions/index.js";

// Load the shipped skill factories without starting the renderer.
globalThis.document = {
  createElement: () => ({ relList: { supports: () => true }, getContext: () => ({}) }),
  addEventListener() {}, querySelectorAll: () => [],
};
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.localStorage = { getItem() {}, setItem() {} };
globalThis.location = new URL("http://localhost/");
const root = new URL("../ro-survivors-frontend-2026-12-02/", import.meta.url);
const { g: skills, c5: stages, bw: definitions, c7: drops, bg: equipment } =
  await import(new URL("build/soul_linker-JI7_ZzFw.js", root));
const { sprites } = JSON.parse(await readFile(new URL("assets/manifest.json", root)));
await loadLocalExtensions({ stages, sprites, definitions, drops, equipment });

function cast(id) {
  const skill = skills[id].create();
  const ticks = [], impacts = [], queries = [], hits = [];
  const center = { kind: "ground", x: 500, y: 300 };
  skill.mod = () => ({ dmg: 0, area: .2, count: 0, hit: { src: id } });
  skill.cfg.sound = null;
  skill.cfg.fxTick = (_, x, y, r) => { impacts.push([x, y, r]); };
  const world = {
    player: { x: 10, y: 20, sprite: {}, cast() {} }, stats: { areaMult: 1.5 },
    schedule: (_, run) => ticks.push(run),
    enemiesInRadius(x, y, radius) {
      queries.push([x, y, radius]);
      return enemies.filter(e => Math.hypot(e.x - x, e.y - y) <= radius);
    },
    damageEnemy: (enemy, damage, { fromX, fromY }) => hits.push([enemy, damage, fromX, fromY]),
  };
  const { area, tr } = skill.radii(world);
  const edge = { x: center.x + area + tr - 1, y: center.y };
  const outside = { x: center.x - area - tr - 1, y: center.y };
  const enemies = [center, edge, outside];
  assert.ok(skill.fire(world, center));
  return { ticks, impacts, queries, hits, center, edge, outside, area, tr };
}

for (const [id, count, damage] of [["storm_gust", 10, 12], ["lord_of_vermilion", 12, 18], ["meteor_storm", 4, 34]]) {
  test(id + " checks the full cast circle on every tick and retains the impact origin", () => {
    const { ticks, impacts, queries, hits, center, edge, outside, area, tr } = cast(id);
    assert.equal(ticks.length, count);
    const origins = new Set();
    for (const [index, tick] of ticks.entries()) {
      tick();
      assert.deepEqual(queries.pop(), [center.x, center.y, area + tr]);
      const [x, y, r] = impacts.pop();
      origins.add([x, y].join(","));
      assert.equal(r, tr);
      assert.deepEqual(hits.splice(0), [[center, damage, x, y], [index % 2 ? outside : edge, damage, x, y]]);
      // One target leaves the circle and a different one enters.
      [edge.x, outside.x] = [outside.x, edge.x];
    }
    assert.ok(origins.size > 1, "visual impacts still scatter");
  });
}

test("?nomod=fullarea disables only the cast-centered hits", async () => {
  location.search = "?nomod=fullarea";
  try {
    const { localExtensions } = await import(new URL("extensions/local.js?opt-out", root));
    const registry = createRegistry(localExtensions);
    assert.ok(registry.ids.includes("p2p"));
    assert.ok(!registry.ids.includes("fullarea"));
    assert.equal(registry.groundHitRadius("storm_gust", 150, 70), 0);
  } finally {
    location.search = "";
  }
});

test("other ground skills still hit only around the visual impact", () => {
  const { ticks, impacts, queries } = cast("heavens_drive");
  for (const tick of ticks) tick();
  assert.ok(queries.length);
  assert.deepEqual(queries, impacts);
});

test("partial coverage respects the impact radius and zero keeps scattered hits", () => {
  const mod = cover => ({ id: "partial", apiVersion: 1, groundCoverage: { storm_gust: cover } });
  const radius = cover => createRegistry([mod(cover)]).groundHitRadius("storm_gust", 150, 70);
  assert.equal(radius(.5), 110);
  assert.equal(radius(.1), 70);
  assert.equal(radius(0), 0);
  for (const cover of [NaN, -1, 1.1, "1"]) assert.throws(() => radius(cover), /ground coverage/);
  assert.throws(() => createRegistry([mod(1), { ...mod(.5), id: "conflict" }]), /duplicate ground coverage/);
});
