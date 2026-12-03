/**
 * Periodic TSL helpers for large-coordinate shading (PROC-18, M13 contract §6.4, ADR 0088): every
 * procedural pattern sampled in world-like space (render space, `positionWorld`) is periodic with
 * {@link FLOATING_ORIGIN_TILE_M} in x and z, so a Recenter (which moves the origin by whole tiles)
 * never changes a pixel, and patterns never sample far-from-origin coordinates.
 *
 * - {@link periodicNoise}: value noise in −1..1 whose lattice coordinates wrap modulo
 *   `tile · frequency` in x and z; the frequency is rounded so `tile · frequency` is an integer, so
 *   the noise is continuous across the tile border. y is not wrapped (heights stay small).
 * - {@link periodicFractalNoise}: octaves of it with an integer lacunarity (each octave stays
 *   periodic).
 * - {@link periodicPosition}: the position with x and z wrapped into 0..tile (for cell patterns
 *   whose cells divide the tile, such as the placeholder checker).
 * - {@link periodicPhase}: the fractional phase (cycles, 0..1) of a wave along x and z, with the
 *   wavelength rounded so a whole number of waves fits the tile.
 *
 * The CPU twin in `periodic_reference.ts` mirrors the algorithm for tests
 * (`large_coordinate_shading_test.ts`).
 *
 * @module
 */

import { FLOATING_ORIGIN_TILE_M } from "@toyart/core";
import type { Tsl, TslInput, TslNode } from "../three_types.ts";

/**
 * The frequency (cycles per metre) closest to `frequency` for which `tile · frequency` is a whole
 * number of lattice cells (at least one).
 */
export function periodicFrequency(frequency: number, tile = FLOATING_ORIGIN_TILE_M): number {
  return Math.max(1, Math.round(tile * frequency)) / tile;
}

/** The wavelength (metres) closest to `wavelength` of which a whole number fits the tile. */
export function periodicWavelength(wavelength: number, tile = FLOATING_ORIGIN_TILE_M): number {
  return tile / Math.max(1, Math.round(tile / wavelength));
}

/** `value mod period` as TSL (non-negative for a positive period). */
function wrap(tsl: Tsl, value: TslNode, period: number): TslNode {
  return value.sub(tsl.floor(value.div(period)).mul(period));
}

/**
 * `position` (vec3, metres) with x and z wrapped into 0..tile; y unchanged. A pattern of cells that
 * divide the tile (an even count per tile for a two-colour checker) stays periodic and continuous.
 */
export function periodicPosition(tsl: Tsl, position: TslNode): TslNode {
  return tsl.vec3(
    wrap(tsl, position.x, FLOATING_ORIGIN_TILE_M),
    position.y,
    wrap(tsl, position.z, FLOATING_ORIGIN_TILE_M),
  );
}

/**
 * Value noise in −1..1 at `position · frequency + offset` (metres in, cycles out), periodic with
 * the tile in x and z: lattice x and z wrap modulo the cells per tile before hashing. `offset` (a
 * seed, in lattice units) keeps the period.
 */
export function periodicNoise(
  tsl: Tsl,
  position: TslNode,
  frequency: number,
  offset: TslInput = 0,
): TslNode {
  const f = periodicFrequency(frequency);
  const cells = Math.round(FLOATING_ORIGIN_TILE_M * f);
  const { floor, fract, mix, mx_cell_noise_float, vec3 } = tsl;
  const q = position.mul(f).add(tsl.vec3(offset));
  const cell = floor(q);
  const t = fract(q);
  // Quintic fade: C2-continuous, like the lattice noises of MaterialX.
  const u = t.mul(t).mul(t).mul(t.mul(t.mul(6).sub(15)).add(10));
  const x0 = wrap(tsl, cell.x, cells);
  const x1 = wrap(tsl, cell.x.add(1), cells);
  const z0 = wrap(tsl, cell.z, cells);
  const z1 = wrap(tsl, cell.z.add(1), cells);
  const y0 = cell.y;
  const y1 = cell.y.add(1);
  const corner = (x: TslNode, y: TslNode, z: TslNode) => mx_cell_noise_float(vec3(x, y, z));
  const bottom = mix(
    mix(corner(x0, y0, z0), corner(x1, y0, z0), u.x),
    mix(corner(x0, y0, z1), corner(x1, y0, z1), u.x),
    u.z,
  );
  const top = mix(
    mix(corner(x0, y1, z0), corner(x1, y1, z0), u.x),
    mix(corner(x0, y1, z1), corner(x1, y1, z1), u.x),
    u.z,
  );
  return mix(bottom, top, u.y).mul(2).sub(1);
}

/**
 * `octaves` of {@link periodicNoise} (frequency × lacunarity, amplitude × gain per octave),
 * normalised to −1..1. `lacunarity` is rounded to an integer ≥ 2 so every octave keeps the period.
 */
export function periodicFractalNoise(
  tsl: Tsl,
  position: TslNode,
  frequency: number,
  octaves: number,
  options: { readonly lacunarity?: number; readonly gain?: number; readonly offset?: TslInput } =
    {},
): TslNode {
  const lacunarity = Math.max(2, Math.round(options.lacunarity ?? 2));
  const gain = options.gain ?? 0.5;
  const f = periodicFrequency(frequency);
  let sum: TslNode = tsl.float(0);
  let amplitude = 1;
  let total = 0;
  for (let octave = 0; octave < Math.max(1, Math.floor(octaves)); octave++) {
    const noise = periodicNoise(tsl, position, f * lacunarity ** octave, options.offset ?? 0);
    sum = sum.add(noise.mul(amplitude));
    total += amplitude;
    amplitude *= gain;
  }
  return sum.div(total);
}

/**
 * The phase (cycles, 0..1, a vec2) of a wave of `wavelength` metres along x and z at `position` (a
 * vec3 node; y is ignored), periodic with the tile (wavelength rounded by {@link periodicWavelength}).
 */
export function periodicPhase(tsl: Tsl, position: TslNode, wavelength: number): TslNode {
  return periodicPhaseOfCycles(
    tsl,
    position,
    FLOATING_ORIGIN_TILE_M / periodicWavelength(wavelength),
  );
}

/**
 * {@link periodicPhase} for a wave count per tile given as a node (a uniform written from a
 * Component, e.g. water's `waveLength`): `cyclesPerTile` MUST be a whole number for the phase to
 * stay periodic (`water_params.ts` rounds it on the CPU).
 */
export function periodicPhaseOfCycles(
  tsl: Tsl,
  position: TslNode,
  cyclesPerTile: TslInput,
): TslNode {
  const wrapped = tsl.vec2(
    wrap(tsl, position.x, FLOATING_ORIGIN_TILE_M),
    wrap(tsl, position.z, FLOATING_ORIGIN_TILE_M),
  );
  return tsl.fract(wrapped.mul(cyclesPerTile).div(FLOATING_ORIGIN_TILE_M));
}
