/**
 * M13 §7.2 in a headless World with the fake client in an Open World Room: `ChunkEdits` replies and
 * live `EditOps` apply in seq order to the `editLayers` Resource (duplicates skipped); a gap logs
 * TAE8122, drops the op and requests the Chunk again with its known seq; `ChunkEdits{reset}`
 * replaces the Chunk's layer and its placed Entities only; Rooms on Levels keep the M10 path with
 * terrain and Kit Piece ops reaching the store.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs, type World } from "@toyart/core";
import type { ChunkEdits, EditOp, OpenWorldInfo } from "../generated/protocol.g.ts";
import type { EditLayerStore } from "../open_world/edit_layer_store.ts";
import {
  CRATE_PREFAB,
  createReplicationTestGame,
  netTransformAt,
  spawnLocalPlayer,
  TEST_LEVEL,
} from "./testing_world.ts";

const WORLD_ID = TEST_LEVEL;
const INFO: OpenWorldInfo = {
  homeChunkX: 0,
  homeChunkZ: 0,
  simulateRadius: 1,
  renderRadius: 3,
  lowDetailRadius: 6,
  bounded: false,
  minChunkX: 0,
  minChunkZ: 0,
  maxChunkX: 0,
  maxChunkZ: 0,
  requestSlack: 1,
  maxQueuedRequests: 32,
  editsPerSecond: 10,
  canEdit: true,
};

function op(seq: number, fields: Partial<EditOp> = {}): EditOp {
  return {
    chunkX: 1,
    chunkZ: 0,
    seq,
    kind: "terrain",
    stableId: "",
    prefab: "",
    transform: null,
    components: [],
    terrain: {
      samples: 65,
      heightIndices: [0],
      heightDeltasMm: [100],
      materialIndices: [],
      material: "",
    },
    kitPiece: null,
    ...fields,
  };
}

function edits(ops: EditOp[], fields: Partial<ChunkEdits> = {}): ChunkEdits {
  return {
    worldId: WORLD_ID,
    chunkX: 1,
    chunkZ: 0,
    reset: false,
    fromSeq: 0,
    lastSeq: ops.at(-1)?.seq ?? 0,
    compactedThrough: 0,
    ops,
    ...fields,
  };
}

async function openWorldGame(openWorld: OpenWorldInfo | null = INFO) {
  const game = await createReplicationTestGame();
  await game.world.resource("assets").preload([CRATE_PREFAB]);
  spawnLocalPlayer(game.world);
  game.client.enterRoom(1, 1, undefined, { worldId: WORLD_ID, openWorld });
  game.simulation.step(1);
  return game;
}

function layers(world: World): EditLayerStore {
  return world.resource("editLayers");
}

Deno.test("ChunkEdits and live EditOps apply in seq order to the editLayers Resource", async () => {
  const game = await openWorldGame();
  try {
    const { world, client, simulation } = game;
    client.deliver("ChunkEdits", edits([op(1), op(2)]));
    client.deliver("EditOps", { worldId: WORLD_ID, full: false, ops: [op(2), op(3)] });
    simulation.step(1);
    const layer = layers(world).get({ x: 1, z: 0 })!;
    assertEquals([layer.lastSeq, layer.opCount], [3, 3]);
    assertEquals(layer.heightDeltasMm![0], 300, "the duplicate op 2 applied once");
    assertEquals(client.chunks.known({ x: 1, z: 0 }), { revision: 0, editSeq: 3 });
    client.deliver("EditOps", {
      worldId: WORLD_ID,
      full: false,
      ops: [op(1, { chunkX: 9 })],
    });
    simulation.step(1);
    assertEquals(layers(world).get({ x: 9, z: 0 }), null, "ops of unsubscribed Chunks are skipped");
  } finally {
    game.dispose();
  }
});

Deno.test("a gap logs TAE8122, drops the op and requests the Chunk again with its known seq", async () => {
  const logs = captureLogs();
  const game = await openWorldGame();
  try {
    const { world, client, simulation } = game;
    client.deliver("ChunkEdits", edits([op(1)]));
    client.deliver("EditOps", { worldId: WORLD_ID, full: false, ops: [op(3), op(4)] });
    simulation.step(1);
    assertEquals(layers(world).get({ x: 1, z: 0 })!.lastSeq, 1);
    assertEquals(logs.records.filter((record) => record.code === "TAE8122").length, 1);
    client.chunks.flush();
    const [request] = client.sentOf("ChunkRequest");
    assertEquals(request.wants, [{
      chunkX: 1,
      chunkZ: 0,
      detail: "full",
      priority: "now",
      knownRevision: 0,
      knownEditSeq: 1,
    }]);
    client.deliver("ChunkEdits", edits([op(5)], { fromSeq: 3 }));
    simulation.step(1);
    assertEquals(
      layers(world).get({ x: 1, z: 0 })!.lastSeq,
      1,
      "a reply from above lastSeq is a gap",
    );
    assertEquals(logs.records.filter((record) => record.code === "TAE8122").length, 2);
  } finally {
    game.dispose();
    logs.dispose();
  }
});

Deno.test("ChunkEdits{reset} replaces the Chunk's layer and its placed Entities only", async () => {
  const game = await openWorldGame();
  try {
    const { world, client, simulation } = game;
    const place = (seq: number, stableId: string, chunkX: number, x: number) =>
      op(seq, {
        kind: "place",
        chunkX,
        stableId,
        prefab: CRATE_PREFAB,
        transform: netTransformAt({ x, y: 0, z: 5 }),
        terrain: null,
      });
    client.deliver("ChunkEdits", edits([op(1), place(2, "e-in", 1, 70)]));
    client.deliver("ChunkEdits", edits([place(1, "e-out", 0, 10)], { chunkX: 0 }));
    simulation.step(1);
    assert(world.resource("stableIds").get("e-in") !== undefined);
    client.deliver(
      "ChunkEdits",
      edits([op(7, { kitPiece: null })], { reset: true, compactedThrough: 7, lastSeq: 9 }),
    );
    simulation.step(1);
    simulation.step(1);
    const layer = layers(world).get({ x: 1, z: 0 })!;
    assertEquals([layer.lastSeq, layer.opCount, layer.compactedThrough], [9, 1, 7]);
    assertEquals(layer.heightDeltasMm![0], 100);
    assertEquals(
      world.resource("stableIds").get("e-in"),
      undefined,
      "the reset layer has no place",
    );
    assert(world.resource("stableIds").get("e-out") !== undefined, "other Chunks keep theirs");
    client.deliver("EditOps", { worldId: WORLD_ID, full: false, ops: [op(10)] });
    simulation.step(1);
    assertEquals(layers(world).get({ x: 1, z: 0 })!.lastSeq, 10);
  } finally {
    game.dispose();
  }
});

Deno.test("Rooms on Levels keep the M10 path; terrain and Kit Piece ops reach the store", async () => {
  const game = await openWorldGame(null);
  try {
    const { world, client, simulation } = game;
    client.deliver("EditOps", { worldId: WORLD_ID, full: true, ops: [op(1, { chunkX: 0 })] });
    client.deliver("ChunkEdits", edits([op(2)])); // not an Open World Room: ignored
    simulation.step(1);
    assertEquals(layers(world).get({ x: 0, z: 0 })!.heightDeltasMm![0], 100);
    assertEquals(layers(world).get({ x: 1, z: 0 }), null);
    client.deliver("EditOps", { worldId: WORLD_ID, full: true, ops: [] });
    simulation.step(1);
    assertEquals(layers(world).chunks(), []);
  } finally {
    game.dispose();
  }
});
