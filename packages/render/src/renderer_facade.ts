/**
 * The `Renderer` a browser render Plugin hands out (`game.renderer`, M03 contract §11.1): it
 * exists from Plugin creation, before the backend does, so Games can read it synchronously.
 * Until `start()` has created the backend, `backend` is "none", `canvas` null, capture rejects
 * with TAE2002, and `setQuality` / `autoQuality` only record the configuration the backend starts
 * with.
 *
 * Since M18 it is also the backend's {@link BackendHost}: it owns the state that outlives one
 * backend (dynamic resolution, Adaptive Quality's once-per-Game memory, the Screen Flash and its
 * Flash Limiter, `flashStats`, device loss counts) and the engine seams (`engineSeams`), so a
 * device loss recovery can replace the backend underneath it (§9).
 *
 * @module
 */

import type { Entity, EntityId, Vec3 } from "@toyart/core";
import type { MutableRenderStats, RenderBackend } from "./backend/render_backend.ts";
import { clampResolutionScale } from "./backend/resolution_scale.ts";
import type { LevelWarmUpTimings } from "./pipeline_warm_up.ts";
import { encodePng } from "./encode_png.ts";
import { defaultRenderAccessibility, type RenderAccessibility } from "./accessibility.ts";
import type { AnimationLodSettings } from "./animation_lod.ts";
import type { DynamicResolution } from "./dynamic_resolution.ts";
import type { FlashStats, ScreenFlashOptions } from "./flash.ts";
import type { BackendHost } from "./backend/backend_host.ts";
import { DeviceLossCoordinator } from "./backend/device_loss/device_loss_coordinator.ts";
import type { MutableFlashStats } from "./backend/flash/flash_guard.ts";
import { FlashLimiter } from "./backend/flash/flash_limiter.ts";
import {
  createScreenFlashState,
  extendFlash,
  FLASH_DEFAULT_COLOR,
  FLASH_DEFAULT_DURATION_S,
  FLASH_DEFAULT_INTENSITY,
  FLASH_MAX_DURATION_S,
  FLASH_MIN_DURATION_S,
  startFlash,
} from "./backend/flash/flash_overlay.ts";
import type { GpuMsSink } from "./backend/gpu_timing.ts";
import type { AdaptiveQualityMemory } from "./backend/quality/adaptive_quality.ts";
import type { DynamicResolutionState } from "./backend/quality/dynamic_resolution.ts";
import { type QualityLevel, qualitySettings } from "./quality.ts";
import { RenderClock } from "./backend/render_time.ts";
import type { RenderEnvironment } from "./environment.ts";
import type { TextureBakes } from "./bakes.ts";
import type { RenderGrass } from "./grass/grass_types.ts";
import type { RenderImpostors } from "./impostors/impostor_types.ts";
import {
  createDetachedEnvironment,
  createEnvironmentView,
  DETACHED_BAKES,
  DETACHED_GRASS,
  DETACHED_IMPOSTORS,
} from "./renderer_visual_defaults.ts";
import { renderErrors } from "./render_errors.ts";
import { PORTRAIT_CAPTURE_SIZE_PX } from "./thumbnails/portrait_view.ts";
import { emptyRenderPassReport } from "./render_passes.ts";
import type {
  CapturedPixels,
  CaptureOptions,
  MutableRay,
  PickHit,
  PickOptions,
  ProjectedPoint,
  RenderEffects,
  Renderer,
  RendererEngineSeams,
  ScreenRect,
  ScreenRectLike,
  ThumbnailTarget,
  ViewOverride,
} from "./renderer.ts";

/** The model counts before start. */
const NO_MODELS: NonNullable<Renderer["models"]> = {
  static: 0,
  skinned: 0,
  placeholders: 0,
  loading: 0,
  skinnedSampled: 0,
};

/** A new stats object with every counter at 0. */
function emptyStats(): MutableRenderStats {
  return {
    fps: 0,
    frameMs: 0,
    drawCalls: 0,
    triangles: 0,
    objects: 0,
    programs: 0,
    nodeBuilds: 0,
    pipelinesCreated: 0,
    materials: 0,
    gpuMs: null,
    scale: 1,
    pipelines: 0,
    pipelinesSinceWarmUp: 0,
    passes: emptyRenderPassReport(),
    generated: {
      batches: 0,
      instances: 0,
      visibleInstances: 0,
      staticBatches: 0,
      pendingJobs: 0,
      appliedJobs: 0,
    },
    owners: { batches: 0, owners: 0, drawnOwners: 0 },
  };
}

/** `value` clamped to [min, max]; NaN gives `fallback`. */
function clampOr(value: number | undefined, min: number, max: number, fallback: number): number {
  if (value === undefined || !(value === value)) return fallback;
  return value < min ? min : value > max ? max : value;
}

/** The Renderer of one browser render Plugin (see the module doc). */
export class RendererFacade implements Renderer, BackendHost {
  #backend: RenderBackend | null = null;
  #resolutionScale = 1;
  /** The canvas the backend draws to, set together with {@link backendInstance}. */
  canvasElement: HTMLCanvasElement | null = null;
  /** The Quality Preset the backend starts with (`setQuality` before start changes it). */
  configuredLevel: QualityLevel;
  /** The step-down monitor setting the backend starts with. */
  autoQualityPreference = false;
  /** The debug wireframe setting the backend starts with (`setWireframe` before start). */
  wireframePreference = false;
  /** The editor settings (M08) the backend starts with and keeps across a restart. */
  readonly editorPreference: {
    selection: readonly EntityId[];
    view: ViewOverride | null;
    hidden: readonly EntityId[];
    locked: readonly EntityId[];
  } = { selection: [], view: null, hidden: [], locked: [] };
  readonly stats: MutableRenderStats = emptyStats();
  shakeScale: number;
  readonly dynamicResolution: DynamicResolution;
  readonly animationLod: AnimationLodSettings = { enabled: true, nearM: 20, midM: 50 };
  readonly accessibility: RenderAccessibility = defaultRenderAccessibility();
  /** BackendHost (M18 §8.1): `renderer.dynamicResolution`'s state, written by the backend. */
  readonly dynamicResolutionState: DynamicResolutionState = {
    enabled: true,
    scale: 1,
    ceiling: 1,
  };
  /** BackendHost (M18 §8.3): Adaptive Quality's once-per-Game steps. */
  readonly adaptiveMemory: AdaptiveQualityMemory = { steppedFrom: new Set(), steppedUp: false };
  /** BackendHost (M18 §7): the engine's target fps (`engineSeams.setTargetFps`). */
  targetFps = 60;
  /** BackendHost (M18 §7, §8.3): the target is a pause, unfocused or idle rate. */
  targetRelaxed = false;
  /** BackendHost (M18 §5.3): the Simulation profiler (`engineSeams.setProfiler`). */
  gpuSink: GpuMsSink | null = null;
  /** `renderer.time` and BackendHost (M21 §16): the render clock outlives a backend. */
  readonly time = new RenderClock();
  /** The guard's readback switch (`engineSeams.setLuminanceReadback`). */
  #luminanceReadback = true;
  /** `renderer.environment` before start; its weight is handed to each new backend (M21 §5). */
  readonly #detachedEnvironment = createDetachedEnvironment();
  /** `renderer.environment`: one object whose weight outlives every backend (M21 §5). */
  readonly #environmentView = createEnvironmentView(
    this.#detachedEnvironment,
    () => this.#backend?.environment,
  );
  /** BackendHost (M18 §13.7): the flash `flash()` started or extended last. */
  readonly flashState = createScreenFlashState();
  /** BackendHost (M18 §13.7): `flashStats`, also written by the backend's Luminance Guard. */
  readonly mutableFlashStats: MutableFlashStats = {
    requested: 0,
    suppressed: 0,
    guardOnsets: 0,
    guardDamped: 0,
    outputOnsetsMaxPerSecond: 0,
  };
  /** Device loss counts, events and the lazy recovery (M18 §9). */
  readonly deviceLoss: DeviceLossCoordinator;
  readonly engineSeams: RendererEngineSeams;
  readonly #flashLimiter = new FlashLimiter();
  readonly #now: () => number;

  /**
   * The running backend, set by the Plugin's start() and cleared by stop(). A new backend receives
   * the current resolution scale (M16 §17.4).
   */
  get backendInstance(): RenderBackend | null {
    return this.#backend;
  }

  set backendInstance(backend: RenderBackend | null) {
    this.#backend = backend;
    if (backend !== null && this.#resolutionScale !== 1) {
      backend.setResolutionScale?.(this.#resolutionScale);
    }
    if (backend?.environment !== undefined) {
      backend.environment.weight = this.#detachedEnvironment.weight;
    }
  }

  /** BackendHost (M21 §16): the render clock the backend writes every shader time input from. */
  get renderTime(): RenderClock {
    return this.time;
  }

  /**
   * BackendHost (M18 §13.7, M21 §16): false while automation stopped the guard's readback or the
   * render clock is frozen.
   */
  get luminanceReadback(): boolean {
    return this.#luminanceReadback && !this.time.frozen;
  }

  get environment(): RenderEnvironment {
    return this.#environmentView;
  }

  get bakes(): TextureBakes {
    return this.#backend?.bakes ?? DETACHED_BAKES;
  }

  get grass(): RenderGrass {
    return this.#backend?.grass ?? DETACHED_GRASS;
  }

  get impostors(): RenderImpostors {
    return this.#backend?.impostors ?? DETACHED_IMPOSTORS;
  }

  get resolutionScale(): number {
    return this.#resolutionScale;
  }

  set resolutionScale(value: number) {
    this.#resolutionScale = clampResolutionScale(value);
    const dynamic = this.dynamicResolutionState;
    dynamic.ceiling = this.#resolutionScale;
    if (this.#backend === null) {
      dynamic.scale = this.#resolutionScale;
      this.stats.scale = this.#resolutionScale;
    }
    this.#backend?.setResolutionScale?.(this.#resolutionScale);
  }

  /** `now` is the real-time clock of flashes and device loss timings (tests inject one). */
  constructor(
    level: QualityLevel,
    shakeScale: number,
    now: () => number = () => performance.now(),
  ) {
    qualitySettings(level); // TAE2009 for an unknown level
    this.configuredLevel = level;
    this.shakeScale = shakeScale;
    this.#now = now;
    this.deviceLoss = new DeviceLossCoordinator(now);
    const state = this.dynamicResolutionState;
    this.dynamicResolution = {
      get enabled() {
        return state.enabled;
      },
      set enabled(value: boolean) {
        state.enabled = value === true;
      },
      get scale() {
        return state.scale;
      },
      get ceiling() {
        return state.ceiling;
      },
    };
    const loss = this.deviceLoss;
    this.engineSeams = {
      setTargetFps: (fps, relaxed) => {
        this.targetFps = Number.isFinite(fps) && fps > 0 ? fps : 60;
        this.targetRelaxed = relaxed === true;
      },
      setProfiler: (profiler) => {
        this.gpuSink = profiler;
      },
      simulateDeviceLoss: () => loss.simulate(),
      onRecoveryFailed: (listener) => loss.onRecoveryFailed(listener),
      setLuminanceReadback: (enabled) => {
        this.#luminanceReadback = enabled;
      },
    };
  }

  get deviceLosses(): number {
    return this.deviceLoss.losses;
  }

  get recovering(): boolean {
    return this.deviceLoss.recovering;
  }

  get flashStats(): FlashStats {
    return this.mutableFlashStats;
  }

  /**
   * M18 §13.7: asks the Flash Limiter, then starts a flash (an onset) or extends the visible one.
   * Intensity × `accessibility.flashIntensityScale`; duration clamped to 0.05–1 s.
   */
  flash(options: ScreenFlashOptions = {}): boolean {
    const stats = this.mutableFlashStats;
    stats.requested++;
    const now = this.#now();
    const durationMs = 1000 *
      clampOr(
        options.durationS,
        FLASH_MIN_DURATION_S,
        FLASH_MAX_DURATION_S,
        FLASH_DEFAULT_DURATION_S,
      );
    const decision = this.#flashLimiter.request(now, durationMs);
    if (decision === "refused") {
      stats.suppressed++;
      return false;
    }
    const peak = clampOr(options.intensity, 0, 1, FLASH_DEFAULT_INTENSITY) *
      clampOr(this.accessibility.flashIntensityScale, 0, 1, 1);
    const color = options.color ?? FLASH_DEFAULT_COLOR;
    if (decision === "onset") startFlash(this.flashState, now, durationMs, peak, color);
    else extendFlash(this.flashState, now, durationMs, peak, color);
    return true;
  }

  /** BackendHost: the flash clock. */
  readNow(out: { nowMs: number }): void {
    out.nowMs = this.#now();
  }

  /** BackendHost (M18 §9.2): a backend lost its device or context. */
  deviceLost(reason: string, simulated: boolean, restored: Promise<void> | null): void {
    this.deviceLoss.lost(reason, simulated, restored);
  }

  get backend(): "webgpu" | "webgl2" | "none" {
    return this.backendInstance?.backend ?? "none";
  }

  get canvas(): HTMLCanvasElement | null {
    return this.canvasElement;
  }

  capturePixels(options?: CaptureOptions): Promise<CapturedPixels> {
    return this.#capturePixels("renderer.capturePixels", options);
  }

  async capture(options?: CaptureOptions): Promise<Blob> {
    return await encodePng(await this.#capturePixels("renderer.capture", options));
  }

  objectOf(entity: Entity): unknown {
    return this.backendInstance?.objectOf(entity.id);
  }

  get adapter(): "swiftshader" | "gpu" | "unknown" {
    return this.backendInstance?.adapter ?? "unknown";
  }

  frameTimes(): number[] {
    return this.backendInstance?.frameTimes() ?? [];
  }

  screenRect(entity: Entity, width: number, height: number): ScreenRect | null {
    return this.backendInstance?.screenRect(entity.id, width, height) ?? null;
  }

  projectEntity(entity: Entity, offset: Readonly<Vec3>, out: ProjectedPoint): boolean {
    return this.backendInstance?.projectEntity(entity.id, offset, out) ?? false;
  }

  projectPoint(position: Readonly<Vec3>, out: ProjectedPoint): boolean {
    return this.backendInstance?.projectPoint(position, out) ?? false;
  }

  get wireframe(): boolean {
    return this.backendInstance?.wireframe ?? this.wireframePreference;
  }

  setWireframe(on: boolean): void {
    this.wireframePreference = on;
    this.backendInstance?.setWireframe(on);
  }

  get quality(): QualityLevel {
    if (this.backendInstance !== null) return this.backendInstance.qualityLevel;
    return this.recovering ? this.configuredLevel : "low"; // M18 §9: the level being restored
  }

  get qualitySwitching(): boolean {
    return this.backendInstance?.qualitySwitching ?? false;
  }

  get effects(): RenderEffects | null {
    return this.backendInstance?.effects ?? null;
  }

  setQuality(level: QualityLevel): Promise<void> {
    qualitySettings(level); // TAE2009 for unknown levels (thrown)
    if (this.backendInstance === null) {
      this.configuredLevel = level; // applied when start() creates the backend
      return Promise.resolve();
    }
    return this.backendInstance.setQuality(level);
  }

  get autoQuality(): boolean {
    return this.backendInstance?.autoQuality ?? this.autoQualityPreference;
  }

  set autoQuality(value: boolean) {
    this.autoQualityPreference = value;
    if (this.backendInstance !== null) this.backendInstance.autoQuality = value;
  }

  get models(): NonNullable<Renderer["models"]> {
    return this.backendInstance?.models() ?? NO_MODELS;
  }

  prewarm(): Promise<LevelWarmUpTimings | void> {
    return this.backendInstance?.prewarm() ?? Promise.resolve();
  }

  // M08 editor seams (§6.1, §6.3, §8.1, §14.3, §15.3). Before start they answer "nothing drawn";
  // the selection, override, hide and lock settings are kept and applied when the backend starts.

  pick(x: number, y: number, options?: PickOptions): PickHit | null {
    return this.backendInstance?.picking.pick(x, y, options) ?? null;
  }

  pickRect(rect: ScreenRectLike, options?: PickOptions): readonly Entity[] {
    return this.backendInstance?.picking.pickRect(rect, options) ?? [];
  }

  screenRay(x: number, y: number, out: MutableRay): boolean {
    return this.backendInstance?.picking.screenRay(x, y, out) ?? false;
  }

  setSelectionOutline(entities: readonly Entity[]): void {
    this.editorPreference.selection = entities.map((entity) => entity.id);
    this.backendInstance?.editor.outline.set(this.editorPreference.selection);
  }

  setViewOverride(view: ViewOverride | null): void {
    this.editorPreference.view = view;
    this.backendInstance?.setViewOverride(view);
  }

  currentView(): ViewOverride | null {
    return this.backendInstance?.editor.lastView ?? null;
  }

  setEditorHidden(entities: readonly Entity[]): void {
    this.editorPreference.hidden = entities.map((entity) => entity.id);
    this.backendInstance?.editor.visibility.setHidden(this.editorPreference.hidden);
  }

  setEditorLocked(entities: readonly Entity[]): void {
    this.editorPreference.locked = entities.map((entity) => entity.id);
    this.backendInstance?.editor.visibility.setLocked(this.editorPreference.locked);
  }

  thumbnail(target: ThumbnailTarget, size?: number): Promise<string> {
    if (this.backendInstance === null) {
      return Promise.reject(
        renderErrors.rendererUnavailable({ method: "renderer.thumbnail", reason: "notStarted" }),
      );
    }
    return this.backendInstance.thumbnails.thumbnail(target, size);
  }

  portrait(entity: Entity, size: number = PORTRAIT_CAPTURE_SIZE_PX): Promise<string> {
    if (this.backendInstance === null) {
      return Promise.reject(
        renderErrors.rendererUnavailable({ method: "renderer.portrait", reason: "notStarted" }),
      );
    }
    return this.backendInstance.thumbnails.portrait(entity.id, size);
  }

  /** Applies the editor settings made before start to a new backend (the Plugin's start()). */
  applyEditorPreference(backend: RenderBackend): void {
    const preference = this.editorPreference;
    backend.editor.outline.set(preference.selection);
    backend.setViewOverride(preference.view);
    backend.editor.visibility.setHidden(preference.hidden);
    backend.editor.visibility.setLocked(preference.locked);
  }

  #capturePixels(method: string, options?: CaptureOptions): Promise<CapturedPixels> {
    if (this.backendInstance === null) {
      return Promise.reject(renderErrors.rendererUnavailable({ method, reason: "notStarted" }));
    }
    return this.backendInstance.capturePixels(options);
  }
}
