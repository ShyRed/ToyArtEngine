/**
 * Headless smoke tests of the demo (M02 contract §15.2 "demo", M04 §14.7): both Level documents
 * load through the demo project, the Player is driven with injected input, gears are collected,
 * gear-gated portals switch Levels at Tick boundaries (with their fade and the documents' load) and
 * collected gears stay collected. M05 §16.7: with the UI on a fake document, the title Screen holds
 * Ticks until Play and the HUD parts counter follows a collected gear. M22 §17: every Level loads
 * with the Toy Figure Player, and the journey goes on from Shelf 1 to the windowsill and home.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { captureLogs, teleport, type Vec3 } from "@toyart/engine";
import { byId, startDemoUi, tap } from "./testing/demo_ui_test_kit.ts";
import { TITLE_SCREEN } from "./ui/title_screen.ts";
import {
  collectedGears,
  entityByUid,
  gearsInLevel,
  playerOf,
  playerPosition,
  startDemo,
  stepUntil,
} from "./testing/demo_test_kit.ts";

/** Capsule center height of the Player standing on a dash lane (lane top 1.5 m + 0.5 m). */
const ON_LANE_Y = 2;

/**
 * `actual` is within 5 cm of `expected` on every axis: right after a switch the Player may already
 * have moved for one Tick (the switch can land between the Ticks of one `stepAsync` call).
 */
function assertNear(actual: Readonly<Vec3>, expected: Vec3): void {
  for (const axis of ["x", "y", "z"] as const) {
    assertAlmostEquals(actual[axis], expected[axis], 0.05);
  }
}

Deno.test("every Level document loads headless through the demo project", async () => {
  const logs = captureLogs();
  for (
    const [id, name, perspective] of [
      ["level.tabletop", "tabletop", "topDown"],
      ["level.shelf-one", "shelfOne", "sideScroller"],
      ["level.windowsill", "windowsill", "topDown"],
    ] as const
  ) {
    const game = await startDemo(id);
    const level = game.world.resource("level");
    assertEquals([level.current, level.currentId], [name, id]);
    assertEquals(game.world.resource("perspective").current, perspective);
    // M22 §17: the Player is a Toy Figure humanoid on the engine's Toy Figure graph.
    const player = playerOf(game);
    assertEquals(player.toyFigure?.spec?.archetype, "humanoid");
    assertEquals(player.model?.asset, "mesh.toy-figure");
    assertEquals(player.animator?.graph, "anim.toy-figure");
    assert(entityByUid(game, "camera")?.camera !== undefined, `${name} has its camera`);
    assert(gearsInLevel(game).length > 0, `${name} has gears`);
    await game.generation.whenIdle(); // the figures are generated before the Game stops
    game.stop();
  }
  assertEquals(logs.records.filter((record) => record.level !== "debug"), []);
  logs.dispose();
});

Deno.test("Tabletop: walking off a dash lane falls into the 2.5 m gap; a dash crosses it", async () => {
  const game = await startDemo();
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
  await stepUntil(game, () => player.characterState!.mode === "dash", 3, "the dash");
  game.step(40);
  assert(playerPosition(game).x > 8.5, "the dash reached the far segment");
  assertAlmostEquals(playerPosition(game).y, ON_LANE_Y, 0.05);
  assertEquals(collectedGears(game), ["tabletop-gear-6"]); // at the far end of lane B
  game.stop();
});

Deno.test("Tabletop: the gear gate keeps the shelf portal shut with fewer than 3 gears", async () => {
  const game = await startDemo();
  game.step(1);
  assertEquals(entityByUid(game, "shelf-portal")?.levelPortal?.enabled, false);
  teleport(game.world, playerOf(game).id, { x: 6.5, y: 0.5, z: 5 });
  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 60 });
  game.step(60);
  assert(playerPosition(game).x > 9, "the Player walked through the portal");
  assertEquals(game.world.resource("level").current, "tabletop");
  assertEquals(game.world.resource("level").pending, null);
  game.stop();
});

Deno.test("the journey: 3 Tabletop gears open the portal, Shelf 1, a shelf gear, landing rumble, the windowsill, home", async () => {
  const logs = captureLogs();
  const game = await startDemo();
  const level = game.world.resource("level");

  // Walk north from the start: gear 1 on the table, then up the south ramp to gear 4 on the books.
  game.input.setAxis("move", { x: 0, y: 1 });
  await stepUntil(game, () => collectedGears(game).length === 2, 240, "two gears on the way north");
  assertEquals(collectedGears(game), ["tabletop-gear-1", "tabletop-gear-4"]);
  game.input.clear();

  // Dash across lane A's gap (segment 1 ends at x = 5) to gear 5.
  teleport(game.world, playerOf(game).id, { x: 4.6, y: ON_LANE_Y, z: -6.9 });
  game.step(5);
  game.input.setAxis("move", { x: 1, y: 0 });
  game.step(1);
  game.input.press("dash", { ticks: 2 });
  await stepUntil(game, () => collectedGears(game).length === 3, 120, "the gear behind the gap");
  assertEquals(collectedGears(game).includes("tabletop-gear-5"), true);
  game.input.clear();
  game.step(1);
  assertEquals(entityByUid(game, "shelf-portal")?.levelPortal?.enabled, true, "3 gears open it");

  // Into the open portal: it fades out, then switches at a Tick boundary once Shelf 1 has loaded.
  teleport(game.world, playerOf(game).id, { x: 6.5, y: 0.5, z: 5 });
  game.input.setAxis("move", { x: 1, y: 0 });
  await stepUntil(game, () => level.current === "shelfOne", 120, "the switch to Shelf 1");
  game.input.clear();
  assertEquals([level.currentId, level.pending], ["level.shelf-one", null]);
  assertEquals(game.world.resource("perspective").current, "sideScroller");
  assert(entityByUid(game, "shelf-goal") !== undefined, "Shelf 1 is loaded");
  assertNear(playerPosition(game), { x: 0, y: 0.5, z: 0 }); // at its Spawn Point
  assertEquals(gearsInLevel(game).length, 5);

  // Run right to the first shelf gear, then a held jump lands hard enough to rumble.
  game.input.setAxis("move", { x: 1, y: 0 });
  await stepUntil(game, () => collectedGears(game).includes("shelf-one-gear-1"), 90, "gear 1");
  game.input.clear();
  assertEquals(game.haptics.lastPlay?.effect, "tick");
  assertEquals(playerPosition(game).z, 0); // the lane holds
  game.step(10);
  game.input.press("jump", { ticks: 20 });
  game.step(70);
  assertEquals(game.haptics.lastPlay?.effect, "thud");
  assert(playerOf(game).characterState!.grounded, "landed again");

  // The shelf-goal portal (no gear gate) leads on to the windowsill (M22 §17).
  teleport(game.world, playerOf(game).id, { x: 56.5, y: 4.5, z: 0 });
  game.input.setAxis("move", { x: 1, y: 0 });
  await stepUntil(game, () => level.current === "windowsill", 120, "the switch to the windowsill");
  game.input.clear();
  assertEquals(game.world.resource("perspective").current, "topDown");
  assertNear(playerPosition(game), { x: -8, y: 0.5, z: 0.5 }); // the windowsill's Spawn Point

  // Its portal by the window returns to the Tabletop.
  teleport(game.world, playerOf(game).id, { x: 8.9, y: 0.5, z: 0.2 });
  game.input.setAxis("move", { x: 0, y: 1 });
  await stepUntil(game, () => level.current === "tabletop", 120, "the switch back");
  game.input.clear();
  assertEquals(game.world.resource("perspective").current, "topDown");
  assertNear(playerPosition(game), { x: 0, y: 0.5, z: 5 }); // the Tabletop's Spawn Point
  // Collected gears stay collected: only the three left on the table respawn.
  assertEquals(gearsInLevel(game), ["tabletop-gear-2", "tabletop-gear-3", "tabletop-gear-6"]);
  assertEquals(game.world.resource("progress").collected.size, 4); // both Levels count
  // TAE9801 is the one expected warning: the toy sounds (M14 §17.2) play into a headless Game,
  // which has no audio and says so once.
  assertEquals(
    logs.records.filter((record) =>
      (record.level === "warn" || record.level === "error") && record.code !== "TAE9801"
    ),
    [],
  );
  logs.dispose();
  game.stop();
});

Deno.test("Shelf 1: falling through a book gap respawns the Player at the start", async () => {
  const game = await startDemo("level.shelf-one");
  teleport(game.world, playerOf(game).id, { x: 7, y: 0.5, z: 0 });
  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 20 }); // walk into the 2 m gap at x = 8
  await stepUntil(game, () => playerPosition(game).y < -1, 60, "the fall");
  await stepUntil(game, () => playerPosition(game).x < 1, 180, "the respawn at x = 0");
  game.step(20);
  assertAlmostEquals(playerPosition(game).y, 0.5, 0.01);
  assert(playerOf(game).characterState!.grounded, "back on the start floor");
  game.stop();
});

Deno.test("UI: the title Screen holds Ticks until Play; the parts counter follows a collected gear", async () => {
  const { game, document } = await startDemoUi();
  try {
    assert(game.time.holds.includes(`ui.screen:${TITLE_SCREEN}`));
    const tick = game.time.tick;
    game.advance(0.5); // real time passes, but the title holds the simulation
    assertEquals(game.time.tick, tick, "no Tick under the title Screen");
    tap(game, "menuConfirm"); // Play
    assertEquals(game.time.holds, []);
    game.advance(1 / 20);
    assert(game.time.tick > tick, "Ticks run after Play");

    const counter = byId(document, "parts-counter");
    assertEquals(counter.textContent, "0 parts of 14");
    game.input.setAxis("move", { x: 0, y: 1 }); // north: the first gear is on the table
    await stepUntil(game, () => collectedGears(game).length === 1, 240, "the first gear");
    game.input.clear();
    game.step(1); // the Frame's flush writes the counter
    assertEquals(counter.textContent, "1 part of 14");
  } finally {
    game.stop();
  }
});
