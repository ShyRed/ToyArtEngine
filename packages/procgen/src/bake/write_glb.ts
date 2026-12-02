/**
 * The dependency-free GLB writer of bakes (PROC-17; M11 contract §14.2): one node, one mesh, one
 * primitive per (family, Palette Slot). The same mesh and metadata always give the same bytes.
 *
 * @module
 */

import type { GeneratedMesh, MeshData } from "../mesh/mesh_data.ts";
import { type BakeMetadata, GLB } from "./bake_metadata.ts";

/** glTF component types and buffer targets used here. */
const FLOAT = 5126;
const UNSIGNED_INT = 5125;
const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;

/** One primitive's vertex data before it is laid out in the buffer. */
interface PrimitiveData {
  readonly family: string;
  readonly slot: string;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly colors: Float32Array;
  readonly indices: Uint32Array;
}

/**
 * Writes a GLB: one node, one mesh, one primitive per (family, slot) with POSITION, NORMAL,
 * TEXCOORD_0, COLOR_0 (shade as RGB, linear) and uint32 indices; one material per primitive with
 * extras.toyart { family, color: <Palette Slot> } (asset-authoring.md); metalness 0, roughness 1;
 * asset.extras.toyart.bake = metadata (object keys sorted). A triangle belongs to the slot of its
 * first vertex. Deterministic bytes.
 */
export function writeBakedGlb(mesh: GeneratedMesh, metadata: BakeMetadata): Uint8Array {
  const primitives = mesh.parts.flatMap((part) => splitBySlot(part));
  const chunks: Uint8Array[] = [];
  const bufferViews: Record<string, unknown>[] = [];
  const accessors: Record<string, unknown>[] = [];
  let byteLength = 0;
  const addAccessor = (
    data: Float32Array | Uint32Array,
    type: "SCALAR" | "VEC2" | "VEC3",
    target: number,
    bounds = false,
  ): number => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
    bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: bytes.byteLength, target });
    chunks.push(bytes);
    byteLength += bytes.byteLength; // every element is 4 bytes, so views stay aligned
    const width = type === "SCALAR" ? 1 : type === "VEC2" ? 2 : 3;
    const accessor: Record<string, unknown> = {
      bufferView: bufferViews.length - 1,
      componentType: data instanceof Uint32Array ? UNSIGNED_INT : FLOAT,
      count: data.length / width,
      type,
    };
    if (bounds) Object.assign(accessor, positionBounds(data as Float32Array));
    accessors.push(accessor);
    return accessors.length - 1;
  };
  const gltfPrimitives = primitives.map((primitive, material) => ({
    attributes: {
      POSITION: addAccessor(primitive.positions, "VEC3", ARRAY_BUFFER, true),
      NORMAL: addAccessor(primitive.normals, "VEC3", ARRAY_BUFFER),
      TEXCOORD_0: addAccessor(primitive.uvs, "VEC2", ARRAY_BUFFER),
      COLOR_0: addAccessor(primitive.colors, "VEC3", ARRAY_BUFFER),
    },
    indices: addAccessor(primitive.indices, "SCALAR", ELEMENT_ARRAY_BUFFER),
    material,
    mode: 4,
  }));
  const gltf = {
    asset: {
      version: "2.0",
      generator: "ToyArtEngine procgen bake",
      extras: { toyart: { bake: sortKeys(metadata) } },
    },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: metadata.recipe, mesh: 0 }],
    meshes: [{ name: metadata.recipe, primitives: gltfPrimitives }],
    materials: primitives.map((primitive) => ({
      name: `${primitive.family}_${primitive.slot}`,
      pbrMetallicRoughness: {
        baseColorFactor: [1, 1, 1, 1],
        metallicFactor: 0,
        roughnessFactor: 1,
      },
      extras: { toyart: { family: primitive.family, color: primitive.slot } },
    })),
    accessors,
    bufferViews,
    buffers: [{ byteLength }],
  };
  const json = padded(new TextEncoder().encode(JSON.stringify(gltf)), 0x20);
  const bin = padded(concat(chunks, byteLength), 0);
  const total = 12 + 8 + json.byteLength + 8 + bin.byteLength;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, GLB.magic, true);
  view.setUint32(4, GLB.version, true);
  view.setUint32(8, total, true);
  view.setUint32(12, json.byteLength, true);
  view.setUint32(16, GLB.json, true);
  out.set(json, 20);
  const binStart = 20 + json.byteLength;
  view.setUint32(binStart, bin.byteLength, true);
  view.setUint32(binStart + 4, GLB.bin, true);
  out.set(bin, binStart + 8);
  return out;
}

/** One primitive per slot of a part (slots in table order; empty slots skipped). */
function splitBySlot(part: MeshData): PrimitiveData[] {
  const out: PrimitiveData[] = [];
  part.slots.forEach((slot, slotIndex) => {
    const remap = new Map<number, number>();
    const indices: number[] = [];
    for (let t = 0; t < part.indices.length; t += 3) {
      if (part.slotIndices[part.indices[t]] !== slotIndex) continue;
      for (let k = 0; k < 3; k++) {
        const source = part.indices[t + k];
        let target = remap.get(source);
        if (target === undefined) {
          target = remap.size;
          remap.set(source, target);
        }
        indices.push(target);
      }
    }
    if (indices.length === 0) return;
    const count = remap.size;
    const positions = new Float32Array(count * 3);
    const normals = new Float32Array(count * 3);
    const uvs = new Float32Array(count * 2);
    const colors = new Float32Array(count * 3);
    for (const [source, target] of remap) {
      positions.set(part.positions.subarray(source * 3, source * 3 + 3), target * 3);
      normals.set(part.normals.subarray(source * 3, source * 3 + 3), target * 3);
      uvs.set(part.uvs.subarray(source * 2, source * 2 + 2), target * 2);
      colors.fill(part.shade[source], target * 3, target * 3 + 3);
    }
    out.push({
      family: part.family,
      slot,
      positions,
      normals,
      uvs,
      colors,
      indices: new Uint32Array(indices),
    });
  });
  return out;
}

function positionBounds(positions: Float32Array): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    min[i % 3] = Math.min(min[i % 3], positions[i]);
    max[i % 3] = Math.max(max[i % 3], positions[i]);
  }
  return { min, max };
}

function concat(chunks: readonly Uint8Array[], length: number): Uint8Array {
  const out = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function padded(bytes: Uint8Array, fill: number): Uint8Array {
  const length = Math.ceil(bytes.byteLength / 4) * 4;
  if (length === bytes.byteLength) return bytes;
  const out = new Uint8Array(length).fill(fill);
  out.set(bytes);
  return out;
}

/** A copy with every object's keys sorted (arrays keep their order). */
export function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value !== "object" || value === null) return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    out[key] = sortKeys((value as Record<string, unknown>)[key]);
  }
  return out;
}
