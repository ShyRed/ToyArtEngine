/**
 * The browser render backend's interface and factory: one method per render System (§7.3, M03
 * §11.1), plus capture, Quality Presets, prewarm, screen rectangles and disposal. The
 * implementation is `browser_render_backend.ts`.
 *
 * Every member receives the loaded three.js module; only `load_backend.ts` (and the post addon
 * loader) import it. None of the per-Frame methods writes Component data (invariant 6).
 *
 * @module
 */

import type { EntityId, Vec3, World } from "@toyart/core";
import type { StylePreset } from "@toyart/style";
import { type QualityLevel, qualitySettings } from "../quality.ts";
import type { AnimationLodSettings } from "../animation_lod.ts";
import type { RenderAccessibility } from "../accessibility.ts";
import type {
  CapturedPixels,
  CaptureOptions,
  ProjectedPoint,
  RenderEffects,
  RendererPreference,
  RenderStats,
  ScreenRect,
} from "../renderer.ts";
import { type AdapterSource, readAdapterClass } from "./adapter_info.ts";
import type { RenderAssetContext } from "./assets/mesh_loader.ts";
import type { CameraRigOptions } from "./camera_rig.ts";
import type { BackendHost } from "./backend_host.ts";
import { createRenderer, disposeRenderer } from "./create_renderer.ts";
import { loadPostAddons } from "./post/load_post_addons.ts";
import type { ThreeModule } from "./three_types.ts";
import type { PostAddons } from "./three_types_post.ts";

import type { EditorPicking } from "./editor_picking.ts";
import type { EditorSeams } from "./editor_seams.ts";
import type { GeneratedContentApi } from "./generated/generated_content.ts";
import type { ThumbnailRenderer } from "./thumbnail_renderer.ts";
import type { ViewOverride } from "../renderer.ts";
import type { RenderEnvironment } from "../environment.ts";
import type { TextureBakes } from "../bakes.ts";
import type { RenderGrass } from "../grass/grass_types.ts";
import type { RenderImpostors } from "../impostors/impostor_types.ts";
import type { LevelWarmUpTimings } from "../pipeline_warm_up.ts";

/** Render statistics the backend updates in place (exposed read-only as `Renderer.stats`). */
export type MutableRenderStats = { -readonly [K in keyof RenderStats]: RenderStats[K] };

/** Everything `createRenderBackend` needs. */
export interface RenderBackendOptions {
  readonly three: ThreeModule;
  readonly world: World;
  readonly container: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly preference: RendererPreference;
  /** The Quality Preset to start with (already resolved from "auto" by engine). */
  readonly quality: QualityLevel;
  /** The step-down monitor starts active (createGame({ quality: "auto" })). Default false. */
  readonly autoQuality?: boolean;
  /** Updated in place every Frame. */
  readonly stats: MutableRenderStats;
  /** Physics reads for camera avoidance, side-scroller framing and blob shadows; optional. */
  readonly cameraPhysics?: CameraRigOptions["cameraPhysics"];
  /** The Renderer handle whose shakeScale the camera reads every Frame. Default: shake scale 1. */
  readonly shake?: CameraRigOptions["shake"];
  /** Since M18 (§10): `renderer.animationLod`, read every Frame. Default: the defaults. */
  readonly animationLod?: AnimationLodSettings;
  /**
   * Since M18 (§13.1): `renderer.accessibility`, read every Frame (gameplay outline width and
   * opacity floor, §13.5). Default: every knob at its default.
   */
  readonly accessibility?: RenderAccessibility;
  /**
   * The materialized Style Preset, read only while debug drawing is on (debug colors resolve
   * Palette Slots by name; dev builds only, §11.5). Hot paths never read `style.preset` (§16.6).
   */
  readonly debugPreset: () => Readonly<StylePreset>;
  /** Test seam: the post addon factories (default: loaded from three's addons). */
  readonly addons?: PostAddons;
  /**
   * Since M18: the Renderer side (dynamic resolution state, Adaptive Quality memory, flashes, the
   * engine's target fps and profiler, device loss reports). Absent in tests: dynamic resolution
   * off, no flashes, losses only logged.
   */
  readonly host?: BackendHost;
}

/** The running backend: one method per render System, plus capture, quality and disposal. */
export interface RenderBackend {
  readonly backend: "webgpu" | "webgl2";
  /** renderer.adapter (fixed after start). */
  readonly adapter: "swiftshader" | "gpu" | "unknown";
  /** The Quality Preset in use (renderer.quality). */
  readonly qualityLevel: QualityLevel;
  /** True while a Quality switch is compiling. */
  readonly qualitySwitching: boolean;
  /** The current post pipeline's effects (renderer.effects). */
  readonly effects: RenderEffects;
  /** The step-down monitor (renderer.autoQuality). */
  autoQuality: boolean;
  /** `render.snapshot` (postTick). */
  snapshot(): void;
  /** `render.quality` (preRender, first): pending Quality switch and the step-down monitor. */
  quality(): void;
  /** `render.style` (preRender). */
  style(): void;
  /** `render.sync` (preRender). */
  sync(): void;
  /** `render.skinning` (preRender, after render.sync): pose rows into bones and morphs (M04 §12.6). */
  skinning(): void;
  /** `render.camera` (preRender). */
  camera(): void;
  /** `render.lights` (preRender). */
  lights(): void;
  /** `render.particles` (preRender, after render.sync): particle bursts and emitters. */
  particles(): void;
  /** `render.cull` (preRender). */
  cull(): void;
  /** `render.draw` (render). */
  draw(): void;
  /** Switch at the next Frame boundary (§8.5). Unknown level: TAE2009 (thrown). */
  setQuality(level: QualityLevel): Promise<void>;
  /**
   * Scene-pass compile and one off-screen render inside the guard exemption (§8.5 steps 4–5).
   * Since M23 (§8.3) a backend that runs the Level warm-up resolves to its split.
   */
  prewarm(): Promise<LevelWarmUpTimings | void>;
  capturePixels(options?: CaptureOptions): Promise<CapturedPixels>;
  /** The last <= 600 Frame durations in ms, oldest first (a copy). */
  frameTimes(): number[];
  /** Projected rectangle of an Entity's render object, with the deterministic capture's camera. */
  screenRect(id: EntityId, width: number, height: number): ScreenRect | null;
  objectOf(id: EntityId): unknown;
  /** `renderer.projectEntity` (M05 §7.1): the drawn object's position plus `offset`, last drawn camera. */
  projectEntity(id: EntityId, offset: Readonly<Vec3>, out: ProjectedPoint): boolean;
  /** `renderer.projectPoint` (M05 §7.1): an absolute World Position, last drawn camera and origin. */
  projectPoint(position: Readonly<Vec3>, out: ProjectedPoint): boolean;
  /** DEV-20 debug wireframe on every toy material and hull. */
  readonly wireframe: boolean;
  setWireframe(on: boolean): void;
  /**
   * `renderer.resolutionScale` (M16 §17.4): the multiplier of the capped device pixel ratio
   * (already clamped by the facade); resizes the drawing buffer only. Optional for test doubles.
   */
  setResolutionScale?(scale: number): void;
  /** glTF model slot counts (a fresh object; `renderInfo().models`, M04 §12.7). */
  models(): {
    static: number;
    skinned: number;
    placeholders: number;
    loading: number;
    skinnedSampled: number;
  };
  /** The three module and renderer the Asset loaders use (M04 §12.2). */
  assetContext(): RenderAssetContext;
  /** Since M08: View Override, editor layer, hide and lock, selection outline (§6.3, §8.1, §15.3). */
  readonly editor: EditorSeams;
  /**
   * `renderer.setViewOverride` (M08 §8.1): sets the View Override and, when one is set, projects
   * through it at once (`projectPoint` and `projectEntity` do not wait for the next Frame).
   */
  setViewOverride(view: ViewOverride | null): void;
  /** Since M08: `pick`, `pickRect` and `screenRay` (§6.1). */
  readonly picking: EditorPicking;
  /** Since M08: `thumbnail` (§14.3). */
  readonly thumbnails: ThumbnailRenderer;
  /** Since M18 (§9.4): loses the device or context on purpose; false when it cannot. */
  simulateDeviceLoss?(): boolean;
  /** Since M11: the generated content (§11; the `generatedContent` Resource reads it). */
  readonly generated?: GeneratedContentApi;
  /**
   * Since M21 (§5, §11.2, §12, §13): `renderer.environment`, `bakes`, `grass` and `impostors`.
   * Optional for test doubles; the browser backend always has them.
   */
  readonly environment?: RenderEnvironment;
  readonly bakes?: TextureBakes;
  readonly grass?: RenderGrass;
  readonly impostors?: RenderImpostors;
  dispose(): void;
}

/**
 * Creates the renderer (TAE2001 if no backend works) and everything that draws with it. The
 * backend module (scene parts, post pipeline, editor seams) is a lazy chunk like three.js itself,
 * fetched while the renderer initialises, so the eager bundle stays small (M06 §16.4).
 */
export async function createRenderBackend(options: RenderBackendOptions): Promise<RenderBackend> {
  const backendModule = import("./browser_render_backend.ts");
  backendModule.catch(() => {}); // awaited below; a failed renderer must not leave it unhandled
  const addons = options.addons ?? await loadPostAddons();
  const { renderer, backend } = await createRenderer(
    options.three,
    options.canvas,
    options.preference,
    qualitySettings(options.quality),
  );
  try {
    const adapter = await readAdapterClass(renderer as unknown as AdapterSource, backend);
    const { BrowserRenderBackend } = await backendModule;
    return new BrowserRenderBackend(options, renderer, backend, adapter, addons);
  } catch (error) {
    disposeRenderer(renderer);
    throw error;
  }
}
