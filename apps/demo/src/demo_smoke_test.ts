/**
 * Headless smoke tests of the demo's M02 slice (M02 contract §15.2 "demo"): each Level loads, the
 * Player is driven with injected input, gears are collected, portals switch Levels at Tick
 * boundaries and collected gears stay collected.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { captureLogs, teleport } from "@toyart/engine";
import { tabletop } from "./levels/tabletop.ts";
import { shelfOne } from "./levels/shelf_one.ts";
import {
  collectedGears,
  gearsInLevel,
  playerOf,
  playerPosition,
  startDemo,
  stepUntil,
} from "./testing/demo_test_kit.ts";

/** Capsule center height of the Player standing on a dash lane (lane top 1.5 m + 0.5 m). */
const ON_LANE_Y = 2;

Deno.test("Tabletop: walking off a dash lane falls into the 2.5 m gap; a dash crosses it", async () => {
  const game = await startDemo(tabletop);
  const player = playerOf(game);
  // Lane B: segment 1 ends at x = 6, segment 2 starts at x = 8.5.
  teleport(game.world, player.id, { x: 5.2, y: ON_LANE_Y, z: -4.6 });
  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 40 });
  game.step(40);
  assert(playerPosition(game).y < 1, "walking falls off the lane into the gap");

  teleport(game.world, player.id, { x: 5.6, y: ON_LANE_Y, z: -4.6 });
  game.step(5); // settle on the lane
  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 40 });
  game.step(1);
  game.input.press("dash", { ticks: 2 });
  stepUntil(game, () => player.characterState!.mode === "dash", 3, "the dash");
  game.step(40);
  assert(playerPosition(game).x > 8.5, "the dash reached the far segment");
  assertAlmostEquals(playerPosition(game).y, ON_LANE_Y, 0.05);
  assertEquals(collectedGears(game), ["tabletopGear6"]); // at the far end of lane B
  game.stop();
});

Deno.test("Tabletop: the shelf portal stays shut with fewer than 3 gears", async () => {
  const game = await startDemo(tabletop);
  teleport(game.world, playerOf(game).id, { x: 6.5, y: 0.5, z: 5 });
  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 60 });
  game.step(60);
  assert(playerPosition(game).x > 9, "the Player walked through the portal");
  assertEquals(game.world.resource("level").current, "tabletop");
  assertEquals(game.world.resource("level").pending, null);
  game.stop();
});

Deno.test("the M02 journey: 3 Tabletop gears, portal to Shelf 1, shelf gear, landing rumble, back", async () => {
  const logs = captureLogs();
  const game = await startDemo(tabletop);
  const level = game.world.resource("level");

  // Walk north from the start: gear 1 on the table, then up the south ramp to gear 4 on the books.
  game.input.setAxis("move", { x: 0, y: 1 });
  stepUntil(game, () => collectedGears(game).length === 2, 240, "two gears on the way north");
  assertEquals(collectedGears(game), ["tabletopGear1", "tabletopGear4"]);
  game.input.clear();

  // Dash across lane A's gap (segment 1 ends at x = 5) to gear 5.
  teleport(game.world, playerOf(game).id, { x: 4.6, y: ON_LANE_Y, z: -6.9 });
  game.step(5);
  game.input.setAxis("move", { x: 1, y: 0 });
  game.step(1);
  game.input.press("dash", { ticks: 2 });
  stepUntil(game, () => collectedGears(game).length === 3, 120, "the gear behind the dash gap");
  assertEquals(collectedGears(game).includes("tabletopGear5"), true);
  game.input.clear();

  // Into the open portal: the switch runs at the end of the Tick that saw the Player enter.
  teleport(game.world, playerOf(game).id, { x: 6.5, y: 0.5, z: 5 });
  game.input.setAxis("move", { x: 1, y: 0 });
  stepUntil(game, () => level.current === "shelfOne", 90, "the switch to Shelf 1");
  game.input.clear();
  assertEquals(level.pending, null);
  assertEquals(game.world.resource("perspective").current, "sideScroller");
  assert(game.world.findByName("shelfGoal") !== undefined, "Shelf 1 is loaded");
  assertEquals(playerPosition(game), { x: 0, y: 0.5, z: 0 }); // spawned this Tick boundary
  assertEquals(gearsInLevel(game).length, 5);

  // Run right to the first shelf gear, then a held jump lands hard enough to rumble.
  game.input.setAxis("move", { x: 1, y: 0 });
  stepUntil(game, () => collectedGears(game).includes("shelfOneGear1"), 90, "shelfOneGear1");
  game.input.clear();
  assertEquals(game.haptics.lastPlay?.effect, "tick");
  assertEquals(playerPosition(game).z, 0); // the lane holds
  game.step(10);
  game.input.press("jump", { ticks: 20 });
  game.step(70);
  assertEquals(game.haptics.lastPlay?.effect, "thud");
  assert(playerOf(game).characterState!.grounded, "landed again");

  // The shelfGoal portal (no gears needed) returns to the Tabletop.
  teleport(game.world, playerOf(game).id, { x: 56.5, y: 4.5, z: 0 });
  game.input.setAxis("move", { x: 1, y: 0 });
  stepUntil(game, () => level.current === "tabletop", 60, "the switch back to the Tabletop");
  game.input.clear();
  assertEquals(game.world.resource("perspective").current, "topDown");
  // Collected gears stay collected: only the three left on the table respawn.
  assertEquals(gearsInLevel(game), ["tabletopGear2", "tabletopGear3", "tabletopGear6"]);
  assertEquals(game.world.resource("progress").collected.size, 4); // both Levels count
  assertEquals(
    logs.records.filter((record) => record.level === "warn" || record.level === "error"),
    [],
  );
  logs.dispose();
  game.stop();
});

Deno.test("Shelf 1: falling through a book gap respawns the Player at the start", async () => {
  const game = await startDemo(shelfOne);
  teleport(game.world, playerOf(game).id, { x: 7, y: 0.5, z: 0 });
  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 20 }); // walk into the 2 m gap at x = 8
  stepUntil(game, () => playerPosition(game).y < -1, 60, "the fall");
  stepUntil(game, () => playerPosition(game).x < 1, 180, "the respawn at x = 0");
  game.step(20);
  assertAlmostEquals(playerPosition(game).y, 0.5, 0.01);
  assert(playerOf(game).characterState!.grounded, "back on the start floor");
  game.stop();
});
