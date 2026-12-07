/**
 * The `Renderer` a browser render Plugin hands out (`game.renderer`, M03 contract §11.1): it
 * exists from Plugin creation, before the backend does, so Games can read it synchronously.
 * Until `start()` has created the backend, `backend` is "none", `canvas` null, capture rejects
 * with TAE2002, and `setQuality` / `autoQuality` only record the configuration the backend starts
 * with.
 *
 * The M18 members (dynamic resolution, device loss, Animation LOD, accessibility knobs, Screen
 * Flashes) are inert here until their streams fill them: `dynamicResolution.scale` is the ceiling,
 * no device is ever lost, and `flash()` counts the request and returns true without drawing.
 *
 * @module
 */

import type { Entity, EntityId, Vec3 } from "@toyart/core";
import type { MutableRenderStats, RenderBackend } from "./backend/render_backend.ts";
import { clampResolutionScale } from "./backend/resolution_scale.ts";
import { encodePng } from "./encode_png.ts";
import { defaultRenderAccessibility, type RenderAccessibility } from "./accessibility.ts";
import type { AnimationLodSettings } from "./animation_lod.ts";
import type { DynamicResolution } from "./dynamic_resolution.ts";
import type { FlashStats, ScreenFlashOptions } from "./flash.ts";
import { type QualityLevel, qualitySettings } from "./quality.ts";
import { renderErrors } from "./render_errors.ts";
import type {
  CapturedPixels,
  CaptureOptions,
  MutableRay,
  PickHit,
  PickOptions,
  ProjectedPoint,
  RenderEffects,
  Renderer,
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
    generated: {
      batches: 0,
      instances: 0,
      visibleInstances: 0,
      staticBatches: 0,
      pendingJobs: 0,
      appliedJobs: 0,
    },
  };
}

/** The Renderer of one browser render Plugin (see the module doc). */
export class RendererFacade implements Renderer {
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
  /**
   * Internal (M18 §7, §8): the frames per second the engine's Frame loop aims at, set through
   * {@link setTargetFps}. Dynamic resolution and Adaptive Quality judge frame times against
   * `1000 / targetFps`. Default 60.
   */
  targetFps = 60;
  readonly dynamicResolution: DynamicResolution;
  readonly deviceLosses = 0;
  readonly recovering = false;
  readonly animationLod: AnimationLodSettings = { enabled: true, nearM: 20, midM: 50 };
  readonly accessibility: RenderAccessibility = defaultRenderAccessibility();
  readonly #flashStats = {
    requested: 0,
    suppressed: 0,
    guardOnsets: 0,
    guardDamped: 0,
    outputOnsetsMaxPerSecond: 0,
  };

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
  }

  get resolutionScale(): number {
    return this.#resolutionScale;
  }

  set resolutionScale(value: number) {
    this.#resolutionScale = clampResolutionScale(value);
    this.stats.scale = this.#resolutionScale;
    this.#backend?.setResolutionScale?.(this.#resolutionScale);
  }

  constructor(level: QualityLevel, shakeScale: number) {
    qualitySettings(level); // TAE2009 for an unknown level
    this.configuredLevel = level;
    this.shakeScale = shakeScale;
    const scale = () => this.resolutionScale;
    this.dynamicResolution = {
      enabled: true,
      get scale() {
        return scale();
      },
      get ceiling() {
        return scale();
      },
    };
  }

  /** Internal seam (M18 §7): the engine's Frame loop reports its target fps (ignores non-positive values). */
  setTargetFps(fps: number): void {
    if (Number.isFinite(fps) && fps > 0) this.targetFps = fps;
  }

  get flashStats(): FlashStats {
    return this.#flashStats;
  }

  flash(_options?: ScreenFlashOptions): boolean {
    this.#flashStats.requested++;
    return true;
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
    return this.backendInstance === null ? "low" : this.backendInstance.qualityLevel;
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

  prewarm(): Promise<void> {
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
