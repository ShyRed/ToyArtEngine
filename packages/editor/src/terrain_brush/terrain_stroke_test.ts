/**
 * Terrain brush strokes (M13 §16.1): the press applies at once, a drag applies at most every
 * 100 ms with the latest point, flatten's target is the height at the press, the brush carries
 * the panel's mode, radius, strength and material, and refusals become Problems with the String
 * Table text (TAE9613 in the panel when the Game is not in a Room).
 */

import { assert, assertEquals } from "@std/assert";
import { fakeOpenWorldSeam, manualClock } from "../open_world_test_support.ts";
import { terrainBrushState } from "./terrain_brush_state.ts";
import { beginTerrainStroke, TERRAIN_BRUSH_INTERVAL_MS } from "./terrain_stroke.ts";

Deno.test("a drag applies the brush at most every 100 ms, ending at the latest point", async () => {
  const seam = fakeOpenWorldSeam();
  const clock = manualClock();
  const state = terrainBrushState({});
  const stroke = beginTerrainStroke({ seam, state, start: { x: 0, y: 5, z: 0 }, clock });
  assertEquals(seam.brushes.length, 1);
  for (let step = 1; step <= 25; step++) {
    clock.advance(10); // a pointer move every 10 ms for 250 ms
    stroke.move({ x: step, y: 5, z: 0 });
  }
  stroke.end();
  clock.advance(TERRAIN_BRUSH_INTERVAL_MS);
  await stroke.settled();
  assertEquals(seam.brushes.map((brush) => brush.center.x), [0, 9, 19, 25]);
  assertEquals(stroke.sent, 4);
  assertEquals(state.applied.value, 4);
});

Deno.test("cancel drops the pending application", () => {
  const seam = fakeOpenWorldSeam();
  const clock = manualClock();
  const stroke = beginTerrainStroke({
    seam,
    state: terrainBrushState({}),
    start: { x: 0, y: 5, z: 0 },
    clock,
  });
  clock.advance(20);
  stroke.move({ x: 3, y: 5, z: 0 });
  stroke.cancel();
  clock.advance(500);
  assertEquals(seam.brushes.length, 1);
});

Deno.test("flatten takes its target from the height at the press", () => {
  const seam = fakeOpenWorldSeam({ height: (x) => x });
  const clock = manualClock();
  const state = terrainBrushState({});
  state.mode.value = "flatten";
  state.percentStrength.value = 40;
  const stroke = beginTerrainStroke({ seam, state, start: { x: 7, y: 7, z: 0 }, clock });
  clock.advance(200);
  stroke.move({ x: 12, y: 12, z: 0 });
  assertEquals(stroke.target, 7);
  assertEquals(seam.brushes.map((brush) => [brush.mode, brush.target, brush.strength]), [
    ["flatten", 7, 0.4],
    ["flatten", 7, 0.4],
  ]);
});

Deno.test("the brush carries radius, strength in metres and the paint material", () => {
  const seam = fakeOpenWorldSeam();
  const state = terrainBrushState({});
  state.radius.value = 99; // clamped to 32
  state.heightStrength.value = 0.5;
  beginTerrainStroke({ seam, state, start: { x: 1, y: 5, z: 2 }, clock: manualClock() });
  state.mode.value = "paint";
  state.material.value = "sand";
  beginTerrainStroke({ seam, state, start: { x: 1, y: 5, z: 2 }, clock: manualClock() });
  assertEquals(seam.brushes, [
    { mode: "raise", center: { x: 1, y: 5, z: 2 }, radius: 32, strength: 0.5 },
    { mode: "paint", center: { x: 1, y: 5, z: 2 }, radius: 32, strength: 0, material: "sand" },
  ]);
});

Deno.test("a refused brush is a Problem with its String Table text; a success clears it", async () => {
  const seam = fakeOpenWorldSeam();
  const state = terrainBrushState({});
  seam.answers.push({
    ok: false,
    code: "TAE8952",
    key: "engine.errors.editRateLimited",
    text: "Too many edits at once; slow down a little.",
  });
  const first = beginTerrainStroke({
    seam,
    state,
    start: { x: 0, y: 5, z: 0 },
    clock: manualClock(),
  });
  await first.settled();
  assertEquals(state.problems.value, [{
    code: "TAE8952",
    severity: "warning",
    message: "Too many edits at once; slow down a little.",
  }]);
  const second = beginTerrainStroke({
    seam,
    state,
    start: { x: 0, y: 5, z: 0 },
    clock: manualClock(),
  });
  await second.settled();
  assertEquals(state.problems.value, []);
});

Deno.test("offline and unsent brushes show TAE9613 once in the panel", async () => {
  const seam = fakeOpenWorldSeam();
  const state = terrainBrushState({});
  seam.answers.push({ ok: false, code: "TAE8111", key: "engine.errors.notInRoom", text: "" });
  seam.answers.push(new Error("M13: not implemented"));
  const first = beginTerrainStroke({
    seam,
    state,
    start: { x: 0, y: 5, z: 0 },
    clock: manualClock(),
  });
  await first.settled();
  const notice = state.notice.value;
  assert(notice !== null && notice.startsWith("TAE9613"), String(notice));
  assert(notice.includes("not in a Room"));
  const second = beginTerrainStroke({
    seam,
    state,
    start: { x: 0, y: 5, z: 0 },
    clock: manualClock(),
  });
  await second.settled();
  assertEquals(state.notice.value, notice); // shown once: a later reason does not replace it
  assertEquals(state.problems.value, []);
});
