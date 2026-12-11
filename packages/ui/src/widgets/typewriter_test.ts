/**
 * The dialogue typewriter (M22 §15.1): graphemes at TYPEWRITER_CPS over real time, skip, the whole
 * line at once under reduced motion and on Frames without real time, the full line in an
 * `aria-live` region from the start with the typed text `aria-hidden`; and the dialogue box built
 * on it: portrait frame with the speaker's initial, plate, confirm skips then the choices appear.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createScreenTestUi } from "../screens/screen_test_support.ts";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { advanceFrames, uiModulesLoaded } from "../testing/ui_test_kit.ts";
import { PSEUDO_LOCALE } from "../localization/pseudo_locale.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { dialogBox, speakerColorValue } from "./dialog_box.ts";
import { graphemesOf, Typewriter, typewriter, TYPEWRITER_CPS } from "./typewriter.ts";

Deno.test("Typewriter reveals TYPEWRITER_CPS graphemes per second; skip and instant show all", () => {
  const writer = new Typewriter(graphemesOf("Hello there, friend! 👋🏽", "en"));
  assertEquals(writer.graphemes.at(-1), "👋🏽", "an emoji with a skin tone is one grapheme");
  assertEquals(writer.step(0.1, false), Math.floor(0.1 * TYPEWRITER_CPS));
  assertEquals(writer.step(0.1, false), Math.floor(0.2 * TYPEWRITER_CPS));
  assertEquals(writer.done, false);
  assertEquals(writer.skip(), writer.graphemes.length);
  assert(writer.done);
  const instant = new Typewriter(graphemesOf("Hi", "en"));
  assertEquals(instant.step(0.01, true), 2);
  assertEquals(new Typewriter(graphemesOf("Hi", "en"), 0).done, true, "0 cps shows at once");
});

function start() {
  const test = createScreenTestUi();
  const container = test.document.createElement("div");
  test.ui.mount("bottom", container);
  return { ...test, container: container as unknown as FakeUiElement };
}

Deno.test("a typewriter types over real time with the whole line in an aria-live region", () => {
  const test = start();
  try {
    const { ui, game, container } = test;
    let done = 0;
    const line = typewriter(ui, { text: "Reach the exit", onDone: () => done++ });
    container.append(line.element);
    advanceFrames(game, 1, 0.1);
    const element = line.element as FakeUiElement;
    const live = element.querySelector('[aria-live="polite"]')!;
    assertEquals(live.textContent, "Reach the exit", "the full line from the start");
    const typed = element.querySelector(".toy-typewriter__typed")!;
    assertEquals(typed.getAttribute("aria-hidden"), "true");
    const rest = element.querySelector(".toy-typewriter__rest")!;
    const shown = typed.textContent!.slice(0, typed.textContent!.length - rest.textContent!.length);
    assertEquals(shown, "Reach".slice(0, Math.floor(0.1 * TYPEWRITER_CPS)));
    assertEquals(typed.textContent, "Reach the exit", "the rest is laid out, invisible");
    assertEquals(done, 0);
    line.skip();
    advanceFrames(game, 1, 0.1);
    assertEquals(rest.textContent, "");
    assertEquals(done, 1);
    assertEquals(element.getAttribute("data-toy-typed"), "true");
    line.dispose();
  } finally {
    test.game.stop();
  }
});

Deno.test("reduced motion and Frames without real time show the line at once", () => {
  const test = start();
  try {
    const { ui, game } = test;
    const stepped = typewriter(ui, { text: "Hello" });
    game.step(1);
    assert(stepped.done, "a headless step has no real time");
    uiRuntimeInternal(ui).setReduceMotion(true);
    const reduced = typewriter(ui, { text: "Hello" });
    assert(reduced.done, "done when created");
    assertEquals(
      (reduced.element as FakeUiElement).querySelector(".toy-typewriter__rest")!.textContent,
      "",
    );
    stepped.dispose();
    reduced.dispose();
  } finally {
    test.game.stop();
  }
});

Deno.test("a dialogue box: initial, plate, confirm skips the line, then the choices appear", () => {
  const test = start();
  try {
    const { ui, game, container } = test;
    const chosen: string[] = [];
    let shownList: unknown = null;
    const box = dialogBox(ui, container as never, {
      speakerKey: "menu.language",
      textKey: "goal.exit",
      portrait: "",
      speakerColor: "accent",
      choices: [{ id: "yes", textKey: "engine.dialog.yes" }, {
        id: "no",
        textKey: "engine.dialog.no",
      }],
      choose: (id) => chosen.push(id),
      choicesShown: (list) => shownList = list,
    });
    advanceFrames(game, 1, 0.05);
    assertEquals(
      container.style.getPropertyValue("--toy-dialog-speaker"),
      "var(--toy-color-accent)",
    );
    const frame = container.querySelector(".toy-dialog__portrait")!;
    assertEquals(frame.getAttribute("data-toy-portrait"), "initial");
    assertEquals(frame.querySelector(".toy-dialog__initial")!.textContent, "L");
    assertEquals(container.querySelector(".toy-dialog__plate")!.textContent, "Language");
    assert(box.typing);
    assertEquals(box.line.hasAttribute("data-toy-focusable"), true);
    assertEquals(container.querySelector("button"), null, "no choices while typing");
    container.dispatch("click");
    advanceFrames(game, 1, 0.05);
    assertEquals(box.typing, false);
    assertEquals(box.confirm(), false, "the next confirm belongs to the choices");
    const buttons = container.querySelectorAll("button");
    assertEquals(buttons.map((button) => button.getAttribute("data-toy-action")), ["yes", "no"]);
    assert(shownList !== null);
    assertEquals(box.line.hasAttribute("data-toy-focusable"), false);
    buttons[1].dispatch("click");
    assertEquals(chosen, ["no"]);
    box.dispose();
  } finally {
    test.game.stop();
  }
});

Deno.test("a portrait URL shows the image over the initial; speakerColor takes full token names", () => {
  const test = start();
  try {
    const { ui, container } = test;
    const box = dialogBox(ui, container as never, {
      speakerKey: "menu.language",
      textKey: "goal.exit",
      portrait: "blob:face",
      choices: [],
      choose: () => {},
    });
    const frame = container.querySelector(".toy-dialog__portrait")!;
    assertEquals(frame.getAttribute("data-toy-portrait"), "image");
    assertEquals(frame.querySelector("img")!.getAttribute("src"), "blob:face");
    assertEquals(frame.querySelector("img")!.getAttribute("alt"), "");
    assertEquals(speakerColorValue("--toy-color-danger"), "var(--toy-color-danger)");
    const sheets = test.document.body!.querySelectorAll('style[data-toyart-css="dialogue"]');
    assertEquals(sheets.length, 1);
    box.dispose();
  } finally {
    test.game.stop();
  }
});

Deno.test("the portrait initial is the name's first letter, not the Pseudo-locale's bracket", async () => {
  const test = start();
  try {
    const { ui, container } = test;
    ui.localization.setLocale(PSEUDO_LOCALE);
    await uiModulesLoaded(ui);
    dialogBox(ui, container as never, {
      speakerKey: "menu.language",
      textKey: "goal.exit",
      portrait: "",
      choices: [],
      choose: () => {},
    });
    const initial = container.querySelector(".toy-dialog__initial")!.textContent!;
    assert(ui.localization.t("menu.language").startsWith("⟦"));
    assertEquals(
      initial,
      ui.localization.t("menu.language").charAt(1).toLocaleUpperCase(PSEUDO_LOCALE),
    );
  } finally {
    test.game.stop();
  }
});
