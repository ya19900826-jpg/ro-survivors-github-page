import assert from "node:assert/strict";
import { test } from "node:test";
import { createBattlePace, PACE_LEVELS } from "../ro-survivors-frontend-2026-12-02/standalone-battle-pace.js";

const battle = patch => ({ state: "playing", world3d: { loading: false }, enemies: [], time: 1, ...patch });
function run(pace, world, ms, frames, { base = 0, speed = 3 } = {}) {
  let limit;
  for (let i = 0; i < frames; i++) limit = pace.frame(base, world, speed, ms);
  return limit;
}

test("a slow touch device steps down through every level and 1× restores the player's settings", () => {
  const changes = [];
  const pace = createBattlePace(), world = battle();
  pace.notify = () => changes.push([pace.level, pace.cap, pace.resolution(1.5)]);
  assert.equal(run(pace, world, 100, 38), 0, "The warm-up and one slow second change nothing");
  assert.equal(pace.resolution(1.5), 1.5);
  run(pace, world, 100, 1);
  assert.equal(run(pace, world, 100, 200), 20);
  assert.deepEqual(changes, [[0, 0, 1.5], [1, 30, 1], [2, 30, 0.75], [3, 20, 0.6]]);
  assert.equal(pace.resolution(0.5), 0.5, "A lower choice is never raised");
  assert.equal(pace.frame(60, world, 1, 100), 60);
  assert.deepEqual([pace.level, pace.cap, pace.resolution(1.5)], [0, 0, 1.5]);
  assert.equal(pace.frame(15, world, 3, 100), 15, "The player's lower cap wins");
});

test("smooth battles, a brief hitch and pauses never lower the level", () => {
  const pace = createBattlePace(), world = battle();
  run(pace, world, 1000 / 60, 1200);
  run(pace, world, 100, 3);
  run(pace, world, 1000 / 60, 120);
  world.state = "levelup";
  run(pace, world, 100, 200);
  assert.equal(pace.level, 0);
  const capped = createBattlePace();
  run(capped, battle(), 1000 / 30, 600, { base: 30 });
  assert.equal(capped.level, 0, "A 30 FPS cap is measured against 30 FPS");
});

test("shared battles, desktops and the opt-out keep the original behaviour", () => {
  const pace = createBattlePace();
  for (const key of ["coop", "standaloneParty", "guildWar", "wbRun", "pvp", "deterministic"]) {
    assert.equal(pace.supports(battle({ [key]: true })), false, key);
    run(pace, battle({ [key]: true }), 100, 200);
    assert.equal(pace.level, 0, key);
  }
  const desktop = createBattlePace({ isTouch: () => false });
  run(desktop, battle(), 100, 200);
  assert.equal(desktop.level, 0);
  assert.equal(desktop.supports(battle()), true, "Desktops still batch drawing");
  assert.equal(createBattlePace({ enabled: false }).supports(battle()), false);
});

test("the level lasts for the browser session and invalid or blocked storage is ignored", () => {
  const values = new Map(), storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  run(createBattlePace({ storage }), battle(), 100, 45);
  const next = createBattlePace({ storage });
  assert.equal(next.level, 0, "Nothing applies before an accelerated battle");
  assert.equal(next.frame(0, battle(), 2, 16), PACE_LEVELS[1].fps);
  for (const value of ["9", "-1", "x"]) {
    const pace = createBattlePace({ storage: { getItem: () => value } });
    assert.equal(pace.frame(0, battle(), 3, 16), 0, value);
  }
  const blocked = { getItem() { throw Error("blocked"); }, setItem() { throw Error("blocked"); } };
  const pace = createBattlePace({ storage: blocked });
  run(pace, battle(), 100, 45);
  assert.equal(pace.level, 1);
});

test("deferred drawing runs once with the final frame and the accumulated weather time", () => {
  const pace = createBattlePace(), drawn = [];
  const effect = { view: {}, sprites: [{}, null], data: { layers: [{ keys: "a", tex: 1 }, { keys: "b", tex: 2 }] },
    pose: (_, keys, frame) => drawn.push([keys, frame]) };
  const ambience = { view: {}, drawRain: (...args) => drawn.push(args) };
  assert.equal(pace.deferEffect(effect, 1), false);
  assert.equal(pace.deferRain(ambience, 1, 2, 3), false);
  pace.batching = true;
  for (const frame of [1, 2, 3]) {
    assert.equal(pace.deferEffect(effect, frame), true);
    assert.equal(pace.deferRain(ambience, .25, 800, 600), true);
  }
  const world = battle({ time: 7, enemies: [{ updateView: (...args) => drawn.push(args) }] });
  pace.flush(world);
  assert.deepEqual(drawn, [[0, 7], ["a", 3], [.75, 800, 600]]);
  assert.equal(pace.batching, false);
  drawn.length = 0;
  pace.flush(world);
  assert.deepEqual(drawn, [[0, 7]]);
});
