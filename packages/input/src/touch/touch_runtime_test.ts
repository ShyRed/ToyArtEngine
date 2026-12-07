/**
 * The touch runtime (M18 contract §12.1, §12.3, §12.4) over a fake DOM: floating and horizontal
 * sticks, buttons, Look Zones (drag, pinch, tap), swipe zones, unbound buttons hidden, editing
 * mode, re-layout on Perspective and override changes, and detach.
 *
 * FakeCanvas and the fake layer are 800x600 at (100, 50).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { Perspective, PerspectiveState } from "@toyart/core";
import type { InputOptions } from "../default_bindings.ts";
import { createTestInput, FakeCanvas, type FakeElement, fakeOverlay } from "../testing/fakes.ts";
import { DEFAULT_TOUCH_LAYOUTS } from "./default_touch_layouts.ts";
import { attachTouchRuntime } from "./touch_runtime.ts";
import {
  DEFAULT_TOUCH_LAYOUT_SETTINGS,
  type TouchLayoutDefinition,
  type TouchLayoutSettings,
} from "./touch_layout.ts";

const touch = (pointerId: number, clientX: number, clientY: number, timeStamp = 0) => ({
  pointerType: "touch",
  pointerId,
  clientX,
  clientY,
  timeStamp,
});

function setup(
  perspective: Perspective = "full3d",
  options: InputOptions = {},
  settings: TouchLayoutSettings = DEFAULT_TOUCH_LAYOUT_SETTINGS,
  rootFontSizePx = 16,
  layouts: Readonly<Record<Perspective, TouchLayoutDefinition>> = DEFAULT_TOUCH_LAYOUTS,
) {
  const t = createTestInput({ deadzone: 0, ...options });
  const canvas = new FakeCanvas();
  const layer = fakeOverlay(rootFontSizePx);
  const taps: [number, number][] = [];
  const edits: [string, number, number][] = [];
  const selected: string[] = [];
  let presses = 0;
  const follow = { current: perspective, version: 0 };
  const runtime = attachTouchRuntime(t.input, layer as unknown as HTMLElement, {
    perspective,
    layouts,
    settings,
    tapSeconds: 0.2,
    onTap: (x, y) => taps.push([x, y]),
    pointer: canvas,
    follow: follow as PerspectiveState,
    onButtonPress: () => presses++,
    actionLabel: (action) => `label:${action}`,
    onSelect: (id) => selected.push(id),
    onEdit: (id, x, y) => edits.push([id, x, y]),
  });
  const control = (id: string) => layer.find("data-toy-control", id) as FakeElement;
  return {
    ...t,
    canvas,
    layer,
    taps,
    edits,
    selected,
    follow,
    runtime,
    control,
    presses: () => presses,
  };
}

Deno.test("touch runtime: the floating stick centres where the finger lands (radius 60 px)", () => {
  const t = setup();
  assertEquals(t.input.defaultDevice, "touch");
  const down = t.canvas.dispatch("pointerdown", touch(1, 200, 400));
  assert(down.defaultPrevented);
  assertEquals(t.input.device, "touch");
  t.canvas.dispatch("pointermove", touch(1, 230, 400));
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 0.5, y: 0 }));
  const stick = t.control("move");
  assertEquals([stick.style.left, stick.style.top], ["100px", "350px"]);
  assertEquals(stick.getAttribute("data-toy-active"), "true");
  t.canvas.dispatch("pointermove", touch(1, 200, 220));
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 0, y: 1 }));
  t.canvas.dispatch("pointerup", touch(1, 200, 220));
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 0, y: 0 }));
  assertEquals(stick.getAttribute("data-toy-active"), "false");
});

Deno.test("touch runtime: a floating stick's radius and knob travel follow the root font size", () => {
  // html { font-size: 125% }: the 7.5 rem stick draws 150 px wide, so its radius is 75 px.
  const t = setup("full3d", {}, DEFAULT_TOUCH_LAYOUT_SETTINGS, 20);
  t.canvas.dispatch("pointerdown", touch(1, 200, 400));
  t.canvas.dispatch("pointermove", touch(1, 230, 400));
  t.frame(1, () => assertAlmostEquals(t.input.axis("move").x, 0.4));
  t.canvas.dispatch("pointermove", touch(1, 275, 400));
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 1, y: 0 }));
  // Full tilt moves the knob 30 % of the 150 px diameter.
  const knob = t.control("move").children[0] as FakeElement;
  assertEquals(knob.style.transform, "translate(calc(-50% + 45px), calc(-50% + 0px))");
});

Deno.test("touch runtime: a fixed stick's radius follows the root font size", () => {
  const full3d = DEFAULT_TOUCH_LAYOUTS.full3d.controls.map((control) =>
    control.kind === "stick" ? { ...control, stick: { mode: "fixed" as const } } : control
  );
  const layouts = { ...DEFAULT_TOUCH_LAYOUTS, full3d: { controls: full3d } };
  const t = setup("full3d", {}, DEFAULT_TOUCH_LAYOUT_SETTINGS, 12, layouts);
  const stick = t.control("move");
  stick.rect = { left: 150, top: 375, width: 90, height: 90 }; // 7.5 rem at 12 px, centre (195, 420)
  stick.dispatch("pointerdown", touch(1, 195, 420));
  stick.dispatch("pointermove", touch(1, 195, 393));
  t.frame(1, () => assertAlmostEquals(t.input.axis("move").y, 0.6));
  stick.dispatch("pointermove", touch(1, 240, 420));
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 1, y: 0 }));
});

Deno.test("touch runtime: a sideScroller stick is horizontal only", () => {
  const t = setup("sideScroller");
  t.canvas.dispatch("pointerdown", touch(1, 200, 400));
  t.canvas.dispatch("pointermove", touch(1, 230, 340));
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 0.5, y: 0 }));
});

Deno.test("touch runtime: the Look Zone drags, pinches and hands the drag back", () => {
  const t = setup();
  t.canvas.dispatch("pointerdown", touch(2, 700, 300));
  t.canvas.dispatch("pointermove", touch(2, 710, 290));
  t.canvas.dispatch("pointermove", touch(2, 712, 295));
  t.frame(1, () => assertEquals(t.input.axis("look"), { x: 12, y: 5 }));
  t.canvas.dispatch("pointerdown", touch(3, 800, 295));
  t.canvas.dispatch("pointermove", touch(3, 850, 295));
  t.canvas.dispatch("pointermove", touch(2, 662, 295));
  t.frame(1, () => {
    assertAlmostEquals(t.input.axis("zoom"), 1);
    assertEquals(t.input.axis("look"), { x: 0, y: 0 });
  });
  t.canvas.dispatch("pointerup", touch(3, 850, 295));
  t.canvas.dispatch("pointermove", touch(2, 672, 295));
  t.frame(1, () => assertEquals(t.input.axis("look"), { x: 10, y: 0 }));
  assertEquals(t.taps, [], "a pinch is never a tap");
});

Deno.test("touch runtime: stick and Look Zone work at the same time; mouse pointers are ignored", () => {
  const t = setup();
  t.canvas.dispatch("pointerdown", touch(1, 200, 400));
  t.canvas.dispatch("pointerdown", touch(2, 700, 300));
  t.canvas.dispatch("pointermove", touch(1, 140, 400));
  t.canvas.dispatch("pointermove", touch(2, 704, 300));
  t.canvas.dispatch("pointerdown", { ...touch(5, 600, 300), pointerType: "mouse" });
  t.canvas.dispatch("pointermove", { ...touch(5, 650, 300), pointerType: "mouse" });
  t.frame(1, () => {
    assertEquals(t.input.axis("move"), { x: -1, y: 0 });
    assertEquals(t.input.axis("look"), { x: 4, y: 0 });
  });
});

Deno.test("touch runtime: a short, still Look Zone touch is a tap (Touch.Tap and onTap)", () => {
  const t = setup("full3d", { actions: { poke: ["Touch.Tap"] } as never });
  t.canvas.dispatch("pointerdown", touch(4, 700, 300, 1000));
  t.canvas.dispatch("pointermove", touch(4, 703, 302, 1050));
  t.canvas.dispatch("pointerup", touch(4, 703, 302, 1100));
  assertEquals(t.taps, [[603, 252]], "canvas px");
  t.frame(1, () => assert(t.input.pressed("poke" as never)));
  t.frame(1, () => assertEquals(t.input.held("poke" as never), false, "one Frame only"));
  // Too long, or moved too far: no tap.
  t.canvas.dispatch("pointerdown", touch(4, 700, 300, 2000));
  t.canvas.dispatch("pointerup", touch(4, 700, 300, 2300));
  t.canvas.dispatch("pointerdown", touch(4, 700, 300, 3000));
  t.canvas.dispatch("pointermove", touch(4, 720, 300, 3010));
  t.canvas.dispatch("pointerup", touch(4, 720, 300, 3020));
  assertEquals(t.taps.length, 1);
});

Deno.test("touch runtime: a swipe presses Touch.SwipeUp for one Frame (sideScroller)", () => {
  const t = setup("sideScroller", {
    actions: { climb: ["Touch.SwipeUp"], duck: ["Touch.SwipeDown"] } as never,
  });
  t.canvas.dispatch("pointerdown", touch(6, 700, 400, 0));
  t.canvas.dispatch("pointermove", touch(6, 702, 330, 120));
  t.canvas.dispatch("pointermove", touch(6, 702, 200, 150)); // fires once per swipe
  t.frame(1, () => {
    assert(t.input.pressed("climb" as never));
    assertEquals(t.input.held("duck" as never), false);
  });
  t.frame(1, () => assertEquals(t.input.held("climb" as never), false));
  t.canvas.dispatch("pointerup", touch(6, 702, 200, 160));
  // Too slow: no swipe.
  t.canvas.dispatch("pointerdown", touch(7, 700, 200, 1000));
  t.canvas.dispatch("pointermove", touch(7, 700, 400, 1500));
  t.frame(1, () => assertEquals(t.input.pressed("duck" as never), false));
});

Deno.test("touch runtime: buttons hold their binding, call onButtonPress and carry labels", () => {
  const t = setup();
  const a = t.control("buttonA");
  assertEquals(a.tagName, "BUTTON");
  assertEquals(a.getAttribute("class"), "toy-touch-button");
  assertEquals(a.getAttribute("aria-label"), "label:jump");
  assertEquals(a.style["--toy-touch-size"], "4.5rem");
  assertEquals(a.style["--toy-touch-opacity"], "0.7");
  a.dispatch("pointerdown", touch(8, 0, 0));
  t.frame(1, () => assert(t.input.pressed("jump")));
  assertEquals(t.presses(), 1);
  a.dispatch("pointerup", touch(8, 0, 0));
  t.frame(1, () => assert(t.input.released("jump")));
  // A finger that starts on a button never feeds the stick.
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 0, y: 0 }));
});

Deno.test("touch runtime: buttons no active Action uses are hidden, re-checked when contexts change", () => {
  const t = setup();
  const c = t.control("buttonC");
  assert(c.hasAttribute("data-toy-unbound"), "nothing is bound to Touch.ButtonC");
  assertEquals(c.style.display, "none");
  assertEquals(t.control("buttonA").style.display, "");
  assertEquals(t.control("menu").hasAttribute("data-toy-unbound"), false, "pause <- Touch.Menu");
  const pop = t.input.contexts.push("menu");
  t.frame(0);
  assert(t.control("buttonA").hasAttribute("data-toy-unbound"), "gameplay is hidden by menu");
  pop();
  t.frame(0);
  assertEquals(t.control("buttonA").hasAttribute("data-toy-unbound"), false);
});

Deno.test("touch runtime: editing mode shows zones, feeds nothing and reports drags", () => {
  const t = setup("full3d", {}, { ...DEFAULT_TOUCH_LAYOUT_SETTINGS, mirrored: true });
  t.runtime.setEditing(true);
  const root = t.layer.find("data-toyart-touch-controls")!;
  assert(root.hasAttribute("data-toy-editing"));
  assertEquals(t.control("look").style.display, "");
  assertEquals(t.control("buttonC").style.display, "", "unbound buttons show while editing");
  t.canvas.dispatch("pointerdown", touch(1, 200, 400));
  t.canvas.dispatch("pointermove", touch(1, 260, 400));
  const a = t.control("buttonA");
  a.dispatch("pointerdown", { ...touch(9, 300, 200), pointerType: "mouse" });
  a.dispatch("pointermove", { ...touch(9, 340, 230), pointerType: "mouse" });
  assertEquals([a.style.left, a.style.top], ["240px", "180px"]);
  a.dispatch("pointerup", { ...touch(9, 340, 230), pointerType: "mouse" });
  t.frame(1, () => {
    assertEquals(t.input.axis("move"), { x: 0, y: 0 });
    assertEquals(t.input.held("jump"), false);
  });
  assertEquals(t.selected, ["buttonA"]);
  assertEquals(t.edits.length, 1);
  const [id, x, y] = t.edits[0];
  assertEquals(id, "buttonA");
  assertAlmostEquals(x, 0.7, 1e-9, "unmirrored: displayed 0.3");
  assertAlmostEquals(y, 0.3);
  t.runtime.setEditing(false);
  assertEquals(t.control("look").style.display, "none");
});

Deno.test("touch runtime: re-lays on Perspective changes (direct and followed) and overrides", () => {
  const t = setup("full3d");
  const root = () => t.layer.find("data-toyart-touch-controls")!;
  t.runtime.setPerspective("sideScroller");
  assertEquals(t.runtime.layout.perspective, "sideScroller");
  assertEquals(root().getAttribute("data-toy-perspective"), "sideScroller");
  assertEquals(t.layer.children.length, 1);
  t.follow.current = "topDown";
  t.follow.version += 1;
  t.frame(0);
  assertEquals(t.runtime.layout.perspective, "topDown");
  t.runtime.setOverrides({
    ...DEFAULT_TOUCH_LAYOUT_SETTINGS,
    opacity: 1,
    controls: { "topDown/buttonA": { x: 0.5, y: 0.5, scale: 1, opacity: 0.5 } },
  });
  const a = t.runtime.layout.controls.find((control) => control.id === "buttonA")!;
  assertEquals([a.x, a.y, a.opacity], [0.5, 0.5, 0.5]);
  assertEquals(t.control("buttonA").style["--toy-touch-opacity"], "0.5");
});

Deno.test("touch runtime: detach removes every node and listener and releases everything", () => {
  const t = setup();
  t.canvas.dispatch("pointerdown", touch(1, 200, 400));
  t.canvas.dispatch("pointermove", touch(1, 260, 400));
  t.control("buttonA").dispatch("pointerdown", touch(8, 0, 0));
  assertEquals(t.canvas.style.touchAction, "none");
  t.runtime.detach();
  assertEquals(t.layer.children.length, 0);
  assertEquals(t.canvas.listenerCount(), 0);
  assertEquals(t.canvas.style.touchAction, "");
  t.frame(1, () => {
    assertEquals(t.input.axis("move"), { x: 0, y: 0 });
    assertEquals(t.input.held("jump"), false);
  });
  t.runtime.detach();
});

Deno.test("touch runtime: the canvas rect is read once per pointerdown, never per pointermove", () => {
  const t = setup();
  t.canvas.dispatch("pointerdown", touch(1, 200, 400));
  t.canvas.dispatch("pointerdown", touch(2, 700, 300));
  for (let step = 1; step <= 20; step++) {
    t.canvas.dispatch("pointermove", touch(1, 200 + step, 400));
    t.canvas.dispatch("pointermove", touch(2, 700 + step, 300));
  }
  assertEquals(t.canvas.rectReads, 2);
});
