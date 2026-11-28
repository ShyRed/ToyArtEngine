/**
 * Render sync (M03 contract §6.5, §7.1, §7.4, §11.2): materials by reference, hulls and blob
 * shadows follow `readability` and `styleOverride`, `feelPose` reaches the drawn object, and
 * Entities with `paperCutout` are left to the cutouts.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertStrictEquals } from "@std/assert";
import {
  createSimulation,
  defineComponent,
  definePlugin,
  field,
  type SpawnData,
  vec3,
} from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { qualitySettings } from "../quality.ts";
import { createRenderPlugin } from "../render_plugin.ts";
import { GeometryCache } from "./geometry_cache.ts";
import { ToyMaterials } from "./materials/toy_materials.ts";
import { RenderSync } from "./render_sync.ts";
import type { SyncFrame } from "./render_sync_types.ts";
import { StyleUniforms } from "./style_uniforms.ts";
import { recordingThree } from "./three_stand_in.ts";

/** A test stand-in for animation's `feelPose` (render reads it by name only). */
const FeelPose = defineComponent("feelPose", {
  doc: "Test-only copy of the feelPose fields.",
  visual: true,
  fields: {
    position: field.vec3(),
    rotationDeg: field.vec3(),
    scale: field.vec3({ default: { x: 1, y: 1, z: 1 } }),
    pivot: field.enum(["base", "center"], { default: "base" }),
  },
});

function setup() {
  const simulation = createSimulation({
    plugins: [
      createStylePlugin({ style: "diorama" }),
      createRenderPlugin({ mode: "headless" }),
      definePlugin({ name: "feelPoseTest", doc: "Test-only feelPose.", components: [FeelPose] }),
    ],
  });
  const world = simulation.world;
  const { three } = recordingThree();
  const uniforms = new StyleUniforms(three);
  const materials = new ToyMaterials(three, uniforms.shared);
  const sync = new RenderSync(
    three,
    world,
    new three.Scene(),
    new GeometryCache(three),
    materials,
    {
      shared: uniforms.shared,
      quality: qualitySettings("high"),
    },
  );
  sync.start();
  const style = world.resource("style");
  const frame = {
    style,
    uniforms,
    alpha: 1,
    tick: 0,
    origin: vec3.create(),
    aim: vec3.create(),
    cameraYawDeg: 0,
    visibleHalfExtent: 10,
  } as SyncFrame;
  const run = () => {
    simulation.step(1);
    sync.snapshot();
    uniforms.upload(style, 1);
    materials.applyStyle(uniforms, style);
    (frame as { tick: number }).tick++;
    sync.sync(frame);
  };
  return { world, sync, materials, run };
}

const MESH = { shape: "sphere", color: "coral", family: "vinyl" } as const;

Deno.test("Entities with the same key share one material; the role picks hull and blob", () => {
  const { world, sync, run } = setup();
  const a = world.spawn({ transform: {}, mesh: MESH, readability: { role: "player" } });
  const b = world.spawn({ transform: {}, mesh: MESH, readability: { role: "player" } });
  const prop = world.spawn({ transform: {}, mesh: MESH });
  run();
  assertStrictEquals(sync.slotOf(a.id)!.object.material, sync.slotOf(b.id)!.object.material);
  assert(sync.slotOf(prop.id)!.object.material !== sync.slotOf(a.id)!.object.material);
  assertEquals(sync.hulls.count, 2);
  assertEquals(sync.blobs.mesh.count, 2, "no blob for the environment prop");
});

Deno.test("a readability or styleOverride change re-keys the material and updates the hull", () => {
  const { world, sync, run } = setup();
  const npc = world.spawn({ transform: {}, mesh: MESH, readability: { role: "character" } });
  run();
  const before = sync.slotOf(npc.id)!.object.material;
  assertEquals(sync.hulls.count, 1);
  world.add(npc, "styleOverride", { outline: "never", tint: "sky-blue" });
  run();
  assert(sync.slotOf(npc.id)!.object.material !== before, "tint is part of the key");
  assertEquals(sync.hulls.count, 0, "outline: never removes the hull");
});

Deno.test("feelPose squashes the drawn object about its base", () => {
  const { world, sync, run } = setup();
  // feelPose is animation's Component; render only reads it by name, so it is untyped here.
  const hero = world.spawn({
    transform: { position: { x: 0, y: 1, z: 0 } },
    mesh: { ...MESH, size: { x: 1, y: 2, z: 1 } },
    feelPose: { scale: { x: 1.1, y: 0.82, z: 1.1 } },
  } as unknown as SpawnData);
  run();
  const slot = sync.slotOf(hero.id)!;
  // The squashed box (height 2 × 0.82) keeps its base at y = 0, so its center drops to 0.82.
  assertAlmostEquals(slot.object.position.y, 0.82, 1e-9);
  assertAlmostEquals(slot.baseY, 0, 1e-9);
});

Deno.test("an Entity with paperCutout is not drawn as a mesh", () => {
  const { world, sync, run } = setup();
  const card = world.spawn({ transform: {}, mesh: MESH, paperCutout: {} });
  run();
  assertEquals(sync.slotOf(card.id), undefined);
});
