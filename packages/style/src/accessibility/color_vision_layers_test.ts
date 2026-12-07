/**
 * Colour Vision Layers (A11Y-02; M18 contract §13.2, §19.2): for both shipped presets and the
 * three modes the simulated Signal Slots stay apart (ΔE ≥ 0.10, ≥ 0.08 from the ground), the art
 * checks still pass with the layer on, the layers push into the accessibility band, and a preset
 * whose ground collides with a signal colour fails with TAE4014.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { type Hex, isToyArtError } from "@toyart/core";
import { checkStylePreset } from "../checks/check_style_preset.ts";
import {
  assertColorVisionSafe,
  colorVisionProblems,
  MIN_GROUND_DELTA_E,
  MIN_SIGNAL_DELTA_E,
} from "../checks/color_vision_check.ts";
import { simulateColorVision } from "../checks/color_vision.ts";
import { dioramaPreset } from "../presets/diorama.ts";
import { storybookPreset } from "../presets/storybook.ts";
import { createStyleRegistry } from "../style_registry.ts";
import { createStyleState } from "../style_state.ts";
import type { StylePreset } from "../style_preset.ts";
import { hexToOklab } from "../vector/oklab.ts";
import {
  type ActiveColorVisionMode,
  COLOR_VISION_LAYER_PRIORITY,
  COLOR_VISION_LAYERS,
  colorVisionLayerId,
  registerColorVisionLayers,
} from "./color_vision_layers.ts";
import { COLOR_VISION_MODES } from "./color_vision_mode.ts";
import { GROUND_SLOTS, SIGNAL_PALETTE_SLOTS, SIGNAL_UI_COLORS } from "./signal_slots.ts";

const PRESETS: readonly Readonly<StylePreset>[] = [dioramaPreset, storybookPreset];
const MODES = COLOR_VISION_MODES.filter((mode) => mode !== "off") as ActiveColorVisionMode[];

function simulatedDistance(a: Hex, b: Hex, mode: ActiveColorVisionMode): number {
  const x = hexToOklab(simulateColorVision(a, mode));
  const y = hexToOklab(simulateColorVision(b, mode));
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

Deno.test("each layer overrides every Signal Slot and nothing else", () => {
  for (const mode of MODES) {
    const layer = COLOR_VISION_LAYERS[mode];
    const slots = (layer.palette as { slots: Record<string, Hex> }).slots;
    assertEquals(Object.keys(slots).sort(), [...SIGNAL_PALETTE_SLOTS].sort(), mode);
    const ui = Object.keys(layer.ui?.colors ?? {}).filter((key) => !key.startsWith("on-"));
    assertEquals(ui.sort(), [...SIGNAL_UI_COLORS].sort(), mode);
    assertEquals(Object.keys(layer).sort(), ["palette", "ui"], mode);
  }
});

Deno.test("2 presets × 3 modes: simulated Signal Slots keep ΔE ≥ 0.10, ≥ 0.08 from the ground", () => {
  for (const preset of PRESETS) {
    for (const mode of MODES) {
      assertEquals(colorVisionProblems(preset, mode), [], `${preset.id} ${mode}`);
      // The same rules spelled out, so the check itself is checked.
      const layer = COLOR_VISION_LAYERS[mode];
      const slots = (layer.palette as { slots: Record<string, Hex> }).slots;
      for (const a of SIGNAL_PALETTE_SLOTS) {
        for (const b of SIGNAL_PALETTE_SLOTS) {
          if (a < b) assert(simulatedDistance(slots[a], slots[b], mode) >= MIN_SIGNAL_DELTA_E);
        }
        for (const ground of GROUND_SLOTS) {
          const groundHex = preset.palette.slots[ground];
          if (groundHex === undefined) continue;
          const delta = simulatedDistance(slots[a], groundHex, mode);
          assert(delta >= MIN_GROUND_DELTA_E, `${preset.id} ${mode} ${a}/${ground} ${delta}`);
        }
      }
      const ui = layer.ui!.colors! as Record<string, Hex>;
      for (const a of SIGNAL_UI_COLORS) {
        for (const b of SIGNAL_UI_COLORS) {
          if (a < b) assert(simulatedDistance(ui[a], ui[b], mode) >= MIN_SIGNAL_DELTA_E);
        }
      }
    }
  }
});

Deno.test("checkStylePreset passes for both presets (colour vision included) and with each layer on", () => {
  for (const preset of PRESETS) {
    assertEquals(checkStylePreset(preset), [], preset.id);
    for (const mode of MODES) {
      const slots = (COLOR_VISION_LAYERS[mode].palette as { slots: Record<string, Hex> }).slots;
      const layered = {
        ...preset,
        palette: { ...preset.palette, slots: { ...preset.palette.slots, ...slots } },
      } as StylePreset;
      assertEquals(checkStylePreset(layered), [], `${preset.id} with ${mode}`);
    }
  }
});

Deno.test("a preset whose ground matches a signal colour fails with TAE4014", () => {
  const signal = (COLOR_VISION_LAYERS.protanopia.palette as { slots: Record<string, Hex> })
    .slots["hero-primary"];
  const preset = {
    ...dioramaPreset,
    palette: {
      ...dioramaPreset.palette,
      slots: { ...dioramaPreset.palette.slots, "felt-grass": signal },
    },
  } as StylePreset;
  const issues = checkStylePreset(preset).filter((issue) => issue.item === "colorVision");
  assert(issues.length > 0);
  assert(issues.every((issue) => issue.message.startsWith("TAE4014")), issues[0].message);
  assert(
    issues.some((issue) => issue.path === "colorVision.protanopia.palette.slots.hero-primary"),
  );
  const error = assertThrows(() => assertColorVisionSafe(preset));
  assert(isToyArtError(error) && error.code === "TAE4014");
  assertColorVisionSafe(dioramaPreset);
});

Deno.test("the layers register in a style registry and push into the accessibility band", () => {
  const registry = createStyleRegistry();
  registerColorVisionLayers(registry);
  registerColorVisionLayers(registry); // idempotent
  for (const mode of MODES) {
    assertEquals(registry.layer(colorVisionLayerId(mode)), COLOR_VISION_LAYERS[mode]);
  }
  const state = createStyleState("diorama", [], registry);
  const layer = state.push(colorVisionLayerId("deuteranopia"));
  const info = state.layers().find((entry) => entry.id === layer.id)!;
  assertEquals([info.priority, info.kind], [COLOR_VISION_LAYER_PRIORITY, "accessibility"]);
  state.evaluate({ fixedDelta: 1 / 60 }, [], []);
  const slots = (COLOR_VISION_LAYERS.deuteranopia.palette as { slots: Record<string, Hex> }).slots;
  assertEquals(state.preset.palette.slots["hero-primary"], slots["hero-primary"]);
  assertEquals(
    state.preset.ui.colors.success,
    COLOR_VISION_LAYERS.deuteranopia.ui!.colors!.success,
  );
  // Everything outside the Signal Slots is the preset's own.
  assertEquals(state.preset.palette.slots["felt-grass"], dioramaPreset.palette.slots["felt-grass"]);
  layer.release();
  state.evaluate({ fixedDelta: 1 / 60 }, [], []);
  assertEquals(
    state.preset.palette.slots["hero-primary"],
    dioramaPreset.palette.slots["hero-primary"],
  );
});
