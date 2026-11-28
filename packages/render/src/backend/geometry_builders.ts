/**
 * Geometry builders of the geometry cache (§7.4), split from `geometry_cache.ts`: the rounded box,
 * the bevelled cylinder and the unit-box normalization. Pure functions of the three.js module.
 *
 * @module
 */

import type { BufferGeometry, ThreeModule, Vector2 } from "./three_types.ts";

/** Segments of each rounded edge (principles.md §2.1: 3 at high quality). */
export const BEVEL_SEGMENTS = 3;
/** Radial segments of round shapes. */
export const RADIAL_SEGMENTS = 32;

/** Centers a geometry on the origin and scales it to the unit box (normals stay correct). */
export function normalizeToUnitBox(geometry: BufferGeometry): BufferGeometry {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box === null) return geometry;
  const sizeX = Math.max(box.max.x - box.min.x, 1e-6);
  const sizeY = Math.max(box.max.y - box.min.y, 1e-6);
  const sizeZ = Math.max(box.max.z - box.min.z, 1e-6);
  geometry.translate(
    -(box.min.x + box.max.x) / 2,
    -(box.min.y + box.max.y) / 2,
    -(box.min.z + box.max.z) / 2,
  );
  // BufferGeometry.scale transforms normals with the inverse transpose, so after render sync
  // scales the mesh back up by `size`, the normals are those of the real-size shape again.
  geometry.scale(1 / sizeX, 1 / sizeY, 1 / sizeZ);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * A box with rounded edges and corners of radius `cornerRadius` (clamped to half the smallest
 * side). Built from a subdivided box whose vertices are pushed onto the rounded surface: each
 * vertex moves to the nearest point of the inner box, then out by the radius along the direction
 * it came from. Each face covers half of every adjacent edge's quarter circle.
 */
export function buildRoundedBox(
  three: ThreeModule,
  width: number,
  height: number,
  depth: number,
  cornerRadius: number,
): BufferGeometry {
  const halfX = width / 2;
  const halfY = height / 2;
  const halfZ = depth / 2;
  const radius = Math.min(Math.max(cornerRadius, 0), halfX, halfY, halfZ);
  if (radius <= 1e-6) return new three.BoxGeometry(width, height, depth);

  // 2 * BEVEL_SEGMENTS + 1 segments per side: BEVEL_SEGMENTS on each rounded border, 1 flat middle.
  const segments = 2 * BEVEL_SEGMENTS + 1;
  const geometry = new three.BoxGeometry(1, 1, 1, segments, segments, segments);
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");

  /** Maps a unit-box coordinate (a grid line) to a real-size coordinate on the subdivided face. */
  const remap = (unit: number, half: number): number => {
    const index = Math.round((unit + 0.5) * segments);
    const fromEdge = Math.min(index, segments - index);
    const sign = index < segments / 2 ? -1 : 1;
    // Equal angles along the quarter circle: the face covers 0..45 degrees of it. fromEdge runs
    // 0..BEVEL_SEGMENTS; at BEVEL_SEGMENTS the vertex sits where the flat middle starts.
    const angle = (Math.PI / 4) * (1 - fromEdge / BEVEL_SEGMENTS);
    return sign * (half - radius + radius * Math.tan(angle));
  };

  for (let index = 0; index < position.count; index++) {
    const unitX = position.getX(index);
    const unitY = position.getY(index);
    const unitZ = position.getZ(index);
    // Which face: the normal of the box face this vertex belongs to.
    const faceX = normal.getX(index);
    const faceY = normal.getY(index);
    const faceZ = normal.getZ(index);
    const x = faceX !== 0 ? faceX * halfX : remap(unitX, halfX);
    const y = faceY !== 0 ? faceY * halfY : remap(unitY, halfY);
    const z = faceZ !== 0 ? faceZ * halfZ : remap(unitZ, halfZ);
    const innerX = Math.max(-halfX + radius, Math.min(halfX - radius, x));
    const innerY = Math.max(-halfY + radius, Math.min(halfY - radius, y));
    const innerZ = Math.max(-halfZ + radius, Math.min(halfZ - radius, z));
    let directionX = x - innerX;
    let directionY = y - innerY;
    let directionZ = z - innerZ;
    const length = Math.hypot(directionX, directionY, directionZ);
    if (length > 1e-9) {
      directionX /= length;
      directionY /= length;
      directionZ /= length;
    } else {
      directionX = faceX;
      directionY = faceY;
      directionZ = faceZ;
    }
    position.setXYZ(
      index,
      innerX + directionX * radius,
      innerY + directionY * radius,
      innerZ + directionZ * radius,
    );
    normal.setXYZ(index, directionX, directionY, directionZ);
  }
  position.needsUpdate = true;
  normal.needsUpdate = true;
  return geometry;
}

/** A cylinder whose top and bottom rims are rounded with `bevel` (a lathe of the profile). */
export function buildBevelledCylinder(
  three: ThreeModule,
  radius: number,
  height: number,
  bevel: number,
): BufferGeometry {
  const half = height / 2;
  const rounded = Math.min(Math.max(bevel, 0), radius, half);
  const points: Vector2[] = [new three.Vector2(0, -half)];
  // Bottom rim: from the bottom face up to the side.
  for (let step = 0; step <= BEVEL_SEGMENTS; step++) {
    const angle = -Math.PI / 2 + (Math.PI / 2) * (step / BEVEL_SEGMENTS);
    points.push(
      new three.Vector2(
        radius - rounded + rounded * Math.cos(angle),
        -half + rounded + rounded * Math.sin(angle),
      ),
    );
  }
  // Top rim: from the side over to the top face.
  for (let step = 0; step <= BEVEL_SEGMENTS; step++) {
    const angle = (Math.PI / 2) * (step / BEVEL_SEGMENTS);
    points.push(
      new three.Vector2(
        radius - rounded + rounded * Math.cos(angle),
        half - rounded + rounded * Math.sin(angle),
      ),
    );
  }
  points.push(new three.Vector2(0, half));
  return new three.LatheGeometry(points, RADIAL_SEGMENTS);
}
