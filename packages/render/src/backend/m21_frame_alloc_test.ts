/**
 * PERF-05 allocation gates for the M21 per-Frame render work that `sh_probe_alloc_test.ts`,
 * `grass_alloc_test.ts` and `face_expression_alloc_test.ts` do not cover (M21 contract I7): the
 * Impostor fade (`ImpostorRenderer.frame` with its card batches and the per-mesh fade writes), the
 * contact shadow update (`BlobShadows.update` with the contact-AO decals of `ContactAo`) and the
 * Shaft Cards (`ShaftCards.update`) allocate nothing per Frame with a steady set of owners, props
 * and cards. Runs only under `deno test --v8-flags=--expose-gc` (`deno task test:alloc`).
 *
 * @module
 */

import { assert } from "@std/assert";
import { definePlugin, type EntityId, vec3 } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { ShaftCard } from "../components/shaft_card.ts";
import { styleFixture } from "../materials/style_state_fixture.ts";
import { qualitySettings } from "../quality.ts";
import { generatedBench } from "./generated/generated_test_kit.ts";
import { atlasSize } from "./impostors/impostor_atlas.ts";
import { encodeImpostorEntry, ImpostorAtlasStore } from "./impostors/impostor_cache.ts";
import { ImpostorRenderer } from "./impostors/impostor_renderer.ts";
import { renderableSimulation, scene, three } from "./particles/renderable_test_kit.ts";
import type { MeshSlot, SyncFrame } from "./render_sync_types.ts";
import { ShaftCards } from "./shafts/shaft_cards.ts";
import { BlobShadows } from "./shadows/blob_shadows.ts";
import { StyleUniforms } from "./style_uniforms.ts";
import type { GenerationCache } from "@toyart/procgen";

/** Long enough for the optimizing tier (the mid tier boxes some doubles). */
const WARM_UP = 20_000;

Deno.test({
  name: "ImpostorRenderer.frame (Impostor fade and card batches) does not allocate per Frame",
  ignore: !canMeasureAllocation,
  async fn() {
    const settings = qualitySettings("high");
    const viewSize = settings.impostorViewSize;
    const edge = atlasSize(viewSize);
    const bytes = encodeImpostorEntry({
      viewSize,
      offset: { x: 0, y: 2, z: 0 },
      radius: 2,
      pixels: new Uint8Array(edge * edge * 4),
    });
    // Every species is a cache hit, so the Frames bake nothing (the GPU bake is not per Frame).
    const cache = { get: () => Promise.resolve(bytes), put: () => Promise.resolve() };
    const store = new ImpostorAtlasStore(Promise.resolve(cache as unknown as GenerationCache));
    const bench = generatedBench("high");
    const world = bench.sim.world;
    const impostors = new ImpostorRenderer(three, null, bench.scene, world, {
      settings,
      backend: "webgl2",
      store,
      owners: bench.content.drawables.owners,
    });
    impostors.start();
    // Trees from 10 m to 80 m: meshes, cards and both inside the fade band as the camera moves.
    for (let i = 0; i < 24; i++) {
      world.spawn({
        transform: { position: { x: 10 + i * 3, y: 0, z: (i & 3) * 4 } },
        recipe: { recipe: i % 2 === 0 ? "tree.layered-oak" : "bush.clump", seed: 1 + (i & 1) },
      });
    }
    await bench.settle();
    await impostors.loadCached();
    const camera = { x: 0, y: 2, z: 0 };
    impostors.frame(camera);
    assert(impostors.stats.instances > 0, "some trees draw as cards");
    let step = 0;
    await assertNoAllocation({
      label: "ImpostorRenderer.frame",
      warmUp: WARM_UP,
      iterations: 2_000,
      iteration: () => {
        step = (step + 1) & 31;
        camera.x = step - 16; // integer steps: a fractional write would box in the harness
        impostors.frame(camera);
      },
    });
    impostors.dispose();
    bench.content.dispose();
  },
});

/** A drawn slot of `role` at (x, 0, z) on Entity `id`, with `contactShadow` when given. */
function blobSlot(
  id: number,
  role: MeshSlot["role"],
  x: number,
  z: number,
  contactShadow?: Record<string, unknown>,
): MeshSlot {
  return {
    id: id as EntityId,
    object: { visible: true, quaternion: { x: 0, y: 0.38268343, z: 0, w: 0.92387953 } },
    worldPosition: vec3.create(x, 0.5, z),
    role,
    blobShadow: "auto",
    baseY: 0,
    footprintX: 1,
    footprintZ: 0.5,
    groundY: Number.NaN,
    feelX: 1,
    feelY: 1,
    feelZ: 1,
    entity: contactShadow === undefined ? { id } : {
      id,
      contactShadow: { shape: "auto", scale: { x: 1, y: 1 }, ao: true, aoStrength: 0.6 },
    },
  } as unknown as MeshSlot;
}

Deno.test({
  name: "BlobShadows.update (blob shapes and contact-AO decals) does not allocate per Frame",
  ignore: !canMeasureAllocation,
  async fn() {
    // The real three.js objects (no GPU): the recording stand-in's Proxy attributes allocate.
    const uniforms = new StyleUniforms(three);
    const { style } = styleFixture("diorama");
    uniforms.upload(style, 1);
    const blobs = new BlobShadows(three, uniforms.shared, {
      hasFloorChannel: true,
      cameraPhysics: {
        castSphere: () => null,
        grounded: (id) => (id < 10 ? true : undefined),
        groundY: (id) => (id < 10 ? 0 : undefined),
        groundBelow: () => 0,
      },
    });
    const frame = {
      style,
      uniforms,
      alpha: 1,
      tick: 0,
      origin: vec3.create(),
    } as unknown as SyncFrame;
    const slots: MeshSlot[] = [];
    for (let i = 0; i < 4; i++) slots.push(blobSlot(i, "character", i * 2, 0));
    for (let i = 0; i < 8; i++) slots.push(blobSlot(100 + i, "collectible", i, 3));
    // Static props with contact-AO decals, placed once (a still prop is never placed again).
    for (let i = 0; i < 16; i++) slots.push(blobSlot(200 + i, "environment", i, 6, {}));
    const moving = slots[0]; // a character walks and squashes: its blob changes every Frame
    blobs.update(slots, frame);
    assert(blobs.mesh.count > 0, "blobs and decals drawn");
    let step = 0;
    await assertNoAllocation({
      label: "BlobShadows.update",
      warmUp: WARM_UP,
      iterations: 2_000,
      iteration: () => {
        step = (step + 1) & 15;
        moving.worldPosition.x = step;
        moving.feelY = step < 8 ? 1 : 0.75;
        blobs.update(slots, frame);
      },
    });
  },
});

Deno.test({
  name: "ShaftCards.update does not allocate per Frame",
  ignore: !canMeasureAllocation,
  async fn() {
    const sim = renderableSimulation([
      definePlugin({
        name: "shaftCardAlloc",
        doc: "The shaftCard Component.",
        components: [ShaftCard],
      }),
    ]);
    const cards = new ShaftCards(three, sim.world, scene());
    for (let i = 0; i < 12; i++) {
      sim.world.spawn({
        transform: { position: { x: i * 2, y: 0, z: i & 3 } },
        shaftCard: { alignToLight: i % 2 === 0, strength: 0.5 },
      });
    }
    const frame = {
      cards: true,
      toLight: { x: 0.3, y: 0.9, z: 0.3 },
      camera: { x: 0, y: 2, z: 20 },
      origin: { x: 0, y: 0, z: 0 },
    };
    cards.update(frame);
    assert(cards.count === 12, "every card drawn");
    let step = 0;
    await assertNoAllocation({
      label: "ShaftCards.update",
      warmUp: WARM_UP,
      iterations: 2_000,
      iteration: () => {
        step = (step + 1) & 31;
        frame.camera.x = step - 16;
        cards.update(frame);
      },
    });
    cards.dispose();
  },
});
