/**
 * Sandbox Component `scheduledBurst` and System `sandboxReference.scheduledBursts` (M03 contract §13.1): one
 * burst per Entity, `afterTicks` Ticks after its first run, stamped with that Tick; Entities
 * spawned later count from their own first Tick.
 *
 * @module
 */

import { assertEquals, assertNotEquals } from "@std/assert";
import {
  createGame,
  defineLevel,
  definePlugin,
  defineSystem,
  type HeadlessGame,
} from "@toyart/engine";
import { sandboxInputOptions } from "../../sandbox_input.ts";
import { sandboxPlugins } from "../../sandbox_plugins.ts";
import { ScheduledBurst } from "./scheduled_bursts.ts";

interface Burst {
  readonly preset: string;
  readonly seed: number;
  readonly tick: number;
  readonly x: number;
}

async function startWith(bursts: Burst[]): Promise<HeadlessGame> {
  const recorder = definePlugin({
    name: "burstRecorder",
    systems: {
      record: defineSystem({
        phase: "postTick",
        reads: ["particleBurst"],
        run(_world, { events }) {
          for (const b of events.read("particleBurst")) {
            bursts.push({ preset: b.preset, seed: b.seed, tick: b.tick, x: b.position.x });
          }
        },
      }),
    },
  });
  const game = createGame({
    headless: true,
    plugins: [...sandboxPlugins, recorder],
    input: sandboxInputOptions,
    level: defineLevel({
      name: "bursts",
      entities: [
        {
          transform: { position: { x: 1, y: 0, z: 0 } },
          scheduledBurst: { preset: "sparkle", afterTicks: 3, seed: 7 },
        },
        {
          transform: { position: { x: 2, y: 0, z: 0 } },
          scheduledBurst: { preset: "landingPuff", afterTicks: 0, seed: 11 },
        },
      ],
    }),
  });
  await game.start();
  await game.loadAutomation();
  return game;
}

Deno.test("each scheduled burst fires once, afterTicks Ticks after its first run", async () => {
  const bursts: Burst[] = [];
  const game = await startWith(bursts);
  game.step(10);
  assertEquals(bursts, [
    { preset: "landingPuff", seed: 11, tick: 0, x: 2 },
    { preset: "sparkle", seed: 7, tick: 3, x: 1 },
  ]);
  game.stop();
});

Deno.test("a burst spawned later counts from its own first Tick", async () => {
  const bursts: Burst[] = [];
  const game = await startWith(bursts);
  game.step(5);
  game.world.spawn({
    transform: { position: { x: 3, y: 0, z: 0 } },
    scheduledBurst: { preset: "sparkle", afterTicks: 2, seed: 1 },
  });
  game.step(5);
  assertEquals(bursts.at(-1), { preset: "sparkle", seed: 1, tick: 7, x: 3 });
  assertEquals(bursts.length, 3);
  game.stop();
});

Deno.test("scheduledBurst is a visual Component (outside the default State Hash)", async () => {
  assertEquals(ScheduledBurst.visual, true);
  const game = await startWith([]);
  game.step(1);
  const entity = game.world.entities.find((e) => e.scheduledBurst !== undefined)!;
  const before = game.automation!.stateHash();
  const listed = game.automation!.stateHash(["scheduledBurst", "transform"]);
  entity.scheduledBurst!.seed = 99;
  assertEquals(game.automation!.stateHash(), before);
  assertNotEquals(game.automation!.stateHash(["scheduledBurst", "transform"]), listed);
  game.stop();
});
