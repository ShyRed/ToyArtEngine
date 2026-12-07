/**
 * Example "logic-wiring" headless: the lever turns `doorOpen` on through the "or" gate and the door
 * slides up; standing on the plate does the same; the timer blinks while the door is open.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { teleport } from "@toyart/engine";
import { named, simulateUntil, startExample } from "../example_test_world.ts";
import { DOOR_RISE_M, logicWiringExample } from "./logic_wiring.ts";

Deno.test("logic-wiring: the lever opens the door and the lamp blinks", async () => {
  const test = await startExample(logicWiringExample);
  try {
    const signals = test.world.resource("signals");
    const door = named(test, "door");
    const closedY = door.transform!.position.y;
    teleport(test.world, test.player(), { x: -4, y: 0.5, z: 2.2 });
    test.step(2);
    test.press("interact");
    assert(simulateUntil(test, () => signals.get("doorOpen"), 10), "doorOpen is on");
    assertEquals(signals.get("lever"), true);
    test.stepSeconds(1.5);
    assert(door.transform!.position.y > closedY + DOOR_RISE_M - 0.05, "the door slid up");
    const blinks = test.events("signalChanged").filter((event) => event.name === "blink");
    assert(blinks.length >= 2, `blink toggled ${blinks.length} times`);

    test.press("interact");
    assert(simulateUntil(test, () => !signals.get("doorOpen"), 10), "the lever closes it");
  } finally {
    await test.dispose();
  }
});

Deno.test("logic-wiring: standing on the plate opens the door", async () => {
  const test = await startExample(logicWiringExample);
  try {
    const signals = test.world.resource("signals");
    teleport(test.world, test.player(), { x: 4, y: 0.5, z: 1 });
    assert(simulateUntil(test, () => signals.get("plate"), 30), "the plate is pressed");
    assertEquals(signals.get("doorOpen"), true);
    teleport(test.world, test.player(), { x: -2, y: 0.5, z: 4 });
    assert(simulateUntil(test, () => !signals.get("plate"), 30), "released when left");
  } finally {
    await test.dispose();
  }
});
