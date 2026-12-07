/**
 * Resolving Touch Layouts (M18 contract §12.2, §12.4): the Project's replacement per Perspective
 * (checked, TAE3021), Player overrides, mirroring, and the scale and opacity clamps.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { DEFAULT_TOUCH_LAYOUTS } from "./default_touch_layouts.ts";
import {
  MENU_SIZE_REM,
  resolveTouchLayout,
  resolveTouchLayouts,
  STICK_SIZE_REM,
} from "./resolve_touch_layout.ts";
import { DEFAULT_TOUCH_LAYOUT_SETTINGS, type TouchLayoutSettings } from "./touch_layout.ts";

const settings = (patch: Partial<TouchLayoutSettings> = {}): TouchLayoutSettings => ({
  ...DEFAULT_TOUCH_LAYOUT_SETTINGS,
  ...patch,
});

const control = (layout: ReturnType<typeof resolveTouchLayout>, id: string) => {
  const found = layout.controls.find((entry) => entry.id === id);
  assert(found !== undefined, id);
  return found;
};

Deno.test("the Project replaces a Perspective's layout; the others stay default", () => {
  const custom = {
    controls: [{ id: "fire", kind: "button", x: 0.9, y: 0.9, binding: "Touch.ButtonD" }],
  };
  const layouts = resolveTouchLayouts({ full3d: custom });
  assertEquals(layouts.full3d, custom as unknown);
  assertEquals(layouts.topDown, DEFAULT_TOUCH_LAYOUTS.topDown);
  assertEquals(resolveTouchLayouts(undefined), DEFAULT_TOUCH_LAYOUTS);
  const error = assertThrows(() => resolveTouchLayouts({ topDown: { controls: [{ id: 3 }] } }));
  assert(isToyArtError(error, "TAE3021"));
  assert(error.problems.some((problem) => problem.path.startsWith("input.touchLayouts.topDown")));
});

Deno.test("defaults: sizes, keys, overall opacity, look gestures and stick regions", () => {
  const layout = resolveTouchLayout("topDown", DEFAULT_TOUCH_LAYOUTS, settings());
  assertEquals(layout.perspective, "topDown");
  const move = control(layout, "move");
  assertEquals([move.key, move.sizeRem, move.opacity, move.scale], [
    "topDown/move",
    STICK_SIZE_REM,
    0.7,
    1,
  ]);
  assertEquals(move.stick, {
    mode: "floating",
    axes: "both",
    region: { x: 0, y: 0, width: 0.5, height: 1 },
  });
  assertEquals(control(layout, "menu").sizeRem, MENU_SIZE_REM);
  assertEquals(control(layout, "buttonA").binding, "Touch.ButtonA");
  assertEquals(control(layout, "look").look, { drag: false, pinch: true, tap: true });
  const full = resolveTouchLayout("full3d", DEFAULT_TOUCH_LAYOUTS, settings());
  assertEquals(control(full, "look").look, { drag: true, pinch: true, tap: true });
});

Deno.test("a Player override moves a control by its centre and multiplies scale and opacity", () => {
  const layout = resolveTouchLayout(
    "full3d",
    DEFAULT_TOUCH_LAYOUTS,
    settings({
      scale: 1.2,
      opacity: 0.5,
      controls: {
        "full3d/buttonA": { x: 0.5, y: 0.4, scale: 1.1, opacity: 0.8 },
        "full3d/look": { x: 0.5, y: 0.5, scale: 1, opacity: 1 },
        "topDown/buttonB": { x: 0.1, y: 0.1, scale: 1, opacity: 1 },
      },
    }),
  );
  const a = control(layout, "buttonA");
  assertEquals([a.x, a.y], [0.5, 0.4]);
  assertAlmostEquals(a.scale, 1.32);
  assertAlmostEquals(a.sizeRem, 4.5 * 1.32);
  assertAlmostEquals(a.opacity, 0.4);
  // A zone override is a centre: the top-left follows, kept inside the viewport.
  const look = control(layout, "look");
  assertEquals([look.x, look.y, look.width, look.height], [0.25, 0, 0.5, 1]);
  // Another Perspective's override does not apply.
  assertEquals([control(layout, "buttonB").x, control(layout, "buttonB").y], [0.76, 0.86]);
});

Deno.test("scale and opacity are clamped to 0.75..1.5 and 0.2..1", () => {
  const big = resolveTouchLayout(
    "full3d",
    DEFAULT_TOUCH_LAYOUTS,
    settings({
      scale: 1.5,
      opacity: 0.2,
      controls: { "full3d/buttonA": { x: 0.5, y: 0.5, scale: 1.5, opacity: 0.2 } },
    }),
  );
  assertEquals([control(big, "buttonA").scale, control(big, "buttonA").opacity], [1.5, 0.2]);
  const small = resolveTouchLayout(
    "full3d",
    DEFAULT_TOUCH_LAYOUTS,
    settings({
      scale: 0.75,
      opacity: 1,
      controls: { "full3d/buttonA": { x: 0.5, y: 0.5, scale: 0.75, opacity: 1 } },
    }),
  );
  assertEquals([control(small, "buttonA").scale, control(small, "buttonA").opacity], [0.75, 1]);
});

Deno.test("mirroring flips centres, zones and stick regions after the overrides", () => {
  const layout = resolveTouchLayout(
    "full3d",
    DEFAULT_TOUCH_LAYOUTS,
    settings({
      mirrored: true,
      controls: { "full3d/buttonB": { x: 0.7, y: 0.5, scale: 1, opacity: 1 } },
    }),
  );
  assertEquals(layout.mirrored, true);
  assertAlmostEquals(control(layout, "buttonA").x, 0.12);
  assertAlmostEquals(control(layout, "buttonB").x, 0.3);
  assertEquals(control(layout, "look").x, 0);
  assertEquals(control(layout, "move").stick?.region, { x: 0.5, y: 0, width: 0.5, height: 1 });
  assertEquals(control(layout, "move").x, 0.75);
});
