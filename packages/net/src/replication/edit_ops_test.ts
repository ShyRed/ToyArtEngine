/**
 * M10 contract §10.4, §12.3 in a headless World with the fake client: EditOps place Prefabs with
 * the op's Stable ID, pose, blobs and `editPlaced`; remove and modify Entities by Stable ID; a
 * `full` message replaces what earlier ops placed; ops of another Game World are ignored; ops wait
 * while the Room's Level is not the current one; a Prefab that is not loaded warns TAE8116 once.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { captureLogs, type World } from "@toyart/core";
import type { EditOp, EditOps } from "../generated/protocol.g.ts";
import type { FakeRealtimeClient } from "./testing_fake_client.ts";
import {
  blobBytes,
  componentsOf,
  CRATE_PREFAB,
  createReplicationTestGame,
  netTransformAt,
  spawnLocalPlayer,
  TEST_LEVEL,
} from "./testing_world.ts";

const WORLD_ID = TEST_LEVEL;

function op(fields: Partial<EditOp> & Pick<EditOp, "kind" | "seq" | "stableId">): EditOp {
  return {
    chunkX: 0,
    chunkZ: 0,
    prefab: "",
    transform: null,
    components: [],
    terrain: null,
    kitPiece: null,
    ...fields,
  };
}

function editOps(ops: EditOp[], full = false, worldId = WORLD_ID): EditOps {
  return { worldId, full, ops };
}

function entityOf(world: World, uid: string) {
  const id = world.resource("stableIds").get(uid);
  return id === undefined ? undefined : world.get(id);
}

function badge(client: FakeRealtimeClient, label: string) {
  return { componentId: client.declareName("toyBadge"), data: blobBytes({ label, hue: 30 }) };
}

async function roomGame(preloadCrate = true) {
  const game = await createReplicationTestGame();
  if (preloadCrate) await game.world.resource("assets").preload([CRATE_PREFAB]);
  spawnLocalPlayer(game.world);
  game.client.enterRoom(1, 1, undefined, { worldId: WORLD_ID });
  game.simulation.step(1);
  return game;
}

Deno.test("place, modify and remove apply in order; placed Entities carry editPlaced", async () => {
  const game = await roomGame();
  try {
    const { world, client, simulation } = game;
    client.deliver(
      "EditOps",
      editOps([
        op({
          kind: "place",
          seq: 1,
          stableId: "e-abc",
          prefab: CRATE_PREFAB,
          transform: netTransformAt({ x: 5, y: 1, z: -3 }),
          components: [badge(client, "placed")],
        }),
      ]),
    );
    simulation.step(1);
    const placed = entityOf(world, "e-abc");
    assert(placed !== undefined, "the Prefab instance has the op's Stable ID");
    const data = componentsOf(world, placed.id);
    assertEquals(data.editPlaced, {});
    assertEquals((data.toyBadge as { label: string }).label, "placed");
    assertAlmostEquals((data.transform as { position: { x: number } }).position.x, 5, 1e-3);

    client.deliver(
      "EditOps",
      editOps([
        op({ kind: "modify", seq: 2, stableId: "e-abc", components: [badge(client, "b")] }),
      ]),
    );
    simulation.step(1);
    assertEquals((componentsOf(world, placed.id).toyBadge as { label: string }).label, "b");

    client.deliver("EditOps", editOps([op({ kind: "remove", seq: 3, stableId: "e-abc" })]));
    simulation.step(1);
    assertEquals(world.get(placed.id), undefined);
  } finally {
    game.dispose();
  }
});

Deno.test("a full EditOps replaces earlier placed Entities; another World is ignored", async () => {
  const game = await roomGame();
  try {
    const { world, client, simulation } = game;
    const place = (seq: number, stableId: string) =>
      op({ kind: "place", seq, stableId, prefab: CRATE_PREFAB });
    client.deliver("EditOps", editOps([place(1, "e-one"), place(2, "e-two")]));
    simulation.step(1);
    const one = entityOf(world, "e-one")!.id;
    client.deliver("EditOps", editOps([place(1, "e-one"), place(3, "e-three")], true));
    simulation.step(1);
    assertEquals(entityOf(world, "e-one")?.id, one, "placed again: the instance stays");
    assertEquals(entityOf(world, "e-two"), undefined, "not in the full message: despawned");
    assert(entityOf(world, "e-three") !== undefined);

    client.deliver("EditOps", editOps([place(4, "e-other")], false, "level.elsewhere"));
    simulation.step(1);
    assertEquals(entityOf(world, "e-other"), undefined);
  } finally {
    game.dispose();
  }
});

Deno.test("ops wait for the Room's Level; a Prefab not loaded warns TAE8116 once", async () => {
  const game = await roomGame(false);
  const logs = captureLogs();
  try {
    const { world, client, simulation } = game;
    game.level = "level.loading";
    const message = editOps([op({ kind: "place", seq: 1, stableId: "e-x", prefab: CRATE_PREFAB })]);
    client.deliver("EditOps", message);
    simulation.step(2);
    assertEquals(logs.records.filter((record) => record.code === "TAE8116").length, 0);
    game.level = TEST_LEVEL;
    simulation.step(1);
    client.deliver("EditOps", message);
    simulation.step(1);
    assertEquals(entityOf(world, "e-x"), undefined);
    assertEquals(logs.records.filter((record) => record.code === "TAE8116").length, 1);
  } finally {
    logs.dispose();
    game.dispose();
  }
});

Deno.test("a full replay with place then remove or modify of one Stable ID applies in one Tick", async () => {
  const game = await roomGame();
  const logs = captureLogs();
  try {
    const { world, client, simulation } = game;
    const place = (seq: number, stableId: string) =>
      op({ kind: "place", seq, stableId, prefab: CRATE_PREFAB, components: [badge(client, "a")] });
    client.deliver(
      "EditOps",
      editOps([
        place(1, "e-gone"),
        place(2, "e-kept"),
        op({ kind: "modify", seq: 3, stableId: "e-kept", components: [badge(client, "b")] }),
        op({ kind: "remove", seq: 4, stableId: "e-gone" }),
      ], true),
    );
    // A second full message queued in the same Tick places the same Stable IDs again.
    client.deliver("EditOps", editOps([place(1, "e-gone"), place(2, "e-kept")], true));
    client.deliver("EditOps", editOps([op({ kind: "remove", seq: 3, stableId: "e-gone" })]));
    simulation.step(1);
    assertEquals(entityOf(world, "e-gone"), undefined, "no ghost of the removed Entity");
    const kept = entityOf(world, "e-kept");
    assert(kept !== undefined);
    assertEquals((componentsOf(world, kept.id).toyBadge as { label: string }).label, "a");
    assertEquals(logs.records.filter((record) => record.code === "TAE8116").length, 0);
    assertEquals(logs.records.filter((record) => record.code === "TAE1009").length, 0);

    client.deliver(
      "EditOps",
      editOps([
        place(5, "e-new"),
        op({ kind: "modify", seq: 6, stableId: "e-new", components: [badge(client, "c")] }),
      ]),
    );
    simulation.step(1);
    const placed = entityOf(world, "e-new");
    assert(placed !== undefined);
    assertEquals((componentsOf(world, placed.id).toyBadge as { label: string }).label, "c");
    assertEquals(componentsOf(world, placed.id).editPlaced, {});
  } finally {
    logs.dispose();
    game.dispose();
  }
});
