/**
 * Headless tests of Level "platformerCourse" (M02 contract §11.1, §15.2): it loads with the
 * sandbox input options and logs nothing, the scripted run reaches the goal, the 50° ramp and the
 * 0.45 m step block walking, the shaft's camera zone switches cameras, and the toy bin holds the
 * requested number of blocks.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs, createGame } from "@toyart/engine";
import { runInputScript } from "../recordings/run_input_script.ts";
import { startSandboxGame } from "../recordings/make_recordings.ts";
import { platformerCourseScript } from "../recordings/platformer_course_script.ts";
import { COURSE, platformerCourse } from "./levels/platformer_course.ts";
import { sandboxInputOptions } from "./sandbox_input.ts";
import { sandboxPlugins } from "./sandbox_plugins.ts";

Deno.test("the platformer course loads with the sandbox input options and logs nothing", async () => {
  const logs = captureLogs();
  try {
    const game = await startSandboxGame("platformerCourse");
    game.step(120);
    assertEquals(game.world.resource("perspective").current, "sideScroller");
    assertEquals(game.world.resource("level").current, "platformerCourse");
    const player = game.world.findByName("player")!;
    assertEquals(player.characterState!.grounded, true, "the player stands on the start ground");
    game.stop();
    assertEquals(logs.records.filter((r) => r.level === "warn" || r.level === "error"), []);
  } finally {
    logs.dispose();
  }
});

Deno.test("the scripted run reaches the goal and collects every gear on its way", async () => {
  const game = await startSandboxGame("platformerCourse");
  const shaftCamera = game.world.findByName("shaftCamera")!;
  let shaftCameraActive = false;
  const spans = runInputScript(game, platformerCourseScript, () => {
    shaftCameraActive ||= shaftCamera.camera!.active;
  });
  const progress = game.world.resource("sandboxProgress");
  assertEquals(progress.goalReached, true);
  assertEquals(progress.gears, 7);
  assert(shaftCameraActive, "the shaft's camera zone activates its camera");
  assertEquals(shaftCamera.camera!.active, false, "and deactivates it after the Player left");
  assert(spans.length === platformerCourseScript.steps.length);
  game.stop();
});

Deno.test("the 50° ramp and the 0.45 m step block walking", async () => {
  const game = await startSandboxGame("platformerCourse");
  const steps = platformerCourseScript.steps;
  const ramp = steps.findIndex((step) => step.note.startsWith("push into the 50° ramp"));
  const highStep = steps.findIndex((step) => step.note.startsWith("push into the 0.45 m step"));
  let rampMaxY = -Infinity;
  let stepMaxX = -Infinity;
  const script = { ...platformerCourseScript, steps: steps.slice(0, highStep + 1) };
  runInputScript(game, script, (_game, player, stepIndex) => {
    const position = player.transform.position;
    if (stepIndex === ramp) rampMaxY = Math.max(rampMaxY, position.y);
    if (stepIndex === highStep) stepMaxX = Math.max(stepMaxX, position.x);
  });
  assert(rampMaxY < 0.5 + 0.1, `walking into the 50° ramp gains < 0.1 m (max y ${rampMaxY})`);
  assert(stepMaxX < COURSE.highStepFrom, `the 0.45 m step stops the player (max x ${stepMaxX})`);
  game.stop();
});

Deno.test("platformerCourse({ blocks }) fills the toy bin with that many sleeping blocks", async () => {
  const game = createGame({
    headless: true,
    plugins: sandboxPlugins,
    input: sandboxInputOptions,
    level: platformerCourse({ blocks: 12 }),
  });
  await game.start();
  const blocks = game.world.query({ with: ["rigidBody", "collider"] }).entities
    .filter((entity) => entity.rigidBody.kind === "dynamic");
  assertEquals(blocks.length, 12);
  assert(blocks.every((block) => block.collider.layer === "prop" && block.rigidBody.startAsleep));
  assert(
    blocks.every((b) =>
      b.transform!.position.x > COURSE.binFrom && b.transform!.position.x < COURSE.binTo
    ),
  );
  game.step(60);
  assertEquals(game.world.resource("physics").stats.awakeBodies, 0, "the pile stays asleep");
  game.stop();
});
