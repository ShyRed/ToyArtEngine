/**
 * Shared unit and keyed geometries (§7.4).
 *
 * Every geometry here fits the unit box [-0.5, 0.5]³, so render sync always scales a mesh by
 * `transform.scale * size * offset.scale`, and the toon material's vertical gradient can read
 * object-local height from `positionGeometry.y` for every shape.
 *
 * - Unit geometries (one per shape, never disposed while the backend lives): box, sphere, cone, and
 *   cylinder without a bevel.
 * - Keyed geometries (`shape|size|cornerRadius`): roundedBox, capsule, torus and bevelled cylinder.
 *   Their curvature depends on the real size, so they are built at that size and then normalized to
 *   the unit box. They are reference counted; unused ones are disposed once more than
 *   {@link MAX_IDLE_KEYED} pile up (a size tween would otherwise grow the cache without bound).
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { BufferGeometry, ThreeModule, Vector2 } from "./three_types.ts";

/** The `mesh.shape` values. */
export type MeshShape = "roundedBox" | "box" | "sphere" | "capsule" | "cylinder" | "cone" | "torus";

/** Unused keyed geometries kept for reuse before the oldest are disposed. */
const MAX_IDLE_KEYED = 64;
/** Segments of each rounded edge (principles.md §2.1: 3 at high quality). */
const BEVEL_SEGMENTS = 3;
const RADIAL_SEGMENTS = 32;

interface KeyedEntry {
  readonly geometry: BufferGeometry;
  references: number;
}

/** Hands out shared geometries; `release` every geometry `acquire` returned. */
export class GeometryCache {
  readonly #three: ThreeModule;
  readonly #unit = new Map<MeshShape, BufferGeometry>();
  readonly #keyed = new Map<string, KeyedEntry>();
  readonly #byGeometry = new Map<BufferGeometry, string>();
  #idle = 0;

  constructor(three: ThreeModule) {
    this.#three = three;
  }

  /** The cache key a mesh with these fields uses (compare it to see whether geometry changed). */
  static keyOf(shape: MeshShape, size: Readonly<Vec3>, cornerRadius: number): string {
    return isKeyed(shape, cornerRadius)
      ? `${shape}|${size.x}|${size.y}|${size.z}|${cornerRadius}`
      : shape;
  }

  /** The geometry for `key` (from {@link GeometryCache.keyOf}) and these fields. */
  acquire(
    key: string,
    shape: MeshShape,
    size: Readonly<Vec3>,
    cornerRadius: number,
  ): BufferGeometry {
    if (!isKeyed(shape, cornerRadius)) return this.#unitGeometry(shape);
    let entry = this.#keyed.get(key);
    if (entry === undefined) {
      const geometry = normalizeToUnitBox(this.#buildKeyed(shape, size, cornerRadius));
      entry = { geometry, references: 0 };
      this.#keyed.set(key, entry);
      this.#byGeometry.set(geometry, key);
    } else if (entry.references === 0) {
      this.#idle--;
    }
    entry.references++;
    return entry.geometry;
  }

  /** Gives back a geometry from {@link GeometryCache.acquire}. Unit geometries ignore this. */
  release(geometry: BufferGeometry): void {
    const key = this.#byGeometry.get(geometry);
    if (key === undefined) return;
    const entry = this.#keyed.get(key);
    if (entry === undefined || entry.references === 0) return;
    entry.references--;
    if (entry.references === 0) {
      this.#idle++;
      if (this.#idle > MAX_IDLE_KEYED) this.#disposeIdle();
    }
  }

  /** Disposes every geometry. The cache must not be used afterwards. */
  dispose(): void {
    for (const geometry of this.#unit.values()) geometry.dispose();
    for (const entry of this.#keyed.values()) entry.geometry.dispose();
    this.#unit.clear();
    this.#keyed.clear();
    this.#byGeometry.clear();
    this.#idle = 0;
  }

  #disposeIdle(): void {
    for (const [key, entry] of this.#keyed) {
      if (entry.references > 0) continue;
      entry.geometry.dispose();
      this.#keyed.delete(key);
      this.#byGeometry.delete(entry.geometry);
    }
    this.#idle = 0;
  }

  #unitGeometry(shape: MeshShape): BufferGeometry {
    let geometry = this.#unit.get(shape);
    if (geometry === undefined) {
      geometry = this.#buildUnit(shape);
      this.#unit.set(shape, geometry);
    }
    return geometry;
  }

  #buildUnit(shape: MeshShape): BufferGeometry {
    const three = this.#three;
    switch (shape) {
      case "sphere":
        return new three.SphereGeometry(0.5, RADIAL_SEGMENTS, RADIAL_SEGMENTS / 2);
      case "cone":
        return new three.CylinderGeometry(0, 0.5, 1, RADIAL_SEGMENTS);
      case "cylinder":
        return new three.CylinderGeometry(0.5, 0.5, 1, RADIAL_SEGMENTS);
      default:
        // box, and the keyed shapes in their degenerate unit form (never reached for them).
        return new three.BoxGeometry(1, 1, 1);
    }
  }

  #buildKeyed(shape: MeshShape, size: Readonly<Vec3>, cornerRadius: number): BufferGeometry {
    const width = positive(size.x);
    const height = positive(size.y);
    const depth = positive(size.z);
    switch (shape) {
      case "roundedBox":
        return buildRoundedBox(this.#three, width, height, depth, cornerRadius);
      case "capsule": {
        const radius = Math.min(width, depth) / 2;
        const length = Math.max(0, height - 2 * radius);
        return new this.#three.CapsuleGeometry(radius, length, 6, RADIAL_SEGMENTS);
      }
      case "torus": {
        const tube = height / 2;
        const ring = Math.max(width / 2 - tube, tube * 0.05);
        return new this.#three.TorusGeometry(ring, tube, 16, RADIAL_SEGMENTS * 2).rotateX(
          -Math.PI / 2,
        );
      }
      case "cylinder":
        return buildBevelledCylinder(this.#three, width / 2, height, cornerRadius);
      default:
        return new this.#three.BoxGeometry(width, height, depth);
    }
  }
}

function isKeyed(shape: MeshShape, cornerRadius: number): boolean {
  if (shape === "roundedBox" || shape === "capsule" || shape === "torus") return true;
  return shape === "cylinder" && cornerRadius > 0;
}

function positive(value: number): number {
  return Number.isFinite(value) && value > 1e-4 ? value : 1e-4;
}

/** Centers a geometry on the origin and scales it to the unit box (normals stay correct). */
function normalizeToUnitBox(geometry: BufferGeometry): BufferGeometry {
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
function buildRoundedBox(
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
function buildBevelledCylinder(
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
