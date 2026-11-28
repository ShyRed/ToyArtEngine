/**
 * The felt tuft cluster (M03 contract §9.4, diorama.md felt recipe step 5): five rounded cones 8–15
 * cm tall, leaning slightly outward around a 3 cm circle, merged once into plain arrays. The base
 * sits on y = 0 (the patch surface). Pure and three-free.
 *
 * @module
 */

/** Cone heights in meters (8–15 cm). */
const HEIGHTS = [0.15, 0.11, 0.13, 0.08, 0.1] as const;
/** Base radius of each cone and the radius of its rounded tip, in meters. */
const BASE_RADIUS = 0.014;
const TIP_RADIUS = 0.004;
/** Distance of the outer cones from the cluster center, in meters. */
const SPREAD = 0.03;
/** Outward lean of the outer cones, in radians (about 12°). */
const LEAN = 0.21;
/** Sides per cone. */
const SIDES = 6;

/** Non-indexed triangle arrays of one tuft cluster. */
export interface TuftClusterData {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** Tallest cone, in meters. */
  readonly height: number;
}

/** Builds the cluster (see the module doc). */
export function buildTuftCluster(): TuftClusterData {
  const positions: number[] = [];
  const normals: number[] = [];
  for (let cone = 0; cone < HEIGHTS.length; cone++) {
    // The first cone stands in the middle; the others ring it and lean away from it.
    const angle = cone === 0 ? 0 : ((cone - 1) / (HEIGHTS.length - 1)) * 2 * Math.PI;
    const distance = cone === 0 ? 0 : SPREAD;
    const lean = cone === 0 ? 0 : LEAN;
    const centerX = Math.cos(angle) * distance;
    const centerZ = Math.sin(angle) * distance;
    const height = HEIGHTS[cone];
    // Tip position: lean outward along the cone's direction from the center.
    const tipX = centerX + Math.cos(angle) * Math.sin(lean) * height;
    const tipZ = centerZ + Math.sin(angle) * Math.sin(lean) * height;
    const tipY = Math.cos(lean) * height;
    for (let side = 0; side < SIDES; side++) {
      const a0 = (side / SIDES) * 2 * Math.PI;
      const a1 = ((side + 1) / SIDES) * 2 * Math.PI;
      const b0 = [centerX + Math.cos(a0) * BASE_RADIUS, 0, centerZ + Math.sin(a0) * BASE_RADIUS];
      const b1 = [centerX + Math.cos(a1) * BASE_RADIUS, 0, centerZ + Math.sin(a1) * BASE_RADIUS];
      const t0 = [tipX + Math.cos(a0) * TIP_RADIUS, tipY, tipZ + Math.sin(a0) * TIP_RADIUS];
      const t1 = [tipX + Math.cos(a1) * TIP_RADIUS, tipY, tipZ + Math.sin(a1) * TIP_RADIUS];
      // Smooth side normals (outward from the cone axis, tilted up by the taper).
      const n0 = sideNormal(a0, height);
      const n1 = sideNormal(a1, height);
      pushTriangle(positions, normals, [b0, b1, t1], [n0, n1, n1]);
      pushTriangle(positions, normals, [b0, t1, t0], [n0, n1, n0]);
      // Rounded tip: a small fan over the top ring, normals pointing up and out.
      const apex = [tipX, tipY + TIP_RADIUS, tipZ];
      pushTriangle(positions, normals, [t0, t1, apex], [n0, n1, [0, 1, 0]]);
    }
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    height: Math.max(...HEIGHTS),
  };
}

function sideNormal(angle: number, height: number): number[] {
  const slope = (BASE_RADIUS - TIP_RADIUS) / height;
  const length = Math.hypot(1, slope);
  return [Math.cos(angle) / length, slope / length, Math.sin(angle) / length];
}

/** Appends one triangle, wound counter-clockwise as seen from outside. */
function pushTriangle(
  positions: number[],
  normals: number[],
  corners: readonly number[][],
  cornerNormals: readonly number[][],
): void {
  // Order a, c, b: the ring angles grow counter-clockwise seen from above (+Y), so this faces out.
  for (const index of [0, 2, 1]) {
    positions.push(...corners[index]);
    normals.push(...cornerNormals[index]);
  }
}
