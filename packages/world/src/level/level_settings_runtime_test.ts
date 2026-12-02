/**
 * Level settings v3 at run time (M08 §13.1): the kill plane returns `atSpawnPoint` Entities to the
 * spawn point and emits `levelFellOut`; `cameraRig` replaces rig "auto"; `bounds` fill cameras
 * without bounds; `settings.spawnPoint` is the default spawn point; everything is undone when the
 * Level changes.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { definePlugin, defineSystem, type EventTypes } from "@toyart/core";
import { levelGame, yardLevel } from "./level_test_support.ts";

const settings = {
  perspective: "full3d",
  killPlaneY: -5,
  cameraRig: "orbit",
  bounds: { min: { x: -10, y: -6, z: -10 }, max: { x: 10, y: 10, z: 10 } },
  spawnPoint: "door",
};

/** Collects `levelFellOut` events into `out`. */
function fallRecorder(out: EventTypes["levelFellOut"][]) {
  return definePlugin({
    name: "fallRecorder",
    systems: {
      record: defineSystem({
        phase: "postTick",
        after: ["world.levelSettings"],
        reads: ["levelFellOut"],
        run(_world, ctx) {
          for (const event of ctx.events.read("levelFellOut")) out.push({ ...event });
        },
      }),
    },
  });
}

Deno.test("v3 settings: default spawn point, kill plane, cameraRig and bounds", async () => {
  const falls: EventTypes["levelFellOut"][] = [];
  const level = yardLevel({ formatVersion: 4, settings });
  const plain = yardLevel({ id: "level.plain", name: "plain" });
  const { game } = await levelGame([level, plain], { plugins: [fallRecorder(falls)] });
  try {
    await game.loadLevel("level.yard");
    const world = game.world;
    const stableIds = world.resource("stableIds");
    const player = world.get(stableIds.get("player")!)!;
    // settings.spawnPoint "door" is the default spawn point.
    assertEquals(player.transform!.position, { x: 5, y: 0.5, z: 5 });

    game.step(1);
    const camera = world.get(stableIds.get("camera")!)!.camera!;
    assertEquals(camera.rig, "orbit");
    assertEquals(camera.bounds, settings.bounds);

    player.transform!.position.y = -6;
    game.step(1);
    assertEquals(player.transform!.position, { x: 5, y: 0.5, z: 5 });
    assertEquals(falls, [{ entity: player.id, spawnPoint: "door" }]);

    await game.loadLevel("level.plain");
    game.step(1);
    const plainCamera = world.get(stableIds.get("camera")!)!.camera!;
    assertEquals(plainCamera.rig, "auto");
    assertEquals(plainCamera.bounds, undefined);
  } finally {
    game.stop();
  }
});

Deno.test("an explicit spawn point wins over settings.spawnPoint", async () => {
  const level = yardLevel({
    formatVersion: 4,
    settings,
    entities: [
      ...(yardLevel().entities as unknown[]),
      { id: "spawn-main", transform: { position: { x: -4, y: 1, z: 0 } }, spawnPoint: {} },
    ],
  });
  const { game } = await levelGame([level]);
  try {
    await game.loadLevel("level.yard", { spawnPoint: "default" });
    const world = game.world;
    const player = world.get(world.resource("stableIds").get("player")!)!;
    assertEquals(player.transform!.position, { x: -4, y: 1, z: 0 });
  } finally {
    game.stop();
  }
});
