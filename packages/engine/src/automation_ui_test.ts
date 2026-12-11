/**
 * The M05 automation members (§16.4) on a headless Game with the fake document: the `ui()`
 * snapshot (Screens, contexts, the focused element's Screen, id, key, role and text, locale,
 * device, theme), `setLocale`, `glyph`, `bindings`, `rebind` with conflicts as JSON, reset and
 * presets, settings, `boundWrites`, `popScreen` and `runCommand`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { setLogLevel } from "@toyart/core";
import { choiceStepper, defineScreen, type UiElement } from "@toyart/ui";
import { createTestUi } from "../../ui/src/testing/ui_test_kit.ts";
import type { FakeUiElement } from "../../ui/src/testing/fake_dom.ts";

setLogLevel("physics", "error"); // un-started test Games warn TAE6001 on every Tick

/** A modal Screen with a titled list: a Resume button and a Language Choice Stepper. */
const menu = defineScreen({
  name: "test.menu",
  doc: "Automation test menu.",
  mount(host) {
    const document = host.ui.document!;
    const title = document.createElement("h1");
    title.setAttribute("data-toy-text", "engine.dev.title");
    title.setAttribute("data-toy-screen-title", "");
    const list = document.createElement("ul");
    const resume = document.createElement("button");
    resume.id = "resume";
    resume.setAttribute("data-toy-text", "engine.dev.resume");
    const stepper = choiceStepper(host.ui, {
      labelKey: "engine.dev.locale",
      choices: [{ value: "en", key: "engine.dev.locale" }, {
        value: "de",
        key: "engine.dev.locale",
      }],
      value: () => host.ui.localization.locale,
      onChange: (locale) => host.ui.localization.setLocale(locale),
    });
    for (const child of [resume, stepper.element as UiElement]) {
      const item = document.createElement("li");
      item.append(child);
      list.append(item);
    }
    host.element.append(title, list);
    host.focusGroup(list);
  },
});

Deno.test("ui() reports Screens, contexts and the focused element; popScreen closes", async () => {
  const { game, ui, document } = createTestUi();
  try {
    const automation = await game.loadAutomation();
    assertEquals(automation.ui().screens, []);
    assertEquals(automation.ui().focused, null, "nothing in the Overlay is focused");
    document!.body.focus(); // focus on the page body lets a Screen take it
    ui.screens.push(menu);
    game.step(0);
    const snapshot = automation.ui();
    assertEquals(snapshot.screens, ["test.menu"]);
    assertEquals(snapshot.contexts, ["gameplay", "menu"]);
    assertEquals(snapshot.focused, {
      screen: "test.menu",
      id: "resume",
      key: "engine.dev.resume",
      role: "button",
      text: "Resume",
    });
    const slider = document!.querySelectorAll("[role=slider]")[0] as FakeUiElement;
    slider.focus();
    const focused = automation.ui().focused!;
    assertEquals(focused.role, "slider");
    assertEquals(focused.key, "engine.dev.locale", "a Choice Stepper reports its label's key");
    assertEquals(snapshot.device, "keyboardMouse");
    assertEquals(snapshot.theme, "style");
    assert(snapshot.locales.includes("de"));
    assert(snapshot.flushes >= 1);

    automation.popScreen();
    game.step(0);
    assertEquals(automation.ui().screens, []);
    assertEquals(automation.ui().contexts, ["gameplay"]);
  } finally {
    game.stop();
  }
});

Deno.test("setLocale, glyph and bindings answer as JSON", async () => {
  const { game } = createTestUi();
  try {
    const automation = await game.loadAutomation();
    automation.setLocale("de");
    assertEquals(automation.ui().locale, "de");
    assertEquals(automation.glyph("jump"), {
      device: "keyboardMouse",
      control: "Space",
      label: game.ui.glyphs.label("Space"),
    });
    const bindings = automation.bindings();
    assertEquals(bindings.jump.includes("Space"), true);
    assertEquals(bindings.move.includes("WASD"), true);
  } finally {
    game.stop();
  }
});

Deno.test("rebind reports conflicts as data, persists through settings and resets", async () => {
  const { game } = createTestUi();
  try {
    const automation = await game.loadAutomation();
    const refused = automation.rebind("jump", "KeyE");
    assertEquals(refused.applied, false);
    assertEquals(refused.conflicts, [{
      kind: "binding",
      control: "KeyE",
      target: "interact",
      context: "gameplay",
      reservedBy: null,
    }]);
    assertEquals(automation.rebind("jump", "KeyK"), { applied: true, conflicts: [] });
    assertEquals(automation.bindings().jump[0], "KeyK");
    const stored = automation.settings() as { input: { bindings: Record<string, string[]> } };
    assertEquals(stored.input.bindings.jump[0], "KeyK", "write-back reached the settings");
    automation.resetBindings("jump");
    assertEquals(automation.bindings().jump[0], "Space");
    automation.applyBindingPreset("keyboardLeftHand");
    automation.updateSettings({ theme: "storybook" });
    assertEquals(automation.ui().theme, "storybook");
  } finally {
    game.stop();
  }
});

Deno.test("boundWrites counts a labelled Bound's watcher calls; runCommand runs a Console Command", async () => {
  const { game, ui } = createTestUi();
  try {
    const automation = await game.loadAutomation();
    const bound = ui.bind((world) => world.resource("time").frame, { label: "test.frame" });
    bound.watch(() => {});
    for (let frame = 0; frame < 3; frame++) game.step(0);
    assertEquals(automation.boundWrites("test.frame"), 3);
    assertEquals(automation.boundWrites("unknown"), 0);
    const result = await automation.runCommand("timeScale 0.5");
    assertEquals(result.ok, true);
    assertEquals(automation.state().timeScale, 0.5);
    const failed = await automation.runCommand("spwan");
    assertEquals(failed.ok, false);
    assertEquals(failed.error?.code, "TAE9016");
  } finally {
    game.stop();
  }
});

Deno.test("ui.holdStill takes one frame loop hold for a capture and releases it (M22 §19.1)", async () => {
  const { game } = createTestUi();
  try {
    const automation = await game.loadAutomation();
    automation.ui.holdStill(true); // headless: no loop, nothing to hold
    automation.ui.holdStill(false);
    const calls: string[] = [];
    Object.assign(game, {
      frameRate: {
        holdStill() {
          calls.push("hold");
          return () => calls.push("release");
        },
      },
    });
    automation.ui.holdStill(true);
    automation.ui.holdStill(true);
    assertEquals(calls, ["hold"], "holding twice keeps one hold");
    automation.ui.holdStill(false);
    automation.ui.holdStill(false);
    assertEquals(calls, ["hold", "release"]);
  } finally {
    game.stop();
  }
});
