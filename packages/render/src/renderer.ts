/**
 * The Renderer handle (REN-01, REN-27; M03 contract §8.3): backend, canvas, stats, capture and
 * Quality Presets. Its types stay three-free; three.js objects behind it are derived state.
 *
 * @module
 */

import type { ComponentData, Entity, Vec3 } from "@toyart/core";
import type { Mesh } from "./components/mesh.ts";
import type { QualityLevel } from "./quality.ts";
import type { GeneratedContentStats } from "./backend/generated/generated_types.ts";
import type { RenderAccessibility } from "./accessibility.ts";
import type { AnimationLodSettings } from "./animation_lod.ts";
import type { DynamicResolution } from "./dynamic_resolution.ts";
import type { FlashStats, ScreenFlashOptions } from "./flash.ts";
import type { RenderTime } from "./render_time.ts";
import type { RenderEnvironment } from "./environment.ts";
import type { TextureBakes } from "./bakes.ts";
import type { RenderGrass } from "./grass/grass_types.ts";
import type { OwnerBatchStats, RenderImpostors } from "./impostors/impostor_types.ts";
import type { RenderPassReport } from "./render_passes.ts";
import type { LevelWarmUpTimings } from "./pipeline_warm_up.ts";

export type { GeneratedContentStats } from "./backend/generated/generated_types.ts";

/** Which backend to use: "auto" lets three.js fall back from WebGPU to WebGL2. */
export type RendererPreference = "auto" | "webgpu" | "webgl2";
/** Per-Frame render statistics. */
export interface RenderStats {
  readonly fps: number;
  readonly frameMs: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly objects: number;
  /** Live GPU shader stages (renderer.info.memory.programs; net). */
  readonly programs: number;
  /** Node builds since start (renderer.debug.onNodeBuilderCreated); cumulative. */
  readonly nodeBuilds: number;
  /** Render + compute pipelines created since start (backend wrappers); cumulative. */
  readonly pipelinesCreated: number;
  /** Live toy materials (cache entries with references). */
  readonly materials: number;
  /**
   * Since M11 (§11.7): generated content: instanced batches, instances held and drawn after decor
   * density, Static Batch draws, render's pending jobs and applied results. All 0 without
   * generated content.
   */
  readonly generated: GeneratedContentStats;
  /**
   * Since M18 (§5.3): GPU ms per Frame from timestamp queries (0.5 s mean) while profiling or the
   * Adaptive Quality probe runs; null without `timestamp-query` (WebGL2 included) or otherwise.
   */
  readonly gpuMs: number | null;
  /** Since M18 (§5.3): the effective resolution scale, min(resolutionScale, dynamic scale). */
  readonly scale: number;
  /** Since M21 (§9.2): render pipelines (WebGPU) or programs (WebGL2) alive now. */
  readonly pipelines: number;
  /** Since M21 (§9.2): pipelines created after the last warm-up; > 0 in play means a compile hitch risk. */
  readonly pipelinesSinceWarmUp: number;
  /** Since M24 (§4.1): the last worked Frame's per-pass breakdown (PERF-17). */
  readonly passes: RenderPassReport;
  /**
   * Since M23 (§4.7): the Owner Batches of Impostor owners (batches alive, owners with instances,
   * owners drawn as their mesh). All 0 without Impostor owners.
   */
  readonly owners: OwnerBatchStats;
}
/** Size and mode of a capture. */
export interface CaptureOptions {
  /** Capture size in pixels (default: the canvas drawing-buffer size). Every pass renders at this
   *  size through a capture canvas target (§11.6), independent of canvas size and device pixel ratio. */
  readonly width?: number;
  readonly height?: number;
  /** Include debug draw (default false: captures show what players see, U9). */
  readonly debug?: boolean;
  /** Deterministic capture mode (§11.6); default false. QA-04 always sets it. */
  readonly deterministic?: boolean;
  /**
   * Since M08 (§6.3): include the editor's derived state (the selection outline). Default true;
   * `false` captures what the Game shows without the editor highlight.
   */
  readonly editor?: boolean;
}

/** Since M08 (§6.1): the `mesh.layer` values (culling classes) picking can be limited to. */
export type MeshLayer = ComponentData<typeof Mesh>["layer"];

/** Options of `renderer.pick` and `renderer.pickRect` (M08 §6.1). */
export interface PickOptions {
  /** Mesh layers to consider (default: every layer drawn in this Frame). */
  readonly layers?: readonly MeshLayer[];
  /** Skip an Entity (for example the dragged ones). */
  readonly ignore?: (entity: Entity) => boolean;
}

/** The closest Entity under a canvas point (M08 §6.1). */
export interface PickHit {
  readonly entity: Entity;
  /** World-space hit point (absolute, not origin-relative). */
  readonly point: Vec3;
  /** Unit World-space surface normal at the hit. */
  readonly normal: Vec3;
  /** Metres from the ray origin (the near plane under the point). */
  readonly distance: number;
}

/** A rectangle in CSS px of the canvas (top-left origin). */
export interface ScreenRectLike {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A World-space ray written in place (`renderer.screenRay`). */
export interface MutableRay {
  origin: { x: number; y: number; z: number };
  direction: { x: number; y: number; z: number };
}

/** A camera pose render draws through instead of the used camera (M08 §8.1, the editor camera). */
export interface ViewOverride {
  /** Absolute World Position. */
  readonly position: Vec3;
  /** Core yaw convention: 0 looks toward −Z, positive turns counterclockwise seen from above. */
  readonly yawDeg: number;
  /** Angle of the view direction below the horizon (90 looks straight down). */
  readonly pitchDeg: number;
  readonly projection: "perspective" | "orthographic";
  /** Vertical field of view (perspective). */
  readonly fovDeg: number;
  /** Visible height in metres (orthographic). */
  readonly orthoHeight: number;
  readonly near: number;
  readonly far: number;
}

/**
 * What `renderer.thumbnail` draws (M08 §14.3): a mesh Asset or a Prefab, by Asset ID; since M22
 * (§10) also a Recipe (by name) at a seed and a Toy Figure of an archetype at a seed, both
 * generated through the Generation Pool.
 */
export type ThumbnailTarget =
  | { readonly mesh: string }
  | { readonly prefab: string }
  | { readonly recipe: string; readonly seed: number }
  | { readonly toyFigure: { archetype: "humanoid" | "critter"; seed: number } };
/** Raw pixels of a capture. */
export interface CapturedPixels {
  readonly width: number;
  readonly height: number;
  /** RGBA8, top row first. */
  readonly rgba: Uint8Array;
}

/** Screen rectangle in pixels of a capture of the given size, top-left origin. */
export interface ScreenRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A projected point (M05 §7.1): CSS px from the canvas's top-left, depth 0..1 (near..far). */
export interface ProjectedPoint {
  x: number;
  y: number;
  depth: number;
}

/** The post effects the current Quality Preset's graph actually has (`renderInfo().effects`, §12.5). */
export interface RenderEffects {
  readonly ao: boolean;
  /** False on `high` too while the graph was built without the edge ink stage. */
  readonly edgePass: boolean;
  readonly bloom: boolean;
  readonly dof: "lite" | "medium" | "high";
  /**
   * Since M21 (§7): "smaa" where the backend has no multisampled scene pass (medium on WebGL2),
   * "fxaa" on `low`.
   */
  readonly antialias: "fxaa" | "smaa" | "msaa4";
  readonly outline: "hull";
  readonly hullRoles: readonly string[];
  readonly shadowMapSize: number;
}

/** game.renderer (BrowserGame only). three.js objects behind it are derived state. */
export interface Renderer {
  /** "none" until start() finished creating the backend. */
  readonly backend: "webgpu" | "webgl2" | "none";
  /** The canvas render created inside the container; null until start(). Input attaches pointer events to it. */
  readonly canvas: HTMLCanvasElement | null;
  /** Updated every Frame by render.draw; fps and frameMs are means over the last 0.5 s. */
  readonly stats: Readonly<RenderStats>;
  /**
   * Render the current state once at a fixed size and return a PNG (REN-27). Before start: TAE2002.
   * Defined as `encodePng(await this.capturePixels(options))`, so automation exercises the same path.
   */
  capture(options?: CaptureOptions): Promise<Blob>;
  /** Same render, raw pixels (automation stats, QA-04). */
  capturePixels(options?: CaptureOptions): Promise<CapturedPixels>;
  /** Debug only: the derived Object3D (typed unknown so render's public types stay three-free). Never write to it. */
  objectOf(entity: Entity): unknown;
  /**
   * Multiplies screen shake (offset and roll) and the zoom punch. Default 1, or 0 when
   * prefers-reduced-motion is set when the render Plugin is created (createGame). Accessibility
   * setting; a Game may change it at any time.
   */
  shakeScale: number;
  /**
   * Multiplies the device pixel ratio after the Quality Preset's `pixelRatioCap` (M16 §17.4):
   * 0.5–1 in steps of 0.05 (other values are snapped and clamped), default 1. A change applies on
   * the next Frame by resizing the drawing buffer; the renderer is not re-created. The settings
   * applier sets it from `graphics.resolutionScale`.
   */
  resolutionScale: number;
  /**
   * Adapter class, the source of the baseline key (§13.3): "swiftshader" when the WebGL2
   * UNMASKED_RENDERER_WEBGL string (WEBGL_debug_renderer_info) or the WebGPU adapter info
   * (vendor, architecture, description) names a software rasterizer: "SwiftShader", or Mesa's
   * "llvmpipe", "lavapipe" or "softpipe" (case-insensitive); "gpu" when it is reported
   * and does not, "unknown" when nothing is reported. Fixed after start().
   */
  readonly adapter: "swiftshader" | "gpu" | "unknown";
  /** The last <= 600 Frame durations in ms, oldest first (a copy; allocates; not for per-Frame use). */
  frameTimes(): number[];
  /**
   * Projected screen rectangle of an Entity's render object (mesh or Paper Cutout world bounds, 8
   * corners through the Used Camera at width/height aspect, clamped to the image; a model group
   * such as a Toy Figure spans the union of its meshes), or null when it has none or is behind
   * the camera. Uses the same camera state as a deterministic capture.
   */
  screenRect(entity: Entity, width: number, height: number): ScreenRect | null;
  /**
   * Projects the Entity's rendered transform (its render object's alpha-interpolated,
   * Floating-Origin-relative position) plus `offset` (meters, world axes) through the camera of
   * the last drawn Frame into `out` (CSS px of the canvas, depth 0..1). False when the Entity has no
   * render object, nothing was drawn yet or the point is behind the camera. Allocation-free.
   * Optional (since M05) so Renderer test doubles written before M05 stay valid; the browser render
   * Plugin's Renderer always has it.
   */
  projectEntity?(entity: Entity, offset: Readonly<Vec3>, out: ProjectedPoint): boolean;
  /**
   * Projects an absolute World Position (Floating-Origin aware) through the camera of the last
   * drawn Frame into `out`; false before the first Frame or behind the camera. Allocation-free.
   * Optional like {@link projectEntity}.
   */
  projectPoint?(position: Readonly<Vec3>, out: ProjectedPoint): boolean;
  /**
   * Since M05 (DEV-20): every toy material and outline hull draws as wireframe, without a Quality
   * switch. Optional like {@link projectEntity}.
   */
  readonly wireframe?: boolean;
  /** Sets {@link wireframe} (before start: applied when the backend starts). */
  setWireframe?(on: boolean): void;
  /** The Quality Preset in use; "low" until start() resolved the configured one. */
  readonly quality: QualityLevel;
  /** True while a Quality switch is compiling. */
  readonly qualitySwitching: boolean;
  /** The current post graph's effects; null until start() created the backend. */
  readonly effects: RenderEffects | null;
  /** Switch at the next Frame boundary; resolves when the new graphs are compiled and shown.
   *  Unknown level: TAE2009 (thrown). Compile failure: TAE2008 (logged), previous preset restored,
   *  promise rejects. Same level: resolves at once. A newer call supersedes a pending one. */
  setQuality(level: QualityLevel): Promise<void>;
  /** The step-down monitor (§8.7). Default true when createGame({ quality: "auto" }). */
  autoQuality: boolean;
  /** Pre-compile the current scene through the pipeline's scene pass (scenePass.compileAsync) and
   *  render once off screen (§8.5 steps 4–5); engine calls it after Level loads. Builds inside are
   *  exempt from the recompile guard. Since M23 (§8.3) the browser renderer resolves to the
   *  split of its Level warm-up (compile, hidden Frames, present) for the load report; other
   *  renderers resolve to nothing. */
  prewarm(): Promise<LevelWarmUpTimings | void>;
  /**
   * glTF model slots by what they draw (M04 §12.7, `renderInfo().models`): static and skinned
   * models, checker toy blocks of missing Assets, and slots still loading (blob shadow only). All 0
   * until start(). The browser render Plugin's Renderer always has it; optional so Renderer test
   * doubles written before M04 stay valid.
   */
  readonly models?: {
    readonly static: number;
    readonly skinned: number;
    readonly placeholders: number;
    readonly loading: number;
    /** Since M18 (§10): skinned Entities sampled in the last Frame (Animation LOD). */
    readonly skinnedSampled: number;
  };

  // Since M18 (§8–§10, §13): adaptive resolution, device loss, Animation LOD, accessibility knobs
  // and Screen Flashes.

  /** Dynamic resolution below `resolutionScale` (§8.1); the settings applier sets `enabled`. */
  readonly dynamicResolution: DynamicResolution;
  /** Device losses since start, recovered or not (§9.1). */
  readonly deviceLosses: number;
  /** True from a device loss until the first Frame drawn by the new backend (§9.1). */
  readonly recovering: boolean;
  /** Animation LOD of skinned models (§10). */
  readonly animationLod: AnimationLodSettings;
  /** Accessibility knobs (§13.1); values clamped where read; uniform writes only. */
  readonly accessibility: RenderAccessibility;
  /**
   * Full-screen flash overlay (§13.7). False when the Flash Limiter refused it (more than
   * FLASH_LIMIT_PER_SECOND onsets in 1 s).
   */
  flash(options?: ScreenFlashOptions): boolean;
  /** What the Flash Limiter and the Luminance Guard counted (§13.7). */
  readonly flashStats: FlashStats;

  // Since M21 (§5, §11.2, §12.2, §13, §16): the render clock and the visual fidelity members.
  // Before start() they are inert (no environment probe, no bakes, no grass, no Impostors).

  /** The one clock every shader time input reads; `freeze` pins it (frozen-time captures). */
  readonly time: RenderTime;
  /** Image-based light from the resolved sky and Lighting Mood (§5). */
  readonly environment: RenderEnvironment;
  /** GPU Texture Bakes of the current Level (§11.2). */
  readonly bakes: TextureBakes;
  /** The Grass Fields of the current Level; `stats` reports the last Frame (§12.2). */
  readonly grass: RenderGrass;
  /** The Impostors of the current Level (§13). */
  readonly impostors: RenderImpostors;
  /**
   * Since M18: the engine's internal seams (target fps, profiler, `__toyart.loseDevice()`, fatal
   * recovery errors). Browser render Plugins only; Games never call them.
   */
  readonly engineSeams?: RendererEngineSeams;

  // Since M08 (§6, §8.1, §14.3, §15.3): editor seams, usable by gameplay too (click-to-move).
  // Optional because Renderer test doubles and backend "none" lack them; the browser render
  // Plugin's Renderer always has them.

  /**
   * Closest Entity under a canvas point (CSS px from the canvas' top-left), through the view of
   * the last drawn Frame (the View Override when set). Outline hulls, the selection outline, debug
   * lines and editor-hidden or editor-locked Entities are never hit; a child mesh maps to its
   * owning Entity. Null before the first Frame or when nothing is hit.
   */
  pick?(x: number, y: number, options?: PickOptions): PickHit | null;
  /** Entities whose projected bounds intersect the rectangle (CSS px), nearest first. */
  pickRect?(rect: ScreenRectLike, options?: PickOptions): readonly Entity[];
  /** World-space ray through a canvas point; false before the first Frame. Allocation-free. */
  screenRay?(x: number, y: number, out: MutableRay): boolean;
  /** Editor highlight (2 px accent outline); replaces the previous set; [] clears (§6.3). */
  setSelectionOutline?(entities: readonly Entity[]): void;
  /** Draws through `view` instead of the used camera while set; null returns to the game camera. */
  setViewOverride?(view: ViewOverride | null): void;
  /** The view of the last drawn Frame (the game camera or the override); null before it. */
  currentView?(): ViewOverride | null;
  /** Entities not drawn and not pickable while set (editor hide); [] clears. */
  setEditorHidden?(entities: readonly Entity[]): void;
  /** Entities drawn but not pickable while set (editor lock); [] clears. */
  setEditorLocked?(entities: readonly Entity[]): void;
  /**
   * A PNG data URL of a mesh Asset or a Prefab rendered alone (three-quarter view, Style lighting),
   * `size` × `size` px (default 96). At most one renders at a time; later calls queue.
   */
  thumbnail?(target: ThumbnailTarget, size?: number): Promise<string>;
  /**
   * Since M22 (§15.2): a PNG data URL of the head and shoulders of the Entity's generated Toy
   * Figure (rest pose, Style lighting), `size` × `size` px (default 256), through the thumbnail
   * renderer. Fails with TAE2005 while the figure is not generated yet. `game.figures.portrait`
   * caches the result.
   */
  portrait?(entity: Entity, size?: number): Promise<string>;
}

/**
 * The browser Renderer's internal engine seams (M18; not for Games). Implementation note (render):
 * §5.3, §7, §8.2, §9.2 and §9.4 say what the engine feeds render and asks of it without fixing a
 * member for it, so these live here, optional like the M08 seams (the §13.7 readback switch too).
 */
export interface RendererEngineSeams {
  /**
   * §7, §8.2: the frame rate the loop aims at now (`game.frameRate.state.targetFps`); dynamic
   * resolution and Adaptive Quality judge frame intervals against `1000 / fps`. Default 60.
   * `relaxed` is true while the target is lowered for a pause, lost focus or idle Edit Mode
   * (reason `paused`, `unfocused` or `idle`); Adaptive Quality does not step up then (§8.3).
   */
  setTargetFps(fps: number, relaxed?: boolean): void;
  /**
   * §5.3: the Simulation profiler; while it is enabled the renderer resolves GPU timestamps and
   * reports each Frame's GPU ms to `recordGpuMs`. Null detaches it.
   */
  setProfiler(profiler: { readonly enabled: boolean; recordGpuMs(ms: number): void } | null): void;
  /**
   * §9.4 (`__toyart.loseDevice()`): loses the device or context on purpose and resolves when the
   * restore finished (`restored` true), failed, or timed out after 10 s; `ms` counts from the loss.
   */
  simulateDeviceLoss(): Promise<{ readonly restored: boolean; readonly ms: number }>;
  /**
   * §9.2: `listener` runs with TAE2018 or TAE2019 when recovery gave up (drawing stays stopped; the
   * engine shows its error Screen with a Reload button). Returns the unsubscribe function.
   */
  onRecoveryFailed(listener: (error: Error) => void): () => void;
  /**
   * §13.7, automation builds only (`?luminanceGuard=0`): false stops the Luminance Guard's probe
   * readback, so the guard measures and damps nothing. On WebGL2 that readback ends in a blocking
   * `getBufferSubData`, which under a software GPU stalls the main thread for 100–700 ms and
   * distorts e2e timing checks. Players always run with it on. Default true.
   */
  setLuminanceReadback(enabled: boolean): void;
}
