/**
 * Leaf clumps and fronds of the nature Generators (PROC-36; M21 contract §14.1): bevelled felt
 * blobs with scalloped rims (layered trees, bushes) and serrated, drooping fronds (fan palms,
 * ferns). Leaves are solid blobs, never alpha cards. Internal.
 *
 * @module
 */

import type { Seed, Vec3 } from "@toyart/core";
import type { MeshData } from "../mesh/mesh_data.ts";
import { transformMesh } from "../mesh/mesh_ops.ts";
import { blob } from "../mesh/primitives/blob.ts";
import { deformMesh, scallopRim } from "./scallop.ts";

/** Options of {@link leafClump}. */
export interface LeafClumpOptions {
  readonly slot: string;
  readonly family: string;
  readonly seed: Seed;
  /** Horizontal radius, m. */
  readonly radius: number;
  /** Height / width of the clump (0.3..1). */
  readonly squash: number;
  /** Rim lobes (0 = smooth). */
  readonly scallops: number;
  /** Notch depth of the lobes (0..0.4 of the radius). */
  readonly scallopDepth: number;
  /** Lumpiness of the blob. */
  readonly noise: number;
  readonly detail: 1 | 2 | 3;
}

/** A leaf clump resting on y = 0: a squashed noisy blob with a scalloped rim at its widest. */
export function leafClump(o: LeafClumpOptions): MeshData {
  const mesh = blob({
    slot: o.slot,
    family: o.family,
    radius: o.radius,
    noise: o.noise,
    seed: o.seed,
    detail: o.detail,
    stretch: { x: 1, y: o.squash, z: 1 },
  });
  const half = o.radius * o.squash;
  return scallopRim(mesh, {
    count: o.scallops,
    depth: o.scallopDepth,
    rimY: half * 0.85,
    band: half * 0.45,
    phase: ((o.seed >>> 0) % 360) * (Math.PI / 180),
  });
}

/** Options of {@link frond}. */
export interface FrondOptions {
  readonly slot: string;
  readonly family: string;
  readonly seed: Seed;
  readonly length: number;
  readonly width: number;
  /** How far the tip sinks below a straight frond, m. */
  readonly droop: number;
  /** Leaflet notches along each edge (0 = a smooth leaf). */
  readonly leaflets: number;
  /** Upward tilt at the base, radians (0 = horizontal). */
  readonly pitch: number;
  /** Direction around +Y, radians. */
  readonly yaw: number;
  /** Where the frond's base sits. */
  readonly base: Vec3;
}

/**
 * A frond: a flat blob `length` long along its yaw direction, serrated into leaflets, tilted up by
 * `pitch` at the base and drooping towards the tip.
 */
export function frond(o: FrondOptions): MeshData {
  const thickness = Math.max(0.01, o.width * 0.22);
  const leaf = blob({
    slot: o.slot,
    family: o.family,
    radius: 0.5,
    noise: 0.05,
    seed: o.seed,
    detail: 1,
    stretch: { x: o.width, y: thickness, z: o.length },
  });
  const length = o.length;
  const cos = Math.cos(o.pitch), sin = Math.sin(o.pitch);
  const shaped = deformMesh(leaf, (p) => {
    // The blob spans z ∈ [−length/2, length/2] and y ∈ [0, thickness]: base at z = 0.
    const along = Math.min(1, Math.max(0, (p.z + length / 2) / length));
    const notch = o.leaflets > 0
      ? 1 - 0.35 * (1 - Math.abs(Math.cos(Math.PI * o.leaflets * along)))
      : 1;
    const x = p.x * notch * (1 - 0.5 * along * along);
    const y = p.y - thickness / 2 - o.droop * along * along;
    const z = along * length;
    // Tilt up about +X (z towards +y).
    p.x = x;
    p.y = y * cos + z * sin;
    p.z = z * cos - y * sin;
  });
  return transformMesh(shaped, { rotationY: o.yaw, position: o.base });
}
