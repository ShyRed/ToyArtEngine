/**
 * Player Colours (M20 §10.1): pairwise OKLab distance ≥ 0.08 with normal vision and under
 * protanopia, deuteranopia and tritanopia simulation (Machado et al. 2009, severity 1, linear
 * sRGB), ≥ 3:1 against `--toy-color-panel` of both shipped Style Presets, and the
 * `--toy-player-1..4` variables on the Overlay root.
 *
 * @module
 */

import {
  assertEquals,
  assertGreaterOrEqual,
  assertStringIncludes,
  assertThrows,
} from "@std/assert";
import type { Hex } from "@toyart/core";
import {
  dioramaPreset,
  hexToOklab,
  linearToSrgb,
  simulateColorVision,
  srgbToLinear,
  storybookPreset,
} from "@toyart/style";
import { BASE_CSS } from "../overlay/base_css.ts";
import { contrastRatio } from "../theme/theme_colors.ts";
import { themeVariables } from "../theme/theme_variables.ts";
import {
  LOCAL_PLAYER_COLORS,
  localPlayerColor,
  localPlayerColorVariable,
} from "./local_player_colors.ts";

/** Machado et al. 2009 tritanopia at severity 1 (row-major, linear RGB in -> out). */
const TRITANOPIA = [
  1.255528,
  -0.076749,
  -0.178779,
  -0.078411,
  0.930809,
  0.147602,
  0.004733,
  0.691367,
  0.3039,
];

/** Tritanopia simulation in linear sRGB, clamped (`@toyart/style` ships protan and deutan). */
function simulateTritanopia(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const rgb = [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff].map((channel) =>
    srgbToLinear(channel / 255)
  );
  let text = "#";
  for (let row = 0; row < 3; row++) {
    const linear = TRITANOPIA[row * 3] * rgb[0] + TRITANOPIA[row * 3 + 1] * rgb[1] +
      TRITANOPIA[row * 3 + 2] * rgb[2];
    const encoded = linearToSrgb(Math.min(1, Math.max(0, linear)));
    text += Math.round(Math.min(1, Math.max(0, encoded)) * 255).toString(16).padStart(2, "0");
  }
  return text.toUpperCase();
}

const VISION: Readonly<Record<string, (hex: string) => string>> = {
  normal: (hex) => hex,
  protanopia: (hex) => simulateColorVision(hex as Hex, "protanopia"),
  deuteranopia: (hex) => simulateColorVision(hex as Hex, "deuteranopia"),
  tritanopia: simulateTritanopia,
};

function oklabDistance(first: string, second: string): number {
  const a = hexToOklab(first);
  const b = hexToOklab(second);
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

Deno.test("Player Colours stay ≥ 0.08 apart in OKLab with every simulated colour-vision deficiency", () => {
  for (const [vision, simulate] of Object.entries(VISION)) {
    const seen = LOCAL_PLAYER_COLORS.map(simulate);
    for (let i = 0; i < seen.length; i++) {
      for (let j = i + 1; j < seen.length; j++) {
        const distance = oklabDistance(seen[i], seen[j]);
        assertGreaterOrEqual(distance, 0.08, `${vision}: P${i + 1} vs P${j + 1}`);
      }
    }
  }
});

Deno.test("Player Colours reach ≥ 3:1 against --toy-color-panel of both shipped Style Presets", () => {
  for (const preset of [dioramaPreset, storybookPreset]) {
    const panel = themeVariables(preset.ui)["--toy-p-panel"];
    for (const [slot, color] of LOCAL_PLAYER_COLORS.entries()) {
      assertGreaterOrEqual(contrastRatio(color, panel), 3, `${preset.id} P${slot + 1}`);
    }
  }
});

Deno.test("localPlayerColor and its CSS variable by slot; other slots are a RangeError", () => {
  assertEquals([0, 1, 2, 3].map(localPlayerColor), [...LOCAL_PLAYER_COLORS]);
  assertEquals(localPlayerColorVariable(3), "--toy-player-4");
  for (const bad of [-1, 4, 1.5, Number.NaN]) {
    assertThrows(() => localPlayerColor(bad), RangeError);
  }
});

Deno.test("the Overlay root rule defines --toy-player-1..4", () => {
  // The root rule after the token rules: the one with the safe-area variables.
  const start = BASE_CSS.lastIndexOf("[data-toyart-overlay] {", BASE_CSS.indexOf("--toy-safe-top"));
  const root = BASE_CSS.slice(start, BASE_CSS.indexOf("}", start));
  assertStringIncludes(root, "[data-toyart-overlay] {");
  for (const [slot, color] of LOCAL_PLAYER_COLORS.entries()) {
    assertStringIncludes(root, `--toy-player-${slot + 1}: ${color};`);
  }
});
