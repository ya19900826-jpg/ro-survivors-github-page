import test from "node:test";
import assert from "node:assert/strict";
import { updatePyramidPartyFlow, pyramidPartyChaseTarget } from "../ro-survivors-frontend-2026-12-02/standalone-pyramid.js";

// A 9x5 grid split by a wall at x=4 with one opening at the top row:
//   . . . . . . . . .
//   . . . . # . . . .
//   . . . . # . . . .
//   . . . . # . . . .
//   . . . . # . . . .
const CELL = 32, W = 9, H = 5;
function grid() {
  const mask = new Uint8Array(W * H).fill(1);
  for (let y = 1; y < H; y++) mask[y * W + 4] = 0;
  return {
    w: W, h: H, mask, dist: new Uint16Array(W * H).fill(65535), queue: new Int32Array(W * H),
    links: new Map(), warpsKey: "", flowCell: -1,
    cellOf(x, y) { const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL); return cx < 0 || cy < 0 || cx >= W || cy >= H ? -1 : cy * W + cx; },
  };
}
const at = (cx, cy, extra = {}) => ({ x: (cx + .5) * CELL, y: (cy + .5) * CELL, dead: false, ...extra });
function party(stageId = "pyramid") {
  const host = at(1, 4), guest = at(7, 4), walk = grid();
  return { host, guest, walk, game: { stageId, walk, player: host, coop: { allies: () => [guest] } } };
}

test("party Pyramid seeds the flow field from every living member", () => {
  const { game, walk } = party();
  assert.equal(updatePyramidPartyFlow(game), true);
  assert.equal(walk.dist[walk.cellOf(game.player.x, game.player.y)], 0);
  assert.equal(walk.dist[4 * W + 7], 0);
  // The cell right of the wall is two steps from the guest, not a detour from the host.
  assert.equal(walk.dist[4 * W + 5], 2);
  assert.equal(walk.dist[0], 4);
});

test("a monster chases the member it can reach first, even if another is closer through a wall", () => {
  const { game, host, guest } = party();
  updatePyramidPartyFlow(game);
  // (5,3) is just right of the wall: a long detour from the host, two steps from the guest.
  assert.equal(pyramidPartyChaseTarget(game, at(5, 3)), guest);
  assert.equal(pyramidPartyChaseTarget(game, at(3, 3)), host);
  assert.equal(pyramidPartyChaseTarget(game, at(4, 2)), null, "a monster inside a wall keeps the native choice");
});

test("fallen members are not flow sources and the field follows them when they move", () => {
  const { game, walk, host, guest } = party();
  host.dead = true;
  updatePyramidPartyFlow(game);
  assert.equal(pyramidPartyChaseTarget(game, at(1, 3)), guest);
  assert.ok(walk.dist[4 * W + 1] > 0);
  host.dead = false;
  guest.x = at(2, 0).x; guest.y = at(2, 0).y;
  updatePyramidPartyFlow(game);
  assert.equal(walk.dist[2], 0);
  assert.equal(pyramidPartyChaseTarget(game, at(7, 4)), guest);
});

for (const stage of ["orc_village", "labyrinth", "glast_heim", "geffen_dungeon", "gl_knt01", "gl_prison1", "abyss_03"]) {
  test(`party monsters on ${stage} follow the closest reachable member around walls`, () => {
    const { game, guest } = party(stage);
    assert.equal(updatePyramidPartyFlow(game), true);
    assert.equal(pyramidPartyChaseTarget(game, at(5, 3)), guest);
  });
}

test("solo runs, other stages and a party without living teammates keep the native single-source field", () => {
  assert.equal(updatePyramidPartyFlow(party("geffen").game), false);
  const solo = party();
  solo.game.coop = null;
  assert.equal(updatePyramidPartyFlow(solo.game), false);
  assert.equal(pyramidPartyChaseTarget(solo.game, at(5, 4)), null);
  const alone = party();
  alone.game.coop = { allies: () => [] };
  assert.equal(updatePyramidPartyFlow(alone.game), false);
  // A later native updateFlow must not be mistaken for the party field.
  const back = party();
  updatePyramidPartyFlow(back.game);
  back.walk.flowCell = 3;
  assert.equal(pyramidPartyChaseTarget(back.game, at(5, 4)), null);
});

test("warps link the party field the same way as the native one", () => {
  const { game, walk, guest } = party();
  // Stepping onto (8,0) warps onto the guest's cell, so it is one step from the guest.
  walk.links.set(4 * W + 7, [8]);
  updatePyramidPartyFlow(game);
  assert.equal(walk.dist[8], 1);
  assert.equal(pyramidPartyChaseTarget(game, at(8, 0)), guest);
});
