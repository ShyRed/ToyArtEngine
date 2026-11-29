/**
 * The UI Theme variables (UI-09, M05 contract §6.1, §6.2): for both shipped Style Presets the
 * contrast rules hold on the derived values, every depth colour lies inside sRGB, and the depth
 * hexes in `docs/art-style/diorama.md` and `storybook.md` agree with `themeVariables` within
 * OKLab ΔE ≤ 0.02, so the docs stay true.
 *
 * @module
 */

import { assert, assertEquals, assertGreaterOrEqual, assertLessOrEqual } from "@std/assert";
import {
  dioramaPreset,
  hexToOklab,
  oklabToHex,
  storybookPreset,
  type StylePreset,
} from "@toyart/style";
import { contrastRatio, depthOklab, insideSrgb, pickOnColor } from "./theme_colors.ts";
import { THEME_DEPTH_KEYS, themeVariables, UI_THEME_VARIABLES } from "./theme_variables.ts";

const PRESETS: readonly Readonly<StylePreset>[] = [dioramaPreset, storybookPreset];
const DOCS: Readonly<Record<string, string>> = {
  diorama: "docs/art-style/diorama.md",
  storybook: "docs/art-style/storybook.md",
};
/** The repo's unscaled OKLab distance unit (M03). */
const MAX_DELTA_E = 0.02;

function deltaE(first: string, second: string): number {
  const a = hexToOklab(first);
  const b = hexToOklab(second);
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function contrast(values: Readonly<Record<string, string>>, label: string, fill: string): number {
  return contrastRatio(values[`--toy-color-${label}`], values[`--toy-color-${fill}`]);
}

/** Depth hexes the art doc states, by colour key ("`primary` `#..` ... toy depth `#..`"). */
function documentedDepths(markdown: string): Map<string, string> {
  const pattern = new RegExp(
    "`(" + THEME_DEPTH_KEYS.join("|") + ")`\\s*\\|?\\s*(?:`#[0-9A-Fa-f]{6}`\\s*)?" +
      "(?:\\|[^|\\n]*?|\\()?\\s*toy[- ]depth(?: color)?\\s+`(#[0-9A-Fa-f]{6})`",
    "g",
  );
  const found = new Map<string, string>();
  for (const match of markdown.matchAll(pattern)) found.set(match[1], match[2]);
  return found;
}

Deno.test("themeVariables returns exactly the UI_THEME_VARIABLES, every value non-empty", () => {
  for (const preset of PRESETS) {
    const values = themeVariables(preset.ui);
    assertEquals(Object.keys(values).sort(), [...UI_THEME_VARIABLES].sort());
    for (const name of UI_THEME_VARIABLES) assert(values[name] !== "", `${preset.id} ${name}`);
  }
});

Deno.test("both presets: border/panel >= 3:1, button labels >= 3:1, text/panel >= 4.5:1", () => {
  for (const preset of PRESETS) {
    const values = themeVariables(preset.ui);
    const id = preset.id;
    assertGreaterOrEqual(contrast(values, "border", "panel"), 3, `${id} border`);
    for (const fill of ["primary", "secondary", "danger", "success", "warning"]) {
      assertGreaterOrEqual(contrast(values, `on-${fill}`, fill), 3, `${id} on-${fill}`);
    }
    assertGreaterOrEqual(contrast(values, "text", "panel"), 4.5, `${id} text`);
  }
});

Deno.test("the label colour is whichever of text and panel has the higher contrast; ties take text", () => {
  assertEquals(pickOnColor("#000000", "#111111", "#FFFFFF"), "#FFFFFF");
  assertEquals(pickOnColor("#FFFFFF", "#111111", "#FEFEFE"), "#111111");
  assertEquals(pickOnColor("#777777", "#123456", "#123456"), "#123456");
});

Deno.test("every depth colour lies inside sRGB, keeps the hue and is darker by about 0.12", () => {
  for (const preset of PRESETS) {
    const values = themeVariables(preset.ui);
    for (const key of THEME_DEPTH_KEYS) {
      const base = hexToOklab(preset.ui.colors[key]);
      const exact = depthOklab(base[0], base[1], base[2], new Float64Array(3));
      assert(insideSrgb(exact[0], exact[1], exact[2]), `${preset.id} ${key}-depth`);
      assertLessOrEqual(Math.abs(exact[0] - (base[0] - 0.12)), 1e-9);
      if (Math.hypot(exact[1], exact[2]) > 1e-3) {
        const hue = Math.atan2(base[2], base[1]);
        assertLessOrEqual(Math.abs(Math.atan2(exact[2], exact[1]) - hue), 1e-6, `${key} hue`);
      }
      assertLessOrEqual(
        deltaE(values[`--toy-color-${key}-depth`], oklabToHex(exact[0], exact[1], exact[2])),
        MAX_DELTA_E,
      );
    }
  }
});

Deno.test("gamut mapping reduces chroma instead of clipping a channel", () => {
  // A vivid red whose lightness step leaves sRGB: chroma shrinks, lightness and hue stay.
  const red = hexToOklab("#FF0000");
  const out = depthOklab(red[0], red[1], red[2], new Float64Array(3));
  assert(insideSrgb(out[0], out[1], out[2]));
  assert(Math.hypot(out[1], out[2]) <= Math.hypot(red[1], red[2]));
});

Deno.test("the art docs state the derived depth colours (OKLab ΔE <= 0.02)", async () => {
  const root = new URL("../../../../", import.meta.url);
  for (const preset of PRESETS) {
    const markdown = await Deno.readTextFile(new URL(DOCS[preset.id], root));
    const documented = documentedDepths(markdown);
    assertEquals([...documented.keys()].sort(), [...THEME_DEPTH_KEYS].sort(), preset.id);
    const values = themeVariables(preset.ui);
    for (const [key, hex] of documented) {
      const derived = values[`--toy-color-${key}-depth`];
      assertLessOrEqual(
        deltaE(hex, derived),
        MAX_DELTA_E,
        `${preset.id} ${key}: ${hex} vs ${derived}`,
      );
    }
  }
});
