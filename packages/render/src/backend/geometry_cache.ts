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
 * Every geometry carries `position`, `normal`, the smoothed `outlineNormal` (computed once at
 * creation, outlined or not) and `toyBindPosition` (a copy of the unit-box position, which the mesh
 * kinds of the toy graph read since M04 §12.4), so the attribute set never varies and a hull added
 * later never needs a new geometry variant (M03 contract §6.1, §7.1). The builders are in
 * `geometry_builders.ts`.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import {
  buildBevelledCylinder,
  buildRoundedBox,
  normalizeToUnitBox,
  RADIAL_SEGMENTS,
} from "./geometry_builders.ts";
import { addUnitBindPositions } from "./models/bind_position.ts";
import { addOutlineNormals } from "./outline/smooth_normals.ts";
import type { BufferGeometry, ThreeModule } from "./three_types.ts";

/** The `mesh.shape` values. */
export type MeshShape = "roundedBox" | "box" | "sphere" | "capsule" | "cylinder" | "cone" | "torus";

/** Unused keyed geometries kept for reuse before the oldest are disposed. */
const MAX_IDLE_KEYED = 64;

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
      const built = normalizeToUnitBox(this.#buildKeyed(shape, size, cornerRadius));
      const geometry = addUnitBindPositions(this.#three, addOutlineNormals(this.#three, built));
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
      geometry = addUnitBindPositions(
        this.#three,
        addOutlineNormals(this.#three, this.#buildUnit(shape)),
      );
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
