/**
 * The vertex stage of generated content (M11 contract §11.3): wind sway for every generated
 * material, plus the distance fade for instanced batches.
 *
 * ```text
 * wave     = sin(2π · tickTime / windPeriod + instancePhase · 2π)
 * offset   = sway · windStrength · wave                       (along windDir in XZ)
 * fade     = 1 − smoothstep(fadeStart, fadeEnd, |view position of the instance origin|)
 * position = origin + (swayed − origin) · fade                 (instanced only)
 * ```
 *
 * `tickTime` is the shared `toyart_tickTime` uniform (U6: no wall clock). `sway` is the per-vertex
 * attribute from `MeshData.sway` (0 for Kit Pieces, rocks and trunks, so they never move);
 * `instancePhase` and `instanceOrigin` are per-instance attributes written by
 * `instanced_batches.ts`. `positionLocal` already has the instance matrix applied (three applies
 * instancing before `positionNode`), so the offset runs in the owner's space. Static batches
 * (non-instanced) sway with phase 0 and use normal culling instead of the fade.
 *
 * The CPU references {@link generatedSway} and {@link distanceFade} are what the tests check.
 *
 * @module
 */

import type { TslNode, TslUniform } from "../three_types.ts";
import type { ThreeModule } from "../three_types.ts";
import { withExtras } from "../particles/three_extras.ts";

/** Per-vertex sway weight attribute (from `MeshData.sway`). */
export const GENERATED_SWAY_ATTRIBUTE = "sway";
/** Per-instance tint attribute: vec2 (dL, dHue degrees). */
export const INSTANCE_TINT_ATTRIBUTE = "instanceTint";
/** Per-instance sway phase attribute: float in [0, 1) (the rank). */
export const INSTANCE_PHASE_ATTRIBUTE = "instancePhase";
/** Per-instance pivot in the owner's space: vec3 (distance fade). */
export const INSTANCE_ORIGIN_ATTRIBUTE = "instanceOrigin";

/** Wind of generated content (TUNED). */
export const WIND_DEFAULTS: {
  /** Unit wind direction in XZ. */
  readonly direction: { readonly x: number; readonly y: number };
  /** Offset of a vertex with sway 1, meters. */
  readonly strength: number;
  /** Seconds per sway cycle. */
  readonly periodS: number;
} = Object.freeze({
  direction: Object.freeze({ x: 0.8, y: 0.6 }),
  strength: 0.06,
  periodS: 3.5,
});

/**
 * `instancePhase` of instances that never fade (Kit Grid cells, §11.3): a negative phase turns the
 * fade off, so Kit Grids share the one instanced material per family. Kit Pieces have sway 0, so
 * the phase moves nothing else.
 */
export const NO_FADE_PHASE = -1;

/** Where the fade starts, as a fraction of the cull distance (§11.3). */
export const FADE_START_FRACTION = 0.8;

/** The sway offset in meters along the wind direction (CPU reference of the stage). */
export function generatedSway(
  tickTime: number,
  phase: number,
  sway: number,
  wind: { readonly strength: number; readonly periodS: number } = WIND_DEFAULTS,
): number {
  return sway * wind.strength *
    Math.sin((2 * Math.PI * tickTime) / wind.periodS + phase * 2 * Math.PI);
}

/**
 * Instance scale of the distance fade: 1 before `fadeStart = 0.8 × cull`, 0 at `cull`; always 1
 * for a negative phase ({@link NO_FADE_PHASE}).
 */
export function distanceFade(distance: number, cull: number, phase = 0): number {
  if (phase < 0) return 1;
  const start = FADE_START_FRACTION * cull;
  if (distance <= start) return 1;
  if (distance >= cull) return 0;
  const t = (distance - start) / (cull - start);
  return 1 - t * t * (3 - 2 * t);
}

/** The uniforms of the generated stage (one set per backend). */
export interface GeneratedStageUniforms {
  readonly windDirX: TslUniform<number>;
  readonly windDirZ: TslUniform<number>;
  readonly windStrength: TslUniform<number>;
  readonly windPeriod: TslUniform<number>;
  /** Fade start and end, meters (decor cull × drawDistanceScale). */
  readonly fadeStart: TslUniform<number>;
  readonly fadeEnd: TslUniform<number>;
}

/** The stage the toy graph calls for the `generated` kinds. */
export type GeneratedVertexStage = (params: {
  readonly tickTime: TslNode;
  readonly instanced: boolean;
}) => { readonly positionNode: TslNode };

/** Creates the stage and its uniforms for one three.js module. */
export function createGeneratedVertexStage(three: ThreeModule): {
  readonly stage: GeneratedVertexStage;
  readonly uniforms: GeneratedStageUniforms;
  /** Sets the fade for a cull distance (Quality switch: decor cull × drawDistanceScale). */
  setCullDistance(cull: number): void;
} {
  const T = withExtras(three).TSL;
  const uniforms: GeneratedStageUniforms = {
    windDirX: T.uniform(WIND_DEFAULTS.direction.x),
    windDirZ: T.uniform(WIND_DEFAULTS.direction.y),
    windStrength: T.uniform(WIND_DEFAULTS.strength),
    windPeriod: T.uniform(WIND_DEFAULTS.periodS),
    fadeStart: T.uniform(FADE_START_FRACTION * 60),
    fadeEnd: T.uniform(60),
  };
  const stage: GeneratedVertexStage = ({ tickTime, instanced }) => {
    const sway = T.attribute(GENERATED_SWAY_ATTRIBUTE, "float");
    const phase = instanced ? T.attribute(INSTANCE_PHASE_ATTRIBUTE, "float") : T.float(0);
    const wave = T.sin(
      tickTime.mul(2 * Math.PI).div(uniforms.windPeriod).add(phase.mul(2 * Math.PI)),
    );
    const offset = sway.mul(uniforms.windStrength).mul(wave);
    const swayed = T.positionLocal.add(
      T.vec3(offset.mul(uniforms.windDirX), 0, offset.mul(uniforms.windDirZ)),
    );
    if (!instanced) return { positionNode: swayed };
    const origin = T.attribute(INSTANCE_ORIGIN_ATTRIBUTE, "vec3");
    const distance = T.length(T.modelViewMatrix.mul(T.vec4(origin, 1)).xyz);
    const fading = T.smoothstep(uniforms.fadeStart, uniforms.fadeEnd, distance).oneMinus();
    const fade = T.select(phase.lessThan(0), T.float(1), fading);
    return { positionNode: origin.add(swayed.sub(origin).mul(fade)) };
  };
  return {
    stage,
    uniforms,
    setCullDistance(cull: number): void {
      uniforms.fadeEnd.value = cull;
      uniforms.fadeStart.value = FADE_START_FRACTION * cull;
    },
  };
}
