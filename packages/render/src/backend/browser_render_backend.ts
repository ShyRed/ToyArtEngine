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
import { disposeRenderer, observeContainerSize, watchRendererLoss } from "./create_renderer.ts";
import { scaledPixelRatio } from "./resolution_scale.ts";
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
  /** `renderer.resolutionScale` (M16 §17.4): multiplies the capped device pixel ratio. */
  #resolutionScale = 1;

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
    this.generated = parts.generated;
    this.#settle = new SettleWindow(parts.counters, new three.Vector2());
    this.#settle.begin(); // the start-up Frames settle inside the exemption (settle_window.ts)
    this.#work = new FrameWork(world, parts, () => this.settings);
    this.#stats = new FrameStats(options.stats);

    const floorOutput = createToyFloorOutput(toyThree(three));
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
        edgeInk,
      });
    this.pipeline = buildPipeline(level);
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
          renderer.setPixelRatio(scaledPixelRatio(cap, this.#resolutionScale));
        },
        afterSwap: () => this.#settle.begin(),
      }),
      level,
      options.autoQuality ?? false,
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
    this.#stopWatching = [
      watchRendererLoss(renderer, options.canvas, backend),
      observeContainerSize(
        options.container,
        renderer,
        parts.cameraRig.camera,
        () => this.#shownPixelRatioCap,
        () => this.#resolutionScale,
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
    if (this.#capturing || this.#quality.switching) return; // the canvas keeps the last Frame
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
    editor.activePipeline(this.pipeline).render();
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
  }

  setQuality(level: QualityLevel): Promise<void> {
    return this.#quality.request(level);
  }

  async prewarm(): Promise<void> {
    // Since M11: generated material variants compile with the Level (generated_warm_up.ts).
    await this.generated.prewarm(() => this.#quality.prewarm());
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
        setCapturing: (capturing) => {
          this.#capturing = capturing;
          if (solo && capturing) this.thumbnails.applySolo();
          else if (solo) this.thumbnails.restoreSolo();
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
    if (scale === this.#resolutionScale) return;
    this.#resolutionScale = scale;
    // three keeps the CSS size and resizes the drawing buffer; the post pass nodes follow it at
    // their next render, so the change shows in the next Frame without re-creating anything.
    this.#renderer.setPixelRatio(scaledPixelRatio(this.#shownPixelRatioCap, scale));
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
    for (const stop of this.#stopWatching) stop();
    this.editor.dispose();
    this.#water.dispose();
    this.#decals.dispose();
    this.pipeline.dispose();
    disposeBackendParts(this.#parts);
    disposeRenderer(this.#renderer);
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
    parts.sync.applyQuality(settings);
    parts.particles.setCapacity(settings.particleCapacity, settings.particleMultiplier);
    parts.particles.setScatterDensity(settings.scatterDensity);
    parts.generated.applyQuality(settings);
    parts.materials.setMaterialClass(settings.materialClass);
    parts.sky.setOctaves(settings.skyCloudOctaves);
  }

  async #waitForQualitySwitch(): Promise<void> {
    for (let poll = 0; poll < MAX_SWITCH_POLLS && this.#quality.busy; poll++) {
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
  }
}
