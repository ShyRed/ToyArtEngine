/**
 * Number scrubbing (M22 §9): steps from the schema (Shift ×10, Alt ×0.1), clamping, and one undo
 * step per scrub however many moves it made.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { headlessGame } from "../editor_test_support.ts";
import { createCommandStack } from "../commands/command_stack.ts";
import { entityByUid } from "../commands/entity_values.ts";
import { setFieldCommand } from "../commands/field_commands.ts";
import { beginScrub, SCRUB_PX_PER_STEP, scrubStep, scrubValue } from "./scrub.ts";

const NONE = { shift: false, alt: false };

Deno.test("the scrub step comes from the schema, Shift and Alt scale it, min/max clamp", () => {
  assertEquals(scrubStep({ integer: true }), 1);
  assertEquals(scrubStep({ integer: false }), 0.01);
  assertEquals(scrubStep({ integer: false, step: 0.5 }), 0.5);
  const px = (steps: number) => steps * SCRUB_PX_PER_STEP;
  assertEquals(scrubValue(1, px(3), { integer: false }, NONE), 1.03);
  assertEquals(scrubValue(1, px(3), { integer: false }, { shift: true, alt: false }), 1.3);
  assertEquals(scrubValue(1, px(3), { integer: false }, { shift: false, alt: true }), 1.003);
  assertEquals(scrubValue(5, px(-10), { integer: true, min: 0 }, NONE), 0);
  assertEquals(scrubValue(5, px(10), { integer: true, max: 8 }, NONE), 8);
  assertEquals(scrubValue(0, SCRUB_PX_PER_STEP - 1, { integer: true }, NONE), 0);
});

Deno.test("one scrub is one undo step; cancel restores the start value", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    world.spawn({ uid: { value: "crate" }, transform: {} });
    const stack = createCommandStack(world);
    const x = () => entityByUid(world, "crate")!.transform!.position.x;
    const write = (value: number) => setFieldCommand("crate", "transform", "position.x", value);
    const scrub = beginScrub(
      stack,
      "Set transform.position.x",
      0,
      { integer: false, step: 1 },
      write,
    );
    for (const delta of [2, 4, 6, 6, 10]) scrub.move(delta, NONE);
    scrub.end();
    assertEquals(x(), 5);
    assertEquals(stack.history(), ["Set transform.position.x"]);
    stack.undo();
    assertEquals(x(), 0);

    const cancelled = beginScrub(stack, "Set transform.position.x", 0, { integer: true }, write);
    cancelled.move(20, NONE);
    assertEquals(x(), 10);
    cancelled.cancel();
    assertEquals(x(), 0);
    assertEquals(stack.position.value, 0);
  } finally {
    game.stop();
  }
});
