/**
 * `hudCounter` (UI-05, M05 contract §12.3, exit criterion 1): the structure without a live
 * region, one text write per Frame even when the count changes every Tick, nothing written while
 * unchanged, the `label` reaching the Bound (automation `boundWrites`), plural text with `{max}`,
 * a locale switch, `announce: "settled"` after 1 s of real time, and TAE9403 headless.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { definePlugin, defineResource, defineSystem } from "@toyart/core";
import type { FakeUiElement, FakeUiText } from "../../testing/fake_dom.ts";
import { advanceFrames, createTestUi } from "../../testing/ui_test_kit.ts";
import { uiRuntimeInternal } from "../../ui_runtime.ts";
import { createScreenTestUi } from "../../screens/screen_test_support.ts";
import { hudCounter } from "./hud_counter.ts";

declare module "@toyart/engine" {
  interface ResourceTypes {
    hudTestParts: { count: number; running: boolean };
  }
}

/** A part count that grows every Tick while `running`. */
const partsPlugin = definePlugin({
  name: "hudTestParts",
  resources: [
    defineResource("hudTestParts", {
      doc: "Test part count.",
      create: () => ({ count: 0, running: true }),
    }),
  ],
  systems: {
    grow: defineSystem({
      phase: "tick",
      run(world) {
        const parts = world.resource("hudTestParts");
        if (parts.running) parts.count += 1;
      },
    }),
  },
});

Deno.test("a counter that changes every Tick writes its text once per Frame; unchanged writes nothing", () => {
  const test = createScreenTestUi({ plugins: [partsPlugin] });
  try {
    const { game, ui } = test;
    const icon = test.document.createElement("svg");
    const counter = hudCounter(ui, {
      key: "hud.gears",
      count: (world) => world.resource("hudTestParts").count,
      icon,
      label: "test.gears",
    });
    ui.mount("top-left", counter.element);
    const element = counter.element as FakeUiElement;
    assert(element.classList.contains("toy-counter") && element.classList.contains("toy-panel"));
    assertEquals(element.children[0], icon, "the icon comes first");
    const value = element.querySelector(".toy-counter__value")!;
    assertEquals([element.getAttribute("role"), element.getAttribute("aria-live")], [null, null]);
    game.step(3);
    const text = value.childNodes[0] as FakeUiText;
    const before = text.writes;
    for (let frame = 0; frame < 20; frame++) game.step(3);
    assertEquals(text.writes - before, 20, "one write per Frame, never per Tick");
    assertEquals(value.textContent, `${game.world.resource("hudTestParts").count} gears`);
    game.world.resource("hudTestParts").running = false;
    game.step(3);
    const still = text.writes;
    game.step(3);
    game.step(3);
    assertEquals(text.writes, still, "an unchanged count writes nothing");
    // The label reaches the Bound: its watcher calls are the Text node's data writes plus the first
    // write, which created the Text node.
    assertEquals(uiRuntimeInternal(ui).boundWrites("test.gears"), text.writes + 1);
    counter.dispose();
  } finally {
    test.game.stop();
  }
});

Deno.test("{count} and {max} with plurals; a locale switch re-renders once", () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    let count = 1;
    const counter = hudCounter(ui, { key: "hud.parts", count: () => count, max: () => 11 });
    ui.mount("top-right", counter.element);
    game.step(1);
    const value = counter.element.querySelector(".toy-counter__value")!;
    assertEquals(value.textContent, "1 part of 11");
    count = 2;
    game.step(1);
    assertEquals(value.textContent, "2 parts of 11");
    ui.localization.setLocale("de");
    game.step(1);
    assertEquals(value.textContent, "2 Teile von 11");
  } finally {
    test.game.stop();
  }
});

Deno.test('announce: "settled" speaks the full text once after 1 s without change; "off" never', () => {
  const test = createScreenTestUi();
  try {
    const { game, ui, document } = test;
    let count = 0;
    hudCounter(ui, { key: "hud.gears", count: () => count, announce: "settled", label: "settled" });
    hudCounter(ui, { key: "hud.gears", count: () => count + 100 });
    const polite = document.querySelectorAll('[data-toy-announce="polite"]')[0];
    advanceFrames(game, 30, 0.1);
    assertEquals(polite.textContent, "", "the initial value is not announced");
    count = 3;
    game.advance(0.1);
    advanceFrames(game, 5, 0.1);
    assertEquals(polite.textContent, "", "not settled yet");
    count = 4; // a new change re-arms the timer
    advanceFrames(game, 9, 0.1);
    assertEquals(polite.textContent, "");
    advanceFrames(game, 3, 0.1);
    assertEquals(polite.textContent, "4 gears");
    const writes = polite.writes.text;
    advanceFrames(game, 30, 0.1);
    assertEquals(polite.writes.text, writes, "once per settled value");
  } finally {
    test.game.stop();
  }
});

Deno.test("TAE9403 without a document", () => {
  const test = createTestUi({ document: null });
  try {
    assertThrows(() => hudCounter(test.ui, { key: "hud.gears", count: () => 0 }), Error, "TAE9403");
  } finally {
    test.game.stop();
  }
});
