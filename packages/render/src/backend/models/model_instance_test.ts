/**
 * Model instances (REN-28, M04 §12.3, §12.5; exit criterion 1, render side): the loaded
 * `mesh.char-windup-toy` (Meshopt, `EXT_meshopt_compression`) becomes three `SkinnedMesh` primitives
 * sharing one `Skeleton`, each with a toy material keyed by the manifest's family and color (or the
 * model's overrides) and a skinned hull bound to that skeleton; each instance has fresh bones.
 *
 * @module
 */

import { assert, assertEquals, assertStrictEquals } from "@std/assert";
import { StyleUniforms } from "../style_uniforms.ts";
import { ToyMaterials } from "../materials/toy_materials.ts";
import { Hulls } from "../outline/hull_meshes.ts";
import { hullRolesFor } from "../../outline/outline_params.ts";
import type { SkinnedMesh } from "../three_types_skinning.ts";
import {
  createModelInstance,
  releaseModelInstance,
  restyleModelInstance,
} from "./model_instance.ts";
import { readModelStyle } from "./model_slot.ts";
import { loadFixtureAsset, three } from "./model_test_kit.ts";

function context() {
  const uniforms = new StyleUniforms(three);
  const materials = new ToyMaterials(three, uniforms.shared);
  const hulls = new Hulls(three, hullRolesFor("all"));
  let id = -1;
  return { materials, hulls, nextHullId: () => id-- };
}

function playerStyle() {
  const style = readModelStyle(undefined);
  style.role = "player";
  style.ownRole = true;
  return style;
}

Deno.test("the toy instance: three SkinnedMesh primitives, one Skeleton, toy materials, skinned hulls", async () => {
  const asset = await loadFixtureAsset();
  const ctx = context();
  const instance = createModelInstance(ctx, asset, "mesh.char-windup-toy", playerStyle(), null);
  assertEquals(instance.primitives.length, 3);
  assertEquals(instance.skinned, true);
  const skeleton = (instance.primitives[0].mesh as SkinnedMesh).skeleton;
  for (const primitive of instance.primitives) {
    const mesh = primitive.mesh as SkinnedMesh;
    assertEquals(mesh.isSkinnedMesh, true);
    assert(mesh.skeleton === skeleton, "every primitive shares one Skeleton");
    assertEquals((mesh.material as { isToyMaterial?: boolean }).isToyMaterial, true);
    const hull = ctx.hulls.hullOf(primitive.hull) as unknown as SkinnedMesh;
    assert(hull !== undefined, "one hull per primitive");
    assertEquals(hull.isSkinnedMesh, true);
    assert(hull.skeleton === skeleton, "the hull is bound to the same skeleton");
    assert(hull.morphTargetInfluences === mesh.morphTargetInfluences, "shared influences");
  }
  assertEquals(
    instance.primitives.map((p) => p.materialEntry.parts.family),
    ["vinyl", "paintedMetal", "vinyl"],
  );
  assertEquals(
    instance.primitives.map((p) => p.materialEntry.parts.colorRef),
    ["hero-primary", "collectible", "ink"],
  );
  assertEquals(instance.primitives[0].materialEntry.parts.kind, "solid");
});

Deno.test("each instance has fresh bones; model color and family override every material", async () => {
  const asset = await loadFixtureAsset();
  const ctx = context();
  const a = createModelInstance(ctx, asset, "mesh.char-windup-toy", playerStyle(), null);
  const b = createModelInstance(ctx, asset, "mesh.char-windup-toy", playerStyle(), null);
  const boneA = (a.primitives[0].mesh as SkinnedMesh).skeleton.bones[2];
  const boneB = (b.primitives[0].mesh as SkinnedMesh).skeleton.bones[2];
  assert(boneA !== boneB, "SkeletonUtils.clone gives each instance its own bones");
  assertStrictEquals(
    a.primitives[0].mesh.geometry,
    b.primitives[0].mesh.geometry,
    "shared geometry",
  );
  const style = playerStyle();
  style.color = "coral";
  style.family = "felt";
  restyleModelInstance(ctx, a, style, null);
  for (const primitive of a.primitives) {
    assertEquals(primitive.materialEntry.parts.colorRef, "coral");
    assertEquals(primitive.materialEntry.parts.family, "felt");
  }
  releaseModelInstance(ctx, a);
  releaseModelInstance(ctx, b);
  assertEquals(ctx.hulls.count, 0);
});

Deno.test("model.texture makes every material solidTextured with the texture Asset ID as its map", async () => {
  const asset = await loadFixtureAsset();
  const ctx = context();
  const texture = new three.CanvasTexture(new OffscreenCanvas(4, 4));
  const instance = createModelInstance(ctx, asset, "mesh.char-windup-toy", playerStyle(), {
    id: "texture.felt-dots",
    texture,
  });
  for (const primitive of instance.primitives) {
    assertEquals(primitive.materialEntry.parts.kind, "solidTextured");
    assertEquals(primitive.materialEntry.parts.map, "texture.felt-dots");
    assertStrictEquals(primitive.materialEntry.map, texture);
  }
});
