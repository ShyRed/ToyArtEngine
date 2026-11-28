/**
 * Snapshots of the Component values a slot was built from (M02 contract §4.7), compared every Tick
 * in `physics.sync` without dirty flags and without allocation. Structural differences rebuild the
 * Rapier objects; the rest is applied in place by the backend. This file holds the rigidBody and
 * collider snapshots; `controller_snapshot.ts` and `joint_snapshot.ts` hold the other two.
 *
 * Large lists (`convexHull.points`, `trimesh.vertices/indices`, `heightfield.heights`) are compared
 * by array identity and length, not element by element: replace the list to rebuild (§4.7).
 *
 * @module
 */

import type { ComponentTypes, Vec3 } from "@toyart/core";
import type { MeshLike } from "./slot_record.ts";

type RigidBodyData = ComponentTypes["rigidBody"];
type ColliderData = ComponentTypes["collider"];
type CompoundPart = Extract<ColliderData["shape"], { kind: "compound" }>["parts"][number];

/** The rigidBody fields applied in place, plus `kind` (a change rebuilds the body). */
export class RigidBodySnapshot {
  kind = "";
  mass = 0;
  linearDamping = 0;
  angularDamping = 0;
  gravityScale = 0;
  ccd = false;
  canSleep = false;
  dominance = 0;

  capture(body: Readonly<RigidBodyData>): void {
    this.kind = body.kind;
    this.mass = body.mass;
    this.linearDamping = body.linearDamping;
    this.angularDamping = body.angularDamping;
    this.gravityScale = body.gravityScale;
    this.ccd = body.ccd;
    this.canSleep = body.canSleep;
    this.dominance = body.dominance;
  }

  /** Any in-place field differs (kind excluded). */
  propertiesDiffer(body: Readonly<RigidBodyData>): boolean {
    return this.mass !== body.mass || this.linearDamping !== body.linearDamping ||
      this.angularDamping !== body.angularDamping || this.gravityScale !== body.gravityScale ||
      this.ccd !== body.ccd || this.canSleep !== body.canSleep || this.dominance !== body.dominance;
  }
}

/** A collider's shape, pose offset, layer and flags (structural), plus its material (in place). */
export class ColliderSnapshot {
  present = false;
  shapeKind = "";
  /** Up to six numbers of the shape (sizes, radii, rows, columns). */
  readonly numbers = new Float64Array(6);
  /** Up to three large list references and their lengths. */
  readonly lists: (readonly unknown[] | null)[] = [null, null, null];
  readonly lengths = new Int32Array(3);
  /** Deep copy of compound parts (at most 16, copied at capture only). */
  parts: CompoundPart[] = [];
  meshShape = "";
  readonly meshSize: Vec3 = { x: 0, y: 0, z: 0 };
  meshCorner = 0;
  readonly scale: Vec3 = { x: 1, y: 1, z: 1 };
  /** offset.position xyz, offset.rotationDeg xyz. */
  readonly offset = new Float64Array(6);
  layer = "";
  sensor = false;
  oneWay = false;
  // In place:
  friction = 0;
  restitution = 0;
  frictionCombine = "";
  restitutionCombine = "";
  density = 0;
  contactEvents = false;
  impactThreshold = 0;

  /** Capture everything (allocates for compound parts only). */
  capture(
    collider: Readonly<ColliderData>,
    mesh: MeshLike | undefined,
    scale: Readonly<Vec3>,
  ): void {
    this.present = true;
    const shape = collider.shape;
    this.shapeKind = shape.kind;
    this.numbers.fill(0);
    this.lists[0] = this.lists[1] = this.lists[2] = null;
    this.lengths.fill(0);
    this.parts = [];
    switch (shape.kind) {
      case "box":
        this.#numbers(shape.size.x, shape.size.y, shape.size.z);
        break;
      case "sphere":
        this.#numbers(shape.radius, 0, 0);
        break;
      case "capsule":
      case "cylinder":
        this.#numbers(shape.height, shape.radius, 0);
        break;
      case "convexHull":
        this.#list(0, shape.points);
        break;
      case "trimesh":
        this.#list(0, shape.vertices);
        this.#list(1, shape.indices);
        break;
      case "heightfield":
        this.#numbers(shape.size.x, shape.size.y, shape.size.z);
        this.numbers[3] = shape.rows;
        this.numbers[4] = shape.columns;
        this.#list(0, shape.heights);
        break;
      case "compound":
        this.parts = shape.parts.map(copyPart);
        break;
      case "auto":
        break;
    }
    this.meshShape = mesh?.shape ?? "";
    this.meshSize.x = mesh?.size.x ?? 0;
    this.meshSize.y = mesh?.size.y ?? 0;
    this.meshSize.z = mesh?.size.z ?? 0;
    this.meshCorner = mesh?.cornerRadius ?? 0;
    this.scale.x = scale.x;
    this.scale.y = scale.y;
    this.scale.z = scale.z;
    const o = collider.offset;
    this.offset[0] = o.position.x;
    this.offset[1] = o.position.y;
    this.offset[2] = o.position.z;
    this.offset[3] = o.rotationDeg.x;
    this.offset[4] = o.rotationDeg.y;
    this.offset[5] = o.rotationDeg.z;
    this.layer = collider.layer;
    this.sensor = collider.sensor;
    this.oneWay = collider.oneWay;
    this.captureMaterial(collider);
  }

  /** Copy only the in-place fields (after applying them). */
  captureMaterial(collider: Readonly<ColliderData>): void {
    this.friction = collider.friction;
    this.restitution = collider.restitution;
    this.frictionCombine = collider.frictionCombine;
    this.restitutionCombine = collider.restitutionCombine;
    this.density = collider.density;
    this.contactEvents = collider.contactEvents;
    this.impactThreshold = collider.impactThreshold;
  }

  /** Does anything that needs a rebuild differ (shape, auto-fit mesh, scale, offset, layer, sensor, oneWay)? */
  structureDiffers(
    collider: Readonly<ColliderData>,
    mesh: MeshLike | undefined,
    scale: Readonly<Vec3>,
  ): boolean {
    if (!this.present) return true;
    if (
      collider.layer !== this.layer || collider.sensor !== this.sensor ||
      collider.oneWay !== this.oneWay || scale.x !== this.scale.x || scale.y !== this.scale.y ||
      scale.z !== this.scale.z
    ) return true;
    const o = collider.offset;
    if (
      o.position.x !== this.offset[0] || o.position.y !== this.offset[1] ||
      o.position.z !== this.offset[2] || o.rotationDeg.x !== this.offset[3] ||
      o.rotationDeg.y !== this.offset[4] || o.rotationDeg.z !== this.offset[5]
    ) return true;
    return this.#shapeDiffers(collider.shape, mesh);
  }

  /** Does an in-place field differ? */
  materialDiffers(collider: Readonly<ColliderData>): boolean {
    return collider.friction !== this.friction || collider.restitution !== this.restitution ||
      collider.frictionCombine !== this.frictionCombine ||
      collider.restitutionCombine !== this.restitutionCombine ||
      collider.density !== this.density || collider.contactEvents !== this.contactEvents ||
      collider.impactThreshold !== this.impactThreshold;
  }

  #shapeDiffers(shape: Readonly<ColliderData["shape"]>, mesh: MeshLike | undefined): boolean {
    if (shape.kind !== this.shapeKind) return true;
    const n = this.numbers;
    switch (shape.kind) {
      case "box":
        return shape.size.x !== n[0] || shape.size.y !== n[1] || shape.size.z !== n[2];
      case "sphere":
        return shape.radius !== n[0];
      case "capsule":
      case "cylinder":
        return shape.height !== n[0] || shape.radius !== n[1];
      case "convexHull":
        return this.#listDiffers(0, shape.points);
      case "trimesh":
        return this.#listDiffers(0, shape.vertices) || this.#listDiffers(1, shape.indices);
      case "heightfield":
        return shape.size.x !== n[0] || shape.size.y !== n[1] || shape.size.z !== n[2] ||
          shape.rows !== n[3] || shape.columns !== n[4] || this.#listDiffers(0, shape.heights);
      case "compound":
        return partsDiffer(this.parts, shape.parts);
      case "auto":
        return (mesh?.shape ?? "") !== this.meshShape || (mesh?.size.x ?? 0) !== this.meshSize.x ||
          (mesh?.size.y ?? 0) !== this.meshSize.y || (mesh?.size.z ?? 0) !== this.meshSize.z ||
          (mesh?.cornerRadius ?? 0) !== this.meshCorner;
    }
  }

  #numbers(a: number, b: number, c: number): void {
    this.numbers[0] = a;
    this.numbers[1] = b;
    this.numbers[2] = c;
  }

  #list(index: number, list: readonly unknown[]): void {
    this.lists[index] = list;
    this.lengths[index] = list.length;
  }

  #listDiffers(index: number, list: readonly unknown[]): boolean {
    return this.lists[index] !== list || this.lengths[index] !== list.length;
  }
}

function copyPart(part: Readonly<CompoundPart>): CompoundPart {
  return structuredClone(part) as CompoundPart;
}

function partsDiffer(a: readonly CompoundPart[], b: readonly CompoundPart[]): boolean {
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    const q = b[i];
    if (
      p.position.x !== q.position.x || p.position.y !== q.position.y ||
      p.position.z !== q.position.z || p.rotationDeg.x !== q.rotationDeg.x ||
      p.rotationDeg.y !== q.rotationDeg.y || p.rotationDeg.z !== q.rotationDeg.z ||
      p.shape.kind !== q.shape.kind
    ) return true;
    const s = p.shape;
    const t = q.shape;
    if (s.kind === "box" && t.kind === "box") {
      if (s.size.x !== t.size.x || s.size.y !== t.size.y || s.size.z !== t.size.z) return true;
    } else if (s.kind === "sphere" && t.kind === "sphere") {
      if (s.radius !== t.radius) return true;
    } else if (
      (s.kind === "capsule" && t.kind === "capsule") ||
      (s.kind === "cylinder" && t.kind === "cylinder")
    ) {
      if (s.height !== t.height || s.radius !== t.radius) return true;
    }
  }
  return false;
}
