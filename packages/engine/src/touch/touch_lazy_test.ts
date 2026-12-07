/**
 * The touch glue (M18 contract §12.3, §12.6): when it loads the lazy touch runtime ("on", "auto"
 * on a coarse pointer or after the first touch, never "off"), the Player's `input.touchLayout`
 * setting re-laying it, Look Zone taps becoming `touchTapped`, editing mode for the touch layout
 * Screen, and dispose.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { InputOptions } from "@toyart/input";
import { FakeCanvas, type FakeElement, fakeOverlay } from "../../../input/src/testing/fakes.ts";
import { capture, kitGame } from "../kit/combat/kit_test_support.ts";
import { installTouchGlue } from "./touch_lazy.ts";

function setup(input: InputOptions, isTouchDevice = false) {
  const game = kitGame([], { input });
  const canvas = new FakeCanvas();
  const layer = fakeOverlay();
  let loads = 0;
  const glue = installTouchGlue({
    world: game.world,
    canvas: canvas as unknown as HTMLElement,
    layer: layer as unknown as HTMLElement,
    settings: game.settings,
    ui: game.ui,
    renderer: { pick: () => null },
    haptics: null,
    isTouchDevice,
    load: () => {
      loads++;
      return import("@toyart/input/touch");
    },
  });
  return { game, canvas, layer, glue, loads: () => loads };
}

const touchDown = (pointerType: string) => ({
  pointerType,
  pointerId: 1,
  clientX: 700,
  clientY: 300,
  timeStamp: 0,
});

Deno.test("touchControls on: loads at once, follows the Player's touchLayout setting", async () => {
  const t = setup({ touchControls: "on" });
  try {
    const runtime = await t.glue.load();
    assert(runtime !== null);
    assertEquals(t.loads(), 1);
    assertEquals(t.glue.runtime, runtime);
    assertEquals(t.layer.children.length, 1);
    assertEquals(runtime.layout.perspective, "full3d");
    const touchLayout = { ...t.game.settings.value.input.touchLayout, mirrored: true };
    t.game.settings.update({ input: { touchLayout } });
    assertEquals(runtime.layout.mirrored, true);
    await t.glue.load();
    assertEquals(t.loads(), 1, "loaded once");
  } finally {
    t.glue.dispose();
    t.game.stop();
  }
  assertEquals(t.layer.children.length, 0, "dispose detaches the runtime");
});

Deno.test("touchControls auto: a coarse pointer loads at once, else the first touch on the canvas", async () => {
  const coarse = setup({}, true);
  try {
    assert((await coarse.glue.load()) !== null);
    assertEquals(coarse.loads(), 1);
  } finally {
    coarse.glue.dispose();
    coarse.game.stop();
  }
  const fine = setup({});
  try {
    assertEquals(fine.loads(), 0);
    fine.canvas.dispatch("pointerdown", touchDown("mouse"));
    assertEquals(fine.loads(), 0, "a mouse press does not load touch controls");
    fine.canvas.dispatch("pointerdown", touchDown("touch"));
    assertEquals(fine.loads(), 1);
    await fine.glue.load();
    assertEquals(fine.layer.children.length, 1);
  } finally {
    fine.glue.dispose();
    fine.game.stop();
  }
});

Deno.test("touchControls off: never loads; a Look Zone tap emits touchTapped", async () => {
  const off = setup({ touchControls: "off" });
  off.canvas.dispatch("pointerdown", touchDown("touch"));
  assertEquals(off.loads(), 0);
  off.glue.dispose();
  off.game.stop();

  const t = setup({ touchControls: "on" });
  try {
    await t.glue.load();
    const taps = capture(t.game, "touchTapped");
    t.canvas.dispatch("pointerdown", touchDown("touch"));
    t.canvas.dispatch("pointerup", { ...touchDown("touch"), timeStamp: 50 });
    assertEquals(taps.poll(), [{ x: 600, y: 250, entity: null }]);
  } finally {
    t.glue.dispose();
    t.game.stop();
  }
});

Deno.test("edit: editing mode reports selections and drags until end()", async () => {
  const t = setup({ touchControls: "on" });
  try {
    const picked: string[] = [];
    const moved: [string, number, number][] = [];
    const session = await t.glue.edit({
      onSelect: (id) => picked.push(id),
      onEdit: (id, x, y) => moved.push([id, x, y]),
    });
    assert(session !== null);
    const button = t.layer.find("data-toy-control", "buttonA") as FakeElement;
    button.dispatch("pointerdown", { ...touchDown("mouse"), clientX: 500, clientY: 350 });
    button.dispatch("pointerup", { ...touchDown("mouse"), clientX: 500, clientY: 350 });
    assertEquals(picked, ["buttonA"]);
    assertEquals(moved, [["buttonA", 0.5, 0.5]]);
    session.end();
    assert(!t.layer.find("data-toyart-touch-controls")!.hasAttribute("data-toy-editing"));
  } finally {
    t.glue.dispose();
    t.game.stop();
  }
});

Deno.test("loading the runtime mounts the touch style sheet once; dispose removes it", async () => {
  const game = kitGame([], { input: { touchControls: "on" } });
  const styles: { attribute: string; removed: boolean }[] = [];
  const root = {
    querySelector: () => (styles.some((style) => !style.removed) ? {} : null),
    append: () => {},
  };
  const document = {
    createElement: () => {
      const style = {
        attribute: "",
        removed: false,
        textContent: "",
        setAttribute: (name: string) => void (style.attribute = name),
        remove: () => void (style.removed = true),
      };
      styles.push(style);
      return style;
    },
  };
  const glue = installTouchGlue({
    world: game.world,
    canvas: new FakeCanvas() as unknown as HTMLElement,
    layer: fakeOverlay() as unknown as HTMLElement,
    settings: game.settings,
    ui: {
      localization: game.ui.localization,
      document: document as unknown as Document,
      layer: () => ({ parentElement: root }) as unknown as HTMLElement,
    },
    renderer: { pick: () => null },
    haptics: null,
    isTouchDevice: false,
  });
  try {
    await glue.load();
    assertEquals(styles.map((style) => style.attribute), ["data-toyart-touch"]);
  } finally {
    glue.dispose();
    game.stop();
  }
  assertEquals(styles[0].removed, true);
});
