/**
 * Encoders of the built-in Critical Data payloads (M12 contract §11.2), for tests and the fake
 * realtime server only: they turn metre-based inputs into the quantized wire payloads the C#
 * Critical Generators produce, so TS tests never need the server. Clients never generate Critical
 * Data (ADR 0017); these functions only quantize given values.
 *
 * @module
 */

import { CRITICAL_CHUNK_SIZE_M, type ProxyShapeData } from "@toyart/core";
import { encodePayload } from "../game/descriptors.ts";
import {
  type CriticalOutput,
  type GameplayObject as WireGameplayObject,
  type LayoutRoom,
  LayoutDataDescriptor,
  PlacementDataDescriptor,
  type ProxyShape,
  TerrainDataDescriptor,
} from "../generated/protocol.g.ts";

/** A terrain to encode: samples² heights in metres, row-major (z rows, x columns). */
export interface TerrainInput {
  readonly samples: number;
  readonly heights: ArrayLike<number>;
  /** samples² material indices (default all 0). */
  readonly materials?: ArrayLike<number>;
  /** Default `["grass"]`. */
  readonly materialNames?: readonly string[];
}

/** A layout to encode, in metres and cells. */
export interface LayoutInput {
  readonly cellSize: number;
  readonly columns: number;
  readonly rows: number;
  /** Chunk-local min corner (default 0, 0). */
  readonly origin?: { readonly x: number; readonly z: number };
  readonly floorY?: number;
  readonly wallHeight?: number;
  /** columns · rows `LAYOUT_CELL` values, row-major. */
  readonly cells: ArrayLike<number>;
  readonly rooms?: readonly LayoutRoom[];
  readonly floorKit?: string;
  readonly wallKit?: string;
}

/** A Gameplay Object to encode, in metres and radians. */
export interface GameplayObjectInput {
  readonly type: string;
  /** Chunk-local x, z (0..64) and absolute y. */
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly recipe?: string;
  readonly yaw?: number;
  readonly variantSeed?: number;
  readonly proxy?: ProxyShapeData;
  readonly loot?: string;
}

/** `TerrainData` bytes: heights quantized to whole millimetre steps over the lowest sample. */
export function encodeTerrainData(input: TerrainInput): Uint8Array {
  const count = input.samples * input.samples;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < count; i++) {
    min = Math.min(min, input.heights[i]);
    max = Math.max(max, input.heights[i]);
  }
  const baseMm = Math.floor(min * 1000);
  const stepMm = Math.max(1, Math.ceil((Math.ceil(max * 1000) - baseMm) / 65535));
  const heights = new Uint8Array(count * 2);
  const view = new DataView(heights.buffer);
  const materials = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    view.setUint16(i * 2, Math.round((input.heights[i] * 1000 - baseMm) / stepMm), true);
    materials[i] = input.materials?.[i] ?? 0;
  }
  return encodePayload(TerrainDataDescriptor.payload, {
    samples: input.samples,
    baseMm,
    stepMm,
    heights,
    materials,
    materialNames: [...(input.materialNames ?? ["grass"])],
  });
}

/** `LayoutData` bytes. */
export function encodeLayoutData(input: LayoutInput): Uint8Array {
  return encodePayload(LayoutDataDescriptor.payload, {
    cellMm: Math.round(input.cellSize * 1000),
    columns: input.columns,
    rows: input.rows,
    originXMm: Math.round((input.origin?.x ?? 0) * 1000),
    originZMm: Math.round((input.origin?.z ?? 0) * 1000),
    floorMm: Math.round((input.floorY ?? 0) * 1000),
    wallHeightMm: Math.round((input.wallHeight ?? 2) * 1000),
    cells: Uint8Array.from(input.cells),
    rooms: [...(input.rooms ?? [])],
    floorKit: input.floorKit ?? "",
    wallKit: input.wallKit ?? "",
  });
}

/** `PlacementData` bytes; object ids are the indices. */
export function encodePlacementData(objects: readonly GameplayObjectInput[]): Uint8Array {
  return encodePayload(PlacementDataDescriptor.payload, {
    objects: objects.map((object, id): WireGameplayObject => ({
      id,
      type: object.type,
      recipe: object.recipe ?? "",
      xMm: clampMm(object.position.x),
      yMm: Math.round(object.position.y * 1000),
      zMm: clampMm(object.position.z),
      yawMdeg: yawMdeg(object.yaw ?? 0),
      variantSeed: object.variantSeed ?? 0,
      proxy: wireProxy(object.proxy ?? { kind: "none" }),
      loot: object.loot ?? "",
    })),
  });
}

/** A `CriticalOutput` for `sendCriticalData` (generator version 1, seed 0 unless given). */
export function criticalOutput(
  stepId: string,
  generator: string,
  dataTag: number,
  payload: Uint8Array,
  options: { readonly generatorVersion?: number; readonly seed?: number } = {},
): CriticalOutput {
  return {
    stepId,
    generator,
    generatorVersion: options.generatorVersion ?? 1,
    seed: options.seed ?? 0,
    dataTag,
    payload,
  };
}

function clampMm(metres: number): number {
  return Math.min(CRITICAL_CHUNK_SIZE_M * 1000, Math.max(0, Math.round(metres * 1000)));
}

function yawMdeg(radians: number): number {
  const mdeg = Math.round(radians * 180000 / Math.PI) % 360000;
  return mdeg < 0 ? mdeg + 360000 : mdeg;
}

function wireProxy(proxy: ProxyShapeData): ProxyShape {
  const mm = (metres: number) => Math.round(metres * 1000);
  switch (proxy.kind) {
    case "none":
      return { kind: "none", xMm: 0, yMm: 0, zMm: 0 };
    case "box":
      return { kind: "box", xMm: mm(proxy.size.x), yMm: mm(proxy.size.y), zMm: mm(proxy.size.z) };
    case "sphere":
      return { kind: "sphere", xMm: mm(proxy.radius), yMm: 0, zMm: 0 };
    case "capsule":
      return { kind: "capsule", xMm: mm(proxy.radius), yMm: mm(proxy.height), zMm: 0 };
  }
}
