/**
 * MeshBuilder (PROC-05; M11 contract §3.2): growable arrays for one part of a generated mesh.
 *
 * @module
 */

import type { Vec2, Vec3 } from "@toyart/core";
import { procgenErrors } from "../procgen_errors.ts";
import { affineOf, isIdentity, type MeshTransform } from "./affine.ts";
import { MAX_MESH_SLOTS, type MeshData } from "./mesh_data.ts";
import type { TextureBakeSpec } from "../bakes/texture_bake_spec.ts";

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
  #detail: number[] = [];
  #indices: number[] = [];
  /** The part's Texture Bake (M21 §10); null = the family's default from style. */
  bake: TextureBakeSpec | null = null;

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
    this.#detail.push(1, 0, 0, 0);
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
    // The math of transformPoint / transformNormal inlined (same operations, same order, so the
    // same floats) without a Vec3 per vertex: append is the hot path of every grammar building.
    const m = affine.linear, t = affine.translation, q = affine.normal;
    const positions = this.#positions, normals = this.#normals;
    for (let i = 0, v = 0; v < p.length; i++, v += 3) {
      const x = p[v], y = p[v + 1], z = p[v + 2];
      const nx = n[v], ny = n[v + 1], nz = n[v + 2];
      if (identity) {
        positions.push(x, y, z);
        normals.push(nx, ny, nz);
      } else {
        positions.push(
          m[0] * x + m[1] * y + m[2] * z + t[0],
          m[3] * x + m[4] * y + m[5] * z + t[1],
          m[6] * x + m[7] * y + m[8] * z + t[2],
        );
        const tx = q[0] * nx + q[1] * ny + q[2] * nz;
        const ty = q[3] * nx + q[4] * ny + q[5] * nz;
        const tz = q[6] * nx + q[7] * ny + q[8] * nz;
        const length = Math.hypot(tx, ty, tz);
        if (length < 1e-12) normals.push(0, 1, 0);
        else normals.push(tx / length, ty / length, tz / length);
      }
      this.#uvs.push(mesh.uvs[i * 2], mesh.uvs[i * 2 + 1]);
      this.#slotIndices.push(slotMap[mesh.slotIndices[i]]);
      this.#shade.push(mesh.shade[i]);
      this.#sway.push(mesh.sway[i]);
      const d = i * 4;
      this.#detail.push(mesh.detail[d], mesh.detail[d + 1], mesh.detail[d + 2], mesh.detail[d + 3]);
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
      detail: new Float32Array(this.#detail),
      bake: this.bake === null ? null : structuredClone(this.bake),
    };
  }
}
