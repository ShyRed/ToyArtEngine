/**
 * Touch Layouts (M18 contract §12.2): the default layouts are valid and match the §12.2 table,
 * and `validateTouchLayout` lists every TAE3021 problem at once.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, PERSPECTIVES } from "@toyart/core";
import { DEFAULT_TOUCH_LAYOUTS } from "./default_touch_layouts.ts";
import type { TouchControlDefinition } from "./touch_layout.ts";
import { validateTouchLayout } from "./touch_layout_validate.ts";

function problemsOf(layout: unknown): string[] {
  const error = assertThrows(() => validateTouchLayout(layout, "layout"));
  assert(isToyArtError(error, "TAE3021"), String(error));
  return error.problems.map((problem) => `${problem.path}: ${problem.message}`);
}

const button = (id: string, binding: string, x = 0.5): Record<string, unknown> => ({
  id,
  kind: "button",
  x,
  y: 0.5,
  binding,
});

Deno.test("every Perspective has a valid default Touch Layout", () => {
  for (const perspective of PERSPECTIVES) {
    const layout = DEFAULT_TOUCH_LAYOUTS[perspective];
    assertEquals(validateTouchLayout(layout, perspective), layout, perspective);
  }
});

Deno.test("the default layouts follow the §12.2 table", () => {
  const byId = (perspective: keyof typeof DEFAULT_TOUCH_LAYOUTS, id: string) =>
    DEFAULT_TOUCH_LAYOUTS[perspective].controls.find((control) => control.id === id) as
      | TouchControlDefinition
      | undefined;
  for (const perspective of PERSPECTIVES) {
    assertEquals(byId(perspective, "buttonA")?.binding, "Touch.ButtonA");
    assertEquals([byId(perspective, "buttonA")?.x, byId(perspective, "buttonA")?.y], [0.88, 0.8]);
    assertEquals([byId(perspective, "buttonB")?.x, byId(perspective, "buttonB")?.y], [0.76, 0.86]);
    assertEquals([byId(perspective, "buttonC")?.x, byId(perspective, "buttonC")?.y], [0.8, 0.64]);
    assertEquals(byId(perspective, "menu")?.binding, "Touch.Menu");
    assertEquals(byId(perspective, "move")?.stick?.mode, "floating");
  }
  assertEquals(byId("sideScroller", "move")?.stick?.axes, "horizontal");
  assertEquals(byId("sideScroller", "move")?.stick?.region?.width, 0.45);
  assertEquals(byId("sideScroller", "swipe")?.kind, "swipeZone");
  assertEquals(byId("topDown", "look")?.look, { drag: false, pinch: true, tap: true });
  assertEquals(byId("full3d", "look")?.look, undefined, "all three gestures");
});

Deno.test("a layout without a controls list is TAE3021", () => {
  assertEquals(problemsOf(null), ["layout.controls: expected a list of Touch Controls"]);
  assertEquals(problemsOf({ controls: 3 }).length, 1);
});

Deno.test("every rule is reported, all at once", () => {
  const problems = problemsOf({
    controls: [
      { id: "Move", kind: "wheel", x: 1.2, y: -0.1, sizeRem: 1 },
      button("jump", "Touch.ButtonA"),
      button("jump", "Touch.ButtonA", 0.2),
      { id: "noBinding", kind: "button", x: 0.1, y: 0.1 },
      { id: "lookA", kind: "lookZone", x: 0.5, y: 0, width: 0.5, height: 1 },
      { id: "lookB", kind: "lookZone", x: 0.6, y: 0.2, width: 0.3, height: 0.3 },
      { id: "swipe", kind: "swipeZone", x: 0.6, y: 0, width: 0.6, height: 1 },
    ],
  });
  assertEquals(problems, [
    "layout.controls[0].id: expected a camelCase id",
    "layout.controls[0].kind: unknown kind wheel; one of stick, button, lookZone, swipeZone",
    "layout.controls[0].x: expected a number in 0..1",
    "layout.controls[0].y: expected a number in 0..1",
    "layout.controls[0].sizeRem: expected a number in 2..12",
    'layout.controls[2].id: duplicate id "jump"',
    "layout.controls[2].binding: another button already presses Touch.ButtonA",
    "layout.controls[3].binding: a button needs one of Touch.ButtonA, Touch.ButtonB, Touch.ButtonC, Touch.ButtonD, Touch.ButtonE, Touch.ButtonF, Touch.Menu",
    "layout.controls[5]: overlaps layout.controls[4], another lookZone",
    "layout.controls[6].width: the zone reaches past the right edge (x + width > 1)",
  ]);
});

Deno.test("zones of different kinds may overlap; touching edges do not overlap", () => {
  const layout = {
    controls: [
      { id: "look", kind: "lookZone", x: 0.5, y: 0, width: 0.5, height: 1 },
      { id: "swipe", kind: "swipeZone", x: 0.5, y: 0, width: 0.5, height: 1 },
      { id: "left", kind: "lookZone", x: 0, y: 0, width: 0.5, height: 1 },
    ],
  };
  assertEquals(validateTouchLayout(layout, "layout"), layout as unknown);
});
