/**
 * The colour vision check (A11Y-02; M18 contract §13.2, §18): a preset with a Colour Vision Layer
 * on top, simulated for the layer's mode (Machado 2009), must keep
 *
 * - every pair of palette Signal Slots at OKLab ΔE ≥ 0.10,
 * - every palette Signal Slot at ΔE ≥ 0.08 from each ground slot the preset defines, and
 * - every pair of UI Signal colours at ΔE ≥ 0.10.
 *
 * UI colours are compared with each other only: they sit on UI panels, never on the ground.
 * `checkStylePreset` reports failures as item "colorVision" with the code TAE4014 in the message;
 * {@link assertColorVisionSafe} throws TAE4014 with every problem of the first failing mode.
 *
 * @module
 */

import type { Hex, ToyArtError, ValidationProblem } from "@toyart/core";
import { colorVisionErrors } from "../accessibility/color_vision_errors.ts";
import {
  type ActiveColorVisionMode,
  COLOR_VISION_LAYERS,
  colorVisionLayerId,
} from "../accessibility/color_vision_layers.ts";
import {
  GROUND_SLOTS,
  SIGNAL_PALETTE_SLOTS,
  SIGNAL_UI_COLORS,
} from "../accessibility/signal_slots.ts";
import type { StyleOverride, StylePreset } from "../style_preset.ts";
import { hexToOklab } from "../vector/oklab.ts";
import { simulateColorVision } from "./color_vision.ts";

/** Smallest simulated ΔE between two Signal Slots of one kind. */
export const MIN_SIGNAL_DELTA_E = 0.1;
/** Smallest simulated ΔE between a palette Signal Slot and a ground slot. */
export const MIN_GROUND_DELTA_E = 0.08;

/** One failed rule: where (a layer path) and what. */
export interface ColorVisionProblem extends ValidationProblem {
  readonly mode: ActiveColorVisionMode;
}

/** The colours a preset shows with `layer` on top (palette Signal and ground slots, UI colours). */
function layeredColors(preset: Readonly<StylePreset>, layer: Readonly<StyleOverride>) {
  const layerPalette = typeof layer.palette === "object" ? layer.palette.slots ?? {} : {};
  const palette: Record<string, Hex | undefined> = { ...preset.palette.slots };
  for (const [slot, hex] of Object.entries(layerPalette)) palette[slot] = hex as Hex;
  const ui: Record<string, Hex | undefined> = { ...preset.ui.colors };
  for (const [key, hex] of Object.entries(layer.ui?.colors ?? {})) ui[key] = hex as Hex;
  return { palette, ui };
}

/** Simulated OKLab distance of two hexes under `mode`. */
function simulatedDistance(a: Hex, b: Hex, mode: ActiveColorVisionMode): number {
  const x = hexToOklab(simulateColorVision(a, mode));
  const y = hexToOklab(simulateColorVision(b, mode));
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/** Every problem of `preset` with the layer of `mode` (default: the shipped layer); [] = safe. */
export function colorVisionProblems(
  preset: Readonly<StylePreset>,
  mode: ActiveColorVisionMode,
  layer: Readonly<StyleOverride> = COLOR_VISION_LAYERS[mode],
): ColorVisionProblem[] {
  const problems: ColorVisionProblem[] = [];
  const { palette, ui } = layeredColors(preset, layer);
  const prefix = colorVisionLayerId(mode);
  const pairs = (
    colors: Readonly<Record<string, Hex | undefined>>,
    keys: readonly string[],
    section: string,
  ) => {
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        const a = colors[keys[i]];
        const b = colors[keys[j]];
        if (a === undefined || b === undefined) continue;
        const delta = simulatedDistance(a, b, mode);
        if (delta < MIN_SIGNAL_DELTA_E) {
          problems.push({
            mode,
            path: `${prefix}.${section}.${keys[i]}`,
            message: `ΔE to "${keys[j]}" is ${delta.toFixed(3)} < ${MIN_SIGNAL_DELTA_E}`,
          });
        }
      }
    }
  };
  pairs(palette, SIGNAL_PALETTE_SLOTS, "palette.slots");
  pairs(ui, SIGNAL_UI_COLORS, "ui.colors");
  for (const slot of SIGNAL_PALETTE_SLOTS) {
    const signal = palette[slot];
    if (signal === undefined) continue;
    for (const ground of GROUND_SLOTS) {
      const groundHex = preset.palette.slots[ground];
      if (groundHex === undefined) continue;
      const delta = simulatedDistance(signal, groundHex, mode);
      if (delta < MIN_GROUND_DELTA_E) {
        problems.push({
          mode,
          path: `${prefix}.palette.slots.${slot}`,
          message: `ΔE to ground slot "${ground}" is ${delta.toFixed(3)} < ${MIN_GROUND_DELTA_E}`,
        });
      }
    }
  }
  return problems;
}

/** Throws TAE4014 with every problem of the first mode whose shipped layer fails on `preset`. */
export function assertColorVisionSafe(preset: Readonly<StylePreset>): void {
  const error = colorVisionError(preset);
  if (error !== null) throw error;
}

/** TAE4014 for the first failing mode of `preset`, or null when every mode passes. */
export function colorVisionError(preset: Readonly<StylePreset>): ToyArtError | null {
  for (const mode of Object.keys(COLOR_VISION_LAYERS) as ActiveColorVisionMode[]) {
    const problems = colorVisionProblems(preset, mode);
    if (problems.length > 0) {
      return colorVisionErrors.signalColorsTooClose({ preset: preset.id, mode }, problems);
    }
  }
  return null;
}
