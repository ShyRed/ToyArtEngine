import { assert, assertEquals } from "@std/assert";
import { definePlugin, defineSystem, isToyArtError, ToyArtError } from "@toyart/core";
import { createGame } from "@toyart/engine";
import { describeWorldDumpDifferences } from "./equal_world_dumps.ts";
import { restoreWorldDump } from "./restore_world_dump.ts";
import { dumpWorld } from "./world_dump.ts";

Deno.test("restoreWorldDump brings back the dumped World exactly", async () => {
  const game = createGame({ headless: true });
  await game.start();
  try {
    const world = game.world;
    const anchor = world.spawn({ uid: { value: "anchor" }, transform: {} });
    world.spawn({ transform: { position: { x: -0, y: 1, z: 0 } }, camera: { follow: anchor.id } });
    world.spawn({
      uid: { value: "hat" },
      transform: {},
      parent: { entity: anchor.id, position: { x: 0, y: 1, z: 0 } },
    });
    game.step(1);
    const before = dumpWorld(world);

    anchor.transform.position.x = 5;
    world.despawn(world.entities.find((entity) => entity.uid?.value === "hat")!);
    world.spawn({ uid: { value: "extra" }, transform: {} });
    game.step(2);

    restoreWorldDump(world, before);
    assertEquals(describeWorldDumpDifferences(before, dumpWorld(world)), []);
  } finally {
    game.stop();
  }
});

Deno.test("restoreWorldDump inside a phase throws TAE1110", async () => {
  let failure: unknown;
  const game = createGame({
    headless: true,
    plugins: [
      definePlugin({
        name: "restoreInPhase",
        systems: {
          restore: defineSystem({
            run(world) {
              try {
                restoreWorldDump(world, dumpWorld(world));
              } catch (error) {
                failure = error;
              }
            },
          }),
        },
      }),
    ],
  });
  await game.start();
  try {
    game.step(1);
    assert(failure instanceof ToyArtError && isToyArtError(failure, "TAE1110"));
  } finally {
    game.stop();
  }
});
