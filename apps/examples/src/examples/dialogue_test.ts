/**
 * Example "dialogue" headless: `interact` next to the gardener starts `dialogue.gardener` for slot
 * 0 (read from the examples content folder); choosing "help" sets the world Flag `metGardener`,
 * which lights the lantern; the thanks line holds `bubbleS` and the dialogue ends.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { teleport } from "@toyart/engine";
import { startDialogue } from "@toyart/engine/kit";
import { named, simulateUntil, startExample, stepUntil } from "../example_test_world.ts";
import { dialogueExample, LANTERN_COLORS } from "./dialogue.ts";

Deno.test("dialogue: helping the gardener sets the Flag and lights the lantern", async () => {
  const test = await startExample(dialogueExample);
  try {
    teleport(test.world, test.player(), { x: -0.5, y: 0.5, z: 0 });
    test.step(2);
    test.press("interact");
    assert(await stepUntil(test, () => test.events("dialogueStarted").length > 0, 30), "started");
    assertEquals(test.events("dialogueStarted")[0].dialogue, "dialogue.gardener");

    // Headless, the open session is driven through its handle (the page shows a Screen).
    const session = await startDialogue(test.world, "dialogue.gardener", { slot: 0 });
    assertEquals(session.node, "hello");
    await session.choose("help");
    assertEquals(test.world.resource("flags").get("metGardener"), 1);
    test.step(1);
    assertEquals(named(test, "lantern").mesh!.color, LANTERN_COLORS.on);

    assert(simulateUntil(test, () => test.events("dialogueEnded").length > 0, 60 * 5), "ended");
    assertEquals(test.events("dialogueEnded")[0].node, "thanks");
  } finally {
    await test.dispose();
  }
});
