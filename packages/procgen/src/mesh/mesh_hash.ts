/**
 * Canonical mesh bytes and their hash (PROC-05; M11 contract §3.4): used by the hash tests and by
 * Bake Metadata.
 *
 * Byte layout, little-endian: uint32 part count; per part: uint32 vertex count, uint32 index
 * count, positions, normals, uvs (float32), slotIndices (uint8), shade, sway (float32), indices
 * (uint32), uint32 slot count and each slot as (uint32 byte length, UTF-8), then the family the
 * same way, then detail (float32, 4 per vertex) and the bake as text (the canonical JSON of the
 * spec with sorted keys, or "" for null; M21 §10); then uint32 socket count and per socket its
 * name, position and normal (float32).
 *
 * @module
 */

import { murmur3 } from "@toyart/core";
import type { GeneratedMesh } from "./mesh_data.ts";

/** Bytes per hashed block. */
const HASH_BLOCK_BYTES = 4096;
/** Seeds of the two hash lanes. */
const LANE_SEEDS = [0x00000000, 0x9747b28c] as const;

const utf8 = new TextEncoder();

/** The canonical bytes of a mesh (layout in the module doc). */
export function generatedMeshBytes(mesh: GeneratedMesh): Uint8Array {
  const writer = new ByteWriter();
  writer.uint32(mesh.parts.length);
  for (const part of mesh.parts) {
    writer.uint32(part.positions.length / 3);
    writer.uint32(part.indices.length);
    writer.floats(part.positions);
    writer.floats(part.normals);
    writer.floats(part.uvs);
    writer.bytes(part.slotIndices);
    writer.floats(part.shade);
    writer.floats(part.sway);
    writer.uint32s(part.indices);
    writer.uint32(part.slots.length);
    for (const slot of part.slots) writer.text(slot);
    writer.text(part.family);
    writer.floats(part.detail);
    writer.text(part.bake === null ? "" : canonicalJson(part.bake));
  }
  writer.uint32(mesh.sockets.length);
  for (const socket of mesh.sockets) {
    writer.text(socket.name);
    const { position: p, normal: n } = socket;
    writer.floats(new Float32Array([p.x, p.y, p.z, n.x, n.y, n.z]));
  }
  return writer.finish();
}

/** JSON with object keys sorted at every depth (stable across key order). */
function canonicalJson(value: unknown): string {
  if (typeof value !== "object" || value === null) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value).filter(([, entry]) => entry !== undefined).sort((
    [a],
    [b],
  ) => a < b ? -1 : a > b ? 1 : 0);
  return `{${
    entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(",")
  }}`;
}

/**
 * MurmurHash3 x86_32 over the canonical bytes in 4 KiB blocks, folded into 16 hex digits: two
 * lanes (seeds 0 and 0x9747b28c), each block hashed with the lane's running value as its seed.
 */
export function hashGeneratedMesh(mesh: GeneratedMesh): string {
  return hashBytes(generatedMeshBytes(mesh));
}

/** The 16-hex-digit block hash of any bytes (see hashGeneratedMesh). */
export function hashBytes(bytes: Uint8Array): string {
  const lanes: number[] = [LANE_SEEDS[0], LANE_SEEDS[1]];
  let offset = 0;
  do {
    const block = bytes.subarray(offset, Math.min(bytes.length, offset + HASH_BLOCK_BYTES));
    lanes[0] = murmur3(block, lanes[0]);
    lanes[1] = murmur3(block, lanes[1] ^ lanes[0]);
    offset += HASH_BLOCK_BYTES;
  } while (offset < bytes.length);
  return lanes.map((lane) => (lane >>> 0).toString(16).padStart(8, "0")).join("");
}

/** Appends little-endian values to a growing buffer. */
class ByteWriter {
  #buffer = new Uint8Array(1024);
  #view = new DataView(this.#buffer.buffer);
  #length = 0;

  uint32(value: number): void {
    this.#reserve(4);
    this.#view.setUint32(this.#length, value >>> 0, true);
    this.#length += 4;
  }

  floats(values: Float32Array): void {
    this.#reserve(values.length * 4);
    for (let i = 0; i < values.length; i++) {
      this.#view.setFloat32(this.#length + i * 4, values[i], true);
    }
    this.#length += values.length * 4;
  }

  uint32s(values: Uint32Array): void {
    this.#reserve(values.length * 4);
    for (let i = 0; i < values.length; i++) {
      this.#view.setUint32(this.#length + i * 4, values[i], true);
    }
    this.#length += values.length * 4;
  }

  bytes(values: Uint8Array): void {
    this.#reserve(values.length);
    this.#buffer.set(values, this.#length);
    this.#length += values.length;
  }

  text(value: string): void {
    const encoded = utf8.encode(value);
    this.uint32(encoded.length);
    this.bytes(encoded);
  }

  finish(): Uint8Array {
    return this.#buffer.slice(0, this.#length);
  }

  #reserve(extra: number): void {
    if (this.#length + extra <= this.#buffer.length) return;
    let size = this.#buffer.length * 2;
    while (size < this.#length + extra) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.#buffer.subarray(0, this.#length));
    this.#buffer = next;
    this.#view = new DataView(next.buffer);
  }
}
