/**
 * The `Renderer` a browser render Plugin hands out (`game.renderer`, M03 contract §11.1): it
 * exists from Plugin creation, before the backend does, so Games can read it synchronously.
 * Until `start()` has created the backend, `backend` is "none", `canvas` null, capture rejects
 * with TAE2002, and `setQuality` / `autoQuality` only record the configuration the backend starts
 * with.
 *
 * @module
 */

import type { Entity, Vec3 } from "@toyart/core";
import type { MutableRenderStats, RenderBackend } from "./backend/render_backend.ts";
import { encodePng } from "./encode_png.ts";
import { type QualityLevel, qualitySettings } from "./quality.ts";
import { renderErrors } from "./render_errors.ts";
import type {
  CapturedPixels,
  CaptureOptions,
  ProjectedPoint,
  RenderEffects,
  Renderer,
  ScreenRect,
} from "./renderer.ts";

/** The model counts before start. */
const NO_MODELS: NonNullable<Renderer["models"]> = {
  static: 0,
  skinned: 0,
  placeholders: 0,
  loading: 0,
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
  };
}

/** The Renderer of one browser render Plugin (see the module doc). */
export class RendererFacade implements Renderer {
  /** The running backend, set by the Plugin's start() and cleared by stop(). */
  backendInstance: RenderBackend | null = null;
  /** The canvas the backend draws to, set together with {@link backendInstance}. */
  canvasElement: HTMLCanvasElement | null = null;
  /** The Quality Preset the backend starts with (`setQuality` before start changes it). */
  configuredLevel: QualityLevel;
  /** The step-down monitor setting the backend starts with. */
  autoQualityPreference = false;
  /** The debug wireframe setting the backend starts with (`setWireframe` before start). */
  wireframePreference = false;
  readonly stats: MutableRenderStats = emptyStats();
  shakeScale: number;

  constructor(level: QualityLevel, shakeScale: number) {
    qualitySettings(level); // TAE2009 for an unknown level
    this.configuredLevel = level;
    this.shakeScale = shakeScale;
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

  #capturePixels(method: string, options?: CaptureOptions): Promise<CapturedPixels> {
    if (this.backendInstance === null) {
      return Promise.reject(renderErrors.rendererUnavailable({ method, reason: "notStarted" }));
    }
    return this.backendInstance.capturePixels(options);
  }
}
