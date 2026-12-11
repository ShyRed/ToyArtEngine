/**
 * The UI Theme writer (UI-09, M05 contract §6.2): a still style writes every variable once and then
 * nothing; the written values equal `themeVariables` of the active preset; a Style Transition
 * writes each changing variable at most once per Frame and ends on the target's values; colours
 * lerp from `previousVector` to `vector` by `time.alpha`; a pinned preset (`setSource`) ignores the
 * world's style; `readableFont` swaps the fonts and bumps spacing and the text floor; `version`
 * counts Frames that changed a variable.
 *
 * @module
 */

import { assert, assertEquals, assertNotEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { dioramaPreset, storybookPreset } from "@toyart/style";
import { createTheme } from "./theme_writer.ts";
import { themeVariables, UI_THEME_VARIABLES } from "./theme_variables.ts";
import { type UiPartDeps, uiRuntimeInternal } from "../ui_runtime.ts";
import { advanceFrames, createTestUi } from "../testing/ui_test_kit.ts";
import type { FakeUiElement } from "../testing/fake_dom.ts";

/** Records every setProperty call on the root, per flush. */
function spyRoot(root: FakeUiElement): { names: string[]; values(): Record<string, string> } {
  const names: string[] = [];
  const original = root.style.setProperty;
  (root.style as { setProperty: typeof original }).setProperty = (name, value) => {
    names.push(name);
    original(name, value);
  };
  return {
    names,
    values: () =>
      Object.fromEntries(
        UI_THEME_VARIABLES.map((name) => [name, root.style.getPropertyValue(name)]),
      ),
  };
}

function setup() {
  const test = createTestUi();
  test.game.style.set("diorama");
  const root = test.document!.querySelectorAll("[data-toyart-overlay]")[0];
  const spy = spyRoot(root);
  const flush = () => uiRuntimeInternal(test.ui).flushFrame();
  return { ...test, root, spy, flush };
}

Deno.test("a still style writes every variable once, equal to themeVariables, then nothing", async () => {
  const { game, ui, spy, flush } = setup();
  try {
    await game.start();
    flush();
    // M18 §13.3: the Text Scale is written once too.
    assertEquals([...spy.names].sort(), [...UI_THEME_VARIABLES, "--toy-text-scale"].sort());
    assertEquals(spy.values(), themeVariables(dioramaPreset.ui));
    const version = ui.theme.version;
    spy.names.length = 0;
    flush();
    game.step(3);
    advanceFrames(game, 3);
    assertEquals(spy.names, [], "a still style writes nothing");
    assertEquals(ui.theme.version, version);
  } finally {
    game.stop();
  }
});

Deno.test("a Style Transition writes each changing variable at most once per Frame and ends on the target", async () => {
  const { game, ui, spy, flush } = setup();
  try {
    await game.start();
    flush();
    game.style.transition("storybook", { durationS: 0.5 });
    let changedFrames = 0;
    for (let frame = 0; frame < 60; frame++) {
      spy.names.length = 0;
      game.advance(1 / 30);
      const counts = new Map<string, number>();
      for (const name of spy.names) counts.set(name, (counts.get(name) ?? 0) + 1);
      for (const [name, count] of counts) assertEquals(count, 1, `${name} in frame ${frame}`);
      if (spy.names.includes("--toy-p-primary")) changedFrames++;
    }
    assert(changedFrames > 3, `primary changed over several Frames (${changedFrames})`);
    const target = themeVariables(storybookPreset.ui);
    const values = spy.values();
    for (const name of UI_THEME_VARIABLES) {
      if (name.startsWith("--toy-p-font")) continue; // the preset's fonts are discrete (ADR 0033)
      assertEquals(values[name], target[name], name);
    }
    assert(ui.theme.version > 3);
  } finally {
    game.stop();
  }
});

Deno.test("colours lerp from previousVector to vector by the Frame alpha", async () => {
  const { game, root } = setup();
  try {
    await game.start();
    game.style.transition("storybook", { durationS: 0.2 });
    game.step(5); // mid-transition: previousVector and vector differ by a Tick of it
    const theme = createTheme({
      style: game.style,
      overlay: { root },
    } as unknown as UiPartDeps);
    const at = (alpha: number) => {
      theme.evaluate!({ realDelta: 0, alpha });
      theme.write!();
      return root.style.getPropertyValue("--toy-p-primary");
    };
    const start = at(0);
    const end = at(1);
    const middle = at(0.5);
    assertNotEquals(start, end);
    assert(middle !== start && middle !== end, `${start} ${middle} ${end}`);
  } finally {
    game.stop();
  }
});

Deno.test("setSource pins the UI Theme to a preset; 'style' follows the world again; unknown throws TAE4003", () => {
  const { game, ui, spy, flush } = setup();
  try {
    flush();
    assert(ui.theme.isKnownSource("storybook") && ui.theme.isKnownSource("style"));
    assert(!ui.theme.isKnownSource("nope"));
    ui.theme.setSource("storybook");
    assertEquals(ui.theme.source, "storybook");
    flush();
    assertEquals(spy.values(), themeVariables(storybookPreset.ui));
    ui.theme.setSource("style");
    flush();
    assertEquals(spy.values(), themeVariables(dioramaPreset.ui));
    const error = assertThrows(() => ui.theme.setSource("nope"));
    assert(isToyArtError(error) && error.code === "TAE4003");
    assertEquals(ui.theme.source, "style");
  } finally {
    game.stop();
  }
});

Deno.test("readableFont swaps both fonts for --toy-font-readable, spaces letters and grows the text floor", () => {
  const { game, ui, spy, flush } = setup();
  try {
    flush();
    ui.theme.readableFont = true;
    spy.names.length = 0;
    flush();
    const on = spy.values();
    assertEquals(on["--toy-p-font-display"], "var(--toy-font-readable)");
    assertEquals(on["--toy-p-font-body"], "var(--toy-font-readable)");
    assertEquals(on["--toy-p-letter-spacing"], "0.02em");
    assertEquals(on["--toy-p-text-boost"], "2px");
    assertEquals(spy.names.length, 4, "only the four affected variables");
    ui.theme.readableFont = false;
    flush();
    assertEquals(spy.values(), themeVariables(dioramaPreset.ui));
  } finally {
    game.stop();
  }
});
