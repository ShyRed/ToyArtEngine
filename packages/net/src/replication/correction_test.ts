/**
 * Corrections (M09 contract §10.6, NET-12, §15.2 C2): beyond 2 m the owned Entity snaps in one
 * `applyCorrection`; closer, the error is spread in equal steps over 100 ms worth of Ticks; the
 * velocity goes into `characterState`; a newer Correction replaces a pending one; Corrections for
 * other Net Ids are ignored.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import type { EntityId, Quat, Vec3 } from "@toyart/core";
import type { Correction } from "../generated/protocol.g.ts";
import {
  componentsOf,
  createReplicationTestGame,
  netTransformAt,
  spawnLocalPlayer,
} from "./testing_world.ts";

function correctionTo(position: Vec3, fields: Partial<Correction> = {}): Correction {
  return {
    netId: 7,
    clientSeq: 1,
    reason: "speed",
    transform: netTransformAt(position),
    velocity: { x: 0, y: 0, z: 0 },
    ...fields,
  };
}

function positionOf(world: Parameters<typeof componentsOf>[0], id: EntityId): Vec3 {
  return (componentsOf(world, id).transform as { position: Vec3 }).position;
}

Deno.test("a Correction farther than 2 m snaps in one step through the default transform write", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    const player = spawnLocalPlayer(world, 0);
    client.enterRoom(1, 7);
    simulation.step(1);
    client.deliver("Correction", correctionTo({ x: 10, y: 1, z: 0 }));
    simulation.step(1);
    assertEquals(positionOf(world, player), { x: 10, y: 1, z: 0 });
    simulation.step(3);
    assertEquals(positionOf(world, player), { x: 10, y: 1, z: 0 });
  } finally {
    game.dispose();
  }
});

Deno.test("a small Correction is spread over 6 Ticks at 60 Hz through applyCorrection", async () => {
  const calls: { readonly entity: EntityId; readonly position: Vec3; readonly rotation: Quat }[] =
    [];
  const game = await createReplicationTestGame({
    replication: {
      applyCorrection: (world, entity, position, rotation) => {
        calls.push({ entity, position: { ...position }, rotation: { ...rotation } });
        const transform = world.get(entity)!.transform!;
        transform.position.x = position.x;
        transform.position.y = position.y;
        transform.position.z = position.z;
      },
    },
  });
  try {
    const { world, client, simulation } = game;
    const player = spawnLocalPlayer(world, 0);
    client.enterRoom(1, 7);
    simulation.step(1);
    client.deliver(
      "Correction",
      correctionTo({ x: 1.2, y: 1, z: 0 }, { velocity: { x: 1500, y: -250, z: 0 } }),
    );
    simulation.step(1);
    assertAlmostEquals(positionOf(world, player).x, 0.2, 1e-9);
    assertEquals(
      (componentsOf(world, player).characterState as { velocity: Vec3 }).velocity,
      { x: 1.5, y: -0.25, z: 0 },
    );
    simulation.step(5);
    assertAlmostEquals(positionOf(world, player).x, 1.2, 1e-9);
    simulation.step(2);
    assertEquals(calls.length, 6);
    assertEquals(calls.every((call) => call.entity === player), true);
  } finally {
    game.dispose();
  }
});

Deno.test("a newer Correction replaces the pending one", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    const player = spawnLocalPlayer(world, 0);
    client.enterRoom(1, 7);
    simulation.step(1);
    client.deliver("Correction", correctionTo({ x: 1.2, y: 1, z: 0 }));
    simulation.step(2); // 0.4 applied
    client.deliver("Correction", correctionTo({ x: -0.2, y: 1, z: 0 }, { clientSeq: 2 }));
    simulation.step(6);
    assertAlmostEquals(positionOf(world, player).x, -0.2, 1e-9);
  } finally {
    game.dispose();
  }
});

Deno.test("a Correction for another Net Id is ignored", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    const player = spawnLocalPlayer(world, 0);
    client.enterRoom(1, 7);
    simulation.step(1);
    client.deliver("Correction", correctionTo({ x: 9, y: 1, z: 0 }, { netId: 8 }));
    simulation.step(3);
    assertEquals(positionOf(world, player), { x: 0, y: 1, z: 0 });
  } finally {
    game.dispose();
  }
});

Deno.test("after a snap the next owned update carries no teleport hint", async () => {
  const game = await createReplicationTestGame();
  try {
    const { world, client, simulation } = game;
    spawnLocalPlayer(world, 0);
    client.enterRoom(1, 7);
    simulation.step(1);
    client.deliver("Correction", correctionTo({ x: 30, y: 1, z: 0 }));
    simulation.step(6);
    const updates = client.ownedUpdates();
    assertEquals(updates.length, 3);
    assertEquals(updates.map((update) => update.entities[0].teleport), [false, false, false]);
  } finally {
    game.dispose();
  }
});
