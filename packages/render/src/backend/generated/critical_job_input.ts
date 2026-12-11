/**
 * The Critical Data a Recipe job of an Entity with `criticalInput` runs with (M12 contract §12.4):
 * the Chunk's outputs from the `criticalData` Resource, by step id, with every typed array copied
 * so the job can transfer them to a worker while the store keeps its own. Since M13 a low-detail
 * Entity (`criticalInput.detail: "low"`, §8.3) runs from the `chunkSummaries` Resource's 17-sample
 * terrain when there is one, and a full one applies the Chunk's Edit Layer terrain deltas from the
 * `editLayers` Resource (so sculpted terrain re-dresses). Three-free.
 *
 * @module
 */

import type {
  CriticalChunk,
  CriticalDataStore,
  CriticalOutputData,
  LayoutGrid,
  TerrainField,
  World,
} from "@toyart/core";

/** The `criticalInput` part of a Recipe Entity's signature: what its content was built from. */
export interface CriticalSignature {
  x: number;
  z: number;
  /** `criticalInput.revision` (-1: no `criticalInput`). */
  revision: number;
  /** The Chunk's Critical Data revision (-1: built from a Chunk Summary). */
  data: number;
  /** Since M13: `criticalInput.detail` and `criticalInput.lod` (Chunk LOD, §10.2). */
  detail: "full" | "low";
  lod: number;
  /** Since M13: the Chunk Summary's revision and edit seq (-1: built from full data). */
  summaryRevision: number;
  summaryEditSeq: number;
  /** Since M13: the version of the Chunk's Edit Layer the terrain was edited with (-1: none). */
  layerVersion: number;
  /** Appended to the signature ("" without `criticalInput`). */
  key: string;
}

/** The signature part of an Entity not seen yet. */
export function newCriticalSignature(): CriticalSignature {
  return {
    x: 0,
    z: 0,
    revision: -1,
    data: -1,
    detail: "full",
    lod: 0,
    summaryRevision: -1,
    summaryEditSeq: -1,
    layerVersion: -1,
    key: "",
  };
}

/** The `criticalInput` fields a signature reads (`detail` and `lod` since M13). */
export interface CriticalMarker {
  readonly chunkX: number;
  readonly chunkZ: number;
  readonly revision: number;
  readonly detail?: "full" | "low";
  readonly lod?: number;
}

/** The reused Chunk key of the per-Frame Critical Data lookup (the store never keeps it). */
const STORE_KEY = { x: 0, z: 0 };

/**
 * Updates `state` from the Entity's `criticalInput` and the stores: null while the Chunk has no
 * data to build from (the Entity waits, no job), true when the Chunk, `criticalInput` or the data
 * it builds from changed (or `criticalInput` went away), false otherwise. A low-detail Entity
 * (M13 §8.3) builds from the Chunk Summary when `summaries` has one, else from the full Critical
 * Data. Allocates only on a change.
 */
export function refreshCriticalSignature(
  state: CriticalSignature,
  marker: CriticalMarker | undefined,
  store: CriticalDataStore | undefined,
  summaries?: ChunkSummaryView,
  layers?: EditLayersView,
): boolean | null {
  if (marker === undefined) {
    if (state.key === "") return false;
    state.key = "";
    state.revision = -1;
    return true;
  }
  const detail = marker.detail ?? "full";
  const lod = marker.lod ?? 0;
  const x = marker.chunkX;
  const z = marker.chunkZ;
  const summary = detail === "low" ? summaryOf(summaries, x, z) : null;
  let data: ReturnType<CriticalDataStore["get"]> = undefined;
  if (summary === null && store !== undefined) {
    STORE_KEY.x = x; // a reused key: a literal here was a per-Frame allocation per Chunk Entity
    STORE_KEY.z = z;
    data = store.get(STORE_KEY);
  }
  if (summary === null && data === undefined) return null;
  const dataRevision = data?.revision ?? -1;
  const summaryRevision = summary?.revision ?? -1;
  const summaryEditSeq = summary?.editSeq ?? -1;
  const layerVersion = data === undefined ? -1 : layerOf(layers, x, z)?.version ?? -1;
  if (
    state.key !== "" && state.x === x && state.z === z && state.revision === marker.revision &&
    state.data === dataRevision && state.detail === detail && state.lod === lod &&
    state.summaryRevision === summaryRevision && state.summaryEditSeq === summaryEditSeq &&
    state.layerVersion === layerVersion
  ) return false;
  state.x = x;
  state.z = z;
  state.revision = marker.revision;
  state.data = dataRevision;
  state.detail = detail;
  state.lod = lod;
  state.summaryRevision = summaryRevision;
  state.summaryEditSeq = summaryEditSeq;
  state.layerVersion = layerVersion;
  const edits = layerVersion < 0 ? "" : `,edits${layerVersion}`;
  const extra = detail === "full" && lod === 0
    ? ""
    : `,${detail},lod${lod},summary${summaryRevision}.${summaryEditSeq}`;
  state.key = `|critical:${x},${z},${state.revision},${state.data}${extra}${edits}`;
  return true;
}

/** One Chunk Summary as render reads it. */
export interface ChunkSummaryEntry {
  readonly revision: number;
  readonly editSeq: number;
  readonly terrain: TerrainField;
}

/** What render reads of the `chunkSummaries` Resource (M13 §7.2; `@toyart/net` registers it). */
export interface ChunkSummaryView {
  get(key: { readonly x: number; readonly z: number }): ChunkSummaryEntry | null;
}

/** A reused key object for summary lookups (no allocation per Frame). */
const SUMMARY_KEY = { x: 0, z: 0 };

/** The Chunk Summary of (x, z), or null. */
export function summaryOf(
  summaries: ChunkSummaryView | undefined,
  x: number,
  z: number,
): ChunkSummaryEntry | null {
  if (summaries === undefined) return null;
  SUMMARY_KEY.x = x;
  SUMMARY_KEY.z = z;
  return summaries.get(SUMMARY_KEY);
}

/** The World's `chunkSummaries` Resource, or undefined when no Plugin registered it. */
export function chunkSummariesOf(world: World): ChunkSummaryView | undefined {
  const registered = world.registry.resources().some((entry) => entry.name === "chunkSummaries");
  if (!registered) return undefined;
  return (world as unknown as { resource(name: string): ChunkSummaryView }).resource(
    "chunkSummaries",
  );
}

/**
 * `input.critical` of a low-detail job built from a Chunk Summary: its terrain (a copy) under
 * `terrainStep`, the id the Recipe's terrain dressing reads.
 */
export function summaryJobInput(
  terrain: TerrainField,
  terrainStep: string,
): Record<string, CriticalOutputData> {
  return { [terrainStep]: { kind: "terrain", data: copyTerrain(terrain) } };
}

/** The World's `criticalData` Resource, or undefined when no Plugin registered it. */
export function criticalStoreOf(world: World): CriticalDataStore | undefined {
  const registered = world.registry.resources().some((entry) => entry.name === "criticalData");
  return registered ? world.resource("criticalData") : undefined;
}

/** What render reads of the `editLayers` Resource (M13 §7.2; `@toyart/net` registers it). */
export interface EditLayersView {
  get(key: { readonly x: number; readonly z: number }): { readonly version: number } | null;
  /** The terrain with the Chunk's summed deltas and paint (the input itself without edits). */
  editedTerrain(
    key: { readonly x: number; readonly z: number },
    terrain: TerrainField,
  ): TerrainField;
}

/** The Edit Layer of (x, z), or null. */
function layerOf(
  layers: EditLayersView | undefined,
  x: number,
  z: number,
): { readonly version: number } | null {
  if (layers === undefined) return null;
  SUMMARY_KEY.x = x;
  SUMMARY_KEY.z = z;
  return layers.get(SUMMARY_KEY);
}

/** The World's `editLayers` Resource, or undefined when no Plugin registered it. */
export function editLayersOf(world: World): EditLayersView | undefined {
  const registered = world.registry.resources().some((entry) => entry.name === "editLayers");
  if (!registered) return undefined;
  return (world as unknown as { resource(name: string): EditLayersView }).resource("editLayers");
}

/**
 * `input.critical` of a job: the Chunk's outputs by step id, typed arrays copied; terrain outputs
 * carry the Chunk's Edit Layer terrain edits when `layers` has a layer for it.
 */
export function criticalJobInput(
  chunk: CriticalChunk,
  layers?: EditLayersView,
): Record<string, CriticalOutputData> {
  const out: Record<string, CriticalOutputData> = {};
  for (const step of chunk.outputs) {
    const output = step.output;
    out[step.stepId] = output.kind === "terrain" && layers !== undefined
      ? { kind: "terrain", data: copyTerrain(layers.editedTerrain(chunk.chunk, output.data)) }
      : copyOutput(output);
  }
  return out;
}

function copyOutput(output: CriticalOutputData): CriticalOutputData {
  switch (output.kind) {
    case "terrain":
      return { kind: "terrain", data: copyTerrain(output.data) };
    case "layout":
      return { kind: "layout", data: copyLayout(output.data) };
    case "placements":
      return output; // plain numbers and strings: nothing to transfer
    case "walkable":
      return { kind: "walkable", data: { ...output.data, cells: output.data.cells.slice() } };
    case "game":
      // A Game payload's byte fields may view a shared message buffer: never hand those over.
      return { ...output, data: structuredClone(output.data) };
  }
}

function copyTerrain(terrain: TerrainField): TerrainField {
  return { ...terrain, heights: terrain.heights.slice(), materials: terrain.materials.slice() };
}

function copyLayout(layout: LayoutGrid): LayoutGrid {
  return { ...layout, cells: layout.cells.slice() };
}
