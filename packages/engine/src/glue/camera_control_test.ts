/**
 * `engine.cameraControl` (REN-03, REN-06; M02 contract §10.2, invariant P9): the pitch clamp uses
 * `resolveFollowSettings`, look scaling comes from `input.tickDevice` (pointer 0.15 °/px, gamepad
 * 180 °/s), a gamepad look recording replays headless to the same yaw and pitch, zoom follows the
 * zoom Axis, a free camera flies with `move`, and trauma and zoomPunch decay on every camera.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import {
  createGame,
  defineLevel,
  type HeadlessGame,
  type InputRecording,
  parseInputRecording,
  type SpawnData,
} from "../../mod.ts";

/** A started headless Game whose Level is one camera named "camera" (plus `extra`). */
async function gameWithCamera(
  camera: SpawnData["camera"],
  extra: readonly SpawnData[] = [],
): Promise<HeadlessGame> {
  const game = createGame({
    headless: true,
    level: defineLevel({
      name: "cameraControlTest",
      entities: [{ name: { value: "camera" }, transform: {}, camera }, ...extra],
    }),
  });
  await game.start();
  await game.loadAutomation();
  return game;
}

function cameraOf(game: HeadlessGame, name = "camera") {
  const [id] = game.automation!.find({ name });
  return game.world.get(id as never)!;
}

Deno.test("pointer look turns yaw and pitch at 0.15 °/px; headless tickDevice is none", async () => {
  const game = await gameWithCamera({ rig: "follow", lookInput: true });
  try {
    assertEquals(game.input.tickDevice, "none");
    game.input.setAxis("look", { x: 10, y: -20 }, { ticks: 2 });
    game.step(2);
    const camera = cameraOf(game).camera!;
    assertAlmostEquals(camera.yawDeg, -3, 1e-12); // 2 Ticks × 10 px × 0.15
    assertAlmostEquals(camera.pitchDeg, -6, 1e-12);
  } finally {
    game.stop();
  }
});

Deno.test("the pitch clamp uses resolveFollowSettings (rigSettings, else the rig defaults)", async () => {
  const game = await gameWithCamera(
    {
      rig: "follow",
      lookInput: true,
      rigSettings: { minPitchDeg: -10, maxPitchDeg: 30 },
    },
    [{ name: { value: "plain" }, transform: {}, camera: { rig: "follow", active: false } }],
  );
  try {
    const camera = cameraOf(game).camera!;
    game.input.setAxis("look", { x: 0, y: 1000 }, { ticks: 1 });
    game.step(1);
    assertEquals(camera.pitchDeg, 10, "total pitch 20° + 10° = maxPitchDeg 30°");
    game.input.setAxis("look", { x: 0, y: -1000 }, { ticks: 1 });
    game.step(1);
    assertEquals(camera.pitchDeg, -30, "total pitch 20° − 30° = minPitchDeg −10°");

    // Without rigSettings the follow defaults (−20°..60°) apply.
    camera.active = false;
    const plain = cameraOf(game, "plain").camera!;
    plain.active = true;
    plain.lookInput = true;
    game.input.setAxis("look", { x: 0, y: 1000 }, { ticks: 1 });
    game.step(1);
    assertEquals(plain.pitchDeg, 40);
    assertEquals(camera.pitchDeg, -30, "only the used camera takes look input");
  } finally {
    game.stop();
  }
});

/** A recording of a half-deflected gamepad stick turning right for `ticks` Ticks. */
function gamepadLookRecording(ticks: number): InputRecording {
  return parseInputRecording({
    format: "toyart-input-recording",
    version: 1,
    tickRate: 60,
    ticks,
    meta: { note: "gamepad look" },
    actions: {},
    axes: { look: [[0, 0.5, 0.25]] },
    devices: [[0, "gamepad"]],
  });
}

Deno.test("a look input recorded with tickDevice gamepad replays headless at 180 °/s", async () => {
  const results: { yawDeg: number; pitchDeg: number }[] = [];
  for (let run = 0; run < 2; run++) {
    const game = await gameWithCamera({ rig: "orbit", lookInput: true });
    try {
      game.input.replay(gamepadLookRecording(30));
      game.step(10);
      assertEquals(game.input.tickDevice, "gamepad");
      game.step(20);
      const camera = cameraOf(game).camera!;
      results.push({ yawDeg: camera.yawDeg, pitchDeg: camera.pitchDeg });
      game.step(1);
      assertEquals(game.input.tickDevice, "none", "the device reverts after the replay");
    } finally {
      game.stop();
    }
  }
  assertAlmostEquals(results[0].yawDeg, -45, 1e-9); // 30 Ticks × 0.5 × 180 °/s × 1/60 s
  assertAlmostEquals(results[0].pitchDeg, 22.5, 1e-9);
  assertEquals(results[1], results[0], "bit-identical on replay");
});

Deno.test("the zoom Axis changes zoom by 0.1 per unit, clamped to 0.5..2", async () => {
  const game = await gameWithCamera({ rig: "follow", lookInput: true });
  try {
    const camera = cameraOf(game).camera!;
    game.input.setAxis("zoom", 1, { ticks: 1 });
    game.step(1);
    assertAlmostEquals(camera.zoom, 0.9, 1e-12);
    game.input.setAxis("zoom", 3, { ticks: 10 });
    game.step(10);
    assertEquals(camera.zoom, 0.5);
    game.input.setAxis("zoom", -50, { ticks: 1 });
    game.step(1);
    assertEquals(camera.zoom, 2);
  } finally {
    game.stop();
  }
});

Deno.test("a free camera flies its transform with move at 8 m/s along its view", async () => {
  const game = await gameWithCamera({ rig: "free", lookInput: true });
  try {
    const entity = cameraOf(game);
    game.input.setAxis("move", { x: 0, y: 1 }, { ticks: 60 });
    game.step(60);
    assertAlmostEquals(entity.transform!.position.z, -8, 1e-9, "yaw 0 looks toward -Z");
    entity.camera!.yawDeg = 90;
    game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 30 });
    game.step(30);
    assertAlmostEquals(entity.transform!.position.z, -12, 1e-9, "right of yaw 90° is -Z");
    assertAlmostEquals(entity.transform!.position.x, 0, 1e-9);
  } finally {
    game.stop();
  }
});

Deno.test("cameras without lookInput ignore look input; trauma and zoomPunch decay on every camera", async () => {
  const game = await gameWithCamera(
    { rig: "follow", trauma: 1, zoomPunch: 1 },
    [{ name: { value: "idle" }, transform: {}, camera: { active: false, trauma: 0.5 } }],
  );
  try {
    const camera = cameraOf(game).camera!;
    const idle = cameraOf(game, "idle").camera!;
    game.input.setAxis("look", { x: 100, y: 100 }, { ticks: 6 });
    game.step(6);
    assertEquals(camera.yawDeg, 0);
    assertEquals(camera.pitchDeg, 0);
    assertAlmostEquals(camera.trauma, 1 - 3.4 * 0.1, 1e-9);
    assertAlmostEquals(camera.zoomPunch, 1 - 4 * 0.1, 1e-9);
    assertAlmostEquals(idle.trauma, 0.5 - 3.4 * 0.1, 1e-9);
    game.step(12); // full trauma lasts at most 300 ms (18 Ticks)
    assertEquals(camera.trauma, 0);
    assertEquals(camera.zoomPunch, 0);
    assertEquals(idle.trauma, 0);
  } finally {
    game.stop();
  }
});
