/**
 * The Grass Bender offset (REN-38; M21 contract §12.2): the shared reference of the grass vertex
 * stage's bending, pure and allocation-free. A bender pushes a blade's tip away from itself by
 * `strength × (1 − d / radius)²`, summed over benders and capped at 70 % of the blade height.
 *
 * - Implementation note (Seed): the contract leaves the bender layout open; benders are packed as
 *   {@link GRASS_BENDER_STRIDE} floats (x, y, z, radius, strength), the layout of the uniform
 *   array, and the offset is in metres per metre of blade height.
 *
 * @module
 */

/** Floats per bender in the packed bender array: x, y, z, radius, strength. */
export const GRASS_BENDER_STRIDE = 5;

/** Largest tip offset as a fraction of the blade height. */
export const GRASS_MAX_BEND = 0.7;

/**
 * The tip offset of the blade rooted at `bladeRoot` from the first `count` benders of `benders`
 * (packed, {@link GRASS_BENDER_STRIDE} floats each), written into `out` as horizontal metres per
 * metre of blade height (multiply by the blade height). Returns `out`.
 */
export function grassBendOffset(
  bladeRoot: { readonly x: number; readonly y: number; readonly z: number },
  benders: ArrayLike<number>,
  count: number,
  out: { x: number; z: number },
): { x: number; z: number } {
  let x = 0;
  let z = 0;
  for (let index = 0; index < count; index++) {
    const base = index * GRASS_BENDER_STRIDE;
    const radius = benders[base + 3];
    if (!(radius > 0)) continue;
    const dx = bladeRoot.x - benders[base];
    const dz = bladeRoot.z - benders[base + 2];
    const distance = Math.sqrt(dx * dx + dz * dz);
    if (distance >= radius || distance <= 1e-6) continue;
    const falloff = 1 - distance / radius;
    const push = benders[base + 4] * falloff * falloff;
    x += (dx / distance) * push;
    z += (dz / distance) * push;
  }
  const length = Math.sqrt(x * x + z * z);
  const scale = length > GRASS_MAX_BEND ? GRASS_MAX_BEND / length : 1;
  out.x = x * scale;
  out.z = z * scale;
  return out;
}
