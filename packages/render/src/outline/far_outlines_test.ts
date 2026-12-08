/**
 * Far outlines (PERF-12, M18 contract §10, §19.2): hulls of skinned Entities that are not sampled
 * every Frame hide beyond 40 m × drawDistanceScale and show again within 36 m; only hulls drawn
 * once with their current material hide; always-full Entities keep theirs; and render sync hides
 * the real hull of a distant skinned toy while the player's stays.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { qualitySettings } from "../quality.ts";
import { modelSyncSetup } from "../backend/models/model_sync_kit.ts";
import { defaultAnimationLodSettings } from "../backend/skinning/animation_lod.ts";
import {
  FAR_OUTLINE_DISTANCE_M,
  FAR_OUTLINE_SHOW_DISTANCE_M,
  type FarHull,
  FarOutlines,
} from "./far_outlines.ts";

/** One update of `hull` at `distance` m; returns its `visible`. */
function at(
  far: FarOutlines,
  hull: FarHull,
  distance: number,
  always = false,
  modelVisible = true,
): boolean {
  far.distanceSq = distance * distance;
  return far.update(hull, always, modelVisible);
}

Deno.test("hide beyond 40 m, show again within 36 m (hysteresis)", () => {
  assertEquals([FAR_OUTLINE_DISTANCE_M, FAR_OUTLINE_SHOW_DISTANCE_M], [40, 36]);
  const far = new FarOutlines();
  far.begin(qualitySettings("high"));
  const hull: FarHull = { visible: true, material: "m" };
  assertEquals(at(far, hull, 10), true, "drawn once near");
  assertEquals(at(far, hull, 39), true);
  assertEquals(at(far, hull, 41), false);
  assertEquals(far.hidden, 1);
  assertEquals(at(far, hull, 38), false, "inside the band: stays hidden");
  assertEquals(at(far, hull, 35), true);
  assertEquals(at(far, hull, 38), true, "inside the band: stays shown");
});

Deno.test("distances scale with drawDistanceScale (low 0.6: 24 m and 21.6 m)", () => {
  const far = new FarOutlines();
  far.begin(qualitySettings("low"));
  const hull: FarHull = { visible: true, material: "m" };
  at(far, hull, 5);
  assertEquals(at(far, hull, 25), false);
  assertEquals(at(far, hull, 22), false);
  assertEquals(at(far, hull, 21), true);
});

Deno.test("only a hull drawn once with its current material hides", () => {
  const far = new FarOutlines();
  far.begin(qualitySettings("high"));
  const fresh: FarHull = { visible: true, material: "a" };
  assertEquals(at(far, fresh, 100), true, "first seen far away: shown once (compiles now)");
  assertEquals(at(far, fresh, 100), false, "drawn: hides from the next Frame");
  const culled: FarHull = { visible: true, material: "a" };
  assertEquals(at(far, culled, 100, false, false), true, "its model was culled: not drawn");
  assertEquals(at(far, culled, 100, false, false), true);
  assertEquals(far.drawnOnce(culled), false);
  // A material change while hidden shows the hull again until it was drawn with the new one.
  fresh.visible = false;
  (fresh as { material: unknown }).material = "b";
  assertEquals(at(far, fresh, 100), true);
  assertEquals(at(far, fresh, 100), false);
});

Deno.test("always-full Entities keep their hull at any distance", () => {
  const far = new FarOutlines();
  far.begin(qualitySettings("high"));
  const hull: FarHull = { visible: false, material: "m" };
  at(far, hull, 10);
  assertEquals(at(far, hull, 500, true), true);
  assertEquals(far.hidden, 0);
});

Deno.test("render sync hides a distant skinned character's hull and keeps the player's", async () => {
  const setup = await modelSyncSetup();
  const world = setup.simulation.world;
  const spawn = (z: number, role: "character" | "player") =>
    world.spawn({
      transform: { position: { x: 0, y: 0, z } },
      model: { asset: "mesh.char-windup-toy" },
      readability: { role },
    } as never);
  const npc = spawn(-100, "character");
  const player = spawn(-100, "player");
  const camera = { x: 0, y: 0, z: 0 };
  setup.sync.skinning.attach({
    settings: defaultAnimationLodSettings(),
    quality: () => qualitySettings("high"),
    camera: () => camera,
    frustum: { viewProjection: new Float64Array(16), origin: camera, valid: false },
  }, setup.sync.hulls);
  setup.run();
  await setup.settle();
  setup.run(); // instances and hulls exist; drawn once
  setup.run();
  const hullsOf = (id: number) => {
    const slot = setup.sync.models.slotOf(id as never)!;
    assert(slot.instance?.skinned, "a skinned model");
    return slot.instance.primitives.map((p) => setup.sync.hulls.hullOf(p.hull)!);
  };
  assert(hullsOf(npc.id).length > 0, "the character has hulls on high");
  assert(hullsOf(npc.id).every((hull) => !hull.visible), "far character: hidden");
  assert(hullsOf(player.id).every((hull) => hull.visible), "the player keeps its outline");
  camera.z = -90; // 10 m away
  setup.run();
  assert(hullsOf(npc.id).every((hull) => hull.visible), "near again: shown");
});
