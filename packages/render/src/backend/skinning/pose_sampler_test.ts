/**
 * The pose sampler (ANI-04, ANI-05, ANI-13, M04 §12.6) on the wind-up toy fixture: a single row
 * reproduces three's own keyframe evaluation on every bone; two rows blend by weight; a masked
 * override layer replaces only its bones; rows of weight 0 keep the rest pose; a clip morph track
 * writes the primitive it targets and a procedural morph is written to every primitive's
 * influences (clamped to 0..1).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { meshesOf } from "../assets/mesh_loader.ts";
import { loadFixtureAsset, three } from "../models/model_test_kit.ts";
import { createSkinnedHull } from "../outline/skinned_hulls.ts";
import type { AnimationClip, SkinnedMesh, TraversableObject } from "../three_types_skinning.ts";
import { assetClipNames, PoseSampler } from "./pose_sampler.ts";

interface Evaluable {
  name: string;
  createInterpolant(): { evaluate(time: number): ArrayLike<number> };
}

/** A bound fixture toy; `withHulls` first attaches outline hulls the way Hulls.update does. */
async function bound(morphNames: readonly string[] = [], withHulls = false) {
  const asset = await loadFixtureAsset();
  const root = asset.instantiate();
  const meshes = meshesOf(root as TraversableObject) as SkinnedMesh[];
  if (withHulls) {
    // createModelInstance runs ctx.hulls.update before the sampler binds: each primitive gets a
    // skinned hull child sharing its morphTargetInfluences array.
    for (const mesh of meshes) {
      const hull = createSkinnedHull(three, mesh, mesh.material as never);
      hull.name = `hull:-${meshes.indexOf(mesh) + 1}`;
      (mesh as unknown as { add(child: unknown): void }).add(hull);
    }
  }
  const sampler = new PoseSampler();
  const slot = sampler.bind(root, asset, morphNames);
  const bones = meshes[0].skeleton.bones;
  const clipIndex = (name: string) => assetClipNames(asset).indexOf(name);
  const clip = (name: string) => asset.clips.get(name)! as AnimationClip;
  return { asset, sampler, slot, meshes, bones, clipIndex, clip };
}

const NO_MASKS = [null, null, null, null];
const NO_ADDITIVE = [false, false, false, false];

Deno.test("one row reproduces three's keyframe evaluation on every animated bone", async () => {
  const { sampler, slot, bones, clipIndex, clip } = await bound();
  const time = 0.37;
  sampler.apply(slot, [clipIndex("walk"), time, 1, 0], 1, [], NO_MASKS, NO_ADDITIVE);
  for (const track of clip("walk").tracks as unknown as Evaluable[]) {
    const [node, property] = track.name.split(".");
    const bone = bones.find((b) => b.name === node)!;
    const expected = track.createInterpolant().evaluate(time);
    const actual = property === "quaternion"
      ? [bone.quaternion.x, bone.quaternion.y, bone.quaternion.z, bone.quaternion.w]
      : [bone.position.x, bone.position.y, bone.position.z];
    const sign = property === "quaternion" && actual[3] * expected[3] < 0 ? -1 : 1;
    actual.forEach((value, k) => assertAlmostEquals(value, expected[k] * sign, 2e-3, track.name));
  }
});

Deno.test("rows blend by weight; weight 0 rows keep the rest pose", async () => {
  const { sampler, slot, bones, clipIndex, clip } = await bound();
  const hips = bones.findIndex((b) => b.name === "hips");
  const restY = bones[hips].position.y;
  sampler.apply(slot, [clipIndex("walk"), 0.2, 0, 0], 1, [], NO_MASKS, NO_ADDITIVE);
  assertAlmostEquals(bones[hips].position.y, restY, 1e-6);
  const walk = (clip("walk").tracks as unknown as Evaluable[]).find((t) =>
    t.name === "hips.position"
  )!;
  const run = (clip("run").tracks as unknown as Evaluable[]).find((t) =>
    t.name === "hips.position"
  )!;
  const expected =
    (walk.createInterpolant().evaluate(0.2)[1] + run.createInterpolant().evaluate(0.1)[1]) / 2;
  sampler.apply(
    slot,
    [clipIndex("walk"), 0.2, 0.5, 0, clipIndex("run"), 0.1, 0.5, 0],
    2,
    [],
    NO_MASKS,
    NO_ADDITIVE,
  );
  assertAlmostEquals(bones[hips].position.y, expected, 1e-5);
});

Deno.test("a masked override layer replaces only its bone and descendants", async () => {
  const { sampler, slot, bones, clipIndex } = await bound();
  const head = bones.find((b) => b.name === "head")!;
  const hips = bones.find((b) => b.name === "hips")!;
  sampler.apply(slot, [clipIndex("idle"), 0.5, 1, 0], 1, [], NO_MASKS, NO_ADDITIVE);
  const hipsIdle = hips.quaternion.y;
  sampler.apply(slot, [clipIndex("run"), 0.15, 1, 0], 1, [], NO_MASKS, NO_ADDITIVE);
  const headRun = [head.quaternion.x, head.quaternion.y, head.quaternion.z, head.quaternion.w];
  const masks = [null, ["head"], null, null];
  sampler.apply(
    slot,
    [clipIndex("idle"), 0.5, 1, 0, clipIndex("run"), 0.15, 1, 1],
    2,
    [],
    masks,
    NO_ADDITIVE,
  );
  assertAlmostEquals(hips.quaternion.y, hipsIdle, 1e-6, "hips keep layer 0");
  const now = [head.quaternion.x, head.quaternion.y, head.quaternion.z, head.quaternion.w];
  now.forEach((value, k) => assertAlmostEquals(value, headRun[k], 1e-5, "head takes layer 1"));
});

Deno.test("a masked override layer leaves the morph channels its clips do not animate", async () => {
  const { sampler, slot, meshes, clipIndex, clip } = await bound();
  const eyes = meshes[0].morphTargetDictionary!["eyes-closed"];
  const morphTracks = (name: string) =>
    (clip(name).tracks as unknown as Evaluable[]).filter((t) =>
      t.name.endsWith(".morphTargetInfluences")
    ).length;
  assert(
    morphTracks("land") > 0 && morphTracks("run") === 0,
    "fixture: land animates morphs, run not",
  );
  const landAt = 0.1;
  sampler.apply(slot, [clipIndex("land"), landAt, 1, 0], 1, [], NO_MASKS, NO_ADDITIVE);
  const landEyes = meshes[0].morphTargetInfluences![eyes];
  assert(landEyes > 0, "the land clip closes the eyes at this time");
  sampler.apply(
    slot,
    [clipIndex("land"), landAt, 1, 0, clipIndex("run"), 0.15, 1, 1],
    2,
    [],
    [null, ["head"], null, null],
    NO_ADDITIVE,
  );
  assertAlmostEquals(
    meshes[0].morphTargetInfluences![eyes],
    landEyes,
    1e-6,
    "base layer morphs stay",
  );
});

for (const withHulls of [false, true]) {
  Deno.test(`clip morph tracks and procedural morphs reach every primitive (outline hulls: ${withHulls})`, async () => {
    const { sampler, slot, meshes, clipIndex, clip } = await bound(
      ["squash", "eyes-closed"],
      withHulls,
    );
    assertEquals(meshes.length, 3);
    const land = clip("land").tracks as unknown as Evaluable[];
    const eyesIndex = meshes[0].morphTargetDictionary!["eyes-closed"];
    const squashIndex = meshes[0].morphTargetDictionary!.squash;
    // The land clip closes the eyes; take the time of its largest weight.
    const morphTrack = land.find((t) => t.name.endsWith(".morphTargetInfluences"))!;
    let best = 0;
    let bestTime = 0;
    for (let t = 0; t <= 0.3; t += 0.01) {
      const value = morphTrack.createInterpolant().evaluate(t)[eyesIndex];
      if (value > best) [best, bestTime] = [value, t];
    }
    assert(best > 0.3, "the land clip animates a morph target");
    sampler.apply(slot, [clipIndex("land"), bestTime, 1, 0], 1, [0.4, 0], NO_MASKS, NO_ADDITIVE);
    for (const mesh of meshes) {
      const track = land.find((t) => t.name === `${mesh.name}.morphTargetInfluences`)!;
      const expected = track.createInterpolant().evaluate(bestTime);
      const influences = mesh.morphTargetInfluences!;
      assertAlmostEquals(
        influences[eyesIndex],
        expected[eyesIndex],
        1e-4,
        `${mesh.name}: clip track`,
      );
      assertAlmostEquals(influences[squashIndex], expected[squashIndex] + 0.4, 1e-6, "procedural");
    }
    sampler.apply(slot, [clipIndex("land"), bestTime, 1, 0], 1, [0, 1], NO_MASKS, NO_ADDITIVE);
    for (const mesh of meshes) {
      assertEquals(
        mesh.morphTargetInfluences![eyesIndex],
        1,
        `${mesh.name}: clip + blink, clamped`,
      );
    }
    sampler.apply(slot, [clipIndex("land"), bestTime, 0, 0], 1, [0, 0], NO_MASKS, NO_ADDITIVE);
    for (const mesh of meshes) assertEquals([...mesh.morphTargetInfluences!], [0, 0], "rest = 0");
  });
}

Deno.test("unbind frees the slot for reuse; apply on a freed slot does nothing", async () => {
  const { sampler, slot, asset } = await bound();
  sampler.unbind(slot);
  assertEquals(sampler.size, 0);
  sampler.apply(slot, [0, 0, 1, 0], 1, [], NO_MASKS, NO_ADDITIVE);
  const again = sampler.bind(asset.instantiate(), asset, []);
  assertEquals(again, slot);
});
