/**
 * Far outlines (PERF-12, M18 contract §10): the hull outline of a skinned Entity that is not
 * sampled every Frame (no `playerInput`, no `groupCameraTarget`, role not `"player"`) is hidden
 * beyond {@link FAR_OUTLINE_DISTANCE_M} from the active camera and shown again within
 * {@link FAR_OUTLINE_SHOW_DISTANCE_M} (hysteresis), both × the Quality Preset's
 * `drawDistanceScale`.
 *
 * Only a hull whose current material was drawn once may be hidden: a hull counts as drawn after a
 * Frame in which it was left visible while its model was visible (the last cull's result), so
 * showing it later never compiles a pipeline on first visibility (ADR 0035). A hidden hull whose
 * material changed is shown again until it was drawn with the new one. Hiding toggles `visible` of the hull mesh
 * only: style never does (U1), and no render object is created or removed.
 *
 * Three-free and allocation-free per Frame (the distance travels in a holder's field, not as a
 * call argument).
 *
 * @module
 */

/** Hulls of non-player skinned Entities hide beyond this distance, m (TUNED, × drawDistanceScale). */
export const FAR_OUTLINE_DISTANCE_M = 40;
/** Hidden far hulls show again within this distance, m (hysteresis, × drawDistanceScale). */
export const FAR_OUTLINE_SHOW_DISTANCE_M = 36;

/** What far outlines read and write of a hull mesh (three's `Mesh`). */
export interface FarHull {
  visible: boolean;
  readonly material: unknown;
}

/**
 * The far-outline state of one backend: thresholds of the Frame, the squared camera distance of
 * the Entity being updated, and the material each hull was last drawn with.
 */
export class FarOutlines {
  /** Squared hide distance of this Frame (m²). */
  hideSq = 1600.5;
  /** Squared show distance of this Frame (m²). */
  showSq = 1296.5;
  /** Squared distance from the camera of the Entity being updated (m²; written by the caller). */
  distanceSq = 0.5;
  /** Hulls hidden after the last update (renderInfo, tests). */
  hidden = 0;
  readonly #drawn = new WeakMap<FarHull, unknown>();

  /** The thresholds of a Frame from the Quality Preset's `drawDistanceScale`. */
  begin(quality: { readonly drawDistanceScale: number }): void {
    const scale = quality.drawDistanceScale > 0 ? quality.drawDistanceScale : 1;
    const hide = FAR_OUTLINE_DISTANCE_M * scale;
    const show = FAR_OUTLINE_SHOW_DISTANCE_M * scale;
    this.hideSq = hide * hide;
    this.showSq = show * show;
    this.hidden = 0;
  }

  /**
   * Updates one hull of an Entity at {@link distanceSq}: `always` (sampled every Frame) shows it;
   * `modelVisible` is the model's visibility after the last cull (a visible hull of a visible model
   * counts as drawn). Returns the hull's new `visible`.
   */
  update(hull: FarHull, always: boolean, modelVisible: boolean): boolean {
    const material = hull.material;
    const drawn = this.#drawn.get(hull) === material;
    let visible: boolean;
    if (always || !drawn) visible = true;
    else if (hull.visible) visible = !(this.distanceSq > this.hideSq);
    else visible = this.distanceSq < this.showSq;
    if (hull.visible !== visible) hull.visible = visible;
    // Left visible with a visible model, it is drawn this Frame: it may hide from the next one.
    if (visible && modelVisible && !drawn) this.#drawn.set(hull, material);
    if (!visible) this.hidden++;
    return visible;
  }

  /** True when `hull` was drawn with its current material (tests). */
  drawnOnce(hull: FarHull): boolean {
    return this.#drawn.get(hull) === hull.material;
  }
}
