/**
 * The ui Plugin's wiring (M05 contract §16.1, §16.2, §4.1): Resource, formats, Systems in their
 * phases, the headless Overlay with and without a document, one flush per Frame, and openOn.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { definePlugin, defineResource, defineSystem } from "@toyart/core";
import { defineScreen } from "./screens/define_screen.ts";
import { OVERLAY_SLOTS } from "./overlay/slot_names.ts";
import { uiRuntimeInternal } from "./ui_runtime.ts";
import { createTestUi } from "./testing/ui_test_kit.ts";
import type { FakeUiElement } from "./testing/fake_dom.ts";

declare module "@toyart/engine" {
  interface ResourceTypes {
    uiTestCounter: { value: number };
  }
}

/** A Resource incremented every Tick. */
const counterPlugin = definePlugin({
  name: "uiTestCounter",
  resources: [
    defineResource("uiTestCounter", { doc: "Test counter.", create: () => ({ value: 0 }) }),
  ],
  systems: {
    increment: defineSystem({
      phase: "tick",
      run(world) {
        world.resource("uiTestCounter").value += 1;
      },
    }),
  },
});

Deno.test("the ui Plugin registers the Resource, both formats and its Systems in their phases", () => {
  const { game, ui } = createTestUi({ document: null });
  try {
    assert(game.world.resource("ui") === ui);
    assert(game.assets.formats.has("stringTable"));
    assert(game.assets.formats.has("glyphSet"));
    const systems = game.registry.systems().filter((system) => system.name.startsWith("ui."));
    assertEquals(systems.map((system) => [system.name, system.phase]), [
      ["ui.navigation", "input"],
      ["ui.flush", "postRender"],
    ]);
  } finally {
    game.stop();
  }
});

Deno.test("headless without a document: not attached, mounts are no-ops, slots are null", () => {
  const { game, ui } = createTestUi({ document: null });
  try {
    assertEquals([ui.attached, ui.document, ui.slot("top-left")], [false, null, null]);
    const unmount = ui.mount("top-left", { isConnected: false, parentElement: null });
    unmount();
    unmount();
  } finally {
    game.stop();
  }
});

Deno.test("headless with a fake document: the Overlay structure exists from createGame on", () => {
  const { game, ui, document } = createTestUi();
  try {
    assert(ui.attached);
    const root = document!.querySelectorAll("[data-toyart-overlay]")[0];
    assertEquals(
      root.children.map((child) => child.getAttribute("data-toy-layer") ?? child.tagName),
      ["STYLE", "world", "hud", "touch", "fade", "modal", "toast", "dev", "editor"],
    );
    for (const slot of OVERLAY_SLOTS) assert(ui.slot(slot) !== null, slot);
    const node = document!.createElement("span");
    const unmount = ui.mount("top-right", node);
    assert((ui.slot("top-right") as FakeUiElement).contains(node));
    unmount();
    assertEquals(node.isConnected, false);
  } finally {
    game.stop();
  }
});

Deno.test("a Bound text writer writes once per Frame although its value changes every Tick", async () => {
  const { game, ui, document } = createTestUi({ plugins: [counterPlugin] });
  try {
    await game.start();
    const text = document!.createTextNode("");
    ui.text(text, (world) => world.resource("uiTestCounter").value, { label: "counter" });
    const still = document!.createTextNode("");
    ui.text(still, () => "fixed");
    for (let frame = 0; frame < 20; frame++) game.step(3);
    assertEquals(text.writes, 20);
    assertEquals(text.data, "60");
    assertEquals(still.writes, 1, "the immediate first render only");
    assertEquals(uiRuntimeInternal(ui).boundWrites("counter"), 20);
    assertEquals(ui.flushes, 20);
  } finally {
    game.stop();
  }
});

Deno.test("openOn pushes the Screen on a pressed edge and the Screen pushes the menu context", async () => {
  const { game, ui } = createTestUi();
  try {
    await game.start();
    const pause = defineScreen({ name: "pause", doc: "Test pause.", holdTicks: true, mount() {} });
    ui.screens.openOn("pause", pause);
    game.input.press("pause", { ticks: 1 });
    game.step(1); // the injection starts at the next latch
    game.step(1);
    assertEquals(ui.screens.names, ["pause"]);
    assertEquals(game.input.contexts.stack, ["gameplay", "menu"]);
    assert(game.time.holds.includes("ui.screen:pause"));
    ui.screens.pop();
    assertEquals([ui.screens.names, game.input.contexts.stack], [[], ["gameplay"]]);
  } finally {
    game.stop();
  }
});
