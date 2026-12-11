/**
 * HUD kit v2 (UI-23, M22 contract §14) on the fake document: the plate and `<toy-icon>` of the
 * `icon` option on every widget, the HUD style sheet mounted once, the counter's count-up over real
 * time (at once under reduced motion), pulse and pickup bump, hearts shaking on damage, the bar's
 * `--toy-hud-fill` on its fill, and the compact variant at Text Scale 2 on a touch device.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { definePlugin, defineResource } from "@toyart/core";
import { createScreenTestUi } from "../../screens/screen_test_support.ts";
import type { FakeUiElement } from "../../testing/fake_dom.ts";
import { advanceFrames, uiModulesLoaded } from "../../testing/ui_test_kit.ts";
import { uiRuntimeInternal } from "../../ui_runtime.ts";
import { hudBar } from "./hud_bar.ts";
import { hudCounter } from "./hud_counter.ts";
import { HUD_CSS } from "./hud_css.ts";
import { hudHearts } from "./hud_hearts.ts";
import { hudMinimap } from "./hud_minimap.ts";
import { HUD_COUNT_UP_S } from "./hud_motion.ts";
import { hudObjective } from "./hud_objective.ts";
import { hudTimer } from "./hud_timer.ts";

declare module "@toyart/engine" {
  interface ResourceTypes {
    hudV2State: { count: number; health: number; fill: number };
  }
}

const statePlugin = definePlugin({
  name: "hudV2State",
  resources: [
    defineResource("hudV2State", {
      doc: "Test HUD values.",
      create: () => ({ count: 0, health: 3, fill: 0.5 }),
    }),
  ],
});

function start() {
  const test = createScreenTestUi({ plugins: [statePlugin] });
  const state = test.game.world.resource("hudV2State");
  return { ...test, state };
}

Deno.test("every HUD widget sits on a plate and shows its icon first; the sheet mounts once", async () => {
  const test = start();
  try {
    const { ui, state } = test;
    const widgets = [
      hudCounter(ui, { key: "hud.gears", count: () => state.count, icon: "coins" }),
      hudHearts(ui, { value: () => state.health, max: () => 3, icon: "heart" }),
      hudTimer(ui, { seconds: () => 5, labelKey: "hud.time", icon: "clock" }),
      hudObjective(ui, { key: () => "goal.exit", icon: "flag" }),
      hudMinimap(ui, { icon: "map" }),
      hudBar(ui, { value: () => state.fill, labelKey: "hud.health", icon: "activity" }),
    ];
    for (const widget of widgets) ui.mount("top-left", widget.element);
    test.game.step(1);
    for (const widget of widgets) {
      const element = widget.element as FakeUiElement;
      assert(element.classList.contains("toy-hud__plate"), String(element.getAttribute("class")));
      const icon = element.children[0] as FakeUiElement;
      assertEquals(icon.tagName.toLowerCase(), "toy-icon");
      assertEquals(icon.getAttribute("aria-hidden"), "true");
      assert(icon.classList.contains("toy-hud__icon"));
    }
    assertEquals(
      (widgets[0].element as FakeUiElement).children[0].getAttribute("name"),
      "coins",
    );
    const sheets = test.document.body!.querySelectorAll('style[data-toyart-css="hud"]');
    assertEquals(sheets.length, 1, "one HUD sheet for six widgets");
    // M22 §2.3: the sheet's text loads on demand; until then its rule hides the plates.
    assert(sheets[0].textContent!.includes("visibility: hidden"), sheets[0].textContent!);
    await uiModulesLoaded(ui);
    assertEquals(sheets[0].textContent, HUD_CSS);
    for (const widget of widgets) widget.dispose();
  } finally {
    test.game.stop();
  }
});

Deno.test("a counter counts up over HUD_COUNT_UP_S of real time, pulses and bumps its icon", () => {
  const test = start();
  try {
    const { ui, state, game } = test;
    const counter = hudCounter(ui, { key: "hud.gears", count: () => state.count, icon: "coins" });
    ui.mount("top-left", counter.element);
    advanceFrames(game, 2);
    const element = counter.element as FakeUiElement;
    const value = element.querySelector(".toy-counter__value")!;
    const icon = element.querySelector(".toy-hud__icon")!;
    assertEquals(value.textContent, "0 gears");
    state.count = 10;
    advanceFrames(game, 1, 0.05);
    const early = Number.parseInt(value.textContent ?? "", 10);
    assert(early > 0 && early < 10, `counting: ${value.textContent}`);
    assertEquals(value.getAttribute("data-toy-motion"), "pulse-a");
    assertEquals(icon.getAttribute("data-toy-motion"), "bump-a", "a rise bumps the icon");
    advanceFrames(game, Math.ceil(HUD_COUNT_UP_S / 0.05) + 1, 0.05);
    assertEquals(value.textContent, "10 gears");
    state.count = 4;
    advanceFrames(game, 1, 0.05);
    assertEquals(value.getAttribute("data-toy-motion"), "pulse-b");
    assertEquals(icon.getAttribute("data-toy-motion"), "bump-a", "a drop does not bump");
    uiRuntimeInternal(ui).setReduceMotion(true);
    state.count = 20;
    advanceFrames(game, 1, 0.05);
    assertEquals(value.textContent, "20 gears", "reduced motion shows the new value at once");
    counter.dispose();
  } finally {
    test.game.stop();
  }
});

Deno.test("hearts shake when health drops and pulse when it rises", () => {
  const test = start();
  try {
    const { ui, state, game } = test;
    const hearts = hudHearts(ui, { value: () => state.health, max: () => 3 });
    ui.mount("top-left", hearts.element);
    game.step(1);
    const element = hearts.element as FakeUiElement;
    assertEquals(element.getAttribute("data-toy-motion"), null, "the first value is still");
    state.health = 2;
    game.step(1);
    assertEquals(element.getAttribute("data-toy-motion"), "shake-a");
    state.health = 3;
    game.step(1);
    assertEquals(element.getAttribute("data-toy-motion"), "pulse-b");
    hearts.dispose();
  } finally {
    test.game.stop();
  }
});

Deno.test("a bar writes --toy-hud-fill on its fill and keeps --toy-bar-value", () => {
  const test = start();
  try {
    const { ui, state, game } = test;
    const bar = hudBar(ui, { value: () => state.fill, labelKey: "hud.health" });
    ui.mount("top-left", bar.element);
    game.step(1);
    const element = bar.element as FakeUiElement;
    const fill = element.querySelector(".toy-bar__fill")!;
    assertEquals(fill.style.getPropertyValue("--toy-hud-fill"), "0.5");
    assertEquals(element.style.getPropertyValue("--toy-bar-value"), "0.5");
    assertEquals(element.getAttribute("role"), "meter", "without an icon the bar is the root");
    bar.dispose();
  } finally {
    test.game.stop();
  }
});

Deno.test("text scale above 1.5 on a touch device switches HUD widgets to compact", () => {
  const test = start();
  try {
    const { ui, state, game } = test;
    const counter = hudCounter(ui, { key: "hud.gears", count: () => state.count, icon: "coins" });
    ui.mount("top-left", counter.element);
    state.count = 7;
    game.step(1);
    const element = counter.element as FakeUiElement;
    assertEquals(element.getAttribute("data-toy-compact"), null);
    ui.theme.textScale = 2;
    const root = ui.layer("hud")!.parentElement!;
    root.setAttribute("data-toy-device", "touch");
    game.step(1);
    assertEquals(element.getAttribute("data-toy-compact"), "true");
    assertEquals(element.querySelector(".toy-hud__compact-value")!.textContent, "7");
    ui.theme.textScale = 1.5;
    game.step(1);
    assertEquals(element.getAttribute("data-toy-compact"), null);
    counter.dispose();
  } finally {
    test.game.stop();
  }
});

Deno.test("setReduceFlashing writes data-toy-reduce-flashing on the Overlay root", () => {
  const test = start();
  try {
    const root = test.ui.layer("hud")!.parentElement!;
    assertEquals(root.getAttribute("data-toy-reduce-flashing"), "false");
    uiRuntimeInternal(test.ui).setReduceFlashing(true);
    assertEquals(root.getAttribute("data-toy-reduce-flashing"), "true");
  } finally {
    test.game.stop();
  }
});
