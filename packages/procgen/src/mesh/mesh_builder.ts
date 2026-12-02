/**
 * MeshBuilder (PROC-05; M11 contract §3.2): growable arrays for one part of a generated mesh.
 *
 * @module
 */

import type { Vec2, Vec3 } from "@toyart/core";
import { procgenErrors } from "../procgen_errors.ts";
import {
  affineOf,
  isIdentity,
  type MeshTransform,
  transformNormal,
  transformPoint,
} from "./affine.ts";
import { MAX_MESH_SLOTS, type MeshData } from "./mesh_data.ts";

export type { MeshTransform } from "./affine.ts";

/** Growable arrays for one part; `build()` copies them into tight typed arrays. */
export class MeshBuilder {
  /** The Material Family of the part. */
  readonly family: string;
  #slots: string[] = [];
  #positions: number[] = [];
  #normals: number[] = [];
  #uvs: number[] = [];
  #slotIndices: number[] = [];
  #shade: number[] = [];
  #sway: number[] = [];
  #indices: number[] = [];

  /** A builder for one part of `family`, starting with the given Palette Slots. */
  constructor(options: { readonly family: string; readonly slots?: readonly string[] }) {
    this.family = options.family;
    for (const slot of options.slots ?? []) this.slot(slot);
  }

  /** Adds the slot if new; returns its index. More than 255 slots: TAE7910. */
  slot(name: string): number {
    const existing = this.#slots.indexOf(name);
    if (existing >= 0) return existing;
    if (this.#slots.length >= MAX_MESH_SLOTS) {
      throw procgenErrors.invalidMeshData({
        source: `MeshBuilder (${this.family})`,
        reason: `more than ${MAX_MESH_SLOTS} Palette Slots`,
      });
    }
    this.#slots.push(name);
    return this.#slots.length - 1;
  }

  /** Adds a vertex and returns its index. `shade` defaults to 1, `sway` to 0. */
  vertex(position: Vec3, normal: Vec3, uv: Vec2, slot: number, shade = 1, sway = 0): number {
    this.#positions.push(position.x, position.y, position.z);
    this.#normals.push(normal.x, normal.y, normal.z);
    this.#uvs.push(uv.x, uv.y);
    this.#slotIndices.push(slot);
    this.#shade.push(shade);
    this.#sway.push(sway);
    return this.#slotIndices.length - 1;
  }

  /** Adds one counter-clockwise triangle. */
  triangle(a: number, b: number, c: number): void {
    this.#indices.push(a, b, c);
  }

  /** Two triangles a-b-c and a-c-d. */
  quad(a: number, b: number, c: number, d: number): void {
    this.#indices.push(a, b, c, a, c, d);
  }

  /** Appends another part (any family is accepted; the builder's family wins), transform
   *  applied, slots remapped. A mirroring transform flips the winding. */
  append(mesh: MeshData, transform?: MeshTransform): void {
    const affine = affineOf(transform);
    const identity = isIdentity(affine);
    const slotMap = mesh.slots.map((name) => this.slot(name));
    const base = this.vertexCount;
    const p = mesh.positions;
    const n = mesh.normals;
    for (let i = 0; i < p.length / 3; i++) {
      const position = identity
        ? { x: p[i * 3], y: p[i * 3 + 1], z: p[i * 3 + 2] }
        : transformPoint(affine, p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      const normal = identity
        ? { x: n[i * 3], y: n[i * 3 + 1], z: n[i * 3 + 2] }
        : transformNormal(affine, n[i * 3], n[i * 3 + 1], n[i * 3 + 2]);
      this.#positions.push(position.x, position.y, position.z);
      this.#normals.push(normal.x, normal.y, normal.z);
      this.#uvs.push(mesh.uvs[i * 2], mesh.uvs[i * 2 + 1]);
      this.#slotIndices.push(slotMap[mesh.slotIndices[i]]);
      this.#shade.push(mesh.shade[i]);
      this.#sway.push(mesh.sway[i]);
    }
    const indices = mesh.indices;
    for (let i = 0; i < indices.length; i += 3) {
      if (affine.flips) {
        this.#indices.push(base + indices[i], base + indices[i + 2], base + indices[i + 1]);
      } else {
        this.#indices.push(base + indices[i], base + indices[i + 1], base + indices[i + 2]);
      }
    }
  }

  /** Vertices added so far. */
  get vertexCount(): number {
    return this.#slotIndices.length;
  }

  /** Triangles added so far. */
  get triangleCount(): number {
    return this.#indices.length / 3;
  }

  /** Copies everything into a tightly packed MeshData. A builder without slots gets "cream". */
  build(): MeshData {
    return {
      positions: new Float32Array(this.#positions),
      normals: new Float32Array(this.#normals),
      uvs: new Float32Array(this.#uvs),
      slotIndices: new Uint8Array(this.#slotIndices),
      shade: new Float32Array(this.#shade),
      sway: new Float32Array(this.#sway),
      indices: new Uint32Array(this.#indices),
      slots: this.#slots.length > 0 ? [...this.#slots] : ["cream"],
      family: this.family,
    };
  }
}
