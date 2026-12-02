/**
 * The Critical Data a Recipe job of an Entity with `criticalInput` runs with (M12 contract §12.4):
 * the Chunk's outputs from the `criticalData` Resource, by step id, with every typed array copied
 * so the job can transfer them to a worker while the store keeps its own. Three-free.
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
  /** The Chunk's Critical Data revision. */
  data: number;
  /** Appended to the signature ("" without `criticalInput`). */
  key: string;
}

/** The signature part of an Entity not seen yet. */
export function newCriticalSignature(): CriticalSignature {
  return { x: 0, z: 0, revision: -1, data: -1, key: "" };
}

/**
 * Updates `state` from the Entity's `criticalInput` and the store: null while the Chunk has no
 * Critical Data (the Entity waits, no job), true when the Chunk, `criticalInput.revision` or the
 * data's revision changed (or `criticalInput` went away), false otherwise. Allocates only on a
 * change.
 */
export function refreshCriticalSignature(
  state: CriticalSignature,
  marker:
    | { readonly chunkX: number; readonly chunkZ: number; readonly revision: number }
    | undefined,
  store: CriticalDataStore | undefined,
): boolean | null {
  if (marker === undefined) {
    if (state.key === "") return false;
    state.key = "";
    state.revision = -1;
    return true;
  }
  const data = store?.get({ x: marker.chunkX, z: marker.chunkZ });
  if (data === undefined) return null;
  if (
    state.key !== "" && state.x === marker.chunkX && state.z === marker.chunkZ &&
    state.revision === marker.revision && state.data === data.revision
  ) return false;
  state.x = marker.chunkX;
  state.z = marker.chunkZ;
  state.revision = marker.revision;
  state.data = data.revision;
  state.key = `|critical:${state.x},${state.z},${state.revision},${state.data}`;
  return true;
}

/** The World's `criticalData` Resource, or undefined when no Plugin registered it. */
export function criticalStoreOf(world: World): CriticalDataStore | undefined {
  const registered = world.registry.resources().some((entry) => entry.name === "criticalData");
  return registered ? world.resource("criticalData") : undefined;
}

/** `input.critical` of a job: the Chunk's outputs by step id, typed arrays copied. */
export function criticalJobInput(chunk: CriticalChunk): Record<string, CriticalOutputData> {
  const out: Record<string, CriticalOutputData> = {};
  for (const step of chunk.outputs) out[step.stepId] = copyOutput(step.output);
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
