/**
 * The felt tuft vertex stage (M03 contract §9.4): every cluster sways ±3° with a 4 s period from
 * `toyart_tickTime` (U6: no wall clock), offset by a per-instance phase, as a shear that grows with
 * the height above the patch (the base stays put).
 *
 * ```text
 * sway     = sin(3°) · sin(2π · tickTime / 4 + phase)
 * position = positionLocal + (sway · h, 0, 0.5 · sway · h)      h = positionGeometry.y · instance scale
 * ```
 *
 * `positionLocal` already has the instance matrix applied (three applies instancing before
 * `positionNode`), so the shear runs along one world direction for the whole patch, like a breeze.
 * The toy tuft graph (the `fuzz` solid graph with this stage) assigns `positionNode`; the phase is
 * the instanced attribute `tuftPhase` (radians) written by `tuft_meshes.ts`.
 *
 * @module
 */

import type { ThreeModule } from "../three_types.ts";
import type { Node } from "../seams.ts";
import { withExtras } from "../particles/three_extras.ts";

/** The per-instance phase attribute (radians). */
export const TUFT_PHASE_ATTRIBUTE = "tuftPhase";
/** Sway amplitude in degrees and period in seconds (§9.4). */
export const TUFT_SWAY_DEG = 3;
export const TUFT_SWAY_PERIOD_S = 4;

/** The tuft vertex stage: the swayed object-space position. */
export type TuftVertexStage = (params: { readonly tickTime: Node }) => {
  readonly positionNode: Node;
};

/** Creates the tuft vertex stage for one three.js module. */
export function createTuftVertexStage(three: ThreeModule): TuftVertexStage {
  const T = withExtras(three).TSL;
  return ({ tickTime }) => {
    const phase = T.attribute(TUFT_PHASE_ATTRIBUTE, "float");
    const sway = T.sin(tickTime.mul((2 * Math.PI) / TUFT_SWAY_PERIOD_S).add(phase)).mul(
      Math.sin((TUFT_SWAY_DEG * Math.PI) / 180),
    );
    // Height above the patch in object space: the instanced position minus the instance base.
    const height = T.positionLocal.y;
    return {
      positionNode: T.positionLocal.add(T.vec3(sway.mul(height), 0, sway.mul(height).mul(0.5))),
    };
  };
}

/** The sway shear factor at `tickTime` for `phase` (CPU reference of the stage, for tests). */
export function tuftSway(tickTime: number, phase: number): number {
  return Math.sin((TUFT_SWAY_DEG * Math.PI) / 180) *
    Math.sin((2 * Math.PI * tickTime) / TUFT_SWAY_PERIOD_S + phase);
}
