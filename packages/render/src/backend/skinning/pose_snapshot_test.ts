/**
 * The render.snapshot copy of `animatorPose` (M04 §12.6): rows map clip names to Asset clip
 * indices, interpolate time and weight by alpha (adding the duration when a looping clip wrapped),
 * pass stepped values through, and copy procedural morph weights by the graph's morph names.
 * Integration through render sync: a skinned model with an animator binds once its graph is
 * compiled and its bones follow the pose rows.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { modelSyncSetup } from "../models/model_sync_kit.ts";
import type { SkinnedMesh } from "../three_types_skinning.ts";
import { type AnimatorPoseView, PoseSnapshot } from "./pose_snapshot.ts";
import { FrameAlpha } from "./sample_args.ts";

/** A FrameAlpha holder at `alpha`. */
function at(alpha: number): FrameAlpha {
  const frame = new FrameAlpha();
  frame.alpha = alpha;
  return frame;
}

function pose(rows: [string, number, number, number][], morphs: Record<string, number> = {}) {
  return {
    poses: rows.map(([clip, time, weight, layer]) => ({ clip, time, weight, layer })),
    morphs,
    stepFps: 0,
    holdTransform: false,
    steppedAtTick: -1,
  } satisfies AnimatorPoseView;
}

Deno.test("rows interpolate by alpha; a looping clip that wrapped adds its duration", () => {
  const snapshot = new PoseSnapshot(
    new Map([["walk", 3], ["run", 1]]),
    new Float64Array([0, 0.6, 0, 1]),
    [],
  );
  snapshot.reset(pose([["walk", 0.9, 0.5, 0]]));
  snapshot.capture(pose([["walk", 0.1, 1, 0]]));
  assertEquals(snapshot.interpolate(at(0.5)), 1);
  assertEquals(snapshot.frameRows[0], 3, "clip index of the Asset");
  assertAlmostEquals(snapshot.frameRows[1], 0, 1e-9, "0.9 → 1.1 at alpha 0.5 = 1.0 = 0 (wrapped)");
  assertAlmostEquals(snapshot.frameRows[2], 0.75, 1e-9);
  snapshot.interpolate(at(1));
  assertAlmostEquals(snapshot.frameRows[1], 0.1, 1e-9, "alpha 1 (stepped) shows the current Tick");
});

Deno.test("a row with no previous row of its clip is not interpolated; unknown clips get index -1", () => {
  const snapshot = new PoseSnapshot(
    new Map([["walk", 0], ["run", 1]]),
    new Float64Array([1, 0.6]),
    [],
  );
  snapshot.reset(pose([["walk", 0.5, 1, 0]]));
  snapshot.capture(pose([["run", 0.2, 1, 0], ["dance", 0.1, 1, 1]]));
  assertEquals(snapshot.interpolate(at(0.25)), 2);
  assertEquals([...snapshot.frameRows.slice(0, 8)], [1, 0.2, 1, 0, -1, 0.1, 1, 1]);
});

Deno.test("rows that moved down at a crossfade still interpolate from their previous row", () => {
  const snapshot = new PoseSnapshot(
    new Map([["idle", 0], ["walk", 1], ["run", 2], ["jump-air", 3]]),
    new Float64Array([2, 1, 0.5, 0.8]),
    [],
  );
  // Tick N-1: locomotion [idle, walk, run]; Tick N: the transition to the air state puts
  // jump-air first and moves every locomotion row down one slot.
  snapshot.reset(pose([["idle", 0.5, 0.2, 0], ["walk", 0.25, 0.6, 0], ["run", 0.1, 0.2, 0]]));
  snapshot.capture(pose([
    ["jump-air", 0, 0.1, 0],
    ["idle", 0.6, 0.18, 0],
    ["walk", 0.2667, 0.54, 0],
    ["run", 0.15, 0.18, 0],
  ]));
  assertEquals(snapshot.interpolate(at(0.5)), 4);
  const row = (index: number) => [...snapshot.frameRows.slice(index * 4, index * 4 + 4)];
  assertEquals(row(0), [3, 0, 0.1, 0], "the new state's row shows its current values");
  for (const [index, expected] of [[1, [0, 0.55, 0.19, 0]], [2, [1, 0.25835, 0.57, 0]]] as const) {
    row(index).forEach((value, i) => assertAlmostEquals(value, expected[i], 1e-9, `row ${index}`));
  }
  assertAlmostEquals(row(3)[1], 0.125, 1e-9, "run interpolates its time too");
});

Deno.test("procedural morphs copy by the graph's morph names and interpolate", () => {
  const snapshot = new PoseSnapshot(new Map(), new Float64Array(), ["eyes-closed"]);
  snapshot.reset(pose([], { "eyes-closed": 0 }));
  snapshot.capture(pose([], { "eyes-closed": 1, other: 1 }));
  snapshot.interpolate(at(0.5));
  assertEquals([...snapshot.frameMorphs], [0.5]);
});

Deno.test("render sync binds a skinned model's animator once its graph is compiled and poses the bones", async () => {
  const graph = {
    id: "anim.toy",
    clipNames: ["idle", "walk"],
    morphNames: ["eyes-closed"],
    layerMasks: [null],
    layerAdditive: [false],
  };
  const setup = await modelSyncSetup(undefined, { "anim.toy": graph });
  const world = setup.simulation.world;
  const toy = world.spawn({
    transform: {},
    model: { asset: "mesh.char-windup-toy" },
    animator: { graph: "anim.toy" },
    animatorPose: {
      poses: [{ clip: "walk", time: 0.25, weight: 1, layer: 0 }],
      morphs: { "eyes-closed": 1 },
    },
  } as never);
  setup.run();
  await setup.settle();
  setup.run();
  const slot = setup.sync.models.slotOf(toy.id)!;
  assert(slot.samplerSlot >= 0, "bound");
  const meshes = slot.instance!.primitives.map((p) => p.mesh as SkinnedMesh);
  const hips = meshes[0].skeleton.bones.find((bone) => bone.name === "hips")!;
  const walk = slot.instance!.asset.clips.get("walk")!.tracks.find((t) =>
    t.name === "hips.position"
  )! as unknown as {
    createInterpolant(): { evaluate(t: number): ArrayLike<number> };
  };
  assertAlmostEquals(hips.position.y, walk.createInterpolant().evaluate(0.25)[1], 1e-4);
  for (const mesh of meshes) {
    assertEquals(mesh.morphTargetInfluences![mesh.morphTargetDictionary!["eyes-closed"]], 1);
  }
  world.remove(toy, "animator" as never);
  setup.run();
  assertEquals(slot.samplerSlot, -1, "unbound without an animator");
});
