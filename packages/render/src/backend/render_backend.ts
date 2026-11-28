/**
 * The browser render backend: composes the renderer, render sync, materials, lights, camera rig,
 * culling, debug draw and capture, and implements the work of each render System (§7.3).
 *
 * Every member receives the loaded three.js module; only `load_backend.ts` imports it. None of the
 * per-Frame methods writes Component data (invariant 6).
 *
 * @module
 */

import { degToRad, type EntityId, type World } from "@toyart/core";
import type { QualitySettings } from "../quality.ts";
import type { CapturedPixels, RendererPreference, RenderStats } from "../renderer.ts";
import { CameraRig, type CameraRigOptions } from "./camera_rig.ts";
import { capturePixels } from "./capture.ts";
import { ColorResolver } from "./color_resolver.ts";
import {
  createRenderer,
  disposeRenderer,
  observeContainerSize,
  watchRendererLoss,
} from "./create_renderer.ts";
import { cullByLayer } from "./culling.ts";
import { DebugDrawLayer } from "./debug_draw_three.ts";
import { GeometryCache } from "./geometry_cache.ts";
import { LightingRig } from "./lighting_rig.ts";
import { RenderSync, type SyncFrame } from "./render_sync.ts";
import type { CameraFrame } from "./camera_rig.ts";
import type { LightsFrame } from "./lighting_rig.ts";
import type { Scene, ThreeModule, WebGPURenderer } from "./three_types.ts";
import { ToonMaterials } from "./toon_material.ts";

/** A frame-input object the backend refills every Frame instead of allocating a new one. */
type Reusable<T> = { -readonly [K in keyof T]: T[K] };

/** Seconds over which fps and frame time are averaged. */
const STATS_WINDOW_SECONDS = 0.5;
/** Smallest pitch sine the visible-area estimate uses (30°; M01 used 0.1 for its 52° pitch). */
const SHALLOW_VIEW_SINE = 0.5;

/** Render statistics the backend updates in place (exposed read-only as `Renderer.stats`). */
export type MutableRenderStats = { -readonly [K in keyof RenderStats]: RenderStats[K] };

/** Everything `createRenderBackend` needs. */
export interface RenderBackendOptions {
  readonly three: ThreeModule;
  readonly world: World;
  readonly container: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly preference: RendererPreference;
  readonly quality: QualitySettings;
  /** Updated in place every Frame. */
  readonly stats: MutableRenderStats;
  /** Physics reads for camera avoidance and side-scroller framing (M02 §8.4); optional. */
  readonly cameraPhysics?: CameraRigOptions["cameraPhysics"];
  /** The Renderer handle whose shakeScale the camera reads every Frame. Default: shake scale 1. */
  readonly shake?: CameraRigOptions["shake"];
}

/** The running backend: one method per render System, plus capture and disposal. */
export interface RenderBackend {
  readonly backend: "webgpu" | "webgl2";
  /** `render.snapshot` (postTick). */
  snapshot(): void;
  /** `render.style` (preRender). */
  style(): void;
  /** `render.sync` (preRender). */
  sync(): void;
  /** `render.camera` (preRender). */
  camera(): void;
  /** `render.lights` (preRender). */
  lights(): void;
  /** `render.cull` (preRender). */
  cull(): void;
  /** `render.draw` (render). */
  draw(): void;
  capturePixels(width: number, height: number): Promise<CapturedPixels>;
  objectOf(id: EntityId): unknown;
  dispose(): void;
}

/** Creates the renderer (TAE2001 if no backend works) and everything that draws with it. */
export async function createRenderBackend(options: RenderBackendOptions): Promise<RenderBackend> {
  const { renderer, backend } = await createRenderer(
    options.three,
    options.canvas,
    options.preference,
    options.quality,
  );
  try {
    return new BrowserRenderBackend(options, renderer, backend);
  } catch (error) {
    disposeRenderer(renderer);
    throw error;
  }
}

class BrowserRenderBackend implements RenderBackend {
  readonly backend: "webgpu" | "webgl2";
  readonly #three: ThreeModule;
  readonly #world: World;
  readonly #renderer: WebGPURenderer;
  readonly #scene: Scene;
  readonly #stats: MutableRenderStats;
  readonly #geometries: GeometryCache;
  readonly #materials: ToonMaterials;
  readonly #colors = new ColorResolver();
  readonly #sync: RenderSync;
  readonly #cameraRig: CameraRig;
  readonly #lighting: LightingRig;
  readonly #debugDraw: DebugDrawLayer;
  readonly #stopResize: () => void;
  readonly #stopLossWatch: () => void;
  readonly #syncFrame: Reusable<SyncFrame>;
  readonly #cameraFrame: Reusable<CameraFrame>;
  readonly #lightsFrame: Reusable<LightsFrame>;
  #styleVersion = -1;
  #statFrames = 0;
  #statSeconds = 0;
  #visibleObjects = 0;

  constructor(
    options: RenderBackendOptions,
    renderer: WebGPURenderer,
    backend: "webgpu" | "webgl2",
  ) {
    const { three, world, quality } = options;
    this.backend = backend;
    this.#three = three;
    this.#world = world;
    this.#renderer = renderer;
    this.#stats = options.stats;
    this.#scene = new three.Scene();
    this.#scene.name = "toyart:scene";
    this.#scene.background = new three.Color("#000000");
    this.#geometries = new GeometryCache(three);
    this.#materials = new ToonMaterials(three);
    this.#sync = new RenderSync(
      three,
      world,
      this.#scene,
      this.#geometries,
      this.#materials,
      this.#colors,
    );
    this.#cameraRig = new CameraRig(three, world, this.#sync, {
      cameraPhysics: options.cameraPhysics,
      shake: options.shake ?? { shakeScale: 1 },
    });
    this.#lighting = new LightingRig(three, world, this.#scene, this.#colors, quality);
    this.#debugDraw = new DebugDrawLayer(three, this.#scene, this.#colors);

    const styleState = world.resource("style");
    const origin = world.resource("floatingOrigin").position;
    this.#syncFrame = { style: styleState.preset, styleVersion: -1, alpha: 1, tick: -1, origin };
    this.#cameraFrame = {
      style: styleState.preset,
      perspective: world.resource("perspective").current,
      realDelta: 0,
      delta: 0,
      elapsed: 0,
      frame: 0,
      origin,
    };
    this.#lightsFrame = {
      style: styleState.preset,
      styleVersion: -1,
      cameraYawDeg: 0,
      aim: this.#cameraRig.aim,
      visibleHalfExtent: 0,
      origin,
    };
    this.#applyStyle();
    this.#sync.start(styleState.preset, styleState.version);
    this.#lighting.start(styleState.preset);
    this.#stopLossWatch = watchRendererLoss(renderer, options.canvas, backend);
    this.#stopResize = observeContainerSize(
      options.container,
      renderer,
      this.#cameraRig.camera,
      quality.pixelRatioCap,
    );
  }

  snapshot(): void {
    this.#sync.snapshot();
  }

  style(): void {
    if (this.#world.resource("style").version !== this.#styleVersion) this.#applyStyle();
  }

  sync(): void {
    const time = this.#world.resource("time");
    const style = this.#world.resource("style");
    const frame = this.#syncFrame;
    frame.style = style.preset;
    frame.styleVersion = style.version;
    frame.alpha = time.alpha;
    frame.tick = time.tick;
    frame.origin = this.#world.resource("floatingOrigin").position;
    this.#sync.sync(frame);
  }

  camera(): void {
    const time = this.#world.resource("time");
    const frame = this.#cameraFrame;
    frame.style = this.#world.resource("style").preset;
    frame.perspective = this.#world.resource("perspective").current;
    frame.realDelta = time.realDelta;
    frame.delta = time.delta;
    frame.elapsed = time.elapsed;
    frame.frame = time.frame;
    frame.origin = this.#world.resource("floatingOrigin").position;
    this.#cameraRig.update(frame);
  }

  lights(): void {
    const style = this.#world.resource("style");
    const frame = this.#lightsFrame;
    frame.style = style.preset;
    frame.styleVersion = style.version;
    frame.cameraYawDeg = this.#cameraRig.yawDeg;
    frame.visibleHalfExtent = this.#visibleHalfExtent();
    frame.origin = this.#world.resource("floatingOrigin").position;
    this.#lighting.update(frame);
  }

  cull(): void {
    this.#visibleObjects = cullByLayer(
      this.#sync.slots,
      this.#cameraRig.position,
      this.#world.resource("debugDraw").enabled,
    );
  }

  draw(): void {
    const style = this.#world.resource("style");
    this.#debugDraw.update(
      this.#world.resource("debugDraw"),
      style.preset,
      style.version,
      this.#world.resource("floatingOrigin").position,
    );
    this.#renderer.render(this.#scene, this.#cameraRig.camera);
    this.#updateStats(this.#world.resource("time").realDelta);
  }

  capturePixels(width: number, height: number): Promise<CapturedPixels> {
    return capturePixels(
      {
        three: this.#three,
        renderer: this.#renderer,
        scene: this.#scene,
        camera: this.#cameraRig.camera,
        backend: this.backend,
      },
      width,
      height,
    );
  }

  objectOf(id: EntityId): unknown {
    return this.#sync.slotOf(id)?.object;
  }

  dispose(): void {
    this.#stopLossWatch();
    this.#stopResize();
    this.#sync.dispose();
    this.#lighting.dispose();
    this.#debugDraw.dispose();
    this.#materials.dispose();
    this.#geometries.dispose();
    disposeRenderer(this.#renderer);
  }

  #applyStyle(): void {
    const style = this.#world.resource("style");
    this.#styleVersion = style.version;
    const preset = style.preset;
    this.#materials.applyStyle(preset);
    this.#lighting.applyStyle(preset);
    this.#cameraRig.applyStyle(preset);
    this.#scene.background?.setStyle(preset.palette.sky);
  }

  /** Half the larger visible ground extent of the rig's view (diorama.md "Visible area math"). */
  #visibleHalfExtent(): number {
    const rig = this.#cameraRig;
    const height = 2 * rig.viewDistance * Math.tan(degToRad(rig.viewFovDeg) / 2);
    const width = height * rig.camera.aspect;
    // Shallow views (side-scroller 4°, follow 20°) look across the ground, not down on it: the
    // floor keeps the shadow area near the framed part instead of the whole depth to the horizon.
    const depth = height / Math.max(Math.sin(degToRad(rig.viewPitchDeg)), SHALLOW_VIEW_SINE);
    return Math.max(width, depth) / 2;
  }

  #updateStats(realDelta: number): void {
    const info = this.#renderer.info.render;
    this.#stats.drawCalls = info.drawCalls;
    this.#stats.triangles = info.triangles;
    this.#stats.objects = this.#visibleObjects;
    if (realDelta <= 0) return; // step() Frames have no real duration
    this.#statFrames++;
    this.#statSeconds += realDelta;
    if (this.#statSeconds >= STATS_WINDOW_SECONDS) {
      this.#stats.fps = this.#statFrames / this.#statSeconds;
      this.#stats.frameMs = (this.#statSeconds * 1000) / this.#statFrames;
      this.#statFrames = 0;
      this.#statSeconds = 0;
    }
  }
}
