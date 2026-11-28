/**
 * Spawn-data helpers shared by the reference Levels (M03 contract §13.1): rounded blocks with the
 * art-style bevel (checklist item 2) and positions as plain objects.
 *
 * @module
 */

import type { MaterialFamilyId, SpawnData, Vec3 } from "@toyart/engine";

/**
 * The art-style bevel of a block (docs/art-style/README.md checklist item 2): 6 % of the smallest
 * dimension, at least 1 cm (the rule asks for 4 % / 1 cm; 6 % keeps a margin).
 */
export function bevelFor(size: Readonly<Vec3>): number {
  return Math.max(0.01, 0.06 * Math.min(size.x, size.y, size.z));
}

/** Looks and extras of a reference block. */
export interface BlockOptions {
  readonly family: MaterialFamilyId;
  /** Palette slot id. */
  readonly color: string;
  readonly name?: string;
  /** `transform.rotation` as a quaternion (default: identity). */
  readonly rotation?: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly w: number;
  };
  /** Extra Components (readability, idleMotion, ...). */
  readonly extra?: SpawnData;
}

/** A rounded, beveled block of full size `size` centered at `center`. */
export function roundedBlock(center: Readonly<Vec3>, size: Readonly<Vec3>, options: BlockOptions) {
  const data: SpawnData = {
    transform: {
      position: { ...center },
      ...(options.rotation === undefined ? {} : { rotation: { ...options.rotation } }),
    },
    mesh: {
      shape: "roundedBox",
      size: { ...size },
      cornerRadius: bevelFor(size),
      color: options.color,
      family: options.family,
    },
    ...options.extra,
  };
  return options.name === undefined ? data : { name: { value: options.name }, ...data };
}

/** A sphere of diameter `diameter` centered at `center`. */
export function sphere(
  center: Readonly<Vec3>,
  diameter: number,
  family: MaterialFamilyId,
  color: string,
  extra: SpawnData = {},
): SpawnData {
  return {
    transform: { position: { ...center } },
    mesh: { shape: "sphere", size: { x: diameter, y: diameter, z: diameter }, color, family },
    ...extra,
  };
}

/** `{ x, y, z }`. */
export function at(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}
