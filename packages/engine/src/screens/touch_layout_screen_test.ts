/**
 * The touch layout Screen (M18 contract §12.4): without touch controls it says so and offers
 * Done; with them it shows the layout in editing mode, writes one settings update per change
 * (position from a drag, size, opacity, mirror), Reset clears this Perspective, and closing ends
 * editing mode.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { FakeCanvas, type FakeElement, fakeOverlay } from "../../../input/src/testing/fakes.ts";
import { FakeUiDocument } from "../../../ui/src/testing/fake_dom.ts";
import { createGame } from "../create_game.ts";
import { installTouchGlue } from "../touch/touch_lazy.ts";
import { createScreensTest } from "./screens_test_kit.ts";
import {
  overrideCentre,
  resetPerspective,
  withControlChange,
} from "./touch_layout/touch_layout_edits.ts";

const NAME = "engine.menu.touchLayout";

/** Lets the lazy imports settle (the view, then the touch runtime). */
async function settle(test: ReturnType<typeof createScreensTest>, rounds = 4): Promise<void> {
  for (let round = 0; round < rounds; round++) await test.settle();
}

Deno.test("without touch controls the Screen says so; Done closes it", async () => {
  using test = createScreensTest({ net: false });
  test.screens.open(NAME);
  await settle(test);
  const root = test.root(NAME);
  assert(root.querySelector('[data-toy-text="engine.menu.touchLayout.unavailable"]') !== null);
  test.click(NAME, '[data-toy-text="engine.menu.touchLayout.done"]');
  await test.settle();
  assertEquals(test.game.ui.screens.names, []);
});

Deno.test("with touch controls: drag, size, mirror and Reset write settings; closing ends editing", async () => {
  const document = new FakeUiDocument();
  const game = createGame({ headless: true, ui: { document }, input: { touchControls: "on" } });
  using test = createScreensTest({ net: false, game: { game, document } });
  const layer = fakeOverlay();
  const glue = installTouchGlue({
    world: game.world,
    canvas: new FakeCanvas() as unknown as HTMLElement,
    layer: layer as unknown as HTMLElement,
    settings: game.settings,
    ui: game.ui,
    renderer: null,
    haptics: null,
    isTouchDevice: false,
    load: () => import("@toyart/input/touch"),
  });
  try {
    await glue.load();
    test.screens.open(NAME);
    await settle(test);
    const controls = layer.find("data-toyart-touch-controls")!;
    assert(controls.hasAttribute("data-toy-editing"), "editing mode while open");

    const button = layer.find("data-toy-control", "buttonA") as FakeElement;
    const press = { pointerType: "touch", pointerId: 3, timeStamp: 0 };
    button.dispatch("pointerdown", { ...press, clientX: 500, clientY: 350 });
    button.dispatch("pointerup", { ...press, clientX: 500, clientY: 350 });
    const moved = game.settings.value.input.touchLayout.controls["full3d/buttonA"];
    assertEquals([moved?.x, moved?.y, moved?.scale], [0.5, 0.5, 1], "the drag wrote its end");

    const size = test.root(NAME).querySelector(
      '[data-toy-text="engine.menu.touchLayout.size"]',
    )!.parentElement!;
    size.querySelector('[role="slider"]')!.dispatch("keydown", { key: "End" });
    test.frame();
    assertEquals(game.settings.value.input.touchLayout.controls["full3d/buttonA"]?.scale, 1.5);

    const mirror = test.root(NAME).querySelector(
      '[data-toy-text="engine.menu.touchLayout.mirror"]',
    )!.parentElement!;
    mirror.click();
    test.frame();
    assertEquals(game.settings.value.input.touchLayout.mirrored, true);
    assertEquals(glue.runtime?.layout.mirrored, true, "the runtime re-laid the controls");

    test.click(NAME, '[data-toy-text="engine.menu.touchLayout.reset"]');
    assertEquals(game.settings.value.input.touchLayout.controls, {});
    assertEquals(game.settings.value.input.touchLayout.mirrored, false);

    test.click(NAME, '[data-toy-text="engine.menu.touchLayout.done"]');
    await test.settle();
    assertEquals(test.game.ui.screens.names, []);
    const after = layer.find("data-toyart-touch-controls")!;
    assert(!after.hasAttribute("data-toy-editing"), "Done ends editing mode");
  } finally {
    glue.dispose();
  }
});

Deno.test("edits: overrides start where a control is, snap and clamp; Reset keeps other Perspectives", () => {
  const settings = { mirrored: true, scale: 1, opacity: 0.7, controls: {} };
  const zone = {
    id: "look",
    key: "full3d/look",
    kind: "lookZone",
    x: 0.5,
    y: 0,
    width: 0.5,
    height: 1,
  } as unknown as Parameters<typeof overrideCentre>[0];
  assertEquals(overrideCentre(zone, false), { x: 0.75, y: 0.5 });
  assertEquals(overrideCentre(zone, true), { x: 0.25, y: 0.5 });
  const changed = withControlChange(settings, zone, { scale: 1.62, opacity: 0.13, x: -2 });
  assertEquals(changed.controls["full3d/look"], { x: 0, y: 0.5, scale: 1.5, opacity: 0.2 });
  const other = { x: 0.1, y: 0.1, scale: 1, opacity: 1 };
  const reset = resetPerspective(
    { ...changed, controls: { ...changed.controls, "sideScroller/move": other } },
    "full3d",
  );
  assertEquals(reset, {
    mirrored: false,
    scale: 1,
    opacity: 0.7,
    controls: { "sideScroller/move": other },
  });
});
