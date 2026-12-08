/**
 * The Axis scale seam (M18 contract §12.6): the cell scales the device value of both views from
 * the next poll or latch, never an injected value; unknown Axes and foreign Inputs give null.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { Input } from "./input_state.ts";
import { axisScaleCell } from "./axis_scale.ts";
import { createTestInput } from "./testing/fakes.ts";

Deno.test("axisScaleCell scales the device value of an Axis, not injections", () => {
  const t = createTestInput();
  const cell = axisScaleCell(t.input, "look")!;
  assertEquals(cell[0], 1);
  cell[0] = 0.5;
  t.input.addDelta2d("Mouse.Delta", 10, -4);
  t.frame(1, () => assertEquals(t.input.axis("look"), { x: 5, y: -2 }));
  t.input.setAxis("look", { x: 1, y: 0 });
  t.frame(1, () => assertEquals(t.input.axis("look"), { x: 1, y: 0 }));
  assertEquals(axisScaleCell(t.input, "nope" as never), null);
  assertEquals(axisScaleCell({} as Input, "look"), null);
});
