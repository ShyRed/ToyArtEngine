/**
 * The `vfx.*` Style Vector channels the particle system reads at spawn (M03 contract §6.6,
 * `VFX_BINDINGS`). Pure.
 *
 * Particles bake these scales into their spawn records (acceleration, size, count), so a style
 * change applies to particles born after it and the vertex stage needs no style uniform: the motion
 * of a live particle never changes mid-flight.
 *
 * @module
 */

import { styleChannel } from "@toyart/style";

/** The VFX scales of one spawn. */
export interface VfxParams {
  /** Multiplies every preset's accelY. */
  gravityScale: number;
  /** Multiplies every particle size. */
  sizeScale: number;
  /** Multiplies every burst and emitter count. */
  countScale: number;
}

const GRAVITY_SCALE = styleChannel("vfx.gravityScale");
const SIZE_SCALE = styleChannel("vfx.sizeScale");
const COUNT_SCALE = styleChannel("vfx.countScale");

/** Reads the VFX scales of a Style Vector into `out` (allocation-free). */
export function readVfxParams(vector: Readonly<Float64Array>, out: VfxParams): VfxParams {
  out.gravityScale = vector[GRAVITY_SCALE];
  out.sizeScale = vector[SIZE_SCALE];
  out.countScale = Math.max(0, vector[COUNT_SCALE]);
  return out;
}
