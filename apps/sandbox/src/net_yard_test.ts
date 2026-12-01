/**
 * The M10 sandbox content headless (contract §14.2): `level.net-yard` loads by Asset ID offline,
 * its crates are dynamic `networked` Entities (delegated, transferable, persist) and its bot is a
 * kinematic delegated one that the `netPatrol` System moves around its circle (offline every
 * client simulates it); the platformer course has a Level portal into the yard.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createGame, type EntityId, type HeadlessGame } from "@toyart/engine";
import { sandboxProject } from "../toyart.project.ts";
import { platformerCourse } from "./levels/platformer_course.ts";

function byUid(game: HeadlessGame, uid: string): EntityId {
  const id = game.world.resource("stableIds").get(uid);
  assert(id !== null && id !== undefined, `no Entity with Stable ID "${uid}"`);
  return id;
}

Deno.test("level.net-yard: networked crates and a patrolling bot, offline", async () => {
  const game = createGame({ headless: true, project: sandboxProject, level: "level.net-yard" });
  try {
    await game.start();
    for (const uid of ["crate-a", "crate-b"]) {
      const crate = game.world.get(byUid(game, uid))!;
      assertEquals(crate.networked, { simulation: "delegated", transferable: true, persist: true });
      assertEquals(crate.rigidBody?.kind, "dynamic");
    }
    const bot = byUid(game, "bot");
    assertEquals(game.world.get(bot)?.networked?.transferable, false);
    assertEquals(game.world.get(bot)?.rigidBody?.kind, "kinematicPosition");
    game.step(60); // one second at the 60 Hz Tick rate
    const patrol = game.world.get(bot)!.netPatrol!;
    assertAlmostEquals(patrol.angle, 0.8, 1e-6, "0.8 rad/s for one second");
    const position = game.world.get(bot)!.transform!.position;
    assertAlmostEquals(position.x, 3.5 + Math.cos(0.8) * 1.5, 1e-4);
    assertAlmostEquals(position.z, -2 + Math.sin(0.8) * 1.5, 1e-4);
    const player = game.world.entities.find((entity) => entity.playerInput !== undefined);
    assert(player !== undefined, "the wind-up toy Player Character");
  } finally {
    game.stop();
  }
});

Deno.test("the platformer course has a Level portal to level.net-yard for its Player", () => {
  const course = platformerCourse({ blocks: 0 });
  const portal = course.entities?.find((entry) => entry.levelPortal !== undefined);
  assertEquals(portal?.levelPortal?.level, "level.net-yard");
  assertEquals(portal?.collider?.sensor, true);
});
