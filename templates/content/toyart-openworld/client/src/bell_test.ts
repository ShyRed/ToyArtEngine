/**
 * Ringing the bell offline, with the Game test kit (`@toyart/engine/testing`): `createTestWorld`
 * starts a headless Game of the Project Definition and the meadow Level (offline only its home
 * Chunk: the camp), injects input into Player 1's slot and steps Ticks one by one. The server half
 * of the kit, `RoomFixture`, tests `RingBell` in `../Server.Tests/`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { teleport } from "@toyart/engine";
import { createTestWorld, type TestWorld } from "@toyart/engine/testing";
import { gameProject } from "../toyart.project.ts";
import { connectOnline } from "./online.ts";
import { currentObjective } from "./ui/objective.ts";

/**
 * Walks Player 1 up to the bell, rings it and steps until spring has started. Playing loads the
 * transformation document, which resolves between Ticks, so each Tick gives the loader a turn.
 */
async function ringTheBell(test: TestWorld): Promise<void> {
  const bell = test.world.get(test.entity("bell"))!.transform!.position;
  teleport(test.world, test.player(), { x: bell.x, y: bell.y + 0.5, z: bell.z + 1.5 });
  test.step(10);
  test.press("interact");
  for (let tick = 0; tick < 60 && test.events("transformationStarted").length === 0; tick++) {
    test.step();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

Deno.test("ringing the bell offline plays spring: style, music layer and confetti", async () => {
  const test = await createTestWorld({ project: gameProject });
  try {
    connectOnline(test.game);
    const music = test.game.audio.music;
    const layers: [string, boolean | null][] = [];
    const setLayer = music.setLayer.bind(music);
    music.setLayer = (name, on) => {
      layers.push([name, on]);
      setLayer(name, on);
    };

    assertEquals(currentObjective(test.world), "hud.objective.ringBell");
    await ringTheBell(test);

    assertEquals(currentObjective(test.world), null, "the HUD objective is done");
    assertEquals(test.events("transformationStarted").map((started) => started.id), [
      "transformation.spring",
    ]);
    assert(test.game.style.transitioning, "the style blends toward storybook");
    assertEquals(layers, [["sparkle", true]]);
    assertEquals(music.intensity, 0.9);
    assertEquals(
      test.events("particleBurst").filter((burst) => burst.preset === "confetti").length,
      1,
    );
    assertEquals(test.world.resource("flags").get("springArrived"), 1);

    // Two seconds later the bloom stage throws more confetti, and the transformation is done.
    test.stepSeconds(2.5);
    assertEquals(test.events("particleBurst").length, 2);
    assertEquals(test.events("transformationFinished").length, 1);
  } finally {
    await test.dispose();
  }
});

Deno.test("a second ring after spring plays nothing again", async () => {
  const test = await createTestWorld({ project: gameProject });
  try {
    connectOnline(test.game);
    await ringTheBell(test);
    test.stepSeconds(3);
    test.press("interact");
    test.stepSeconds(1);

    assertEquals(test.events("interacted").length, 2);
    assertEquals(test.events("transformationStarted").length, 1);
  } finally {
    await test.dispose();
  }
});
