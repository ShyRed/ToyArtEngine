/**
 * The browser render backend implementation (M03 §11.1): composes the backend's parts
 * (`backend_parts.ts`), the Frame work of each render System (`frame_work.ts`), the post pipeline
 * of the current Quality Preset and the Quality controller, capture, stats and the debug pass.
 *
 * - `render.draw` keeps the canvas's last Frame while a Quality switch or a scene pass compile
 *   (`post/scene_compile_lock.ts`, M21 §9.1) runs, or a capture runs, and while a new Level waits
 *   for its warm-up (`level_draw_hold.ts`; only the visual members' per-Frame work runs then).
 * - The recompile guard's exemption covers Quality switches, prewarm, captures and the settle
 *   windows of `settle_window.ts` (start-up, after a switch, a drawing-buffer resize).
 * - Since M21: every shader time input reads the render clock (`renderer.time`, §16); while it is
 *   frozen, dynamic resolution holds and Adaptive Quality is off. The environment light, Texture
 *   Bakes, Grass Fields and Impostors come from the factory seams of `visual_members.ts`.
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
import { disposeRenderer, observeContainerSize } from "./create_renderer.ts";
import { scaledPixelRatio } from "./resolution_scale.ts";
import { drawDebugPass } from "./debug_pass.ts";
import { advanceNodeFrame } from "./frame_advance.ts";
import { FrameStats } from "./frame_stats.ts";
import {
  installRenderPassCounter,
  type PassCountedRenderer,
  type RenderPassCounter,
} from "./passes/render_pass_counter.ts";
import { FrameWork } from "./frame_work.ts";
import { createToyFloorOutput, createToyNormalOutput } from "./materials/material_class.ts";
import { toyThree } from "./materials/toy_three.ts";
import { createEdgeInkStage } from "./outline/edge_pass.ts";
import { PostPipeline } from "./post/post_pipeline.ts";
import { sceneCompileLock } from "./post/scene_compile_lock.ts";
import { registerRenderWorkQueues } from "./work/render_work_queues.ts";
import { watchVisibility } from "./quality/page_visibility.ts";
import { QualityController } from "./quality/quality_controller.ts";
import { createQualityTargets } from "./quality/quality_targets.ts";
import type { RenderBackend, RenderBackendOptions } from "./render_backend.ts";
import type { RenderAssetContext } from "./assets/mesh_loader.ts";
import { screenRectOf } from "./screen_rect_of.ts";
import { SettleWindow } from "./settle_window.ts";
import type { ThreeModule, Vector2, WebGPURenderer } from "./three_types.ts";
import { EditorSeams } from "./editor_seams.ts";
import { updateModelLods } from "../lod/model_lod.ts";
import { defaultAnimationLodSettings } from "./skinning/animation_lod.ts";
import { WaterRenderer } from "../water/water_renderer.ts";
import { DecalHook } from "./decal_hook.ts";
import type { GeneratedContent } from "./generated/generated_content.ts";
import { EditorPicking } from "./editor_picking.ts";
import { ThumbnailRenderer } from "./thumbnail_renderer.ts";
import type { ViewOverride } from "../renderer.ts";
import type { PostAddons, PostTsl } from "./three_types_post.ts";
import type { BackendHost } from "./backend_host.ts";
import { type DeviceLossWatcher, watchDeviceLoss } from "./device_loss/device_loss_watcher.ts";
import { FlashFrame } from "./flash/flash_frame.ts";
import { resolveFlashColor } from "./flash/flash_color.ts";
import { GpuTiming, type GpuTimingFrame } from "./gpu_timing.ts";
import {
  type AdaptiveFrameSample,
  createAdaptiveQualityMemory,
} from "./quality/adaptive_quality.ts";
import {
  DynamicResolutionController,
  type DynamicResolutionState,
} from "./quality/dynamic_resolution.ts";
import { RenderClock } from "./render_time.ts";
import { ShadowModeControl } from "./shadows/shadow_mode_control.ts";
import { createLevelWarmUpHost } from "./quality/level_warm_up_host.ts";
import { LevelDrawHold } from "./level_draw_hold.ts";
import { currentLevelId } from "./level_view.ts";
import { type LevelWarmUpHost, runLevelWarmUp } from "./quality/warm_up.ts";
import type { LevelWarmUpTimings } from "../pipeline_warm_up.ts";
import {
  applyVisualMembersQuality,
  createVisualMembers,
  disposeVisualMembers,
  type VisualMembers,
  visualMembersBeforeDraw,
  visualMembersPlanView,
} from "./visual_members.ts";

/** Longest Frame delta the DoF focus smoothing integrates (a hidden tab). */
const MAX_FOCUS_DT = 0.25;
/** Longest wait for a running Quality switch before a capture goes ahead (600 polls of 16 ms). */
const MAX_SWITCH_POLLS = 600;
/** The frame rate dynamic resolution and Adaptive Quality judge against without a host (M18 §7). */
const DEFAULT_TARGET_FPS = 60;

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
  /** The per-pass draw counter (PERF-17, M24 §4.2). */
  readonly #passes: RenderPassCounter;
  readonly #settle: SettleWindow;
  readonly #debugPreset: () => Readonly<StylePreset>;
  readonly #stopWatching: (() => void)[];
  #capturing = false;
  /** Capture readbacks in progress: the canvas keeps its last Frame meanwhile (`capture.ts`). */
  #readbacks = 0;
  #wireframe = false;
  /** Since M13: the `water` surfaces (REN-17, `water/water_renderer.ts`). */
  readonly #water: WaterRenderer;
  /** Since M16: decals, whose renderer loads on the first decal Entity (`decal_hook.ts`). */
  readonly #decals: DecalHook;
  /** Since M08: View Override, editor layer, hide/lock, selection outline (`editor_seams.ts`). */
  readonly editor: EditorSeams;
  /** Since M08: pick, pickRect and screenRay (`editor_picking.ts`). */
  readonly picking: EditorPicking;
  /** Since M08: `renderer.thumbnail` (`thumbnail_renderer.ts`). */
  readonly thumbnails: ThumbnailRenderer;
  /** Since M11: Recipe and Kit Grid content (`generated/generated_content.ts`). */
  readonly generated: GeneratedContent;
  /** Since M21 (§16): `renderer.time` (the host's clock; a backend without a host owns one). */
  readonly #clock: RenderClock;
  /** Since M21: environment, bakes, grass and Impostors (`visual_members.ts`). */
  readonly #visual: VisualMembers;
  /** Unregisters the render Work Queues (M24 §3.4). */
  readonly #unregisterWork: () => void;
  /** Since M21 (§8.1): the key light's shadow mode (start, Quality switch, Level warm-up). */
  readonly #shadows: ShadowModeControl;
  /** Since M21 (§9.1): the Level warm-up's steps on this backend. */
  readonly #levelWarmUp: LevelWarmUpHost;
  /** Since M21 (§9.1, PERF-03): no scene draw while a new Level waits for its warm-up. */
  readonly #levelDrawHold: LevelDrawHold;
  /** `objectOf` as a stored function (no closure per Frame). */
  readonly #objectOfId = (id: EntityId): unknown => this.objectOf(id);
  /** The camera of the last drawn Frame (projectEntity / projectPoint, M05 §7.1). */
  readonly #projection = new ProjectionSnapshot();
  readonly #cssSize: Vector2;
  /**
   * The pixel ratio cap of the Quality Preset on the canvas: set at start and at a switch's swap
   * (§8.5 step 6), never earlier, so a resize while a switch compiles keeps the shown level's cap.
   */
  #shownPixelRatioCap: number;
  /**
   * Since M18 (§8): the dynamic resolution state (shared with `renderer.dynamicResolution`); its
   * `ceiling` is `renderer.resolutionScale` (M16 §17.4) and its `scale` multiplies the capped
   * device pixel ratio.
   */
  readonly #dynamic: DynamicResolutionState;
  readonly #dynamicController: DynamicResolutionController;
  readonly #host: BackendHost | null;
  /** Since M18 (§13.7): Screen Flash and Luminance Guard uniforms. */
  readonly #flash: FlashFrame | null;
  /** Since M18 (§5.3): GPU time from timestamp queries. */
  readonly #gpu: GpuTiming;
  /** `renderer.stats` (`scale` is the effective resolution scale, M18 §5.3). */
  readonly #renderStats: RenderBackendOptions["stats"];
  readonly #gpuFrame: GpuTimingFrame = { active: false, realDelta: 0, sink: null };
  /** Since M18 (§9): the device loss watcher. */
  readonly #lossWatcher: DeviceLossWatcher;
  /** The Frame inputs of dynamic resolution and Adaptive Quality (refilled each Frame). */
  readonly #sample: AdaptiveFrameSample = {
    intervalMs: 0,
    targetMs: 1000 / DEFAULT_TARGET_FPS,
    gpuMs: NaN,
    frameWorkMs: NaN,
    dynamicAtFloor: false,
    dynamicAtCeiling: true,
    targetRelaxed: false,
  };
  /** `performance.now()` at the start of this Frame's render work (`render.quality`). */
  #workStartMs = NaN;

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
    this.#host = options.host ?? null;
    this.#clock = this.#host?.renderTime ?? new RenderClock();
    this.#dynamic = this.#host?.dynamicResolutionState ??
      { enabled: false, scale: 1, ceiling: 1 };
    this.#dynamicController = new DynamicResolutionController(this.#dynamic);
    this.#gpu = new GpuTiming(renderer, backend, options.stats);
    this.#renderStats = options.stats;
    // render.draw resets the render counts itself, so stats.drawCalls is exactly one Frame (all
    // passes of the pipeline) whatever order three's own animation loop runs in.
    renderer.info.autoReset = false;
    // M24 §4.2: draws attributed to passes, installed before the renderer's first render.
    this.#passes = installRenderPassCounter(renderer as unknown as PassCountedRenderer);
    const parts = createBackendParts(three, renderer, {
      world,
      settings: this.settings,
      cameraPhysics: options.cameraPhysics,
      shake: options.shake,
      // The View Override camera, as `render.cull` uses (the editor exists before any sync).
      viewPosition: (rig) => this.editor.cullState(rig).cameraPosition,
    });
    this.#parts = parts;
    this.generated = parts.generated;
    this.#settle = new SettleWindow(parts.counters, new three.Vector2());
    this.#settle.begin(); // the start-up Frames settle inside the exemption (settle_window.ts)
    this.#work = new FrameWork(world, parts, () => this.settings, this.#clock);
    this.#visual = createVisualMembers({
      three,
      renderer,
      world,
      scene: parts.scene,
      backend,
      adapter,
      settings: () => this.settings,
      clock: this.#clock,
      materials: parts.materials,
      parts,
      activeCamera: () => this.editor.activeCamera(),
      cameraPhysics: options.cameraPhysics,
    });
    this.#stats = new FrameStats(options.stats, this.#passes);
    this.#shadows = new ShadowModeControl({
      three,
      world,
      lighting: parts.lighting,
      backend,
      csm: addons.csm ?? null,
      rig: () => parts.cameraRig.rigName,
    });
    this.#shadows.apply(this.settings); // M21 §8.1: at start

    const floorOutput = createToyFloorOutput(toyThree(three));
    const normalOutput = createToyNormalOutput(toyThree(three)); // M21 §8.2: contact receivers
    const edgeInk = createEdgeInkStage(three.TSL as unknown as PostTsl);
    const buildPipeline = (next: QualityLevel, camera: unknown = parts.cameraRig.camera) =>
      new PostPipeline({
        three,
        addons,
        renderer,
        scene: parts.scene,
        camera,
        level: next,
        backend,
        uniforms: parts.postUniforms,
        tickTime: parts.styleUniforms.shared.tickTime,
        floorOutput,
        normalOutput,
        edgeInk,
      });
    this.pipeline = buildPipeline(level);
    this.#levelWarmUp = createLevelWarmUpHost({
      three,
      renderer,
      world,
      scene: parts.scene,
      counters: parts.counters,
      visual: this.#visual,
      shadows: this.#shadows,
      pipeline: () => this.pipeline,
      settings: () => this.settings,
      level: () => this.#quality.level,
      now: () => performance.now(), // the warm-up split (M23 §8.3)
    });
    this.#levelDrawHold = new LevelDrawHold(() => currentLevelId(world));
    this.editor = new EditorSeams(three, world, parts, buildPipeline, () => this.#settle.begin());
    this.picking = new EditorPicking(three, world, this.editor, this.#projection);
    this.thumbnails = new ThumbnailRenderer(
      three,
      world,
      parts,
      (options) => this.capturePixels(options),
    );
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
          this.#dynamicController.reset(); // M18 §8.2: a Quality switch starts at the ceiling
          this.#applyPixelRatio();
        },
        afterSwap: () => this.#settle.begin(),
      }),
      level,
      options.autoQuality ?? false,
      this.#host?.adaptiveMemory ?? createAdaptiveQualityMemory(),
    );
    const host = this.#host;
    this.#flash = host === null ? null : new FlashFrame(
      host,
      parts.postUniforms,
      (color, out) =>
        resolveFlashColor(
          parts.colors,
          world.resource("style"),
          parts.styleUniforms.framePalette,
          color,
          out,
        ),
    );

    startBackendParts(parts, world);
    // M18 §10: Animation LOD and far outlines read renderer.animationLod, the Quality in use, the
    // active camera and the frustum of the last drawn Frame; §13.5: gameplay hulls read
    // renderer.accessibility.
    parts.sync.skinning.attach({
      settings: options.animationLod ?? defaultAnimationLodSettings(),
      quality: () => this.settings,
      camera: () => this.editor.cullState(parts.cameraRig.position).cameraPosition,
      frustum: this.#projection,
    }, parts.sync.hulls);
    if (options.accessibility !== undefined) {
      parts.sync.hulls.setAccessibility(options.accessibility);
    }
    this.#water = new WaterRenderer(three, {
      world,
      scene: parts.scene,
      tickTime: parts.styleUniforms.shared.tickTime,
      skyColor: () => parts.sky.uniforms.horizon.value,
    });
    this.#water.start();
    this.#decals = new DecalHook({
      three,
      world,
      scene: parts.scene,
      materials: parts.materials,
      shared: parts.styleUniforms.shared,
      materialClass: () => this.settings.materialClass,
    });
    this.#decals.start();
    this.#work.uploadStyle(world.resource("time").alpha);
    this.#lossWatcher = watchDeviceLoss(
      renderer,
      options.canvas,
      backend,
      (reason, simulated, restored) => this.#host?.deviceLost(reason, simulated, restored),
    );
    this.#stopWatching = [
      () => this.#lossWatcher.stop(),
      observeContainerSize(
        options.container,
        renderer,
        parts.cameraRig.camera,
        () => this.#shownPixelRatioCap,
        () => this.#effectiveScale(),
        () => this.#dynamicController.reset(), // M18 §8.2: a resize starts at the ceiling
      ),
      watchVisibility((visible) => this.#quality.pageVisible = visible),
    ];
    options.stats.scale = this.#effectiveScale();
    // M24 §3.4: this backend's generated content, bakes, Impostors, grass heights, scene
    // compiles and Quality switches are Work Queues until it is disposed.
    this.#unregisterWork = registerRenderWorkQueues(world, {
      generated: parts.generated,
      visual: this.#visual,
      compiles: sceneCompileLock(renderer),
      quality: this.#quality,
    });
  }

  get environment(): VisualMembers["environment"] {
    return this.#visual.environment;
  }

  get bakes(): VisualMembers["bakes"] {
    return this.#visual.bakes;
  }

  get grass(): VisualMembers["grass"] {
    return this.#visual.grass;
  }

  get impostors(): VisualMembers["impostors"] {
    return this.#visual.impostors;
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
    if (this.#capturing) return;
    this.#workStartMs = performance.now();
    const sample = this.#fillSample();
    // M21 §16: a frozen render clock holds dynamic resolution and turns Adaptive Quality off.
    const frozen = this.#clock.frozen;
    if (frozen && !this.#quality.frozen) {
      this.#dynamicController.reset(); // back to the Player's scale (the ceiling)
      this.#applyPixelRatio();
    }
    this.#quality.frozen = frozen;
    // M18 §8.2: dynamic resolution first (only while the page is visible), then Adaptive Quality.
    if (this.#quality.pageVisible && !this.#quality.switching && !frozen) {
      if (this.#dynamicController.frame(sample)) this.#applyPixelRatio();
      sample.dynamicAtFloor = this.#dynamicController.atFloor;
      sample.dynamicAtCeiling = this.#dynamicController.atCeiling;
    }
    this.#quality.frame(sample);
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
    if (this.#capturing) return;
    this.#work.camera(false);
    this.editor.applyCamera(); // the View Override (M08 §8.1)
  }

  lights(): void {
    if (!this.#capturing) this.#work.lights();
  }

  cull(): void {
    if (this.#capturing) return;
    this.#work.cull(this.editor.cullState(this.#parts.cameraRig.position));
    this.editor.hideCutouts();
    // M13 (REN-19): imported mesh LOD levels by projected size.
    updateModelLods(
      this.#parts.sync.models.slots,
      this.editor.activeCamera(),
      this.settings.drawDistanceScale,
      this.settings.meshLodBias, // M18 §11: low draws one level coarser
    );
    // M13 (REN-17): water surfaces follow the camera and the Floating Origin.
    this.#water.update(
      this.#parts.cameraRig.position,
      this.#world.resource("floatingOrigin").position,
      this.#quality.level,
    );
    // M16 (REN-16): decal fades, limits and builds (despawns are Frame-phase commands).
    this.#decals.update(this.#world.resource("floatingOrigin").position, this.#quality.level);
  }

  draw(): void {
    // The canvas keeps the last Frame while a capture, a Quality switch or a scene pass compile
    // runs (M21 §9.1: a render during a compile builds against the compile's target and MRT).
    if (this.#capturing || this.#quality.switching || sceneCompileLock(this.#renderer).busy) {
      return;
    }
    if (this.#levelDrawHold.held() || this.#visual.bakes.draining || this.#readbacks > 0) {
      // The Level's pipelines compile in its warm-up, not one stalled Frame at a time (§9.1);
      // a capture's readback waits for the capture alone (`capture.ts`).
      visualMembersBeforeDraw(this.#visual); // bakes, environment and Impostors keep up
      return;
    }
    const time = this.#world.resource("time");
    const parts = this.#parts;
    const editor = this.editor;
    this.#work.applyFrameUniforms(
      Math.min(time.realDelta > 0 ? time.realDelta : time.delta, MAX_FOCUS_DT),
      false,
    );
    editor.afterFrameUniforms();
    editor.beforeDraw(this.#objectOfId, this.#renderer.getPixelRatio());
    advanceNodeFrame(this.#renderer); // FRAME-updated passes render even in step() Frames
    this.#settle.checkSize(this.#renderer);
    this.#renderer.info.reset();
    this.#flash?.beforeDraw(); // M18 §13.7: flash and guard uniforms
    visualMembersBeforeDraw(this.#visual); // M21: environment regeneration and friends
    const pipeline = editor.activePipeline(this.pipeline);
    pipeline.render();
    this.#flash?.afterDraw(pipeline.probe);
    this.#settle.frameDrawn();
    this.#captureProjection();
    editor.recordView();
    drawDebugPass(
      this.#three,
      this.#renderer,
      this.#world,
      parts.debugDraw,
      parts.debugScene,
      editor.activeCamera(),
      this.#debugPreset,
    );
    this.#stats.update(
      this.#renderer,
      parts.counters,
      this.#work.visibleObjects,
      parts.materials.size,
      time.realDelta,
    );
    parts.generated.writeStats(this.#stats.generated);
    parts.generated.drawables.owners.writeStats(this.#stats.owners); // M23 §4.7
    this.#afterFrame(time);
  }

  setQuality(level: QualityLevel): Promise<void> {
    return this.#quality.request(level);
  }

  async prewarm(): Promise<LevelWarmUpTimings> {
    // Since M11: generated material variants compile with the Level (generated_warm_up.ts).
    // Since M21 (§9.1): the Level warm-up (shadow mode, environment, compile, hidden Frames).
    // Since M21 (§11.2): Texture Bakes the cache missed render in play once the warm-up is done;
    // since M23 (§8.2) the Impostor species the cache missed too. §8.3: the warm-up's split.
    const level = this.#levelDrawHold.warmUpStarted();
    let timings: LevelWarmUpTimings = { compileMs: 0, hiddenFramesMs: 0, presentMs: 0 };
    try {
      await this.generated.prewarm(async () => {
        const { compileMs, hiddenFramesMs, presentMs } = await runLevelWarmUp(this.#levelWarmUp);
        timings = { compileMs, hiddenFramesMs, presentMs };
      });
    } finally {
      this.#visual.bakes.startDeferred();
      this.#visual.impostors.startDeferred();
      this.#levelDrawHold.warmedUp(level);
    }
    return timings;
  }

  capturePixels(options: CaptureOptions = {}): Promise<CapturedPixels> {
    const parts = this.#parts;
    const size = this.#renderer.getDrawingBufferSize(new this.#three.Vector2());
    // The capture's size is a new variant of every post pass that samples a resized pass texture
    // (three 0.187 builds those quads once per size): exempt from the guard, like a resize.
    parts.counters.beginQualitySwitch();
    // M08: a thumbnail captures its object alone (`solo`); otherwise the View Override, the editor
    // layer and editor hiding apply, and `editor: false` leaves the selection outline out.
    const solo = this.thumbnails.active;
    const editor = this.editor;
    return capturePipelinePixels(
      {
        three: this.#three,
        renderer: this.#renderer,
        backend: this.backend,
        targets: parts.captureTargets,
        counters: parts.counters,
        pipeline: () => solo ? this.pipeline : editor.activePipeline(this.pipeline),
        waitForQualitySwitch: () => this.#waitForQualitySwitch(),
        // Since M21 (§11.2, §16): a deterministic capture shows the final models and Texture
        // Bakes. A slot built by the capture's own sync (after its warm-up and style upload) drew
        // without its bake and outline style in the first of two captures, but not the second.
        settleScene: async () => {
          this.#visual.grass.settleHeights(); // ground heights final, not one row per Frame
          this.#work.sync(1); // the alpha the capture's own sync uses (`FrameWork.prepareFrame`)
          await this.#visual.impostors.settle(); // every atlas now, not one species per Frame
          await this.#visual.bakes.whenIdle();
        },
        setCapturing: (capturing) => {
          this.#capturing = capturing;
          if (solo && capturing) this.thumbnails.applySolo();
          else if (solo) this.thumbnails.restoreSolo();
        },
        holdDraws: () => {
          this.#readbacks++;
          let held = true;
          return () => {
            if (held) this.#readbacks--;
            held = false;
          };
        },
        prepareFrame: (deterministic, width, height) => {
          const restore = this.#work.prepareFrame(deterministic, width, height);
          if (solo) {
            this.thumbnails.applySolo(); // again: a deterministic prepare re-culled everything
            this.thumbnails.placeSoloCamera();
          } else {
            editor.applyCamera();
            if (deterministic) {
              this.#work.cull(editor.cullState(parts.cameraRig.position));
              editor.hideCutouts();
              visualMembersPlanView(this.#visual); // grass, Impostors, shafts: snapped camera
            }
            editor.afterFrameUniforms();
          }
          const shown = solo || options.editor === false ? editor.outline.setVisible(false) : null;
          return () => {
            if (shown !== null) editor.outline.setVisible(shown);
            restore();
          };
        },
        renderDebug: () =>
          this.#renderer.render(
            parts.debugScene,
            solo ? parts.cameraRig.camera : editor.activeCamera(),
          ),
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
      // As a capture draws: through the View Override when the editor set one (M08 §8.1).
      this.editor.applyCamera();
      return screenRectOf(object, this.editor.activeCamera(), width, height);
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

  setViewOverride(view: ViewOverride | null): void {
    this.editor.setOverride(view);
    if (view === null || this.#capturing) return;
    // Place the override's camera and record its projection now, so projectPoint, projectEntity
    // and the gizmos drawn with them follow a view change before the next Frame is drawn.
    this.editor.applyCamera();
    this.#captureProjection();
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

  setResolutionScale(scale: number): void {
    if (scale === this.#dynamic.ceiling && this.#dynamic.scale === scale) return;
    this.#dynamic.ceiling = scale;
    this.#dynamicController.reset(); // M18 §8.2: back to the (new) ceiling
    this.#applyPixelRatio();
  }

  /** `__toyart.loseDevice()` (M18 §9.4): false when this backend cannot simulate a loss. */
  simulateDeviceLoss(): boolean {
    return this.#lossWatcher.simulate();
  }

  models(): ReturnType<RenderBackend["models"]> {
    const counts = this.#parts.sync.modelCounts({
      static: 0,
      skinned: 0,
      placeholders: 0,
      loading: 0,
    });
    // M18 §10: skinned Entities Animation LOD sampled in the last Frame.
    return { ...counts, skinnedSampled: this.#parts.sync.skinning.lod.sampled };
  }

  assetContext(): RenderAssetContext {
    return {
      three: this.#three,
      renderer: this.#renderer,
      textureMipSkip: this.settings.textureMipSkip, // M18 §11: read at load time
    };
  }

  dispose(): void {
    this.#unregisterWork();
    for (const stop of this.#stopWatching) stop();
    this.#gpu.dispose();
    this.editor.dispose();
    this.#water.dispose();
    this.#decals.dispose();
    disposeVisualMembers(this.#visual);
    this.pipeline.dispose();
    disposeBackendParts(this.#parts);
    disposeRenderer(this.#renderer);
  }

  /** min(resolutionScale, dynamic scale) (M18 §8.1). */
  #effectiveScale(): number {
    const dynamic = this.#dynamic;
    return dynamic.scale < dynamic.ceiling ? dynamic.scale : dynamic.ceiling;
  }

  /**
   * The effective pixel ratio: the Quality Preset's cap x min(resolutionScale, dynamic scale)
   * (M18 §8.1). three keeps the CSS size and resizes the drawing buffer; the post pass nodes follow
   * it at their next render, so the change shows in the next Frame without re-creating anything.
   */
  #applyPixelRatio(): void {
    const scale = this.#effectiveScale();
    this.#renderer.setPixelRatio(scaledPixelRatio(this.#shownPixelRatioCap, scale));
    this.#renderStats.scale = scale;
  }

  /** This Frame's dynamic resolution and Adaptive Quality inputs (allocation-free). */
  #fillSample(): AdaptiveFrameSample {
    const sample = this.#sample;
    const host = this.#host;
    const fps = host === null ? DEFAULT_TARGET_FPS : host.targetFps;
    sample.intervalMs = this.#world.resource("time").realDelta * 1000;
    sample.targetMs = 1000 / (fps > 0 ? fps : DEFAULT_TARGET_FPS);
    sample.targetRelaxed = host !== null && host.targetRelaxed;
    sample.gpuMs = this.#gpu.lastMs;
    sample.dynamicAtFloor = this.#dynamicController.atFloor;
    sample.dynamicAtCeiling = this.#dynamicController.atCeiling;
    return sample;
  }

  /** After a drawn Frame: render work time and GPU timing (M18 §5.3, §8.3). */
  #afterFrame(time: { readonly realDelta: number }): void {
    const start = this.#workStartMs;
    this.#sample.frameWorkMs = start === start ? performance.now() - start : NaN;
    const sink = this.#host?.gpuSink ?? null;
    const frame = this.#gpuFrame;
    frame.sink = sink;
    frame.active = (sink !== null && sink.enabled) || this.#quality.probing;
    frame.realDelta = time.realDelta;
    this.#gpu.frame(frame);
  }

  /** Records the camera, Floating Origin and CSS size of the Frame just drawn. Allocation-free. */
  #captureProjection(): void {
    const camera = this.editor.activeCamera(); // the View Override when set (M08 §6.1)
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
    this.#shadows.apply(settings); // M21 §8.1: cascades and filter of the new level
    parts.sync.applyQuality(settings);
    parts.particles.setCapacity(settings.particleCapacity, settings.particleMultiplier);
    parts.particles.setScatterDensity(settings.scatterDensity);
    parts.generated.applyQuality(settings);
    parts.materials.setMaterialClass(settings.materialClass);
    parts.sky.setOctaves(settings.skyCloudOctaves);
    applyVisualMembersQuality(this.#visual, settings);
  }

  async #waitForQualitySwitch(): Promise<void> {
    for (let poll = 0; poll < MAX_SWITCH_POLLS && this.#quality.busy; poll++) {
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    await sceneCompileLock(this.#renderer).idle(); // a Level warm-up compile (M21 §9.1)
  }
}
