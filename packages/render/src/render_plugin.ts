/**
 * Plugin "render": Components always; render Systems and the backend in browser Games only.
 *
 * Headless mode registers every render Component (`mesh`, `camera`, `light`, `readability`,
 * `paperCutout`, `parallaxLayer`, `particleEmitter`, `feltTufts`, `groupCamera`, ...), the
 * `particleBurst` event and the `groupFraming` Resource (M20 §8.4, nothing published), so Level data
 * validates and headless Games stay three-free. Browser mode also registers the render
 * Systems (`render_systems.ts`), which are no-ops until `start()` has loaded three.js (through the
 * single dynamic import in `backend/load_backend.ts`) and created the backend; `game.renderer` is
 * a {@link RendererFacade}.
 *
 * @module
 */

import {
  definePlugin,
  defineResource,
  type EntityId,
  isToyArtError,
  type Plugin,
  type Vec3,
  type World,
} from "@toyart/core";
import {
  Camera,
  ContactShadow,
  FeltTufts,
  GrassBender,
  GrassField,
  GroupCamera,
  GroupCameraTarget,
  Light,
  Mesh,
  Model,
  PaperCutout,
  ParallaxLayer,
  ParticleEmitter,
  Readability,
  ShaftCard,
  Water,
} from "./components.ts";
import { Decal } from "./decals/decal_component.ts";
import { GroupFramingResource } from "./camera/group_framing_resource.ts";
import { ParticleBurst } from "./particles/particle_burst.ts";
import { RenderDeviceLost, RenderDeviceRestored } from "./device_events.ts";
import type { QualityLevel } from "./quality.ts";
import { renderErrors } from "./render_errors.ts";
import type { Renderer, RendererPreference } from "./renderer.ts";
import { RendererFacade } from "./renderer_facade.ts";
import { renderSystems } from "./render_systems.ts";
import { loadBackend } from "./backend/load_backend.ts";
import { createRenderBackend, type RenderBackend } from "./backend/render_backend.ts";
import type { GeneratedContentApi } from "./backend/generated/generated_content.ts";
import { EMPTY_GENERATED_STATS } from "./backend/generated/generated_types.ts";

declare module "@toyart/core" {
  interface ResourceTypes {
    /** Browser Games only (M11 §12.1). */
    generatedContent: GeneratedContentApi;
  }
}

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
  /** World Y of the first world-layer hit straight below `origin` within maxDistance, or null (M03 §7.4). */
  groundBelow(origin: Readonly<Vec3>, maxDistance: number, ignore: EntityId | null): number | null;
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
  "Draws ECS Component data with the three.js WebGPURenderer: procedural toy meshes, Paper Cutouts, particles, the camera rigs, style lighting, the toy uber-material and the post pipeline of the Quality Preset.";

/** Every render Component (registered in headless and browser Games alike). */
const RENDER_COMPONENTS = [
  Mesh,
  Camera,
  Light,
  Readability,
  PaperCutout,
  ParallaxLayer,
  ParticleEmitter,
  FeltTufts,
  Model,
  Water,
  GroupCamera,
  GroupCameraTarget,
  // M16 §16: the decal Component (visual); the renderer part loads on the first decal.
  Decal,
  // M21 §6.3, §8.2, §12.1 (visual).
  GrassField,
  GrassBender,
  ShaftCard,
  ContactShadow,
] as const;

/** Every render event (registered in headless and browser Games alike). */
const RENDER_EVENTS = [ParticleBurst, RenderDeviceLost, RenderDeviceRestored] as const;

/** Plugin "render" for headless or browser Games. */
export function createRenderPlugin(options: RenderPluginOptions): RenderPlugin {
  if (options.mode === "headless") {
    return definePlugin({
      name: "render",
      doc: PLUGIN_DOC,
      components: RENDER_COMPONENTS,
      events: RENDER_EVENTS,
      resources: [GroupFramingResource],
    });
  }
  return createBrowserRenderPlugin(options);
}

function createBrowserRenderPlugin(options: RenderPluginOptions): RenderPlugin {
  const preference = options.renderer ?? "auto";
  const renderer = new RendererFacade(options.quality ?? "high", prefersReducedMotion() ? 0 : 1);
  let starting = false;
  let stopped = false;

  /** A new backend on `element` with the Renderer's current settings (start and recovery). */
  const createBackend = async (
    world: World,
    container: HTMLElement,
    element: HTMLCanvasElement,
    requested: RendererPreference,
  ): Promise<RenderBackend> => {
    const three = await loadBackend().catch((cause: unknown) => {
      throw renderErrors.noRendererBackend({
        requested,
        reason: `three.js failed to load: ${cause instanceof Error ? cause.message : cause}`,
      });
    });
    return await createRenderBackend({
      three,
      world,
      container,
      canvas: element,
      preference: requested,
      quality: renderer.configuredLevel,
      autoQuality: renderer.autoQualityPreference,
      stats: renderer.stats,
      debugPreset: () => world.resource("style").preset,
      cameraPhysics: options.cameraPhysics,
      shake: renderer,
      host: renderer, // M18: dynamic resolution, flashes, device loss, engine seams
      animationLod: renderer.animationLod,
      accessibility: renderer.accessibility,
    });
  };

  /** Makes `created` the running backend drawing to `element`. */
  const install = (created: RenderBackend, element: HTMLCanvasElement): void => {
    renderer.backendInstance = created;
    renderer.canvasElement = element;
    if (renderer.wireframePreference) created.setWireframe(true);
    renderer.applyEditorPreference(created); // M08: settings made before start
  };

  const start = async (world: World, container: HTMLElement): Promise<void> => {
    if (starting || renderer.backendInstance !== null) return;
    starting = true;
    stopped = false; // a start after stop() (engine retries a failed start) creates a new backend
    const element = createCanvas(container);
    try {
      const created = await createBackend(world, container, element, preference);
      if (stopped) {
        created.dispose();
        element.remove();
        return;
      }
      install(created, element);
      renderer.deviceLoss.attach(deviceLossContext(world, container));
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

  /** M18 §9: how Device Loss Recovery detaches the lost backend and creates its replacement. */
  const deviceLossContext = (world: World, container: HTMLElement) => ({
    world,
    detach: () => {
      const lost = renderer.backendInstance;
      const canvas = renderer.canvasElement;
      if (lost === null || canvas === null) return null;
      renderer.configuredLevel = lost.qualityLevel; // the new backend starts at the same level
      renderer.autoQualityPreference = lost.autoQuality;
      renderer.backendInstance = null; // the render Systems stop drawing
      try {
        lost.dispose();
      } catch {
        // A lost device may refuse parts of the disposal; the new backend does not need them.
      }
      return { backend: lost.backend, canvas };
    },
    create: async (element: HTMLCanvasElement, backend: "webgpu" | "webgl2") => {
      const created = await createBackend(world, container, element, backend);
      try {
        await created.prewarm(); // §9.2 step 2: the Quality warm-up before the first Frame
      } catch (error) {
        created.dispose();
        throw error;
      }
      if (stopped) {
        created.dispose();
        return;
      }
      install(created, element);
    },
    simulate: () => renderer.backendInstance?.simulateDeviceLoss?.() ?? false,
  });

  const stop = (): void => {
    renderer.deviceLoss.attach(null);
    stopped = true;
    renderer.backendInstance?.dispose();
    renderer.backendInstance = null;
    renderer.canvasElement?.remove();
    renderer.canvasElement = null;
  };

  const plugin = definePlugin({
    name: "render",
    doc: PLUGIN_DOC,
    components: RENDER_COMPONENTS,
    events: RENDER_EVENTS,
    resources: [
      GroupFramingResource,
      generatedContentResource(() => renderer.backendInstance?.generated ?? null),
    ],
    systems: renderSystems(() => renderer.backendInstance, () => renderer.deviceLoss.frameDrawn()),
  });

  return { ...plugin, renderer, start, stop };
}

/**
 * Since M11 (§12.1): the Resource `generatedContent` of browser Games: `whenIdle()` waits until
 * render has no generation job pending and no result waiting to be applied; `stats()` is
 * `RenderStats.generated`. Before start (and after stop) it is idle with every count 0.
 */
function generatedContentResource(content: () => GeneratedContentApi | null) {
  return defineResource("generatedContent", {
    doc:
      "Generated content of render (M11): whenIdle() after jobs and applies settle; stats() = renderer.stats.generated.",
    create: (): GeneratedContentApi => ({
      whenIdle: () => content()?.whenIdle() ?? Promise.resolve(),
      stats: () => content()?.stats() ?? EMPTY_GENERATED_STATS,
    }),
  });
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
