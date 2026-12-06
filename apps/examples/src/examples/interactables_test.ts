/**
 * Example "interactables" headless: next to the lamp, `interact` emits `interacted` and toggles
 * the lamp twice; the chest opens once and then loses the focus.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { teleport } from "@toyart/engine";
import { named, startExample } from "../example_test_world.ts";
import { interactablesExample, LAMP_COLORS } from "./interactables.ts";

Deno.test("interactables: the lamp toggles on every press, the chest opens once", async () => {
  const test = await startExample(interactablesExample);
  try {
    const lamp = named(test, "lamp");
    const lid = named(test, "chestLid");
    teleport(test.world, test.player(), { x: -1.5, y: 0.5, z: 0 });
    test.step(2);
    assertEquals(test.world.resource("interactionFocus").focus(0), lamp.id);
    test.press("interact");
    test.step(3);
    assertEquals(lamp.mesh!.color, LAMP_COLORS.on);
    test.press("interact");
    test.step(3);
    assertEquals(lamp.mesh!.color, LAMP_COLORS.off);

    teleport(test.world, test.player(), { x: 1.5, y: 0.5, z: 0 });
    test.step(2);
    assertEquals(test.world.resource("interactionFocus").focus(0), lid.id);
    const closedY = lid.transform!.position.y;
    test.press("interact");
    test.step(3);
    assertEquals(lid.interactable!.enabled, false, "once: true");
    assertEquals(lid.transform!.position.y > closedY, true);
    assertEquals(test.world.resource("interactionFocus").focus(0), null);
    const uses = test.events("interacted").map((event) => event.entity);
    assertEquals(uses, [lamp.id, lamp.id, lid.id]);
  } finally {
    await test.dispose();
  }
});
