/**
 * The browser render backend implementation (M03 §11.1): composes the backend's parts
 * (`backend_parts.ts`), the Frame work of each render System (`frame_work.ts`), the post pipeline
 * of the current Quality Preset and the Quality controller, capture, stats and the debug pass.
 *
 * - `render.draw` keeps the canvas's last Frame while a Quality switch compiles or a capture runs.
 * - The recompile guard's exemption covers Quality switches, prewarm, captures and the settle
 *   windows of `settle_window.ts` (start-up, after a switch, a drawing-buffer resize).
 *
 * Every member receives the loaded three.js module; only `load_backend.ts` and the post addon
 * loader import it. None of the per-Frame methods writes Component data (invariant 6).
 *
 * @module
 */

import type { EntityId, Vec3, World } from "@toyart/core";
import type { StylePreset } from "@toyart/style";
import { type QualityLevel, type QualitySettings, qualitySettings } from "../quality.ts";
import { ProjectionSnapshot } from "../projection.ts";
import type {
  CapturedPixels,
  CaptureOptions,
  ProjectedPoint,
  RenderEffects,
  ScreenRect,
} from "../renderer.ts";
import {
  type BackendParts,
  createBackendParts,
  disposeBackendParts,
  startBackendParts,
} from "./backend_parts.ts";
import { capturePipelinePixels } from "./capture.ts";
import {
  cappedPixelRatio,
  disposeRenderer,
  observeContainerSize,
  watchRendererLoss,
} from "./create_renderer.ts";
import { drawDebugPass } from "./debug_pass.ts";
import { advanceNodeFrame } from "./frame_advance.ts";
import { FrameStats } from "./frame_stats.ts";
import { FrameWork } from "./frame_work.ts";
import { createToyFloorOutput } from "./materials/material_class.ts";
import { toyThree } from "./materials/toy_three.ts";
import { createEdgeInkStage } from "./outline/edge_pass.ts";
import { PostPipeline } from "./post/post_pipeline.ts";
import { watchVisibility } from "./quality/page_visibility.ts";
import { QualityController } from "./quality/quality_controller.ts";
import { createQualityTargets } from "./quality/quality_targets.ts";
import type { RenderBackend, RenderBackendOptions } from "./render_backend.ts";
import type { RenderAssetContext } from "./assets/mesh_loader.ts";
import { screenRectOf } from "./screen_rect_of.ts";
import { SettleWindow } from "./settle_window.ts";
import type { ThreeModule, Vector2, WebGPURenderer } from "./three_types.ts";
import type { PostAddons, PostTsl } from "./three_types_post.ts";

/** Longest Frame delta the DoF focus smoothing integrates (a hidden tab). */
const MAX_FOCUS_DT = 0.25;
/** Longest wait for a running Quality switch before a capture goes ahead (600 polls of 16 ms). */
const MAX_SWITCH_POLLS = 600;

/** The running browser backend (see the module doc). */
export class BrowserRenderBackend implements RenderBackend {
  readonly backend: "webgpu" | "webgl2";
  readonly adapter: "swiftshader" | "gpu" | "unknown";
  /** The pipeline in use (replaced only by a Quality switch). */
  pipeline: PostPipeline;
  /** The Quality Preset's settings (cull distances, pixel ratio cap). */
  settings: QualitySettings;
  readonly #three: ThreeModule;
  readonly #world: World;
  readonly #renderer: WebGPURenderer;
  readonly #parts: BackendParts;
  readonly #work: FrameWork;
  readonly #quality: QualityController<PostPipeline>;
  readonly #stats: FrameStats;
  readonly #settle: SettleWindow;
  readonly #debugPreset: () => Readonly<StylePreset>;
  readonly #stopWatching: (() => void)[];
  #capturing = false;
  #wireframe = false;
  /** The camera of the last drawn Frame (projectEntity / projectPoint, M05 §7.1). */
  readonly #projection = new ProjectionSnapshot();
  readonly #cssSize: Vector2;
  /**
   * The pixel ratio cap of the Quality Preset on the canvas: set at start and at a switch's swap
   * (§8.5 step 6), never earlier, so a resize while a switch compiles keeps the shown level's cap.
   */
  #shownPixelRatioCap: number;

  constructor(
    options: RenderBackendOptions,
    renderer: WebGPURenderer,
    backend: "webgpu" | "webgl2",
    adapter: "swiftshader" | "gpu" | "unknown",
    addons: PostAddons,
  ) {
    const { three, world } = options;
    const level = options.quality;
    this.settings = qualitySettings(level);
    this.#shownPixelRatioCap = this.settings.pixelRatioCap;
    this.backend = backend;
    this.adapter = adapter;
    this.#three = three;
    this.#world = world;
    this.#renderer = renderer;
    this.#debugPreset = options.debugPreset;
    this.#cssSize = new three.Vector2();
    // render.draw resets the render counts itself, so stats.drawCalls is exactly one Frame (all
    // passes of the pipeline) whatever order three's own animation loop runs in.
    renderer.info.autoReset = false;
    const parts = createBackendParts(three, renderer, {
      world,
      settings: this.settings,
      cameraPhysics: options.cameraPhysics,
      shake: options.shake,
    });
    this.#parts = parts;
    this.#settle = new SettleWindow(parts.counters, new three.Vector2());
    this.#settle.begin(); // the start-up Frames settle inside the exemption (settle_window.ts)
    this.#work = new FrameWork(world, parts, () => this.settings);
    this.#stats = new FrameStats(options.stats);

    const floorOutput = createToyFloorOutput(toyThree(three));
    const edgeInk = createEdgeInkStage(three.TSL as unknown as PostTsl);
    const buildPipeline = (next: QualityLevel) =>
      new PostPipeline({
        three,
        addons,
        renderer,
        scene: parts.scene,
        camera: parts.cameraRig.camera,
        level: next,
        backend,
        uniforms: parts.postUniforms,
        tickTime: parts.styleUniforms.shared.tickTime,
        floorOutput,
        edgeInk,
      });
    this.pipeline = buildPipeline(level);
    this.#quality = new QualityController(
      createQualityTargets({
        three,
        renderer,
        counters: parts.counters,
        backend: this,
        buildPipeline,
        apply: (next) => this.#applyQualitySettings(next),
        showPixelRatioCap: (cap) => {
          this.#shownPixelRatioCap = cap;
          renderer.setPixelRatio(cappedPixelRatio(cap));
        },
        afterSwap: () => this.#settle.begin(),
      }),
      level,
      options.autoQuality ?? false,
    );

    startBackendParts(parts, world);
    this.#work.uploadStyle(world.resource("time").alpha);
    this.#stopWatching = [
      watchRendererLoss(renderer, options.canvas, backend),
      observeContainerSize(
        options.container,
        renderer,
        parts.cameraRig.camera,
        () => this.#shownPixelRatioCap,
      ),
      watchVisibility((visible) => this.#quality.pageVisible = visible),
    ];
  }

  get qualityLevel(): QualityLevel {
    return this.#quality.level;
  }

  get effects(): RenderEffects {
    return this.pipeline.effects;
  }

  get qualitySwitching(): boolean {
    return this.#quality.switching;
  }

  get autoQuality(): boolean {
    return this.#quality.autoQuality;
  }

  set autoQuality(value: boolean) {
    this.#quality.autoQuality = value;
  }

  snapshot(): void {
    this.#work.snapshot();
    this.#parts.sync.snapshot();
    this.#parts.cutouts.snapshot();
  }

  quality(): void {
    if (!this.#capturing) this.#quality.frame(this.#stats.times.last);
  }

  style(): void {
    if (!this.#capturing) this.#work.uploadStyle(this.#world.resource("time").alpha);
  }

  sync(): void {
    if (!this.#capturing) this.#work.sync(this.#world.resource("time").alpha);
  }

  skinning(): void {
    if (!this.#capturing) this.#work.skinning();
  }

  particles(): void {
    if (!this.#capturing) this.#work.particles();
  }

  camera(): void {
    if (!this.#capturing) this.#work.camera(false);
  }

  lights(): void {
    if (!this.#capturing) this.#work.lights();
  }

  cull(): void {
    if (!this.#capturing) this.#work.cull();
  }

  draw(): void {
    if (this.#capturing || this.#quality.switching) return; // the canvas keeps the last Frame
    const time = this.#world.resource("time");
    const parts = this.#parts;
    this.#work.applyFrameUniforms(
      Math.min(time.realDelta > 0 ? time.realDelta : time.delta, MAX_FOCUS_DT),
      false,
    );
    advanceNodeFrame(this.#renderer); // FRAME-updated passes render even in step() Frames
    this.#settle.checkSize(this.#renderer);
    this.#renderer.info.reset();
    this.pipeline.render();
    this.#settle.frameDrawn();
    this.#captureProjection();
    drawDebugPass(
      this.#three,
      this.#renderer,
      this.#world,
      parts.debugDraw,
      parts.debugScene,
      parts.cameraRig.camera,
      this.#debugPreset,
    );
    this.#stats.update(
      this.#renderer,
      parts.counters,
      this.#work.visibleObjects,
      parts.materials.size,
      time.realDelta,
    );
  }

  setQuality(level: QualityLevel): Promise<void> {
    return this.#quality.request(level);
  }

  prewarm(): Promise<void> {
    return this.#quality.prewarm();
  }

  capturePixels(options: CaptureOptions = {}): Promise<CapturedPixels> {
    const parts = this.#parts;
    const size = this.#renderer.getDrawingBufferSize(new this.#three.Vector2());
    // The capture's size is a new variant of every post pass that samples a resized pass texture
    // (three 0.187 builds those quads once per size): exempt from the guard, like a resize.
    parts.counters.beginQualitySwitch();
    return capturePipelinePixels(
      {
        three: this.#three,
        renderer: this.#renderer,
        backend: this.backend,
        targets: parts.captureTargets,
        counters: parts.counters,
        pipeline: () => this.pipeline,
        waitForQualitySwitch: () => this.#waitForQualitySwitch(),
        setCapturing: (capturing) => this.#capturing = capturing,
        prepareFrame: (deterministic, width, height) =>
          this.#work.prepareFrame(deterministic, width, height),
        renderDebug: () => this.#renderer.render(parts.debugScene, parts.cameraRig.camera),
      },
      {
        width: options.width ?? Math.max(1, Math.floor(size.x)),
        height: options.height ?? Math.max(1, Math.floor(size.y)),
        debug: options.debug ?? false,
        deterministic: options.deterministic ?? false,
      },
    ).finally(() => parts.counters.endQualitySwitch());
  }

  frameTimes(): number[] {
    return this.#stats.times.toArray();
  }

  screenRect(id: EntityId, width: number, height: number): ScreenRect | null {
    const object = this.objectOf(id);
    if (object === undefined) return null;
    const restore = this.#work.prepareFrame(true, width, height);
    try {
      return screenRectOf(object, this.#parts.cameraRig.camera, width, height);
    } finally {
      restore();
    }
  }

  objectOf(id: EntityId): unknown {
    return this.#parts.sync.drawnSlotOf(id)?.object ?? this.#parts.cutouts.objectOf(id);
  }

  projectEntity(id: EntityId, offset: Readonly<Vec3>, out: ProjectedPoint): boolean {
    const object = this.objectOf(id) as {
      readonly matrixWorld?: { readonly elements: ArrayLike<number> };
    } | undefined;
    const m = object?.matrixWorld?.elements;
    if (m === undefined) return false;
    return this.#projection.projectRelative(
      m[12] + offset.x,
      m[13] + offset.y,
      m[14] + offset.z,
      out,
    );
  }

  projectPoint(position: Readonly<Vec3>, out: ProjectedPoint): boolean {
    return this.#projection.projectWorld(position, out);
  }

  get wireframe(): boolean {
    return this.#wireframe;
  }

  setWireframe(on: boolean): void {
    if (on === this.#wireframe) return;
    this.#wireframe = on;
    const parts = this.#parts;
    parts.materials.setWireframe(on);
    parts.sync.hulls.setWireframe(on);
    parts.cutoutHulls.setWireframe(on);
    this.#settle.begin(); // the pipelines rebuild once for the new material keys
  }

  models(): { static: number; skinned: number; placeholders: number; loading: number } {
    return this.#parts.sync.modelCounts({ static: 0, skinned: 0, placeholders: 0, loading: 0 });
  }

  assetContext(): RenderAssetContext {
    return { three: this.#three, renderer: this.#renderer };
  }

  dispose(): void {
    for (const stop of this.#stopWatching) stop();
    this.pipeline.dispose();
    disposeBackendParts(this.#parts);
    disposeRenderer(this.#renderer);
  }

  /** Records the camera, Floating Origin and CSS size of the Frame just drawn. Allocation-free. */
  #captureProjection(): void {
    const camera = this.#parts.cameraRig.camera;
    const size = this.#renderer.getSize(this.#cssSize);
    this.#projection.capture(
      camera.projectionMatrix.elements,
      camera.matrixWorldInverse.elements,
      camera.near,
      camera.far,
      this.#world.resource("floatingOrigin").position,
      size.x,
      size.y,
    );
  }

  /** Step 2 of a Quality switch: everything of the level except the pixel ratio (§8.5). */
  #applyQualitySettings(level: QualityLevel): void {
    const settings = qualitySettings(level);
    const parts = this.#parts;
    this.settings = settings;
    this.#renderer.shadowMap.enabled = settings.shadowMapSize > 0;
    parts.lighting.applyQuality(settings);
    parts.sync.applyQuality(settings);
    parts.particles.setCapacity(settings.particleCapacity, settings.particleMultiplier);
    parts.particles.setScatterDensity(settings.scatterDensity);
    parts.materials.setMaterialClass(settings.materialClass);
    parts.sky.setOctaves(settings.skyCloudOctaves);
  }

  async #waitForQualitySwitch(): Promise<void> {
    for (let poll = 0; poll < MAX_SWITCH_POLLS && this.#quality.busy; poll++) {
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
  }
}
