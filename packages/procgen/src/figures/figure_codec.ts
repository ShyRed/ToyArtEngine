/**
 * Bytes of a {@link GeneratedFigure} for the Generation Cache (M21 contract §11.3, namespace
 * `figure`): a little-endian header length, a JSON header (everything but the typed arrays, plus
 * each array's offset and length) and the arrays, each 4-byte aligned. Pure; decoding copies
 * nothing but the header and returns views into a fresh buffer.
 *
 * @module
 */

import { MESH_DETAIL_STRIDE } from "../mesh/mesh_data.ts";
import type { GeneratedMesh, MeshData } from "../mesh/mesh_data.ts";
import type { GeneratedFigure } from "./toy_figure_spec.ts";

/** Codec version: a cached entry of another version is ignored (a miss). */
export const FIGURE_CODEC_VERSION = 1;

type ArrayKind = "f32" | "u8" | "u32";
type Ref = readonly [ArrayKind, number, number]; // kind, byte offset, element count

interface PartHeader {
  readonly positions: Ref;
  readonly normals: Ref;
  readonly uvs: Ref;
  readonly slotIndices: Ref;
  readonly shade: Ref;
  readonly sway: Ref;
  readonly detail: Ref;
  readonly indices: Ref;
  readonly slots: readonly string[];
  readonly family: string;
  readonly bake: MeshData["bake"];
}

interface Header {
  readonly version: number;
  readonly parts: readonly PartHeader[];
  readonly sockets: GeneratedMesh["sockets"];
  readonly bounds: GeneratedMesh["bounds"];
  readonly skinIndices: readonly Ref[];
  readonly skinWeights: readonly Ref[];
  readonly bones: GeneratedFigure["bones"];
  readonly hipsHeight: number;
  readonly faceQuad: GeneratedFigure["faceQuad"];
  readonly triangles: number;
}

const ARRAY_KEYS = [
  "positions",
  "normals",
  "uvs",
  "slotIndices",
  "shade",
  "sway",
  "detail",
  "indices",
] as const;

/** The bytes of `figure` (see the module doc). */
export function encodeGeneratedFigure(figure: GeneratedFigure): Uint8Array {
  const arrays: { array: Float32Array | Uint8Array | Uint32Array; at: number }[] = [];
  let offset = 0;
  const ref = (array: Float32Array | Uint8Array | Uint32Array): Ref => {
    const kind: ArrayKind = array instanceof Float32Array
      ? "f32"
      : array instanceof Uint32Array
      ? "u32"
      : "u8";
    const at = offset;
    arrays.push({ array, at });
    offset = align(offset + array.byteLength);
    return [kind, at, array.length];
  };
  const parts = figure.mesh.parts.map((part): PartHeader => {
    const refs = Object.fromEntries(ARRAY_KEYS.map((key) => [key, ref(part[key])])) as Record<
      typeof ARRAY_KEYS[number],
      Ref
    >;
    return { ...refs, slots: part.slots, family: part.family, bake: part.bake };
  });
  const header: Header = {
    version: FIGURE_CODEC_VERSION,
    parts,
    sockets: figure.mesh.sockets,
    bounds: figure.mesh.bounds,
    skinIndices: figure.skinIndices.map(ref),
    skinWeights: figure.skinWeights.map(ref),
    bones: figure.bones,
    hipsHeight: figure.hipsHeight,
    faceQuad: figure.faceQuad,
    triangles: figure.triangles,
  };
  const json = new TextEncoder().encode(JSON.stringify(header));
  const bodyStart = align(4 + json.byteLength);
  const bytes = new Uint8Array(bodyStart + offset);
  new DataView(bytes.buffer).setUint32(0, json.byteLength, true);
  bytes.set(json, 4);
  for (const { array, at } of arrays) {
    bytes.set(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), bodyStart + at);
  }
  return bytes;
}

/** The figure of `bytes`, or null when they are not a figure of this codec version. */
export function decodeGeneratedFigure(bytes: Uint8Array): GeneratedFigure | null {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const length = view.getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length))) as Header;
    if (header.version !== FIGURE_CODEC_VERSION) return null;
    const body = bytes.slice(align(4 + length));
    const read = ([kind, at, count]: Ref) =>
      kind === "f32"
        ? new Float32Array(body.buffer, at, count)
        : kind === "u32"
        ? new Uint32Array(body.buffer, at, count)
        : new Uint8Array(body.buffer, at, count);
    const parts = header.parts.map((part): MeshData => ({
      positions: read(part.positions) as Float32Array,
      normals: read(part.normals) as Float32Array,
      uvs: read(part.uvs) as Float32Array,
      slotIndices: read(part.slotIndices) as Uint8Array,
      shade: read(part.shade) as Float32Array,
      sway: read(part.sway) as Float32Array,
      detail: read(part.detail) as Float32Array,
      indices: read(part.indices) as Uint32Array,
      slots: part.slots,
      family: part.family,
      bake: part.bake,
    }));
    if (
      parts.some((part) => part.detail.length !== (part.positions.length / 3) * MESH_DETAIL_STRIDE)
    ) {
      return null;
    }
    return {
      mesh: { parts, sockets: header.sockets, bounds: header.bounds },
      skinIndices: header.skinIndices.map((r) => read(r) as Uint8Array),
      skinWeights: header.skinWeights.map((r) => read(r) as Float32Array),
      bones: header.bones,
      hipsHeight: header.hipsHeight,
      faceQuad: header.faceQuad,
      triangles: header.triangles,
    };
  } catch {
    return null;
  }
}

function align(value: number): number {
  return (value + 3) & ~3;
}
