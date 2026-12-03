/**
 * Decoding of `ChunkSummary` (M13 §7.2, §12.2): the summary's terrain output is a `TerrainData`
 * payload (tag 200) and decodes with the M12 terrain decoder into a 17 × 17 {@link TerrainField}.
 *
 * The decoder (`critical_decode.ts`) loads through `import()` the first time a summary arrives, so
 * Games that never join an Open World do not carry it eagerly (as `realtime_critical.ts` does for
 * Critical Data). Tests await {@link loadSummaryDecoder} before delivering summaries synchronously.
 *
 * Internal module.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import { type ChunkSummary, TerrainDataDescriptor } from "../generated/protocol.g.ts";
import type * as CriticalDecode from "../critical/critical_decode.ts";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import type { ChunkSummaryData, ChunkSummaryStore } from "./chunk_summary_store.ts";

let decoder: typeof CriticalDecode | null = null;
let decoderLoad: Promise<typeof CriticalDecode> | null = null;

/** Loads the terrain decoder once per page. */
export function loadSummaryDecoder(): Promise<typeof CriticalDecode> {
  decoderLoad ??= import("../critical/critical_decode.ts").then((module) => (decoder = module));
  return decoderLoad;
}

/** True once {@link loadSummaryDecoder} finished. */
export function summaryDecoderLoaded(): boolean {
  return decoder !== null;
}

/** Decodes a summary (the decoder is loaded); throws TAE8119 for a payload that is not terrain. */
export function decodeChunkSummary(summary: ChunkSummary): ChunkSummaryData {
  const module = decoder;
  if (module === null) throw new Error("the ChunkSummary decoder is not loaded");
  const output = summary.terrain;
  const fail = (reason: string) =>
    realtimeErrors.criticalDataInvalid({ level: summary.level, stepId: output.stepId, reason });
  if (output.dataTag !== TerrainDataDescriptor.tag) {
    throw fail(`a Chunk Summary carries TerrainData (tag 200), not tag ${output.dataTag}`);
  }
  let data;
  try {
    data = TerrainDataDescriptor.decode(output.payload);
  } catch (error) {
    throw fail(error instanceof Error ? error.message : String(error));
  }
  return Object.freeze({
    key: Object.freeze({ x: summary.chunkX, z: summary.chunkZ }),
    revision: summary.revision,
    editSeq: summary.editSeq,
    terrain: module.terrainField(data, fail),
  });
}

/**
 * Decodes a summary into `store` once the decoder is loaded (now, or after its `import()`), unless
 * `kept()` says the Chunk was released and evicted meanwhile; a decoding failure logs it.
 */
export function receiveChunkSummary(
  summary: ChunkSummary,
  store: ChunkSummaryStore,
  kept: () => boolean,
  log: Logger,
): void {
  const apply = () => {
    if (!kept()) return;
    try {
      store.set(decodeChunkSummary(summary));
    } catch (error) {
      log.error(`ChunkSummary of ${summary.chunkX},${summary.chunkZ} was not applied`, error);
    }
  };
  if (summaryDecoderLoaded()) apply();
  else void loadSummaryDecoder().then(apply);
}
