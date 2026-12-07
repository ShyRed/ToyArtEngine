/**
 * High Contrast (A11Y-08; M18 contract §13.5, §19.2): on both shipped presets the variant keeps
 * text on panel and every button label at 7:1 or more, borders and the focus ring at 4.5:1 or
 * more, an opaque near-white panel (near-black for a dark theme), no soft shadow and borders of at
 * least 3 px; `ui.theme.highContrast` loads it, writes it with `data-toy-high-contrast` and
 * restores the base values when turned off. Also the Player Colours of a Colour Vision Mode
 * (`ui.theme.colorVision`, §13.2).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { UiTokens } from "@toyart/style";
import { dioramaPreset, hexToOklab, storybookPreset } from "@toyart/style";
import { LOCAL_PLAYER_COLORS_BY_VISION } from "../local/local_player_colors_by_vision.ts";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import {
  HIGH_CONTRAST_FOCUS_RATIO,
  HIGH_CONTRAST_LABEL_RATIO,
  highContrastVariables,
} from "./high_contrast.ts";
import { contrastRatio } from "./theme_colors.ts";
import { themeVariables } from "./theme_variables.ts";

/** The theme variables of `tokens` with the High Contrast variant on top. */
function highContrast(tokens: Readonly<UiTokens>): Record<string, string> {
  const base = themeVariables(tokens);
  return { ...base, ...highContrastVariables(base) };
}

const color = (variables: Record<string, string>, key: string) => variables[`--toy-color-${key}`];

/** Every label/fill pair a button or text shows (BASE_CSS buttons, toasts, text on panels). */
const LABEL_PAIRS: readonly (readonly [string, string])[] = [
  ["text", "panel"],
  ["on-primary", "primary"],
  ["on-secondary", "secondary"],
  ["on-success", "success"],
  ["on-warning", "warning"],
  ["on-danger", "danger"],
];

Deno.test("both presets: text and every button label ≥ 7:1, borders and focus ≥ 4.5:1", () => {
  for (const preset of [dioramaPreset, storybookPreset]) {
    const variables = highContrast(preset.ui);
    for (const [label, fill] of LABEL_PAIRS) {
      const ratio = contrastRatio(color(variables, label), color(variables, fill));
      assert(ratio >= HIGH_CONTRAST_LABEL_RATIO, `${preset.id} ${label} on ${fill}: ${ratio}`);
    }
    const border = contrastRatio(color(variables, "border"), color(variables, "panel"));
    assert(border >= 4.5, `${preset.id} border ${border}`);
    const focus = contrastRatio(color(variables, "focus"), color(variables, "panel"));
    assert(focus >= HIGH_CONTRAST_FOCUS_RATIO, `${preset.id} focus ${focus}`);
    assert(hexToOklab(color(variables, "panel"))[0] >= 0.97, `${preset.id} panel lightness`);
    assertEquals(color(variables, "border"), color(variables, "text"));
    assertEquals(variables["--toy-shadow-soft"], "none");
    assert(Number.parseFloat(variables["--toy-border-width"]) >= 3);
  }
});

Deno.test("a dark theme gets a near-black panel and light text", () => {
  const dark: UiTokens = {
    ...dioramaPreset.ui,
    colors: { ...dioramaPreset.ui.colors, panel: "#2A2633", text: "#F0E8DC", border: "#8A7F95" },
  };
  const variables = highContrast(dark);
  assert(hexToOklab(color(variables, "panel"))[0] <= 0.12);
  assert(hexToOklab(color(variables, "text"))[0] >= 0.97);
  for (const [label, fill] of LABEL_PAIRS) {
    const ratio = contrastRatio(color(variables, label), color(variables, fill));
    assert(ratio >= HIGH_CONTRAST_LABEL_RATIO, `${label} on ${fill}: ${ratio}`);
  }
});

Deno.test("ui.theme.highContrast writes the variant and the attribute; off restores the base", async () => {
  const { game, ui, document } = createTestUi();
  try {
    await game.start();
    game.style.set("diorama");
    const root = document!.querySelectorAll("[data-toyart-overlay]")[0] as FakeUiElement;
    const flush = () => uiRuntimeInternal(ui).flushFrame();
    flush();
    const base = themeVariables(dioramaPreset.ui);
    const variant = highContrast(dioramaPreset.ui);
    assertEquals(root.style.getPropertyValue("--toy-color-panel"), base["--toy-color-panel"]);
    ui.theme.highContrast = true;
    assertEquals(ui.theme.highContrast, true);
    await uiRuntimeInternal(ui).themeLoaded();
    flush();
    assertEquals(root.getAttribute("data-toy-high-contrast"), "true");
    for (const name of ["--toy-color-panel", "--toy-color-text", "--toy-color-primary"]) {
      assertEquals(root.style.getPropertyValue(name), variant[name], name);
    }
    assertEquals(root.style.getPropertyValue("--toy-shadow-soft"), "none");
    const writes = root.writes.style;
    flush();
    assertEquals(root.writes.style, writes, "a still theme writes nothing");
    ui.theme.highContrast = false;
    flush();
    assertEquals(root.getAttribute("data-toy-high-contrast"), null);
    assertEquals(root.style.getPropertyValue("--toy-color-panel"), base["--toy-color-panel"]);
    assertEquals(root.style.getPropertyValue("--toy-shadow-soft"), base["--toy-shadow-soft"]);
  } finally {
    game.stop();
  }
});

Deno.test("ui.theme.colorVision writes the mode's Player Colours; off removes them", async () => {
  const { game, ui, document } = createTestUi();
  try {
    await game.start();
    const root = document!.querySelectorAll("[data-toyart-overlay]")[0] as FakeUiElement;
    const flush = () => uiRuntimeInternal(ui).flushFrame();
    flush();
    assertEquals(root.style.getPropertyValue("--toy-player-1"), "");
    ui.theme.colorVision = "deuteranopia";
    await uiRuntimeInternal(ui).themeLoaded();
    flush();
    const colors = LOCAL_PLAYER_COLORS_BY_VISION.deuteranopia;
    for (let slot = 0; slot < 4; slot++) {
      assertEquals(root.style.getPropertyValue(`--toy-player-${slot + 1}`), colors[slot]);
    }
    ui.theme.colorVision = "off";
    flush();
    assertEquals(root.style.getPropertyValue("--toy-player-1"), "");
    assertEquals(ui.theme.colorVision, "off");
  } finally {
    game.stop();
  }
});
