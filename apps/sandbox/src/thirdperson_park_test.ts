/**
 * Headless tests of Level "thirdpersonPark" (M02 contract §11.1, §15.2): it loads with the sandbox
 * input options and logs nothing, its joints exist, the spinning disc carries a rider, and the
 * scripted run reaches the goal.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/engine";
import { runInputScript } from "../recordings/run_input_script.ts";
import { startSandboxGame } from "../recordings/make_recordings.ts";
import { thirdpersonParkScript } from "../recordings/thirdperson_park_script.ts";

Deno.test("the third-person park loads with the sandbox input options and logs nothing", async () => {
  const logs = captureLogs();
  try {
    const game = await startSandboxGame("thirdpersonPark");
    game.step(120);
    assertEquals(game.world.resource("perspective").current, "full3d");
    const player = game.world.findByName("player")!;
    assertEquals(player.characterController!.movement.mode, "thirdPerson");
    assertEquals(player.characterController!.movement.jump.airJumps, 1);
    // Four pendulum links, the seesaw and the revolving door.
    assertEquals(game.physics.stats.joints, 6);
    const camera = game.world.findByName("camera")!.camera!;
    assertEquals([camera.rig, camera.lookInput], ["follow", true]);
    game.stop();
    assertEquals(logs.records.filter((r) => r.level === "warn" || r.level === "error"), []);
  } finally {
    logs.dispose();
  }
});

Deno.test("the scripted park run rides the disc and reaches the goal", async () => {
  const game = await startSandboxGame("thirdpersonPark");
  const disc = game.world.findByName("disc")!;
  const ride: { x: number; z: number }[] = [];
  runInputScript(game, thirdpersonParkScript, (_game, player) => {
    if (player.characterState.grounded && player.characterState.ground === disc.id) {
      ride.push({ x: player.transform.position.x, z: player.transform.position.z });
    }
  });
  assert(ride.length >= 120, `Ticks on the disc: ${ride.length}`);
  const first = ride[0];
  const last = ride[ride.length - 1];
  assert(
    Math.hypot(last.x - first.x, last.z - first.z) > 0.5,
    "the spinning disc carried the rider",
  );
  assertEquals(game.world.resource("sandboxProgress").goalReached, true);
  game.stop();
});
