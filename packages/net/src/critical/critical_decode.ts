/**
 * Decoding of `CriticalData` (M12 contract §11.2, ADR 0083): the tagged outputs of one Chunk into
 * the `@toyart/core` types. Built-in payloads (tags 200–203) use the generated codecs and convert
 * the quantized units: heights `(baseMm + h · stepMm) / 1000` m, positions mm / 1000, yaw
 * millidegrees · π / 180000. Game payloads use the descriptors a Game registered
 * (`RealtimeClient.registerCriticalData`); an unknown tag keeps the output as `game` with
 * `data: undefined`.
 *
 * Every failure is TAE8119 and the whole Chunk is not applied.
 *
 * Internal module.
 *
 * @module
 */

import {
  type CriticalChunk,
  type CriticalOutputData,
  type CriticalStepOutput,
  type GameplayObject,
  isToyArtError,
  type LayoutGrid,
  type ProxyShapeData,
  type TerrainField,
  type WalkableCells,
} from "@toyart/core";
import type { CriticalDataDescriptor } from "../game/descriptors.ts";
import {
  type CriticalData,
  type CriticalOutput,
  LayoutDataDescriptor,
  PlacementDataDescriptor,
  type ProxyShape,
  TerrainDataDescriptor,
  WalkableDataDescriptor,
} from "../generated/protocol.g.ts";
import type {
  GameplayObject as WireGameplayObject,
  LayoutData,
  PlacementData,
  TerrainData,
  WalkableData,
} from "../generated/protocol.g.ts";
import { realtimeErrors } from "../realtime/realtime_errors.ts";

/** Tag of the built-in `TerrainData` payload. */
export const TERRAIN_DATA_TAG = TerrainDataDescriptor.tag;
/** Tag of the built-in `LayoutData` payload. */
export const LAYOUT_DATA_TAG = LayoutDataDescriptor.tag;
/** Tag of the built-in `PlacementData` payload. */
export const PLACEMENT_DATA_TAG = PlacementDataDescriptor.tag;
/** Tag of the built-in `WalkableData` payload (`walkable@1`, M16 §10.1). */
export const WALKABLE_DATA_TAG = WalkableDataDescriptor.tag;

/** Game Critical Data descriptors by tag. */
export type CriticalDataFormats = ReadonlyMap<number, CriticalDataDescriptor<unknown>>;

/** What decoding needs besides the message. */
export interface CriticalDecodeOptions {
  /** Game descriptors by tag (tags ≥ 10000). */
  readonly formats: CriticalDataFormats;
  /** Called for an output whose tag no descriptor knows (the caller logs TAE8119 once per tag). */
  readonly onUnknownTag: (tag: number, stepId: string) => void;
}

/** Decodes a `CriticalData` message; throws TAE8119 when any output does not decode. */
export function decodeCriticalChunk(
  message: CriticalData,
  options: CriticalDecodeOptions,
): CriticalChunk {
  const outputs: CriticalStepOutput[] = [];
  for (const output of message.outputs) {
    outputs.push(Object.freeze({
      stepId: output.stepId,
      generator: output.generator,
      generatorVersion: output.generatorVersion,
      seed: output.seed,
      output: decodeOutput(message.level, output, options),
    }));
  }
  return Object.freeze({
    worldId: message.worldId,
    level: message.level,
    chunk: Object.freeze({ x: message.chunkX, z: message.chunkZ }),
    revision: message.revision,
    recipe: message.recipe,
    outputs: Object.freeze(outputs),
  });
}

function decodeOutput(
  level: string,
  output: CriticalOutput,
  options: CriticalDecodeOptions,
): CriticalOutputData {
  const fail = (reason: string) =>
    realtimeErrors.criticalDataInvalid({ level, stepId: output.stepId, reason });
  const decode = <T>(descriptor: CriticalDataDescriptor<T>): T => {
    try {
      return descriptor.decode(output.payload);
    } catch (error) {
      if (isToyArtError(error)) throw fail(error.message);
      throw error;
    }
  };
  switch (output.dataTag) {
    case TERRAIN_DATA_TAG:
      return { kind: "terrain", data: terrainField(decode(TerrainDataDescriptor), fail) };
    case LAYOUT_DATA_TAG:
      return { kind: "layout", data: layoutGrid(decode(LayoutDataDescriptor), fail) };
    case PLACEMENT_DATA_TAG:
      return { kind: "placements", data: placements(decode(PlacementDataDescriptor)) };
    case WALKABLE_DATA_TAG:
      return { kind: "walkable", data: walkableCells(decode(WalkableDataDescriptor), fail) };
  }
  const descriptor = options.formats.get(output.dataTag);
  if (descriptor === undefined) {
    options.onUnknownTag(output.dataTag, output.stepId);
    return { kind: "game", tag: output.dataTag, name: "", data: undefined };
  }
  return { kind: "game", tag: descriptor.tag, name: descriptor.name, data: decode(descriptor) };
}

/** `WalkableData` → {@link WalkableCells}; the cell bytes must be `width × depth`. */
export function walkableCells(
  data: WalkableData,
  fail: (reason: string) => Error,
): WalkableCells {
  const expected = data.width * data.depth;
  if (data.cells.byteLength !== expected) {
    throw fail(`walkable cells have ${data.cells.byteLength} bytes, expected ${expected}`);
  }
  return Object.freeze({
    cellSizeMm: data.cellSizeMm,
    width: data.width,
    depth: data.depth,
    cells: data.cells.slice(),
  });
}

/** `TerrainData` → {@link TerrainField}; heights are uint16 little-endian steps over `baseMm`. */
export function terrainField(data: TerrainData, fail: (reason: string) => Error): TerrainField {
  const count = data.samples * data.samples;
  if (data.heights.byteLength !== count * 2) {
    throw fail(`terrain heights have ${data.heights.byteLength} bytes, expected ${count * 2}`);
  }
  if (data.materials.byteLength !== count) {
    throw fail(`terrain materials have ${data.materials.byteLength} bytes, expected ${count}`);
  }
  const names = data.materialNames;
  const heights = new Float32Array(count);
  const view = new DataView(data.heights.buffer, data.heights.byteOffset, count * 2);
  for (let i = 0; i < count; i++) {
    heights[i] = (data.baseMm + view.getUint16(i * 2, true) * data.stepMm) / 1000;
  }
  const materials = data.materials.slice();
  for (let i = 0; i < count; i++) {
    if (materials[i] >= names.length) {
      throw fail(`terrain material ${materials[i]} has no name (${names.length} names)`);
    }
  }
  return Object.freeze({
    samples: data.samples,
    heights,
    materials,
    materialNames: Object.freeze([...names]),
  });
}

/** `LayoutData` → {@link LayoutGrid}; lengths in metres. */
export function layoutGrid(data: LayoutData, fail: (reason: string) => Error): LayoutGrid {
  const count = data.columns * data.rows;
  if (data.cells.byteLength !== count) {
    throw fail(`layout cells have ${data.cells.byteLength} bytes, expected ${count}`);
  }
  return Object.freeze({
    cellSize: data.cellMm / 1000,
    columns: data.columns,
    rows: data.rows,
    origin: Object.freeze({ x: data.originXMm / 1000, z: data.originZMm / 1000 }),
    floorY: data.floorMm / 1000,
    wallHeight: data.wallHeightMm / 1000,
    cells: data.cells.slice(),
    rooms: Object.freeze(data.rooms.map((room) => Object.freeze({ ...room }))),
    floorKit: data.floorKit,
    wallKit: data.wallKit,
  });
}

/** `PlacementData` → the decoded Gameplay Objects. */
export function placements(
  data: PlacementData,
): { readonly objects: readonly GameplayObject[] } {
  return Object.freeze({ objects: Object.freeze(data.objects.map(gameplayObject)) });
}

function gameplayObject(object: WireGameplayObject): GameplayObject {
  return Object.freeze({
    id: object.id,
    type: object.type,
    recipe: object.recipe,
    position: Object.freeze({
      x: object.xMm / 1000,
      y: object.yMm / 1000,
      z: object.zMm / 1000,
    }),
    yaw: object.yawMdeg * Math.PI / 180000,
    variantSeed: object.variantSeed,
    proxy: proxyShape(object.proxy),
    loot: object.loot,
  });
}

function proxyShape(proxy: ProxyShape): ProxyShapeData {
  switch (proxy.kind) {
    case "none":
      return { kind: "none" };
    case "box":
      return Object.freeze({
        kind: "box",
        size: Object.freeze({ x: proxy.xMm / 1000, y: proxy.yMm / 1000, z: proxy.zMm / 1000 }),
      });
    case "sphere":
      return Object.freeze({ kind: "sphere", radius: proxy.xMm / 1000 });
    case "capsule":
      return Object.freeze({ kind: "capsule", radius: proxy.xMm / 1000, height: proxy.yMm / 1000 });
  }
}
