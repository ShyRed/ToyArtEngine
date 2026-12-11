/**
 * The Frame work of the render Systems (M03 §11.1) on a backend's parts: style upload, sync,
 * particles, camera, lights, culling and the Frame uniforms; plus the capture's Frame preparation
 * (§11.6 steps 2–4), which runs the same work at alpha 1 with every rig spring and the DoF focus
 * snapped, and restores their state afterwards. Allocation-free per Frame (the frame inputs are
 * refilled objects).
 *
 * @module
 */

import { degToRad, type World } from "@toyart/core";
import type { QualitySettings } from "../quality.ts";
import type { BackendParts } from "./backend_parts.ts";
import type { RenderClock } from "./render_time.ts";
import type { CameraFrame } from "./camera_rig.ts";
import { cullByLayer } from "./culling.ts";
import type { EditorCullState } from "./editor_seams.ts";
import type { SyncFrame } from "./render_sync.ts";

/** A frame-input object refilled every Frame instead of allocating a new one. */
type Reusable<T> = { -readonly [K in keyof T]: T[K] };

/** Smallest pitch sine the visible-area estimate uses (30°; M01 used 0.1 for its 52° pitch). */
const SHALLOW_VIEW_SINE = 0.5;

/** The per-System work of one backend (see the module doc). */
export class FrameWork {
  /** Meshes left visible by the last cull. */
  visibleObjects = 0;
  readonly #world: World;
  readonly #parts: BackendParts;
  readonly #settings: () => QualitySettings;
  readonly #clock: RenderClock;
  readonly #syncFrame: Reusable<SyncFrame>;
  readonly #cameraFrame: Reusable<CameraFrame>;

  /** `clock` is `renderer.time` (M21 §16): every shader time input reads it. */
  constructor(
    world: World,
    parts: BackendParts,
    settings: () => QualitySettings,
    clock: RenderClock,
  ) {
    this.#world = world;
    this.#clock = clock;
    this.#parts = parts;
    this.#settings = settings;
    const origin = world.resource("floatingOrigin").position;
    this.#syncFrame = {
      style: world.resource("style"),
      uniforms: parts.styleUniforms,
      alpha: 1,
      tick: -1,
      origin,
      aim: parts.cameraRig.aim,
      cameraYawDeg: 0,
      visibleHalfExtent: 0,
    };
    this.#cameraFrame = {
      cameraStyle: parts.frameStyle.camera,
      perspective: world.resource("perspective").current,
      realDelta: 0,
      delta: 0,
      elapsed: 0,
      frame: 0,
      origin,
    };
  }

  /** `render.style`: the style uniforms interpolated by `alpha`, materials, hulls, Frame style. */
  uploadStyle(alpha: number): void {
    const world = this.#world;
    const style = world.resource("style");
    const time = world.resource("time");
    const { styleUniforms, materials, sync, frameStyle, phases, sky } = this.#parts;
    styleUniforms.upload(style, alpha);
    // The Frame shows the state between the last two Ticks: (completed − 1 + alpha) Ticks, through
    // the render clock (M21 §16), which holds it while frozen.
    const clock = this.#clock;
    styleUniforms.setTickTime(clock.advance(Math.max(time.tick - 1 + alpha, 0) * time.fixedDelta));
    phases.advance(style.vector, time.tick, time.fixedDelta); // the start; then render.snapshot
    if (clock.frozen) phases.writeAt(style.vector, clock.nowS);
    else phases.writeFrame(alpha);
    sky.applyPhases(phases.frame);
    materials.applyStyle(styleUniforms, style);
    materials.applyPulsePhases();
    sync.hulls.applyStyle(styleUniforms);
    this.#parts.cutoutHulls.applyStyle(styleUniforms);
    frameStyle.read(styleUniforms.frameVector, styleUniforms.revision);
  }

  /** `render.snapshot` (every Tick): the Tick-integrated phases (`tick_phases.ts`). */
  snapshot(): void {
    const time = this.#world.resource("time");
    this.#parts.phases.advance(this.#world.resource("style").vector, time.tick, time.fixedDelta);
  }

  /** `render.sync`: meshes (with hulls and blob shadows) and Paper Cutouts at `alpha`. */
  sync(alpha: number): void {
    const world = this.#world;
    const frame = this.#syncFrame;
    frame.alpha = alpha;
    frame.tick = world.resource("time").tick;
    frame.origin = world.resource("floatingOrigin").position;
    this.#parts.sync.sync(frame);
    this.#parts.cutouts.sync(frame);
    this.#parts.generated.sync(frame.origin);
  }

  /**
   * `render.skinning`: samples the skinned model slots (after sync, M04 §12.6); Animation LOD
   * skips some (M18 §10) unless `full` (deterministic captures).
   */
  skinning(full = false): void {
    this.#parts.sync.sample(this.#syncFrame, full);
  }

  /** `render.particles`: bursts and emitters (after sync), born on the render clock (M21 §16). */
  particles(): void {
    const clock = this.#clock;
    const frame = this.#syncFrame;
    const particles = this.#parts.particles;
    particles.renderTimeOffsetS = clock.frozen
      ? clock.nowS -
        Math.max(frame.tick - 1 + frame.alpha, 0) * this.#world.resource("time").fixedDelta
      : 0;
    particles.update(this.#world, frame);
  }

  /** `render.camera`; `snap` snaps every spring, look-ahead, dead zone and blend. */
  camera(snap: boolean): void {
    const world = this.#world;
    const time = world.resource("time");
    const frame = this.#cameraFrame;
    frame.perspective = world.resource("perspective").current;
    frame.realDelta = time.realDelta;
    frame.delta = time.delta;
    frame.elapsed = time.elapsed;
    frame.frame = time.frame;
    frame.origin = world.resource("floatingOrigin").position;
    this.#parts.cameraRig.update(frame, snap);
  }

  /** `render.lights`: key, back, hemisphere, ambient and the light pool. */
  lights(): void {
    const frame = this.#syncFrame;
    frame.cameraYawDeg = this.#parts.cameraRig.yawDeg;
    frame.visibleHalfExtent = this.#visibleHalfExtent();
    frame.origin = this.#world.resource("floatingOrigin").position;
    this.#parts.lighting.update(frame);
  }

  /**
   * `render.cull`: layer distances (decor scaled by the Quality Preset) and `hidden`. Since M08 the
   * editor's state (`editor_seams.ts`): distances from the View Override, the editor layer while
   * it is set, and editor-hidden Entities. Since M23 (§6.1) also the generated decor draws.
   */
  cull(editor?: EditorCullState): void {
    const showDebug = this.#world.resource("debugDraw").enabled;
    const decorScale = this.#settings().drawDistanceScale;
    const camera = editor?.cameraPosition ?? this.#parts.cameraRig.position;
    const showEditor = editor?.showEditorLayer ?? showDebug;
    const hidden = editor?.hidden;
    const { slots, models } = this.#parts.sync;
    this.visibleObjects = cullByLayer(slots, camera, showDebug, decorScale, showEditor, hidden) +
      cullByLayer(models.slots, camera, showDebug, decorScale, showEditor, hidden);
    this.#parts.generated.cullDecor(camera); // M23 §6.1: Decor Cells beyond the decor distance
  }

  /**
   * The post, sky and DoF focus uniforms for the Frame about to render (draw and captures). `dt`
   * drives the focus smoothing; `snap` snaps it (deterministic captures).
   */
  applyFrameUniforms(dt: number, snap: boolean): void {
    const rig = this.#parts.cameraRig;
    this.#parts.frameStyle.apply(
      rig.camera,
      rig.aim,
      this.#world.resource("floatingOrigin").position,
      rig.yawDeg,
      dt,
      snap,
    );
  }

  /**
   * Capture steps 2–4 (§11.6) for a `width / height` view; returns the restore function. The
   * deterministic mode renders the exact state after the last Tick (alpha 1, Tick time) with every
   * rig spring and the DoF focus snapped; their state is saved and restored.
   */
  prepareFrame(deterministic: boolean, width: number, height: number): () => void {
    const { cameraRig, frameStyle } = this.#parts;
    const camera = cameraRig.camera;
    const aspect = camera.aspect;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (deterministic) {
      cameraRig.saveState();
      frameStyle.saveFocus();
      this.uploadStyle(1);
      this.sync(1);
      this.skinning(true);
      this.particles();
      this.camera(true);
      this.lights();
      this.cull();
    }
    this.applyFrameUniforms(0, deterministic);
    return () => {
      if (deterministic) {
        cameraRig.restoreState();
        frameStyle.restoreFocus();
      }
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      cameraRig.invalidateProjection();
    };
  }

  /** Half the larger visible ground extent of the rig's view (diorama.md "Visible area math"). */
  #visibleHalfExtent(): number {
    const rig = this.#parts.cameraRig;
    const height = 2 * rig.viewDistance * Math.tan(degToRad(rig.viewFovDeg) / 2);
    const width = height * rig.camera.aspect;
    // Shallow views (side-scroller 4°, follow 20°) look across the ground, not down on it: the
    // floor keeps the shadow area near the framed part instead of the whole depth to the horizon.
    const depth = height / Math.max(Math.sin(degToRad(rig.viewPitchDeg)), SHALLOW_VIEW_SINE);
    return Math.max(width, depth) / 2;
  }
}
