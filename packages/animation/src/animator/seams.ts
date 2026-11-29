/**
 * Internal seam of the animator fixed by stream 0 (M04 §18.2): what render reads of a compiled
 * Animation Graph (from the `animationGraphs` Resource, by name, once per slot bind).
 *
 * @module
 */

/** The parts of a compiled graph render needs to sample pose rows and procedural morphs. */
export interface CompiledGraph {
  readonly id: string;
  /** Index = clipIndex used in pose rows by render. */
  readonly clipNames: readonly string[];
  /** Procedural morph names (blink morph, ...): index = slot in the render snapshot's morph array. */
  readonly morphNames: readonly string[];
  readonly layerMasks: readonly (readonly string[] | null)[];
  readonly layerAdditive: readonly boolean[];
}
