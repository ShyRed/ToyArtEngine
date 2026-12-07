/**
 * Player Colours per Colour Vision Mode (A11Y-02; M18 contract §13.2): each mode's set keeps OKLab
 * ΔE ≥ 0.15 with its mode simulated, ≥ 0.08 with normal vision, and ≥ 3:1 against the panel of
 * both shipped Style Presets; "off" is the M20 set.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Hex } from "@toyart/core";
import {
  COLOR_VISION_MODES,
  dioramaPreset,
  hexToOklab,
  simulateColorVision,
  storybookPreset,
} from "@toyart/style";
import { contrastRatio } from "../theme/theme_colors.ts";
import { LOCAL_PLAYER_COLORS } from "./local_player_colors.ts";
import { LOCAL_PLAYER_COLORS_BY_VISION } from "./local_player_colors_by_vision.ts";

function distance(first: string, second: string): number {
  const a = hexToOklab(first);
  const b = hexToOklab(second);
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

Deno.test("every Colour Vision Mode has four Player Colours; off is the M20 set", () => {
  assertEquals(Object.keys(LOCAL_PLAYER_COLORS_BY_VISION).sort(), [...COLOR_VISION_MODES].sort());
  assertEquals(LOCAL_PLAYER_COLORS_BY_VISION.off, LOCAL_PLAYER_COLORS);
  for (const colors of Object.values(LOCAL_PLAYER_COLORS_BY_VISION)) assertEquals(colors.length, 4);
});

Deno.test("each mode's set stays ≥ 0.15 apart simulated, ≥ 0.08 normal, ≥ 3:1 on both panels", () => {
  for (const mode of ["protanopia", "deuteranopia", "tritanopia"] as const) {
    const colors = LOCAL_PLAYER_COLORS_BY_VISION[mode];
    const seen = colors.map((hex) => simulateColorVision(hex as Hex, mode));
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const simulated = distance(seen[i], seen[j]);
        assert(simulated >= 0.15, `${mode} ${i}/${j} simulated ${simulated}`);
        assert(distance(colors[i], colors[j]) >= 0.08, `${mode} ${i}/${j} normal`);
      }
      for (const preset of [dioramaPreset, storybookPreset]) {
        const ratio = contrastRatio(colors[i], preset.ui.colors.panel);
        assert(ratio >= 3, `${mode} ${i} on ${preset.id}: ${ratio}`);
      }
    }
  }
});
