/**
 * The answers of the fake server's Open World Rooms (`fake_realtime_open_world.ts`): the
 * `ChunkSummary` of a `low` want and the `CriticalData` and `ChunkEdits` of a `full` want, built
 * from the Chunk's fake state.
 *
 * Tests only; import it by relative path.
 *
 * @module
 */

import { TERRAIN_DATA_TAG } from "../critical/critical_decode.ts";
import {
  criticalOutput,
  encodeTerrainData,
  type TerrainInput,
} from "../critical/critical_encode.ts";
import type {
  ChunkWant,
  CriticalOutput,
  EditOp,
  ToClientMessage,
} from "../generated/protocol.g.ts";

/** One Chunk's server-side state in the fake. */
export interface FakeOpenWorldChunk {
  revision: number;
  readonly ops: EditOp[];
  lastSeq: number;
  compactedThrough: number;
}

/** The Room a fake answer is for. */
export interface FakeAnswerRoom {
  readonly worldId: string;
  readonly level: string;
}

/** `ChunkSummary` of a Chunk: every 4th terrain sample with the summed terrain deltas. */
export function chunkSummaryAnswer(
  room: FakeAnswerRoom,
  want: ChunkWant,
  state: FakeOpenWorldChunk,
  terrain: TerrainInput,
): ToClientMessage {
  return {
    type: "ChunkSummary",
    data: {
      worldId: room.worldId,
      level: room.level,
      chunkX: want.chunkX,
      chunkZ: want.chunkZ,
      revision: state.revision,
      editSeq: state.lastSeq,
      terrain: criticalOutput(
        "terrain",
        "terrain",
        TERRAIN_DATA_TAG,
        encodeTerrainData(summaryTerrain(terrain, state.ops)),
      ),
    },
  };
}

/**
 * The answer to a `full` want: `CriticalData` (left out when `knownRevision` is current), then
 * `ChunkEdits` resynced from `knownEditSeq` (`reset` when it is below `compactedThrough`).
 */
export function fullChunkAnswers(
  room: FakeAnswerRoom,
  want: ChunkWant,
  state: FakeOpenWorldChunk,
  terrain: TerrainInput,
  extraOutputs: readonly CriticalOutput[],
): ToClientMessage[] {
  const messages: ToClientMessage[] = [];
  if (want.knownRevision !== state.revision) {
    messages.push({
      type: "CriticalData",
      data: {
        worldId: room.worldId,
        level: room.level,
        chunkX: want.chunkX,
        chunkZ: want.chunkZ,
        revision: state.revision,
        recipe: "level.recipe",
        outputs: [
          criticalOutput("terrain", "terrain", TERRAIN_DATA_TAG, encodeTerrainData(terrain)),
          ...extraOutputs,
        ],
      },
    });
  }
  const reset = want.knownEditSeq < state.compactedThrough;
  const fromSeq = reset ? 0 : want.knownEditSeq;
  messages.push({
    type: "ChunkEdits",
    data: {
      worldId: room.worldId,
      chunkX: want.chunkX,
      chunkZ: want.chunkZ,
      reset,
      fromSeq,
      lastSeq: state.lastSeq,
      compactedThrough: state.compactedThrough,
      ops: state.ops.filter((op) => op.seq > fromSeq),
    },
  });
  return messages;
}

/** Every 4th sample of a 65-sample terrain with the summed terrain deltas of the ops (17 × 17). */
function summaryTerrain(terrain: TerrainInput, ops: readonly EditOp[]): TerrainInput {
  const full = terrain.samples;
  const step = (full - 1) / 16;
  const deltas = new Float64Array(full * full);
  for (const op of ops) {
    if (op.terrain === null || op.terrain.samples !== full) continue;
    op.terrain.heightIndices.forEach((
      index,
      i,
    ) => (deltas[index] += op.terrain!.heightDeltasMm[i]));
  }
  const heights = new Float32Array(17 * 17);
  const materials = new Uint8Array(17 * 17);
  for (let z = 0; z < 17; z++) {
    for (let x = 0; x < 17; x++) {
      const index = z * step * full + x * step;
      heights[z * 17 + x] = terrain.heights[index] + deltas[index] / 1000;
      materials[z * 17 + x] = terrain.materials?.[index] ?? 0;
    }
  }
  return { samples: 17, heights, materials, materialNames: terrain.materialNames };
}
