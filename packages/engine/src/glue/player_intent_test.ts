/**
 * `engine.playerIntent` (M02 contract §10.2, §15.2): Actions become intent stamps, the move Axis and
 * the used camera's yaw reach `characterIntent`, only Entities with `playerInput` are driven, and
 * `characterState` is never touched.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame, defineLevel, type HeadlessGame, usedCameraYawDeg } from "../../mod.ts";
import { GROUND, topDownCharacter } from "../testing/test_levels.ts";

const level = defineLevel({
  name: "playerIntentTest",
  entities: [
    GROUND,
    topDownCharacter("player", 0, 0, { playerInput: {} }),
    topDownCharacter("npc", 4, 0),
    { name: { value: "camera" }, transform: {}, camera: { rig: "follow", yawDeg: 30 } },
    // No characterController: physics leaves it alone, so a frozen characterState proves the
    // System never writes it.
    {
      name: { value: "frozen" },
      playerInput: {},
      characterIntent: {},
      characterState: { groundY: 1.25 },
    },
  ],
});

async function startedGame(): Promise<HeadlessGame> {
  const game = createGame({ headless: true, level });
  await game.start();
  await game.loadAutomation();
  return game;
}

function named(game: HeadlessGame, name: string) {
  const [id] = game.automation!.find({ name });
  return game.world.get(id as never)!;
}

Deno.test("Actions and the move Axis fill characterIntent of playerInput Entities only", async () => {
  const game = await startedGame();
  try {
    game.input.setAxis("move", { x: 0.5, y: -1 }, { ticks: 1 });
    game.input.press("jump", { ticks: 3 });
    game.step(1);
    const player = named(game, "player").characterIntent!;
    assertEquals(player.move, { x: 0.5, y: -1 });
    assertEquals(player.moveYawDeg, 30, "the follow camera's yawDeg");
    assertEquals(player.jump, true);
    assertEquals(player.jumpPressedTick, 0, "the Tick in which jump went down");
    assertEquals(player.dashPressedTick, -1);

    const npc = named(game, "npc").characterIntent!;
    assertEquals(npc.move, { x: 0, y: 0 }, "Entities without playerInput are not driven");
    assertEquals(npc.jumpPressedTick, -1);

    game.step(1); // jump still held: no new press stamp
    assertEquals(player.jumpPressedTick, 0);
    assertEquals(player.move, { x: 0, y: 0 }, "the injected move ended");

    game.step(2); // released at Tick 3
    assertEquals(player.jump, false);
    game.input.press("dash", { ticks: 1 });
    game.step(1);
    assertEquals(player.dashPressedTick, 4);
  } finally {
    game.stop();
  }
});

Deno.test("moveYawDeg follows the used camera's world yaw", async () => {
  const game = await startedGame();
  try {
    const camera = named(game, "camera").camera!;
    camera.rig = "auto"; // threeQuarter in full3d: style yaw + camera yaw
    game.step(1);
    const intent = named(game, "player").characterIntent!;
    assertEquals(intent.moveYawDeg, usedCameraYawDeg(game.world));
    assertEquals(intent.moveYawDeg, game.style.preset.camera.yawDeg + 30);
  } finally {
    game.stop();
  }
});

Deno.test("engine.playerIntent never writes characterState", async () => {
  const game = await startedGame();
  try {
    const frozen = named(game, "frozen");
    const state = frozen.characterState!;
    const before = structuredClone(state);
    Object.freeze(state);
    game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 2 });
    game.input.press("jump", { ticks: 1 });
    game.input.press("dash", { ticks: 1 });
    game.step(3); // a write into the frozen object would throw (TAE1107 headless)
    assertEquals(frozen.characterState, before);
    assertEquals(frozen.characterIntent!.jumpPressedTick, 0);
    assertEquals(frozen.characterIntent!.dashPressedTick, 0);
  } finally {
    game.stop();
  }
});
