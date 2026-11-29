/**
 * Headless tests of the demo's feel (M03 contract §13.5, M04 §14.7): the Player squashes on landing
 * with the active preset's amounts (exit criterion 6 on the demo), a collected gear bursts, plays
 * its pickup squash and despawns 16 Ticks later, a hard landing puffs dust and every footstep of the
 * walking wind-up toy kicks up a little dust at its feet.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  definePlugin,
  defineSystem,
  type HeadlessGame,
  type ParticlePresetName,
  type Vec3,
} from "@toyart/engine";
import { entityByUid, playerOf, startDemo, stepUntil } from "./testing/demo_test_kit.ts";

/** What the recorder saw: every particle burst and every landing of the Player. */
interface Seen {
  readonly bursts: { preset: ParticlePresetName; position: Vec3; tick: number }[];
  readonly landings: number[];
}

/** A postTick reader of `particleBurst` and `characterLanded`. */
function recorder(seen: Seen) {
  return definePlugin({
    name: "feelRecorder",
    systems: {
      record: defineSystem({
        phase: "postTick",
        reads: ["particleBurst", "characterLanded"],
        run(_world, { events }) {
          for (const burst of events.read("particleBurst")) {
            seen.bursts.push({
              preset: burst.preset,
              position: { ...burst.position },
              tick: burst.tick,
            });
          }
          for (const landed of events.read("characterLanded")) seen.landings.push(landed.speed);
        },
      }),
    },
  });
}

/** Shelf 1 with the recorder. */
async function startRecorded(): Promise<{ game: HeadlessGame; seen: Seen }> {
  const seen: Seen = { bursts: [], landings: [] };
  const game = await startDemo("level.shelf-one", [recorder(seen)]);
  return { game, seen };
}

/** Holds jump from standing on Shelf 1's start floor and steps until the Player lands again. */
async function jumpAndLand(game: HeadlessGame, seen: Seen): Promise<void> {
  await stepUntil(game, () => playerOf(game).characterState!.grounded, 10, "standing");
  seen.landings.length = 0;
  game.input.press("jump", { ticks: 20 });
  await stepUntil(game, () => seen.landings.length > 0, 90, "the landing");
}

Deno.test("the Player squashes on landing with Storybook's amount (exit criterion 6 on the demo)", async () => {
  const { game, seen } = await startRecorded();
  await jumpAndLand(game, seen);
  const speed = seen.landings[0];
  const squash = playerOf(game).squash!;
  assertEquals(squash.kind, "land");
  // engine.feelTriggers: intensity = clamp((speed - 1) / (8 - 1), 0, 1).
  assertAlmostEquals(squash.intensity, Math.min(1, Math.max(0, (speed - 1) / 7)), 1e-9);
  assertEquals(squash.startTick, game.time.tick - 1); // stamped during the Tick that just ran
  game.stop();
});

Deno.test("a hard landing emits a landingPuff at the Player's feet", async () => {
  const { game, seen } = await startRecorded();
  await jumpAndLand(game, seen);
  assert(seen.landings[0] > 3, `a held jump lands hard (${seen.landings[0]} m/s)`);
  const puffs = seen.bursts.filter((burst) => burst.preset === "landingPuff");
  assertEquals(puffs.length, 1);
  const feet = playerOf(game).transform!.position;
  assertAlmostEquals(puffs[0].position.x, feet.x, 1e-6);
  assertAlmostEquals(puffs[0].position.y, feet.y - 0.5, 0.05);
  game.stop();
});

Deno.test("a collected gear bursts, plays its pickup squash and despawns 16 Ticks later", async () => {
  const { game, seen } = await startRecorded();
  const gear = entityByUid(game, "shelf-one-gear-1")!;
  const gearPosition = { ...gear.transform!.position };
  game.input.setAxis("move", { x: 1, y: 0 });
  await stepUntil(game, () => game.world.resource("progress").collected.size === 1, 90, "gear 1");
  game.input.clear();

  assertEquals(game.world.isAlive(gear), true, "the gear stays for its pickup squash");
  assertEquals(gear.gear!.collected, true);
  assertEquals(gear.squash?.kind, "pickup");
  assertEquals(gear.despawnAfter?.ticks, 16);
  const bursts = seen.bursts.filter((burst) => burst.preset === "collectBurst");
  assertEquals(bursts.length, 1);
  assertEquals(bursts[0].tick, game.time.tick - 1); // born at the Tick that collected it
  assertEquals(bursts[0].position.x, gearPosition.x);
  assertEquals(game.haptics.lastPlay?.effect, "tick");

  game.step(15);
  assertEquals(game.world.isAlive(gear), true);
  game.step(1);
  assertEquals(game.world.isAlive(gear), false);
  assertEquals(
    game.world.resource("progress").collected.size,
    1,
    "touching it again counted nothing",
  );
  game.stop();
});

Deno.test("every footstep of the walking toy kicks up runDust at its feet (animation events)", async () => {
  const { game, seen } = await startRecorded();
  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 50 }); // the start floor, before the gap
  game.step(50);
  const puffs = seen.bursts.filter((burst) => burst.preset === "runDust");
  assert(puffs.length >= 2, `${puffs.length} footstep puffs`);
  for (const puff of puffs) assertAlmostEquals(puff.position.y, 0, 0.05); // the floor top
  assert(puffs[0].tick < puffs[puffs.length - 1].tick, "one puff per footstep, not all at once");
  game.stop();
});
