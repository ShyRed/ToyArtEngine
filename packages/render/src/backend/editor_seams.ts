/**
 * The editor seams of one browser backend (M08 contract §6.1, §6.3, §8.1, §15.3), kept apart from
 * `browser_render_backend.ts`: the View Override (perspective on the game camera, orthographic on
 * its own `OrthographicCamera` with its own post pipeline), the editor layer, editor hide and lock,
 * the selection outline, picking candidates and the view of the last drawn Frame. Derived render
 * state only: nothing here writes Component data.
 *
 * - Perspective: after `render.camera` placed the game camera, the override overwrites its pose
 *   and projection; clearing the override re-applies the rig's projection on the next Frame.
 * - Orthographic: a real `OrthographicCamera` drawn through a second `PostPipeline` built for it
 *   (the scene pass and GTAO are bound to their camera at build time), rebuilt after a Quality
 *   switch; DoF is skipped by zeroing its weights after the Frame uniforms (§8.1).
 * - A new override projection opens a settle window of the recompile guard (a projection change,
 *   M03 §8.6).
 *
 * @module
 */

import { type EntityId, type Vec3, type World } from "@toyart/core";
import { EditorVisibility } from "../editor_view/editor_hidden.ts";
import { SelectionOutline } from "../editor_view/selection_outline.ts";
import {
  applyOrthographicView,
  applyPerspectiveView,
  sanitizeView,
  viewOfGameCamera,
} from "../editor_view/view_override.ts";
import type { PickCandidate } from "../picking/pick.ts";
import type { QualityLevel } from "../quality.ts";
import type { ViewOverride } from "../renderer.ts";
import type { BackendParts } from "./backend_parts.ts";
import type { PostPipeline } from "./post/post_pipeline.ts";
import type {
  Object3D,
  OrthographicCamera,
  PerspectiveCamera,
  ThreeModule,
} from "./three_types.ts";

/** Builds a post pipeline of a Quality Preset for a camera. */
export type PipelineBuilder = (level: QualityLevel, camera: unknown) => PostPipeline;

/** What the culling of one Frame needs from the editor (see `culling.ts`). */
export interface EditorCullState {
  /** The absolute position layer distances are measured from (the override's, else the rig's). */
  readonly cameraPosition: Readonly<Vec3>;
  readonly showEditorLayer: boolean;
  readonly hidden: ReadonlySet<EntityId>;
}

/** The editor seams of one backend (see the module doc). */
export class EditorSeams {
  readonly visibility: EditorVisibility = new EditorVisibility();
  readonly outline: SelectionOutline;
  readonly #three: ThreeModule;
  readonly #world: World;
  readonly #parts: BackendParts;
  readonly #buildPipeline: PipelineBuilder;
  readonly #settle: () => void;
  #override: ViewOverride | null = null;
  #ortho: OrthographicCamera | null = null;
  #orthoPipeline: PostPipeline | null = null;
  #lastOverride: ViewOverride | null = null;
  #drawn = false;
  readonly #cull: {
    cameraPosition: Readonly<Vec3>;
    showEditorLayer: boolean;
    hidden: ReadonlySet<EntityId>;
  };

  constructor(
    three: ThreeModule,
    world: World,
    parts: BackendParts,
    buildPipeline: PipelineBuilder,
    settle: () => void,
  ) {
    this.#three = three;
    this.#world = world;
    this.#parts = parts;
    this.#buildPipeline = buildPipeline;
    this.#settle = settle;
    this.outline = new SelectionOutline(three);
    this.#cull = {
      cameraPosition: parts.cameraRig.position,
      showEditorLayer: false,
      hidden: this.visibility.hidden,
    };
    // Generated content follows the editor's hide state (its Entities have no mesh slot to cull).
    parts.generated.setEditorHidden(this.visibility.hidden);
  }

  /** The override in use (sanitized), or null. */
  get override(): ViewOverride | null {
    return this.#override;
  }

  /** Sets or clears the View Override (applied from the next `render.camera`). */
  setOverride(view: ViewOverride | null): void {
    const previous = this.#override;
    const next = view === null ? null : sanitizeView(view);
    this.#override = next;
    if (next?.projection !== previous?.projection) this.#settle();
    if (next === null && previous !== null) this.#parts.cameraRig.invalidateProjection();
  }

  /** `render.camera`, after the rig: places the camera the override draws through. */
  applyCamera(): void {
    const view = this.#override;
    if (view === null) return;
    const rigCamera = this.#parts.cameraRig.camera;
    const origin = this.#world.resource("floatingOrigin").position;
    if (view.projection === "perspective") {
      applyPerspectiveView(rigCamera, view, rigCamera.aspect, origin);
      this.#parts.cameraRig.invalidateProjection();
    } else {
      applyOrthographicView(this.#orthoCamera(), view, rigCamera.aspect, origin);
    }
  }

  /** The camera the Frame draws through. */
  activeCamera(): PerspectiveCamera | OrthographicCamera {
    return this.#override?.projection === "orthographic"
      ? this.#orthoCamera()
      : this.#parts.cameraRig.camera;
  }

  /** The pipeline the Frame draws with: `main`, or the orthographic one at the same level. */
  activePipeline(main: PostPipeline): PostPipeline {
    if (this.#override?.projection !== "orthographic") return main;
    let pipeline = this.#orthoPipeline;
    if (pipeline !== null && pipeline.level !== main.level) {
      pipeline.dispose();
      pipeline = null;
    }
    if (pipeline === null) {
      pipeline = this.#buildPipeline(main.level, this.#orthoCamera());
      this.#orthoPipeline = pipeline;
      this.#settle();
    }
    return pipeline;
  }

  /** After the Frame uniforms: DoF off in orthographic views (§8.1). */
  afterFrameUniforms(): void {
    if (this.#override?.projection !== "orthographic") return;
    const uniforms = this.#parts.postUniforms;
    uniforms.dofTiltWeight.value = 0;
    uniforms.dofStageWeight.value = 0;
  }

  /** The editor's part of `render.cull` (one reused object: allocation-free per Frame). */
  cullState(rigPosition: Readonly<Vec3>): EditorCullState {
    const view = this.#override;
    const state = this.#cull;
    state.cameraPosition = view === null ? rigPosition : view.position;
    state.showEditorLayer = view !== null;
    return state;
  }

  /** After culling: editor-hidden Paper Cutouts are not drawn either. */
  hideCutouts(): void {
    const hidden = this.visibility.hidden;
    if (hidden.size === 0) return;
    for (const id of hidden) {
      const mesh = this.#parts.cutouts.objectOf(id);
      if (mesh !== undefined) mesh.visible = false;
    }
  }

  /** Before drawing: (re)attaches the selection outline to the current render objects. */
  beforeDraw(objectOf: (id: EntityId) => unknown, pixelRatio: number): void {
    if (this.outline.selected.length === 0) return;
    this.outline.update(objectOf as (id: EntityId) => Object3D | undefined, pixelRatio);
  }

  /** After drawing: records which view the Frame used (allocation-free; read by `lastView`). */
  recordView(): void {
    this.#drawn = true;
    this.#lastOverride = this.#override;
  }

  /**
   * The view of the last drawn Frame; null before the first one. The game camera's view is read
   * from the camera state that Frame left (computed on demand, so drawing allocates nothing).
   */
  get lastView(): ViewOverride | null {
    if (!this.#drawn) return null;
    if (this.#lastOverride !== null) return this.#lastOverride;
    const rig = this.#parts.cameraRig;
    const camera = rig.camera;
    return viewOfGameCamera({
      position: camera.position,
      yawDeg: rig.yawDeg,
      pitchDeg: rig.viewPitchDeg,
      fovDeg: camera.fov,
      near: camera.near,
      far: camera.far,
      viewDistance: rig.viewDistance,
    }, this.#world.resource("floatingOrigin").position);
  }

  /**
   * Every drawn Entity as a picking candidate (mesh slots, model slots, Paper Cutouts, generated
   * content).
   */
  *candidates(): IterableIterator<PickCandidate> {
    const sync = this.#parts.sync;
    for (const slot of sync.slots) yield { id: slot.id, object: slot.object, layer: slot.layer };
    for (const slot of sync.models.slots) {
      yield { id: slot.id, object: slot.object, layer: slot.layer };
    }
    for (const { id, mesh } of this.#parts.cutouts.drawn()) {
      yield { id, object: mesh as unknown as Object3D, layer: "props" };
    }
    // Generated content of `recipe` and `kitGrid` Entities (they have no mesh slot).
    yield* this.#parts.generated.pickCandidates();
  }

  /** Frees the orthographic pipeline and the outline. */
  dispose(): void {
    this.#orthoPipeline?.dispose();
    this.#orthoPipeline = null;
    this.outline.dispose();
  }

  #orthoCamera(): OrthographicCamera {
    if (this.#ortho === null) {
      this.#ortho = new this.#three.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
      this.#ortho.name = "editor:orthographicCamera";
    }
    return this.#ortho;
  }
}
