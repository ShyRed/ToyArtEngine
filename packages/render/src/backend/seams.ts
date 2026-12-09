/**
 * Internal seams between the M03 render streams (M03 contract §17.2), fixed by stream 0 so streams
 * B, C and D can work in parallel. Not exported from `mod.ts`.
 *
 * Cross-stream calls go only through these interfaces: stream C's quality controller drives B's
 * light pool and hulls and D's particles and tufts through `LightPoolApi`, `HullsApi` and
 * `ParticleSystemApi`; B's toy graphs call D's `particleVertexStage` only through
 * {@link ParticleVertexStage}.
 *
 * @module
 */

import type { AdaptiveFrameSample } from "./quality/adaptive_quality.ts";
import type { MeshMeta } from "@toyart/assets";
import type { Vec3, World } from "@toyart/core";
import type { StyleState } from "@toyart/style";
import type { ReadabilityRole } from "../components/readability.ts";
import type { MaterialKeyParts } from "../materials/material_key.ts";
import type { QualityLevel } from "../quality.ts";
import type { ToySharedUniforms } from "./materials/toy_uniforms.ts";
import type { MeshSlot, SyncFrame } from "./render_sync_types.ts";
import type { Material, Object3D, RenderTarget, Scene, TslNode } from "./three_types.ts";
import type { AnimationClip } from "./three_types_skinning.ts";

/** A TSL node (the contract's `Node`). */
export type Node = TslNode;

/** What one render sync slot exposes to sync extensions (read-only). */
export type MeshSlotView = Readonly<MeshSlot>;

/** The post effects a Quality Preset's graph has (`renderInfo().effects`, M03 §12.5). */
export interface RenderEffectsInfo {
  readonly ao: boolean;
  readonly edgePass: boolean;
  readonly bloom: boolean;
  readonly dof: "lite" | "medium" | "high";
  readonly antialias: "fxaa" | "smaa" | "msaa4";
  readonly outline: "hull";
  readonly hullRoles: readonly string[];
  readonly shadowMapSize: number;
}

/** Stream B. The style uniforms of one backend (§6.6). */
export interface StyleUniformsApi {
  readonly shared: ToySharedUniforms; // the "toyartStyle" group's uniform nodes
  /** §6.6: lerp previous -> current by alpha, write values, no-op when unchanged. */
  upload(style: StyleState, alpha: number): void;
  /** The interpolated vector of this Frame (rigs, post params and hulls read it; never write). */
  readonly frameVector: Readonly<Float64Array>;
  readonly framePalette: Readonly<Float64Array>;
  /** Increments whenever upload wrote new values: consumers skip their writes while it is unchanged. */
  readonly revision: number;
}

/** Stream B. The toy material cache (§6.5). */
export interface ToyMaterialsApi {
  acquire(parts: MaterialKeyParts): Material;
  release(material: Material): void;
  applyStyle(uniforms: StyleUniformsApi, style: StyleState): void;
  setMaterialClass(materialClass: "lite" | "full"): void;
  readonly size: number;
}

/** Stream C. The post pipeline of the current Quality Preset (§8.1). */
export interface PostPipelineApi {
  render(): void; // to the canvas
  renderTo(target: RenderTarget, width: number, height: number): void; // capture
  setSize(width: number, height: number, pixelRatio: number): void;
  readonly effects: RenderEffectsInfo; // renderInfo().effects
  dispose(): void;
}

/** Stream C. Quality switches and the step-down monitor (§8.5, §8.7). */
export interface QualityControllerApi {
  readonly level: QualityLevel;
  readonly switching: boolean;
  request(level: QualityLevel): Promise<void>;
  /**
   * Called by render.quality each Frame with the Frame's timings (pending switch, Adaptive Quality;
   * M18 §8.3).
   */
  frame(sample: Readonly<AdaptiveFrameSample>): void;
}

/** Stream C. Render counters and the recompile guard (§8.6). */
export interface RenderCountersApi {
  readonly programs: number;
  readonly nodeBuilds: number;
  readonly pipelinesCreated: number;
  /** Since M21 (§9.2): render pipelines (WebGPU) or programs (WebGL2) alive now. */
  readonly pipelines: number;
  /** Since M21 (§9.2): pipelines created outside the exemption windows since the last warm-up. */
  readonly pipelinesSinceWarmUp: number;
  /** Since M21 (§9.2): a warm-up finished (`pipelinesSinceWarmUp` starts over). */
  markWarmedUp(): void;
  /** Opens the recompile-guard exemption (§8.6) for a Quality switch, a projection change, a
   *  prewarm or a capture warm-up; nested calls are counted. */
  beginQualitySwitch(): void;
  endQualitySwitch(): void;
}

/** Render sync extension for non-mesh renderables (cutouts) and per-Entity extras (hulls, blobs). */
export interface SyncExtension {
  readonly name: string;
  attach(world: World, scene: Scene): void;
  /** Called by render.sync for each Entity slot after the base object is placed. Allocation-free. */
  update(slot: MeshSlotView, frame: SyncFrame): void;
  detach(): void;
}

/** Stream B. The fixed light pool (§7.7). */
export interface LightPoolApi {
  /** Quality switch only (U8): recreate the pool with these slot counts. */
  resize(maxLocalLights: number, maxSpotLights: number): void;
  /** Each Frame: assign the nearest light Entities to slots; unused slots get intensity 0. */
  assign(frame: SyncFrame): void;
}

/** Stream B. Outline hulls (§7.1). */
export interface HullsApi {
  /** Quality switch only: add or remove hull meshes so exactly these roles have hulls. */
  setRoles(roles: readonly ReadabilityRole[]): void;
  /** Each Frame: write hull opacity and width uniforms from the Frame's Style Vector. */
  applyStyle(uniforms: StyleUniformsApi): void;
}

/** Stream D. Particles and felt tufts (§9.3, §9.4). */
export interface ParticleSystemApi {
  /** Quality switch only: resize the ring buffers (live records are dropped). */
  setCapacity(capacity: number, multiplier: number): void;
  /** Quality switch only: set every feltTufts instance count for this density multiplier. */
  setScatterDensity(scatterDensity: number): void;
  /** render.particles: read particleBurst events, step emitters per elapsed Tick, write records. */
  update(world: World, frame: SyncFrame): void;
}

/** Stream D, called by stream B's graph builder for the particle* kinds (§6.1). */
export type ParticleVertexStage = (params: { readonly tickTime: Node }) => {
  readonly positionNode: Node;
  readonly alive: Node;
};

/** Stream E (M04 §18.2). One loaded mesh Asset (the `mesh` loader's value). */
export interface ModelAsset {
  /** Morph attributes already de-interleaved; toyBindPosition and outlineNormal already added (§12.2). */
  readonly scene: Object3D;
  readonly skinned: boolean;
  readonly clips: ReadonlyMap<string, AnimationClip>;
  readonly boneNames: readonly string[];
  readonly morphNames: readonly string[];
  readonly bounds: { readonly min: Vec3; readonly max: Vec3 };
  readonly materials: MeshMeta["materials"];
}

/** Stream E (M04 §18.2). The engine-owned, allocation-free pose sampler of `render.skinning`. */
export interface PoseSamplerApi {
  /**
   * Bind a model instance once; returns a sampler slot id. Collects every SkinnedMesh primitive of
   * the instance (they share one Skeleton) and, per morph name of `morphNames`, every
   * (morphTargetInfluences array, index) pair, so morph writes reach every primitive.
   */
  bind(instance: Object3D, asset: ModelAsset, morphNames: readonly string[]): number;
  /** Sample and blend rows into the bound instance (allocation-free). */
  apply(
    slot: number,
    rows: ArrayLike<number>, /* 4 floats per row: clipIndex, time, weight, layer */
    rowCount: number,
    morphs: ArrayLike<number>, /* procedural weights indexed like CompiledGraph.morphNames */
    masks: readonly (readonly string[] | null)[],
    additive: readonly boolean[],
  ): void;
  unbind(slot: number): void;
}
