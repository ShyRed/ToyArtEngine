/**
 * The M21 renderer members of one backend (M21 contract §5, §11.2, §12, §13): the environment
 * light, the Texture Bakes, the Grass Fields and the Impostors. Each comes from its own factory
 * seam (`environment/create_environment.ts`, `bakes/create_bakes.ts`, `grass/create_grass.ts`,
 * `impostors/create_impostors.ts`), which the streams that build them replace; the backend only
 * calls the lifecycle hooks below, so it does not change when a member gains behaviour.
 *
 * @module
 */

import type { WorkQueue, World } from "@toyart/core";
import type { QualitySettings } from "../quality.ts";
import type { RenderEnvironment } from "../environment.ts";
import type { TextureBakes } from "../bakes.ts";
import type { RenderGrass } from "../grass/grass_types.ts";
import type { RenderImpostors } from "../impostors/impostor_types.ts";
import type { RenderClock } from "./render_time.ts";
import type { ToyMaterialBakeHooks } from "./materials/toy_materials.ts";
import type { BackendParts } from "./backend_parts.ts";
import type { CameraPhysics } from "../render_plugin.ts";
import type {
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  ThreeModule,
  WebGPURenderer,
} from "./three_types.ts";
import { createBackendEnvironment } from "./environment/create_environment.ts";
import { createBackendBakes } from "./bakes/create_bakes.ts";
import { createBackendGrass } from "./grass/create_grass.ts";
import { createBackendImpostors } from "./impostors/create_impostors.ts";

/** What every member factory receives. */
export interface VisualMemberContext {
  readonly three: ThreeModule;
  readonly renderer: WebGPURenderer;
  readonly world: World;
  readonly scene: Scene;
  readonly backend: "webgpu" | "webgl2";
  /**
   * The adapter class (`renderer.adapter`); on `"swiftshader"` the Texture Bakes are capped at
   * `SOFTWARE_BAKE_MAX_PX` (`bakes/bake_budget.ts`). Absent: `"unknown"`.
   */
  readonly adapter?: "swiftshader" | "gpu" | "unknown";
  /** The Quality Preset in use (changes on a Quality switch). */
  readonly settings: () => QualitySettings;
  /** `renderer.time` (M21 §16). */
  readonly clock: RenderClock;
  /** The toy material cache, where the Texture Bakes install their binder (§11.2); absent in tests. */
  readonly materials?: { setBakeHooks(hooks: ToyMaterialBakeHooks | null): void };
  /** The backend's parts (sky, Frame style, post uniforms, particles; M21 stream L). */
  readonly parts: BackendParts;
  /**
   * The camera the Frame draws through (the editor's View Override when set), in render space
   * (world minus the Floating Origin); the members that plan by distance (Grass Fields,
   * Impostors, Shaft Cards) read its position.
   */
  readonly activeCamera: () => PerspectiveCamera | OrthographicCamera;
  /** Physics reads (ground heights below Grass Fields); absent in headless tests. Stream N. */
  readonly cameraPhysics?: CameraPhysics;
}

/** The lifecycle hooks every member has besides its public face. */
export interface VisualMemberHooks {
  /** A Quality switch applied `settings` (step 2 of the switch, before the new graphs build). */
  applyQuality(settings: QualitySettings): void;
  /** Once per drawn Frame, before the main render (`render.draw`). */
  beforeDraw(): void;
  dispose(): void;
}

/** `renderer.environment` with its backend hooks. */
export type BackendEnvironment = RenderEnvironment & VisualMemberHooks & {
  /**
   * A deterministic capture's view (§16): the SH probe, the weights and the light shafts (Shaft
   * Card placement, god-ray sun, mote inputs) from the capture's snapped camera and style; the
   * environment map keeps its regular-Frame trigger.
   */
  planView(): void;
};
/** `renderer.bakes` with its backend hooks. */
export type BackendBakes = TextureBakes & VisualMemberHooks & {
  /** The Level warm-up is done: cache-missed bakes render from the next drawn Frame on (§11.2). */
  startDeferred(): void;
  /** True while `whenIdle()` renders the remaining bakes at once. */
  readonly draining: boolean;
  /** The `texture-bakes` Work Queue (M24 §3.4); `whenIdle` drains (renders deferred bakes). */
  readonly workQueue: WorkQueue;
};
/** `renderer.grass` with its backend hooks. */
export type BackendGrass = RenderGrass & VisualMemberHooks & {
  /**
   * The Level warm-up's hidden Frames (§9.1 step 5): while on, the grass warm-up draws draw, so
   * both grass pipelines compile before play.
   */
  setWarmUp(warmUp: boolean): void;
  /**
   * A deterministic capture's settle step (§16): refreshes every field's ground heights at once
   * instead of one row per Frame, so repeated captures see the same heights.
   */
  settleHeights(): void;
  /** The `grass-heights` Work Queue (M24 §3.4); `whenIdle` drains ({@link settleHeights}). */
  readonly workQueue: WorkQueue;
};
/** `renderer.impostors` with its backend hooks. */
export type BackendImpostors = RenderImpostors & VisualMemberHooks & {
  /**
   * The Level warm-up (§9.1 step 1): asks the Generation Cache for every species whose meshes are
   * drawn now; resolves when all answered (misses are left to {@link bakePending}).
   */
  loadCached(): Promise<void>;
  /**
   * The Level warm-up (§9.1 step 2): bakes every species whose meshes are drawn now; returns how
   * many were baked.
   */
  bakePending(): number;
  /**
   * A deterministic capture's settle step (§16): every species whose meshes are drawn gets its
   * atlas now (cache answers awaited, misses baked), so none lands between two captures.
   */
  settle(): Promise<void>;
  /**
   * The Level warm-up's hidden Frames (§9.1 step 5): while on, every instance with a baked species
   * draws its card and its dithered mesh, so the card pipeline compiles before play.
   */
  setWarmUp(warmUp: boolean): void;
  /**
   * The `impostor-bakes` Work Queue (M24 §3.4); `whenIdle` drains ({@link settle}, inside the
   * recompile-guard exemption).
   */
  readonly workQueue: WorkQueue;
};

/** The four members of one backend. */
export interface VisualMembers {
  readonly environment: BackendEnvironment;
  readonly bakes: BackendBakes;
  readonly grass: BackendGrass;
  readonly impostors: BackendImpostors;
}

/** Creates the members through their factory seams. */
export function createVisualMembers(context: VisualMemberContext): VisualMembers {
  return {
    environment: createBackendEnvironment(context),
    bakes: createBackendBakes(context),
    grass: createBackendGrass(context),
    impostors: createBackendImpostors(context),
  };
}

/** Every member, in the order the backend runs their hooks. */
function each(members: VisualMembers): readonly VisualMemberHooks[] {
  return [members.environment, members.bakes, members.grass, members.impostors];
}

/** A Quality switch applied `settings`. */
export function applyVisualMembersQuality(members: VisualMembers, settings: QualitySettings): void {
  members.environment.applyQuality(settings);
  members.bakes.applyQuality(settings);
  members.grass.applyQuality(settings);
  members.impostors.applyQuality(settings);
}

/** Once per drawn Frame before the main render. Allocation-free. */
export function visualMembersBeforeDraw(members: VisualMembers): void {
  members.environment.beforeDraw();
  members.bakes.beforeDraw();
  members.grass.beforeDraw();
  members.impostors.beforeDraw();
}

/**
 * A deterministic capture's view (M21 §16): the members that plan by the camera (Grass Field
 * tiles and benders, Impostor fades, the environment's probe and light shafts) plan again from
 * the capture's snapped camera. Otherwise the capture drew the plan of the last regular Frame,
 * whose camera was still easing towards the one the capture snaps to, and two captures in a row
 * differed by the Frames drawn between them. The bakes and the environment map keep their
 * per-Frame work for regular Frames. Allocation-free.
 */
export function visualMembersPlanView(members: VisualMembers): void {
  members.environment.planView();
  members.grass.beforeDraw();
  members.impostors.beforeDraw();
}

/**
 * Since M21 (§9.1 step 2): resolves when the Texture Bakes have their Generation Cache answers
 * (hits resident, misses deferred to play: `TextureBakes.whenCached`) and the Impostor species
 * have theirs ({@link BackendImpostors.loadCached}). The Level warm-up awaits it before compiling,
 * then bakes the remaining Impostor atlases ({@link BackendImpostors.bakePending}) inside its
 * recompile-guard exemption.
 */
export async function visualMembersIdle(members: VisualMembers): Promise<void> {
  await members.bakes.whenCached();
  await members.impostors.loadCached();
}

/** Disposes every member. */
export function disposeVisualMembers(members: VisualMembers): void {
  for (const member of each(members)) member.dispose();
}
