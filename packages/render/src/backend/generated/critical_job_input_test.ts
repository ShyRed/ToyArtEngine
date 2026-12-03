/**
 * Edited terrain in generated content (M13 §7.2, §8.2): a full Recipe job of a Chunk with an Edit
 * Layer gets the terrain with the layer's edits, and a new layer version changes the signature so
 * sculpted terrain re-dresses; a Chunk without a layer keeps the M12 signature.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { CriticalChunk, CriticalDataStore, TerrainField } from "@toyart/core";
import {
  criticalJobInput,
  type EditLayersView,
  newCriticalSignature,
  refreshCriticalSignature,
} from "./critical_job_input.ts";

function terrain(height: number): TerrainField {
  return {
    samples: 2,
    heights: new Float32Array([height, height, height, height]),
    materials: new Uint8Array(4),
    materialNames: ["grass"],
  };
}

const CHUNK: CriticalChunk = {
  worldId: "w",
  level: "level.world",
  chunk: { x: 2, z: 3 },
  revision: 1,
  recipe: "world.sample",
  outputs: [{
    stepId: "ground",
    generator: "terrain",
    generatorVersion: 1,
    seed: 7,
    output: { kind: "terrain", data: terrain(1) },
  }],
};

const STORE: CriticalDataStore = {
  revision: 1,
  get: (key) => key.x === 2 && key.z === 3 ? CHUNK : undefined,
  failure: () => undefined,
  heightAt: () => undefined,
};

/** One Chunk's layer that raises every sample by `raise` metres. */
class TestLayers implements EditLayersView {
  version = 1;
  raise = 0.5;
  get(key: { readonly x: number; readonly z: number }) {
    return key.x === 2 && key.z === 3 ? { version: this.version } : null;
  }
  editedTerrain(_key: { readonly x: number; readonly z: number }, input: TerrainField) {
    return { ...input, heights: input.heights.map((h) => h + this.raise) };
  }
}

const MARKER = { chunkX: 2, chunkZ: 3, revision: 1 };

Deno.test("a job of a Chunk with an Edit Layer runs on the edited terrain", () => {
  const input = criticalJobInput(CHUNK, new TestLayers());
  const ground = input.ground;
  assert(ground.kind === "terrain");
  assertEquals([...ground.data.heights], [1.5, 1.5, 1.5, 1.5]);
  const plain = criticalJobInput(CHUNK);
  assert(plain.ground.kind === "terrain");
  assertEquals([...plain.ground.data.heights], [1, 1, 1, 1]);
});

Deno.test("a new Edit Layer version changes the signature; no layer keeps the M12 key", () => {
  const layers = new TestLayers();
  const state = newCriticalSignature();
  assertEquals(refreshCriticalSignature(state, MARKER, STORE, undefined, layers), true);
  assertEquals(state.key, "|critical:2,3,1,1,edits1");
  assertEquals(refreshCriticalSignature(state, MARKER, STORE, undefined, layers), false);
  layers.version = 2;
  assertEquals(refreshCriticalSignature(state, MARKER, STORE, undefined, layers), true);
  assertEquals(state.key, "|critical:2,3,1,1,edits2");

  const plain = newCriticalSignature();
  refreshCriticalSignature(plain, MARKER, STORE);
  assertEquals(plain.key, "|critical:2,3,1,1");
});
