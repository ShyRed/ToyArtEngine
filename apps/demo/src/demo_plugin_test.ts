/**
 * Tests of the demo Plugin's rules that the smoke test does not reach: Level data invariants,
 * an unknown portal target, landing Trauma and the HUD gear counter.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs, createGame, defineLevel } from "@toyart/engine";
import { createGearCounterPlugin, gearCounterText } from "./hud/gear_counter.ts";
import { DEMO_GEAR_COUNT, demoLevels } from "./levels/demo_levels.ts";
import { portal } from "./levels/gameplay_pieces.ts";
import { block } from "./levels/graybox.ts";
import { windupPlayer } from "./player.ts";
import { demoPlugin } from "./demo_plugin.ts";
import { shelfOne } from "./levels/shelf_one.ts";
import { playerOf, startDemo, stepUntil } from "./testing/demo_test_kit.ts";

Deno.test("demo Levels: 11 gears with unique names; every portal targets a demo Level", () => {
  const all = Object.values(demoLevels).flatMap((level) => level.entities ?? []);
  const gearNames = all.filter((entity) => entity.gear !== undefined)
    .map((entity) => entity.name?.value);
  assertEquals(DEMO_GEAR_COUNT, 11);
  assertEquals(new Set(gearNames).size, gearNames.length);
  for (const entity of all) {
    if (entity.portal?.target !== undefined) assert(entity.portal.target in demoLevels);
  }
  assertEquals(Object.keys(demoLevels), ["tabletop", "shelfOne"]);
});

/** A floor, a Player and a portal to a Level that does not exist. */
const brokenPortalLevel = defineLevel({
  name: "brokenPortal",
  perspective: "topDown",
  entities: [
    block({ at: { x: 0, y: -0.5, z: 0 }, size: { x: 12, y: 1, z: 6 } }),
    windupPlayer("topDown", { x: 0, y: 0.5, z: 0 }),
    portal({ name: "nowhere", at: { x: 3, y: 0, z: 0 }, target: "attic", gearsNeeded: 0 }),
  ],
});

Deno.test("a portal with an unknown target logs a warning and switches nothing", async () => {
  const logs = captureLogs();
  const game = await startDemo(brokenPortalLevel);
  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 40 });
  game.step(40);
  const warnings = logs.records.filter((record) => record.level === "warn");
  assertEquals(warnings.length, 1);
  assertEquals(warnings[0].category, "demo");
  assert(warnings[0].message.includes('"attic"'));
  assertEquals(game.world.resource("level").current, "brokenPortal");
  logs.dispose();
  game.stop();
});

Deno.test("a hard landing plays thud and adds 0.2 Trauma to the camera", async () => {
  const game = await startDemo(shelfOne);
  const camera = game.world.findByName("camera")!.camera!;
  stepUntil(game, () => playerOf(game).characterState!.grounded, 10, "standing");
  game.input.press("jump", { ticks: 20 });
  let peakTrauma = 0;
  for (let tick = 0; tick < 70; tick++) {
    game.step(1);
    peakTrauma = Math.max(peakTrauma, camera.trauma);
  }
  assertEquals(game.haptics.lastPlay?.effect, "thud");
  assert(peakTrauma > 0.15 && peakTrauma <= 0.2, `peak trauma ${peakTrauma}`);
  game.stop();
});

Deno.test("the HUD gear counter shows collected gears out of all gears", async () => {
  assertEquals(gearCounterText(0), "Gears 0 / 11");
  const element = { textContent: null as string | null };
  const game = createGame({
    headless: true,
    plugins: [demoPlugin, createGearCounterPlugin(element)],
    level: shelfOne,
  });
  await game.start();
  game.advance(1 / 60); // frame phases run: the counter writes once
  assertEquals(element.textContent, "Gears 0 / 11");
  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 60 });
  stepUntil(game, () => game.world.resource("progress").collected.size === 1, 60, "gear 1");
  game.advance(1 / 60);
  assertEquals(element.textContent, "Gears 1 / 11");
  game.stop();
});
