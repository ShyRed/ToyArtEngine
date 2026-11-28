/**
 * Collider shapes from `collider` data (PHY-03; M02 contract §4.4): primitives, convex hulls,
 * trimeshes, heightfields, compounds and the `auto` fit from `mesh`. Sizes are full sizes in
 * Component data and half extents only here, at the Rapier call. Shapes are scaled by
 * `transform.scale`.
 *
 * Runs at body creation and rebuilds only (allocation is fine here). Also records the built shape
 * on the slot (`shapeKind`, `parts`, `points`) for the debug view and one-way tops.
 *
 * @module
 */

import { type ComponentTypes, quat, type Vec3 } from "@toyart/core";
import type { MeshLike } from "../sync/slot_record.ts";
import type { RapierSlot, ShapePart } from "./rapier_slots.ts";
import type { ColliderDesc, RapierModule, RapierShape } from "./rapier_types.ts";

type ColliderData = ComponentTypes["collider"];
type Primitive = Extract<
  ColliderData["shape"],
  { kind: "box" | "sphere" | "capsule" | "cylinder" }
>;

/** The outcome of building a shape: a desc, or the logged problem (TAE6102 / TAE6106). */
export interface ShapeBuild {
  readonly desc: ColliderDesc | null;
  readonly code: "" | "TAE6102" | "TAE6106";
  readonly reason: string;
}

function ok(desc: ColliderDesc): ShapeBuild {
  return { desc, code: "", reason: "" };
}

function invalid(reason: string): ShapeBuild {
  return { desc: null, code: "TAE6102", reason };
}

function part(kind: ShapePart["kind"], x: number, y: number, z: number): ShapePart {
  return {
    kind,
    size: { x, y, z },
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
  };
}

/** Largest of two scale factors (radii of round shapes scale with the wider horizontal axis). */
function wide(scale: Readonly<Vec3>): number {
  return Math.max(Math.abs(scale.x), Math.abs(scale.z));
}

/** Build the ColliderDesc for `collider` (+ `mesh` for auto) and record the shape on `slot`. */
export function buildShape(
  rapier: RapierModule,
  slot: RapierSlot,
  collider: Readonly<ColliderData>,
  mesh: MeshLike | undefined,
  scale: Readonly<Vec3>,
  dynamic: boolean,
): ShapeBuild {
  slot.parts = [];
  slot.points = null;
  slot.shapeKind = "none";
  const shape = collider.shape;
  switch (shape.kind) {
    case "auto":
      return autoFit(rapier, slot, mesh, scale);
    case "box":
    case "sphere":
    case "capsule":
    case "cylinder": {
      const built = primitiveShape(rapier, shape, scale);
      slot.shapeKind = built.part.kind;
      slot.parts = [built.part];
      return ok(built.desc);
    }
    case "convexHull": {
      const points = scaledPoints(shape.points, scale);
      const desc = shape.points.length >= 4 ? rapier.ColliderDesc.convexHull(points) : null;
      if (desc === null) {
        return invalid("Rapier rejected the convex hull (needs 4+ non-flat points)");
      }
      slot.shapeKind = "convexHull";
      slot.points = points;
      return ok(desc);
    }
    case "trimesh":
      return trimesh(rapier, slot, shape, scale, dynamic);
    case "heightfield":
      return heightfield(rapier, slot, shape, scale);
    case "compound":
      return compound(rapier, slot, shape.parts, scale);
  }
}

/** A primitive (box, sphere, capsule, cylinder) as a desc and its debug part. */
function primitiveShape(
  rapier: RapierModule,
  shape: Readonly<Primitive>,
  scale: Readonly<Vec3>,
): { desc: ColliderDesc; part: ShapePart } {
  switch (shape.kind) {
    case "box": {
      const x = Math.abs(shape.size.x * scale.x);
      const y = Math.abs(shape.size.y * scale.y);
      const z = Math.abs(shape.size.z * scale.z);
      return { desc: rapier.ColliderDesc.cuboid(x / 2, y / 2, z / 2), part: part("box", x, y, z) };
    }
    case "sphere": {
      const r = shape.radius * Math.max(Math.abs(scale.x), Math.abs(scale.y), Math.abs(scale.z));
      return { desc: rapier.ColliderDesc.ball(r), part: part("sphere", r, 0, 0) };
    }
    case "capsule": {
      const r = shape.radius * wide(scale);
      const height = Math.max(shape.height * Math.abs(scale.y), 2 * r);
      return {
        desc: rapier.ColliderDesc.capsule(height / 2 - r, r),
        part: part("capsule", r, height, 0),
      };
    }
    case "cylinder": {
      const r = shape.radius * wide(scale);
      const height = shape.height * Math.abs(scale.y);
      return {
        desc: rapier.ColliderDesc.cylinder(height / 2, r),
        part: part("cylinder", r, height, 0),
      };
    }
  }
}

/** The auto-fit table of §4.4: size = mesh.size × transform.scale. */
function autoFit(
  rapier: RapierModule,
  slot: RapierSlot,
  mesh: MeshLike | undefined,
  scale: Readonly<Vec3>,
): ShapeBuild {
  if (mesh === undefined) return { desc: null, code: "TAE6106", reason: "no mesh" };
  const x = Math.abs(mesh.size.x * scale.x);
  const y = Math.abs(mesh.size.y * scale.y);
  const z = Math.abs(mesh.size.z * scale.z);
  const r = Math.max(x, z) / 2;
  let desc: ColliderDesc;
  let built: ShapePart;
  switch (mesh.shape) {
    case "sphere": {
      const radius = Math.max(x, y, z) / 2;
      desc = rapier.ColliderDesc.ball(radius);
      built = part("sphere", radius, 0, 0);
      break;
    }
    case "capsule": {
      const height = Math.max(y, 2 * r);
      desc = rapier.ColliderDesc.capsule(height / 2 - r, r);
      built = part("capsule", r, height, 0);
      break;
    }
    case "cylinder":
      desc = rapier.ColliderDesc.cylinder(y / 2, r);
      built = part("cylinder", r, y, 0);
      break;
    case "cone":
      desc = rapier.ColliderDesc.cone(y / 2, r);
      built = part("cone", r, y, 0);
      break;
    case "roundedBox": {
      const border = Math.min(Math.max(mesh.cornerRadius ?? 0, 0), x / 2, y / 2, z / 2);
      desc = border > 0
        ? rapier.ColliderDesc.roundCuboid(x / 2 - border, y / 2 - border, z / 2 - border, border)
        : rapier.ColliderDesc.cuboid(x / 2, y / 2, z / 2);
      built = part("box", x, y, z);
      break;
    }
    default: // box, torus (bounding box; use trimesh for a real torus)
      desc = rapier.ColliderDesc.cuboid(x / 2, y / 2, z / 2);
      built = part("box", x, y, z);
  }
  slot.shapeKind = built.kind;
  slot.parts = [built];
  return ok(desc);
}

function scaledPoints(points: readonly Readonly<Vec3>[], scale: Readonly<Vec3>): Float32Array {
  const out = new Float32Array(points.length * 3);
  points.forEach((p, i) => {
    out[i * 3] = p.x * scale.x;
    out[i * 3 + 1] = p.y * scale.y;
    out[i * 3 + 2] = p.z * scale.z;
  });
  return out;
}

function trimesh(
  rapier: RapierModule,
  slot: RapierSlot,
  shape: Extract<ColliderData["shape"], { kind: "trimesh" }>,
  scale: Readonly<Vec3>,
  dynamic: boolean,
): ShapeBuild {
  if (dynamic) {
    return invalid(
      "a trimesh on a dynamic body has no volume and tunnels; use convexHull or compound",
    );
  }
  if (shape.indices.length === 0 || shape.indices.length % 3 !== 0) {
    return invalid(`trimesh index count ${shape.indices.length} is not a positive multiple of 3`);
  }
  const vertexCount = shape.vertices.length;
  for (const index of shape.indices) {
    if (index >= vertexCount) {
      return invalid(`trimesh index ${index} is out of range (${vertexCount} vertices)`);
    }
  }
  const points = scaledPoints(shape.vertices, scale);
  slot.shapeKind = "trimesh";
  slot.points = points;
  return ok(rapier.ColliderDesc.trimesh(points, Uint32Array.from(shape.indices)));
}

/**
 * Heightfield: `heights` is rows × columns, row-major, rows along Z and columns along X; Rapier
 * takes the cell counts and a column-major matrix of (rows) × (columns) heights.
 */
function heightfield(
  rapier: RapierModule,
  slot: RapierSlot,
  shape: Extract<ColliderData["shape"], { kind: "heightfield" }>,
  scale: Readonly<Vec3>,
): ShapeBuild {
  const { rows, columns, heights } = shape;
  if (heights.length !== rows * columns) {
    return invalid(
      `heightfield has ${heights.length} heights, expected rows × columns = ${rows * columns}`,
    );
  }
  const matrix = new Float32Array(rows * columns);
  const points = new Float32Array(rows * columns * 3);
  const sx = shape.size.x * scale.x;
  const sy = shape.size.y * scale.y;
  const sz = shape.size.z * scale.z;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const h = heights[row * columns + column];
      matrix[row + column * rows] = h;
      const p = (row * columns + column) * 3;
      points[p] = (column / (columns - 1) - 0.5) * sx;
      points[p + 1] = h * sy;
      points[p + 2] = (row / (rows - 1) - 0.5) * sz;
    }
  }
  slot.shapeKind = "heightfield";
  slot.points = points;
  return ok(
    rapier.ColliderDesc.heightfield(rows - 1, columns - 1, matrix, { x: sx, y: sy, z: sz }),
  );
}

/** One Rapier compound of up to 16 primitives; part positions are scaled like the shapes. */
function compound(
  rapier: RapierModule,
  slot: RapierSlot,
  parts: Extract<ColliderData["shape"], { kind: "compound" }>["parts"],
  scale: Readonly<Vec3>,
): ShapeBuild {
  if (parts.length === 0) return invalid("a compound needs at least one part");
  const shapes: RapierShape[] = [];
  const positions: Vec3[] = [];
  const rotations: { x: number; y: number; z: number; w: number }[] = [];
  const built: ShapePart[] = [];
  for (const source of parts) {
    const piece = primitiveShape(rapier, source.shape, scale).part;
    piece.position.x = source.position.x * scale.x;
    piece.position.y = source.position.y * scale.y;
    piece.position.z = source.position.z * scale.z;
    quat.fromEulerDeg(
      piece.rotation,
      source.rotationDeg.x,
      source.rotationDeg.y,
      source.rotationDeg.z,
    );
    shapes.push(shapeObject(rapier, piece));
    positions.push(piece.position);
    rotations.push(piece.rotation);
    built.push(piece);
  }
  slot.shapeKind = "compound";
  slot.parts = built;
  return ok(rapier.ColliderDesc.compound(shapes, positions, rotations));
}

/** A Rapier Shape object for a primitive part (compound members). */
function shapeObject(rapier: RapierModule, piece: ShapePart): RapierShape {
  const s = piece.size;
  switch (piece.kind) {
    case "box":
      return new rapier.Cuboid(s.x / 2, s.y / 2, s.z / 2);
    case "sphere":
      return new rapier.Ball(s.x);
    case "capsule":
      return new rapier.Capsule(s.y / 2 - s.x, s.x);
    case "cylinder":
      return new rapier.Cylinder(s.y / 2, s.x);
    case "cone":
      return new rapier.Cone(s.y / 2, s.x);
  }
}
