/**
 * Test-only (never imported by `mod.ts`): a headless render sync over the real `three/webgpu`
 * module with an Asset registry (the assets Plugin over an in-memory source and a manifest
 * document), a stand-in `mesh` loader returning the wind-up toy fixture, and test copies of the
 * animation Components render reads by name (`feelPose`, `animator`, `animatorPose`).
 *
 * @module
 */

import {
  type AssetManifestDocument,
  type AssetManifestEntry,
  type AssetRegistry,
  createAssetsPlugin,
} from "@toyart/assets";
import {
  createSimulation,
  defineComponent,
  definePlugin,
  defineResource,
  field,
  type Plugin,
  type Simulation,
  vec3,
} from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { qualitySettings } from "../../quality.ts";
import { createRenderPlugin } from "../../render_plugin.ts";
import type { LoadedModelAsset } from "../assets/model_asset.ts";
import { GeometryCache } from "../geometry_cache.ts";
import { ToyMaterials } from "../materials/toy_materials.ts";
import { RenderSync } from "../render_sync.ts";
import type { SyncFrame } from "../render_sync_types.ts";
import type { CompiledGraphView } from "./model_slot.ts";
import { StyleUniforms } from "../style_uniforms.ts";
import { fixtureEntry, loadFixtureAsset, rawFixtureBounds, three } from "./model_test_kit.ts";

export { three };

/** Test copy of animation's `feelPose` (render reads it by name only). */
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

/** Test copy of `animator` (render reads only `graph`, by name). */
const AnimatorStandIn = defineComponent("animator", {
  doc: "Test-only copy of the animator graph field.",
  visual: true,
  fields: { graph: field.string({ maxLength: 64 }) },
});

/** Test copy of the `animatorPose` fields render reads. */
const AnimatorPoseStandIn = defineComponent("animatorPose", {
  doc: "Test-only copy of the animatorPose fields render reads.",
  visual: true,
  fields: {
    poses: field.list(
      field.object({
        clip: field.string({ maxLength: 48 }),
        time: field.number(),
        weight: field.number(),
        layer: field.integer(),
      }),
      { maxLength: 8 },
    ),
    morphs: field.record(field.number()),
    stepFps: field.integer(),
    holdTransform: field.boolean(),
    steppedAtTick: field.integer({ default: -1 }),
  },
});

/** An in-memory Asset source; `delayMs` delays every fetch. */
export interface TestSource {
  readonly description: string;
  delayMs: number;
  fetch(file: string): Promise<ArrayBuffer>;
}

/** What {@link modelSyncSetup} returns. */
export interface ModelSyncSetup {
  readonly simulation: Simulation;
  readonly sync: RenderSync;
  readonly assets: AssetRegistry;
  readonly source: TestSource;
  readonly frame: SyncFrame;
  /** The loader's next load throws this message (once). */
  failNextLoad(message: string): void;
  /** One Tick, the snapshot, then a Frame at `alpha` (render.sync and render.skinning). */
  run(alpha?: number): void;
  /** A Frame without a Tick. */
  frameOnly(alpha: number): void;
  /** Waits for pending loads. */
  settle(): Promise<void>;
}

/** The toy's manifest entry. */
export async function toyEntry(): Promise<AssetManifestEntry> {
  return fixtureEntry(await rawFixtureBounds());
}

/** A headless render sync over the toy fixture (see the module doc). */
export async function modelSyncSetup(
  entries?: Record<string, AssetManifestEntry>,
  graphs: Record<string, CompiledGraphView> = {},
  plugins: readonly Plugin[] = [],
): Promise<ModelSyncSetup> {
  entries ??= { "mesh.char-windup-toy": await toyEntry() };
  const source: TestSource = {
    description: "memory",
    delayMs: 0,
    async fetch() {
      if (source.delayMs > 0) await new Promise((r) => setTimeout(r, source.delayMs));
      return new ArrayBuffer(8);
    },
  };
  const manifest: AssetManifestDocument = {
    type: "assetManifest",
    formatVersion: 3,
    importer: 1,
    assets: entries,
  };
  const animationStandIn = definePlugin({
    name: "animationStandIn",
    doc: "Test-only animation Components and the animationGraphs Resource render reads by name.",
    components: [FeelPose, AnimatorStandIn, AnimatorPoseStandIn],
    resources: [
      defineResource("animationGraphs", {
        doc: "Test-only compiled graphs by Asset ID.",
        create: () => ({ get: (id: string) => graphs[id] }),
      }),
    ],
  });
  const simulation = createSimulation({
    plugins: [
      createStylePlugin({ style: "diorama" }),
      createRenderPlugin({ mode: "headless" }),
      createAssetsPlugin({ manifest, source, verifyHashes: false }),
      animationStandIn,
      ...plugins,
    ],
  });
  const world = simulation.world;
  const assets = world.resource("assets");
  let failure: string | null = null;
  let pending: Promise<unknown> = Promise.resolve();
  assets.registerLoader({
    type: "mesh",
    load: () => {
      const message = failure;
      failure = null;
      const loading = message === null
        ? loadFixtureAsset().then((value) => ({ value, gpuBytes: value.gpuBytes }))
        : Promise.reject(new Error(message));
      pending = loading.catch(() => {});
      return loading as Promise<{ value: LoadedModelAsset; gpuBytes: number }>;
    },
    dispose: () => {},
  });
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
  const frameOnly = (alpha: number) => {
    (frame as { alpha: number }).alpha = alpha;
    uniforms.upload(style, alpha);
    materials.applyStyle(uniforms, style);
    sync.sync(frame);
    sync.sample(frame);
  };
  return {
    simulation,
    sync,
    assets,
    source,
    frame,
    failNextLoad: (message) => failure = message,
    run(alpha = 1) {
      simulation.step(1);
      sync.snapshot();
      (frame as { tick: number }).tick++;
      frameOnly(alpha);
    },
    frameOnly,
    async settle() {
      for (let i = 0; i < 5; i++) {
        await pending;
        await new Promise((r) => setTimeout(r, Math.max(source.delayMs, 0) + 5));
      }
    },
  };
}
