/**
 * CPU twins of the periodic TSL helpers (`periodic.ts`, M13 §6.4) for tests: the same lattice
 * wrapping, quintic fade and trilinear blend, with an integer hash standing in for
 * `mx_cell_noise_float` (the property under test, periodicity and continuity, comes from the
 * wrapping, not from the hash).
 *
 * @module
 */

import { FLOATING_ORIGIN_TILE_M } from "@toyart/core";
import { periodicFrequency, periodicWavelength } from "./periodic.ts";

/** A hash of an integer lattice cell to 0..1 (stand-in for `mx_cell_noise_float`). */
export function cellHash(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 0x8da6b343) ^ Math.imul(y | 0, 0xd8163841) ^
    Math.imul(z | 0, 0xcb1ab31f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function wrap(value: number, period: number): number {
  return value - Math.floor(value / period) * period;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** CPU twin of `periodicNoise`: −1..1, periodic with the tile in x and z. */
export function periodicNoiseCpu(
  x: number,
  y: number,
  z: number,
  frequency: number,
  offset = 0,
): number {
  const f = periodicFrequency(frequency);
  const cells = Math.round(FLOATING_ORIGIN_TILE_M * f);
  const qx = x * f + offset;
  const qy = y * f + offset;
  const qz = z * f + offset;
  const cx = Math.floor(qx);
  const cy = Math.floor(qy);
  const cz = Math.floor(qz);
  const ux = fade(qx - cx);
  const uy = fade(qy - cy);
  const uz = fade(qz - cz);
  const x0 = wrap(cx, cells);
  const x1 = wrap(cx + 1, cells);
  const z0 = wrap(cz, cells);
  const z1 = wrap(cz + 1, cells);
  const layer = (yy: number) =>
    mix(
      mix(cellHash(x0, yy, z0), cellHash(x1, yy, z0), ux),
      mix(cellHash(x0, yy, z1), cellHash(x1, yy, z1), ux),
      uz,
    );
  return mix(layer(cy), layer(cy + 1), uy) * 2 - 1;
}

/** CPU twin of `periodicPhase`: the phases (cycles, 0..1) along x and z. */
export function periodicPhaseCpu(
  x: number,
  z: number,
  wavelength: number,
): { readonly x: number; readonly z: number } {
  const tile = FLOATING_ORIGIN_TILE_M;
  const cycles = tile / periodicWavelength(wavelength);
  const fract = (value: number) => value - Math.floor(value);
  return {
    x: fract(wrap(x, tile) * (cycles / tile)),
    z: fract(wrap(z, tile) * (cycles / tile)),
  };
}
