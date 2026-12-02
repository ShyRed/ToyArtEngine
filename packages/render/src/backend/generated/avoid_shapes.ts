/**
 * Avoid shapes of a Recipe Entity with `recipe.avoid = "auto"` (M11 contract §11.6), in the
 * Entity's local XZ:
 *
 * - a circle per Entity with a `collider` (radius = the collider's XZ bounding radius, else 1 m)
 *   or a `spawnPoint` (1 m);
 * - a rect per Kit Grid cell of an `area` Kit Set whose piece is `path` or `floor`, and of every
 *   `line` Kit Set (walls, fences);
 * - only shapes touching the Recipe's area; the Recipe Entity itself is never an avoid shape, and
 *   its generated content is derived render state, never an Entity, so it cannot be one either.
 *
 * Render must not import physics or world: their Components are read by name, as plain data
 * ({@link readAvoidSources}). Sensors, heightfields and triangle meshes (triggers and terrain)
 * are skipped, and so is the ground the Recipe stands on: a box collider whose top is at or below
 * the Recipe Entity's height (a 64 m ground slab would otherwise cover the whole area). The
 * engine's Kit Grid collider Entities (`KIT_GRID_COLLIDER_NAME`) are skipped too: their grid's
 * cells already are avoid shapes. Only static geometry avoids: a collider whose Entity has a
 * `rigidBody` that is not `fixed` (dynamic and kinematic bodies, Remote Copies) is skipped, so a
 * moving object never regenerates the Recipe around it. The geometry ({@link collectAvoidShapes})
 * is pure.
 *
 * @module
 */

import type { EntityId, EntityWith, Quat, Vec2, Vec3, World } from "@toyart/core";
import { type AvoidShape, KIT_GRID_COLLIDER_NAME } from "@toyart/procgen";

/** Radius of an avoid circle when the collider's size is unknown, and of spawn points, meters. */
export const DEFAULT_AVOID_RADIUS_M = 1;

/** A collider whose top is at most this far above the Recipe Entity is its ground, meters. */
export const GROUND_TOLERANCE_M = 0.01;

/** A transform as plain data (position, rotation quaternion, scale). */
export interface PlainTransform {
  readonly position: Readonly<Vec3>;
  readonly rotation: Readonly<Quat>;
  readonly scale: Readonly<Vec3>;
}

/** What may become an avoid shape, in world space. */
export type AvoidSource =
  | {
    readonly kind: "circle";
    /** The Entity the shape comes from (so one read can serve every Recipe Entity). */
    readonly owner?: EntityId;
    readonly x: number;
    readonly z: number;
    readonly radius: number;
    /** World height of the shape's top; absent when unknown (never treated as ground). */
    readonly top?: number;
  }
  /** Four world XZ corners of a Kit Grid cell. */
  | { readonly kind: "cell"; readonly corners: readonly Vec2[]; readonly owner?: EntityId };

/** Rotates `v` by the unit quaternion `q` (or its inverse) into `out`. */
function rotate(q: Readonly<Quat>, v: Readonly<Vec3>, inverse: boolean, out: Vec3): Vec3 {
  const qx = inverse ? -q.x : q.x, qy = inverse ? -q.y : q.y, qz = inverse ? -q.z : q.z;
  const tx = 2 * (qy * v.z - qz * v.y);
  const ty = 2 * (qz * v.x - qx * v.z);
  const tz = 2 * (qx * v.y - qy * v.x);
  out.x = v.x + q.w * tx + (qy * tz - qz * ty);
  out.y = v.y + q.w * ty + (qz * tx - qx * tz);
  out.z = v.z + q.w * tz + (qx * ty - qy * tx);
  return out;
}

/** A local point of `transform` in world space. */
export function toWorld(transform: PlainTransform, local: Readonly<Vec3>): Vec3 {
  const scaled = {
    x: local.x * transform.scale.x,
    y: local.y * transform.scale.y,
    z: local.z * transform.scale.z,
  };
  const out = rotate(transform.rotation, scaled, false, { x: 0, y: 0, z: 0 });
  out.x += transform.position.x;
  out.y += transform.position.y;
  out.z += transform.position.z;
  return out;
}

/** A world point in the local space of `transform`. */
export function toLocal(transform: PlainTransform, world: Readonly<Vec3>): Vec3 {
  const offset = {
    x: world.x - transform.position.x,
    y: world.y - transform.position.y,
    z: world.z - transform.position.z,
  };
  const out = rotate(transform.rotation, offset, true, { x: 0, y: 0, z: 0 });
  out.x /= transform.scale.x || 1;
  out.y /= transform.scale.y || 1;
  out.z /= transform.scale.z || 1;
  return out;
}

/** The avoid shapes of `sources` in the local XZ of `recipe`, limited to its area `size`. */
export function collectAvoidShapes(
  recipe: PlainTransform,
  size: Readonly<Vec2>,
  sources: readonly AvoidSource[],
): AvoidShape[] {
  const halfX = size.x / 2;
  const halfZ = size.y / 2;
  const radiusScale = 1 / Math.max(Math.abs(recipe.scale.x), Math.abs(recipe.scale.z), 1e-6);
  const shapes: AvoidShape[] = [];
  for (const source of sources) {
    if (source.kind === "circle") {
      if (source.top !== undefined && source.top <= recipe.position.y + GROUND_TOLERANCE_M) {
        continue;
      }
      const local = toLocal(recipe, { x: source.x, y: recipe.position.y, z: source.z });
      const radius = source.radius * radiusScale;
      if (Math.abs(local.x) - radius > halfX || Math.abs(local.z) - radius > halfZ) continue;
      shapes.push({ kind: "circle", center: { x: local.x, y: local.z }, radius });
      continue;
    }
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const corner of source.corners) {
      const local = toLocal(recipe, { x: corner.x, y: recipe.position.y, z: corner.y });
      minX = Math.min(minX, local.x);
      maxX = Math.max(maxX, local.x);
      minZ = Math.min(minZ, local.z);
      maxZ = Math.max(maxZ, local.z);
    }
    if (minX > halfX || maxX < -halfX || minZ > halfZ || maxZ < -halfZ) continue;
    shapes.push({ kind: "rect", min: { x: minX, y: minZ }, max: { x: maxX, y: maxZ } });
  }
  return shapes;
}

/** The XZ bounding radius of a `collider` Component's data (scaled), or null to skip it. */
export function colliderRadius(collider: unknown, scale: Readonly<Vec3>): number | null {
  const data = collider as {
    readonly sensor?: boolean;
    readonly shape?: {
      readonly kind?: string;
      readonly size?: Vec3;
      readonly radius?: number;
    };
  };
  if (data.sensor === true) return null;
  const shape = data.shape ?? {};
  const xz = Math.max(Math.abs(scale.x), Math.abs(scale.z));
  switch (shape.kind) {
    case "box":
      return shape.size === undefined ? DEFAULT_AVOID_RADIUS_M : Math.hypot(
        shape.size.x * Math.abs(scale.x),
        shape.size.z * Math.abs(scale.z),
      ) / 2;
    case "sphere":
    case "capsule":
    case "cylinder":
      return (shape.radius ?? DEFAULT_AVOID_RADIUS_M) * xz;
    case "heightfield":
    case "trimesh":
      return null;
    default:
      return DEFAULT_AVOID_RADIUS_M;
  }
}

/**
 * The world height of a box collider's top (position plus half its scaled height, rotation
 * ignored), or undefined for other shapes: only boxes are recognised as ground slabs.
 */
export function colliderTop(
  collider: unknown,
  position: Readonly<Vec3>,
  scale: Readonly<Vec3>,
): number | undefined {
  const shape = (collider as { readonly shape?: { readonly kind?: string; readonly size?: Vec3 } })
    .shape;
  if (shape?.kind !== "box" || shape.size === undefined) return undefined;
  return position.y + (shape.size.y * Math.abs(scale.y)) / 2;
}

/** What the avoid reader needs to know about a Kit Set: its tiling and default piece. */
export interface KitSetInfo {
  readonly tiling: string;
  readonly piece: string;
}

/** True when a cell of a Kit Set blocks scatter (§11.6). */
export function cellAvoids(kit: KitSetInfo, piece: string): boolean {
  const resolved = piece === "auto" ? kit.piece : piece;
  if (kit.tiling === "line") return true;
  return kit.tiling === "area" && (resolved === "path" || resolved === "floor");
}

function hasComponent(world: World, name: string): boolean {
  return world.registry.component(name) !== undefined;
}

/** True when an Entity's `rigidBody` (read by name) moves: any kind but `fixed`. */
export function movesByBody(entity: unknown): boolean {
  const body = (entity as { readonly rigidBody?: { readonly kind?: string } }).rigidBody;
  return body !== undefined && body.kind !== "fixed";
}

/**
 * Reads every avoid source of the World by Component name (`collider`, `spawnPoint`, `kitGrid`),
 * skipping `exclude` (the Recipe Entity; `null` keeps every Entity, for a read shared by several
 * Recipe Entities that filter by {@link AvoidSource.owner}) and colliders of moving bodies.
 * `kitInfo` resolves a Kit Set (null: unknown, skipped).
 */
export function readAvoidSources(
  world: World,
  exclude: EntityId | null,
  kitInfo: (kit: string) => KitSetInfo | null,
): AvoidSource[] {
  const sources: AvoidSource[] = [];
  type Placed = EntityWith<"transform">;
  const circles = (
    name: string,
    radiusOf: (entity: Placed) => number | null,
    topOf: (entity: Placed) => number | undefined = () => undefined,
    skipMoving = false,
  ) => {
    if (!hasComponent(world, name)) return;
    // Components of other packages are read by name (render must not import physics or world).
    for (const entity of world.query({ with: ["transform", name as "transform"] })) {
      if (entity.id === exclude) continue;
      const named = (entity as unknown as { readonly name?: { readonly value?: string } }).name;
      if (named?.value === KIT_GRID_COLLIDER_NAME) continue;
      if (skipMoving && movesByBody(entity)) continue;
      const radius = radiusOf(entity);
      if (radius === null) continue;
      const { position } = entity.transform;
      const top = topOf(entity);
      sources.push({
        kind: "circle",
        owner: entity.id,
        x: position.x,
        z: position.z,
        radius,
        ...(top === undefined ? {} : { top }),
      });
    }
  };
  const colliderOf = (entity: Placed) => (entity as unknown as Record<string, unknown>).collider;
  circles(
    "collider",
    (entity) => colliderRadius(colliderOf(entity), entity.transform.scale),
    (entity) => colliderTop(colliderOf(entity), entity.transform.position, entity.transform.scale),
    true,
  );
  circles("spawnPoint", () => DEFAULT_AVOID_RADIUS_M);
  if (!hasComponent(world, "kitGrid")) return sources;
  for (const entity of world.query({ with: ["transform", "kitGrid"] })) {
    if (entity.id === exclude) continue;
    const grid = entity.kitGrid;
    const kit = kitInfo(grid.kit);
    if (kit === null) continue;
    const half = grid.cellSize / 2;
    for (const cell of grid.cells) {
      if (!cellAvoids(kit, cell.piece)) continue;
      const center = grid.plane === "xz"
        ? { x: cell.x * grid.cellSize, y: cell.y * grid.layerHeight, z: cell.z * grid.cellSize }
        : { x: cell.x * grid.cellSize, y: cell.y * grid.cellSize, z: 0 };
      const corners: Vec2[] = [];
      for (const [dx, dz] of [[-half, -half], [half, -half], [half, half], [-half, half]]) {
        const world = toWorld(entity.transform, {
          x: center.x + dx,
          y: center.y,
          z: center.z + dz,
        });
        corners.push({ x: world.x, y: world.z });
      }
      sources.push({ kind: "cell", corners, owner: entity.id });
    }
  }
  return sources;
}
