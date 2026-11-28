/**
 * Headless tests of Level "topdownYard" (M02 contract §11.1, §15.2): it loads with the sandbox
 * input options and logs nothing, the scripted run reaches the goal, a dash covers about 2.9 m, and
 * the gate hangs on its revolute joint.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/engine";
import { runInputScript } from "../recordings/run_input_script.ts";
import { startSandboxGame } from "../recordings/make_recordings.ts";
import { topdownYardScript } from "../recordings/topdown_yard_script.ts";

Deno.test("the top-down yard loads with the sandbox input options and logs nothing", async () => {
  const logs = captureLogs();
  try {
    const game = await startSandboxGame("topdownYard");
    game.step(120);
    assertEquals(game.world.resource("perspective").current, "topDown");
    const player = game.world.findByName("player")!;
    assertEquals(player.characterController!.movement.mode, "topDown");
    assertEquals(player.characterController!.movement.dash.enabled, true);
    assertEquals(player.characterController!.movement.jump.enabled, false);
    assertEquals(game.physics.stats.joints, 1, "the gate's revolute joint");
    game.stop();
    assertEquals(logs.records.filter((r) => r.level === "warn" || r.level === "error"), []);
  } finally {
    logs.dispose();
  }
});

Deno.test("the scripted yard run dashes twice and reaches the goal", async () => {
  const game = await startSandboxGame("topdownYard");
  const dashes: { from: number; to: number }[] = [];
  let dashStart: number | null = null;
  runInputScript(game, topdownYardScript, (_game, player) => {
    const dashing = player.characterState.mode === "dash";
    if (dashing && dashStart === null) dashStart = player.transform.position.x;
    if (!dashing && dashStart !== null) {
      dashes.push({ from: dashStart, to: player.transform.position.x });
      dashStart = null;
    }
  });
  assertEquals(dashes.length, 2);
  for (const dash of dashes) {
    // 11 dash Ticks at 16 m/s = 2.93 m, plus the Tick that ends the dash at walking speed.
    assertAlmostEquals(Math.abs(dash.to - dash.from), 2.93, 0.25);
  }
  const progress = game.world.resource("sandboxProgress");
  assertEquals(progress.goalReached, true);
  assert(progress.gears >= 3, `gears collected: ${progress.gears}`);
  game.stop();
});
