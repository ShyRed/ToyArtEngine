/**
 * Plugin "render": Components always; render Systems and the backend in browser Games only.
 *
 * Headless mode registers only `mesh`, `camera` and `light`, so Level data validates and headless
 * Games stay three-free. Browser mode also registers the §7.3 Systems, which are no-ops until
 * `start()` has loaded three.js (through the single dynamic import in `backend/load_backend.ts`)
 * and created the backend.
 *
 * @module
 */

import {
  definePlugin,
  defineSystem,
  type Entity,
  type EntityId,
  isToyArtError,
  type Plugin,
  type Vec3,
  type World,
} from "@toyart/core";
import { Camera, Light, Mesh } from "./components.ts";
import { encodePng } from "./encode_png.ts";
import { type QualityLevel, qualitySettings } from "./quality.ts";
import { renderErrors } from "./render_errors.ts";
import type { CapturedPixels, CaptureOptions, Renderer, RendererPreference } from "./renderer.ts";
import { loadBackend } from "./backend/load_backend.ts";
import {
  createRenderBackend,
  type MutableRenderStats,
  type RenderBackend,
} from "./backend/render_backend.ts";

/**
 * What render needs from physics, injected by engine so render never imports physics (M02 contract
 * §8.4). Read-only, allocation-free, Frame phases.
 */
export interface CameraPhysics {
  /** Distance to the first hit of a sphere of `radius` swept from origin along the unit direction, or null. Only PhysicsOptions.cameraBlockingLayers; ignores sensors and `ignore`'s colliders. */
  castSphere(
    origin: Readonly<Vec3>,
    direction: Readonly<Vec3>,
    maxDistance: number,
    radius: number,
    ignore: EntityId | null,
  ): number | null;
  /** characterState.grounded of a Character Controller; undefined when the Entity is not a character. */
  grounded(entity: EntityId): boolean | undefined;
  /** characterState.groundY (feet height at the last grounded Tick); undefined when not a character. */
  groundY(entity: EntityId): number | undefined;
}

/** Options of {@link createRenderPlugin}. The Perspective comes from the core `perspective` Resource. */
export interface RenderPluginOptions {
  /** "headless": components only. "browser": components + Systems (no-op until the backend is ready). */
  readonly mode: "headless" | "browser";
  /** Backend choice, already resolved from `?renderer` by engine. Default "auto" (WebGPU, WebGL2 fallback). */
  readonly renderer?: RendererPreference;
  /** Already resolved by engine ("auto" never reaches render). Default "high". */
  readonly quality?: QualityLevel;
  /**
   * Physics reads for camera avoidance and side-scroller framing (engine passes a late-bound seam).
   * Without it, avoidance is off and side-scroller framing treats the target as grounded.
   */
  readonly cameraPhysics?: CameraPhysics;
}
/** Plugin "render". */
export interface RenderPlugin extends Plugin {
  /**
   * Browser mode only (undefined headless). Exists from creation, so `game.renderer` is available
   * synchronously: `backend` "none", `canvas` null and capture rejecting TAE2002 until start resolves.
   */
  readonly renderer?: Renderer;
  /**
   * Browser mode only: creates the canvas as the container's first child, loads the backend via
   * dynamic import, resolves when `renderer` is ready. TAE2001 if no backend works. `world` is the
   * Game's World (render Systems need its Resources and queries).
   */
  readonly start?: (world: World, container: HTMLElement) => Promise<void>;
  /**
   * Browser mode: dispose GPU resources, remove the canvas. Engine calls it from stop() and when a
   * start() fails after the renderer started (a later start() creates a new backend).
   */
  readonly stop?: () => void;
}

const PLUGIN_DOC =
  "Draws ECS Component data with the three.js WebGPURenderer: procedural toy meshes, the camera rigs, style lighting and the toon material.";

/** Default capture size (REN-27). */
const DEFAULT_CAPTURE_WIDTH = 1280;
const DEFAULT_CAPTURE_HEIGHT = 720;

/** Plugin "render" for headless or browser Games. */
export function createRenderPlugin(options: RenderPluginOptions): RenderPlugin {
  const components = [Mesh, Camera, Light];
  if (options.mode === "headless") {
    return definePlugin({ name: "render", doc: PLUGIN_DOC, components });
  }
  return createBrowserRenderPlugin(options, components);
}

function createBrowserRenderPlugin(
  options: RenderPluginOptions,
  components: readonly (typeof Mesh | typeof Camera | typeof Light)[],
): RenderPlugin {
  const preference = options.renderer ?? "auto";
  const quality = qualitySettings(options.quality ?? "high");
  const stats: MutableRenderStats = { fps: 0, frameMs: 0, drawCalls: 0, triangles: 0, objects: 0 };
  let backend: RenderBackend | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let starting = false;
  let stopped = false;

  const capturePixels = (method: string, captureOptions?: CaptureOptions) => {
    if (backend === null) {
      return Promise.reject(renderErrors.rendererUnavailable({ method, reason: "notStarted" }));
    }
    return backend.capturePixels(
      captureOptions?.width ?? DEFAULT_CAPTURE_WIDTH,
      captureOptions?.height ?? DEFAULT_CAPTURE_HEIGHT,
    );
  };

  const renderer: Renderer = {
    get backend() {
      return backend?.backend ?? "none";
    },
    get canvas() {
      return canvas;
    },
    stats,
    capturePixels(captureOptions?: CaptureOptions): Promise<CapturedPixels> {
      return capturePixels("renderer.capturePixels", captureOptions);
    },
    async capture(captureOptions?: CaptureOptions): Promise<Blob> {
      return await encodePng(await capturePixels("renderer.capture", captureOptions));
    },
    objectOf(entity: Entity): unknown {
      return backend?.objectOf(entity.id);
    },
    shakeScale: prefersReducedMotion() ? 0 : 1,
  };

  const start = async (world: World, container: HTMLElement): Promise<void> => {
    if (starting || backend !== null) return;
    starting = true;
    stopped = false; // a start after stop() (engine retries a failed start) creates a new backend
    const element = createCanvas(container);
    try {
      const three = await loadBackend().catch((cause: unknown) => {
        throw renderErrors.noRendererBackend({
          requested: preference,
          reason: `three.js failed to load: ${cause instanceof Error ? cause.message : cause}`,
        });
      });
      const created = await createRenderBackend({
        three,
        world,
        container,
        canvas: element,
        preference,
        quality,
        stats,
        cameraPhysics: options.cameraPhysics,
        shake: renderer,
      });
      if (stopped) {
        created.dispose();
        element.remove();
        return;
      }
      backend = created;
      canvas = element;
    } catch (error) {
      element.remove();
      if (isToyArtError(error)) throw error;
      throw renderErrors.noRendererBackend({
        requested: preference,
        reason: error instanceof Error ? error.message : String(error),
      });
    } finally {
      starting = false;
    }
  };

  const stop = (): void => {
    stopped = true;
    backend?.dispose();
    backend = null;
    canvas?.remove();
    canvas = null;
  };

  const plugin = definePlugin({
    name: "render",
    doc: PLUGIN_DOC,
    components,
    systems: {
      snapshot: defineSystem({
        phase: "postTick",
        after: ["core.hierarchy"],
        // Trailing label: runs after every other postTick System, also unordered Game Systems, so
        // their transform and mesh.offset writes reach this Tick's snapshot.
        labels: ["phaseEnd"],
        doc: "Per drawn Entity: previous <- current; current <- transform + mesh.offset.",
        run: () => backend?.snapshot(),
      }),
      style: defineSystem({
        phase: "preRender",
        doc:
          "When style.version changed: refresh toon uniforms, light rig, material colors and camera constants.",
        run: () => backend?.style(),
      }),
      sync: defineSystem({
        phase: "preRender",
        after: ["render.style"],
        doc:
          "Interpolates by alpha, applies mesh.offset and the Floating Origin, writes the Object3Ds, swaps geometry/material on change.",
        run: () => backend?.sync(),
      }),
      camera: defineSystem({
        phase: "preRender",
        after: ["render.sync"],
        doc:
          "Used camera (priority), its Camera Rig (threeQuarter, sideScroller, follow, orbit, free), blends, trauma shake and zoom punch.",
        run: () => backend?.camera(),
      }),
      lights: defineSystem({
        phase: "preRender",
        after: ["render.camera"],
        doc:
          "Key light relative to the camera yaw, shadow camera on the aim point, nearest local lights.",
        run: () => backend?.lights(),
      }),
      cull: defineSystem({
        phase: "preRender",
        after: ["render.lights"],
        doc: "Per-layer distance culling (decor 60 m, props 150 m) and the hidden Component.",
        run: () => backend?.cull(),
      }),
      draw: defineSystem({
        phase: "render",
        doc: "Renders the scene, then the debug draw buffers; updates renderer.stats.",
        run: () => backend?.draw(),
      }),
    },
  });

  return { ...plugin, renderer, start, stop };
}

/** True when the page asks for reduced motion (renderer.shakeScale starts at 0 then). */
function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function createCanvas(container: HTMLElement): HTMLCanvasElement {
  const element = document.createElement("canvas");
  element.setAttribute("data-toyart-canvas", "");
  element.style.display = "block";
  element.style.width = "100%";
  element.style.height = "100%";
  element.style.touchAction = "none";
  container.prepend(element);
  return element;
}
