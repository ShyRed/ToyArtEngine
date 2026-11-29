/**
 * Test support for the animator tests (not exported by mod.ts): the wind-up toy graph and mesh
 * meta of M04 §13.2 / §10.3, a stand-in Asset registry that serves documents and manifest entries
 * from memory (so the animator is tested without the registry runtime), a mover Component the
 * graphs source their params from, and a Simulation factory.
 *
 * @module
 */

import {
  type ComponentData,
  createSimulation,
  defineComponent,
  definePlugin,
  defineResource,
  field,
  type Plugin,
  type Simulation,
} from "@toyart/core";
import type {
  AssetChange,
  AssetHandle,
  AssetManifestEntry,
  AssetRegistry,
  MeshMeta,
} from "@toyart/assets";
import { createStylePlugin, type StyleSpec } from "@toyart/style";
import { animationPlugin } from "../animation_plugin.ts";
import type { AnimationGraphDocument } from "./animation_graph_document.ts";

/** The mesh meta of `mesh.char-windup-toy` (the §10.3 manifest example). */
export const WINDUP_MESH_META: MeshMeta = {
  bounds: { min: { x: -0.32, y: 0, z: -0.3 }, max: { x: 0.32, y: 1, z: 0.34 } },
  triangles: 6144,
  skinned: true,
  bones: ["root", "hips", "head", "key", "foot-l", "foot-r"],
  clips: {
    fall: { durationS: 0.8 },
    idle: { durationS: 2 },
    "jump-air": { durationS: 0.6 },
    land: { durationS: 0.3 },
    run: { durationS: 0.6 },
    walk: { durationS: 1 },
  },
  morphs: ["squash", "eyes-closed"],
  materials: [],
};

/** The wind-up toy graph of §13.2 with its params sourced from `source` (default characterState). */
export function windupGraph(source = "characterState"): AnimationGraphDocument {
  return {
    type: "animationGraph",
    formatVersion: 1,
    id: "anim.windup-toy",
    doc: "Locomotion blend by controller speed, jump and landing for the wind-up toy.",
    model: "mesh.char-windup-toy",
    params: {
      speed: { source: `${source}.velocity`, measure: "lengthXZ" },
      grounded: { kind: "boolean", source: `${source}.grounded`, default: true },
    },
    layers: [{
      name: "base",
      entry: "locomotion",
      states: {
        locomotion: {
          blend1d: {
            param: "speed",
            points: [
              { clip: "idle", at: 0 },
              { clip: "walk", at: 2, nativeSpeed: 2 },
              { clip: "run", at: 5, nativeSpeed: 5 },
            ],
          },
        },
        air: { clip: "jump-air" },
        fall: { clip: "fall" },
        land: { clip: "land", loop: false },
      },
      transitions: [
        { from: "locomotion", to: "air", when: [["grounded", "==", false]], fadeS: 0.1 },
        { from: "air", to: "land", when: [["grounded", "==", true]], fadeS: 0.05 },
        { from: "air", to: "fall", atEnd: true, fadeS: 0.2 },
        { from: "fall", to: "land", when: [["grounded", "==", true]], fadeS: 0.05 },
        { from: "land", to: "locomotion", atEnd: true, fadeS: 0.15 },
      ],
    }],
    events: [
      { clip: "walk", timeS: 0.25, name: "footstep" },
      { clip: "walk", timeS: 0.75, name: "footstep" },
      { clip: "run", timeS: 0.15, name: "footstep" },
      { clip: "run", timeS: 0.45, name: "footstep" },
    ],
    blink: { morph: "eyes-closed", intervalS: [2, 6], closedS: 0.12 },
  };
}

/** "animatorTestMover": what the test graphs source params from (a stand-in for characterState). */
export const AnimatorTestMover = defineComponent("animatorTestMover", {
  doc: "Test-only movement state the animator tests source graph params from.",
  fields: {
    velocity: field.vec3({ doc: "Velocity (m/s)." }),
    grounded: field.boolean({ default: true, doc: "On the ground." }),
    mode: field.enum(["normal", "hurt"], { default: "normal", doc: "Movement mode." }),
    lean: field.number({ default: 0, doc: "A plain number." }),
  },
});

/** "characterState" stand-in with the two fields the shipped wind-up graph reads. */
export const CharacterStateStandIn = defineComponent("characterState", {
  doc: "Test-only stand-in for the physics characterState (animation never imports physics).",
  fields: {
    velocity: field.vec3({ doc: "Velocity (m/s)." }),
    grounded: field.boolean({ default: true, doc: "On the ground." }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    animatorTestMover: ComponentData<typeof AnimatorTestMover>;
  }
}

/** A mutable stand-in handle (tests flip status, value and version). */
export interface FakeHandle extends AssetHandle<unknown> {
  status: AssetHandle["status"];
  value: unknown;
  version: number;
}

/** The in-memory registry: documents by ID, manifest entries by ID, and a change trigger. */
export interface FakeAssets {
  readonly registry: AssetRegistry;
  readonly handles: Map<string, FakeHandle>;
  /** Replace a document (hot reload): bumps its handle version and notifies listeners. */
  replaceDocument(doc: AnimationGraphDocument): void;
  /** Replace a mesh's meta and notify listeners. */
  replaceMesh(id: string, meta: MeshMeta): void;
}

/** A stand-in Asset registry serving `documents` and `meshes` (acquire is ready at once). */
export function createFakeAssets(
  documents: readonly AnimationGraphDocument[],
  meshes: Readonly<Record<string, MeshMeta>> = { "mesh.char-windup-toy": WINDUP_MESH_META },
): FakeAssets {
  const docs = new Map(documents.map((doc) => [doc.id, doc]));
  const entries = new Map<string, AssetManifestEntry>();
  const setMesh = (id: string, meta: MeshMeta) =>
    entries.set(id, {
      type: "mesh",
      file: `imported/${id}.glb`,
      hash: `sha256-${"0".repeat(64)}`,
      size: 1,
      deps: [],
      meta,
    });
  for (const [id, meta] of Object.entries(meshes)) setMesh(id, meta);
  const handles = new Map<string, FakeHandle>();
  const listeners = new Set<(change: AssetChange) => void>();
  const notify = (id: string) => {
    for (const listener of listeners) listener({ id, kind: "changed", hash: null });
  };
  const registry = {
    formats: { register: () => {}, has: () => true, list: () => [], get: () => undefined },
    entry: (id: string) => entries.get(id),
    has: (id: string) => docs.has(id) || entries.has(id),
    loadedDocument: (id: string) => docs.get(id),
    acquire(id: string): AssetHandle<unknown> {
      const existing = handles.get(id);
      if (existing !== undefined) return existing;
      const doc = docs.get(id);
      const handle: FakeHandle = {
        id,
        type: "animationGraph",
        status: doc === undefined ? "failed" : "ready",
        value: doc,
        error: undefined,
        version: 0,
        ready: Promise.resolve(doc),
        release() {
          handle.status = "released";
        },
      };
      handles.set(id, handle);
      return handle;
    },
    onChange(listener: (change: AssetChange) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as AssetRegistry;
  return {
    registry,
    handles,
    replaceDocument(doc) {
      docs.set(doc.id, doc);
      const handle = handles.get(doc.id);
      if (handle !== undefined) {
        handle.value = doc;
        handle.version += 1;
      }
      notify(doc.id);
    },
    replaceMesh(id, meta) {
      setMesh(id, meta);
      notify(id);
    },
  };
}

/** A Plugin registering the stand-in registry as Resource "assets". */
export function fakeAssetsPlugin(assets: FakeAssets): Plugin {
  return definePlugin({
    name: "assets",
    resources: [defineResource("assets", { doc: "Test stand-in.", create: () => assets.registry })],
  });
}

/** A Plugin registering the test Components (the mover and the characterState stand-in). */
export const animatorTestComponents: Plugin = definePlugin({
  name: "animatorTestComponents",
  components: [AnimatorTestMover, CharacterStateStandIn],
});

/** Options of {@link animatorSimulation}. */
export interface AnimatorSimulationOptions {
  readonly graphs?: readonly AnimationGraphDocument[];
  readonly plugins?: readonly Plugin[];
  /** The Game style; omitted = no style Plugin. */
  readonly style?: StyleSpec;
  readonly seed?: number;
}

/** A Simulation with the stand-in registry, the test Components and the animation Plugin. */
export function animatorSimulation(
  options: AnimatorSimulationOptions = {},
): { sim: Simulation; assets: FakeAssets } {
  const assets = createFakeAssets(options.graphs ?? [windupGraph("animatorTestMover")]);
  const sim = createSimulation({
    ...(options.seed === undefined ? {} : { seed: options.seed }),
    plugins: [
      ...(options.style === undefined ? [] : [createStylePlugin({ style: options.style })]),
      fakeAssetsPlugin(assets),
      animatorTestComponents,
      animationPlugin,
      ...(options.plugins ?? []),
    ],
  });
  return { sim, assets };
}
