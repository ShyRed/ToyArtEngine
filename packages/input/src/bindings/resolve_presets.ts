/**
 * Resolving a Game's Binding Presets (A11Y-01, M05 contract §8.5): merged over
 * {@link BINDING_PRESETS} per name, each Game preset checked once when the input Plugin is created.
 *
 * Internal module (`resolve_input_options.ts` calls it).
 *
 * @module
 */

import {
  bindingDevice,
  type BindingDimension,
  bindingDimension,
  parseBindingString,
} from "../bindings.ts";
import { BINDING_PRESETS, type BindingPreset } from "./binding_presets.ts";

const DEVICE_KINDS: readonly string[] = ["keyboardMouse", "gamepad", "touch"];

/** Reports one malformed option (the caller turns it into a TAE3005 problem). */
export type ReportInvalidOption = (option: string, value: unknown, expected: string) => void;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True when `text` parses to a Binding of the expected dimension and device kind. */
function presetStringFits(text: unknown, expected: BindingDimension, device: string): boolean {
  try {
    const binding = parseBindingString(text as string);
    return bindingDimension(binding) === expected && bindingDevice(binding) === device;
  } catch {
    return false;
  }
}

/**
 * BINDING_PRESETS with the Game's presets merged over them per name. Every Game preset is checked:
 * a known device kind, known targets (`dimensions`), parseable Binding strings of that device kind
 * and of the target's dimension. Invalid presets are reported and left out.
 */
export function resolveBindingPresets(
  overrides: unknown,
  dimensions: ReadonlyMap<string, BindingDimension>,
  report: ReportInvalidOption,
): Readonly<Record<string, BindingPreset>> {
  if (overrides === undefined) return BINDING_PRESETS;
  if (!isPlainObject(overrides)) {
    report("input.presets", overrides, "an object of preset name -> BindingPreset");
    return BINDING_PRESETS;
  }
  const presets: Record<string, BindingPreset> = { ...BINDING_PRESETS };
  for (const [name, preset] of Object.entries(overrides)) {
    const path = `input.presets.${name}`;
    if (
      !isPlainObject(preset) || typeof preset.doc !== "string" ||
      !DEVICE_KINDS.includes(preset.device as string) || !isPlainObject(preset.bindings)
    ) {
      report(path, preset, '{ doc, device: "keyboardMouse" | "gamepad" | "touch", bindings }');
      continue;
    }
    let valid = true;
    for (const [target, strings] of Object.entries(preset.bindings)) {
      const expected = dimensions.get(target);
      const at = `${path}.bindings.${target}`;
      if (expected === undefined) {
        report(at, target, "an Action or Axis of this Game");
        valid = false;
      } else if (!Array.isArray(strings)) {
        report(at, strings, "a list of Binding strings");
        valid = false;
      } else {
        for (const text of strings) {
          if (presetStringFits(text, expected, preset.device as string)) continue;
          report(at, text, `a ${preset.device} Binding string of dimension ${expected}`);
          valid = false;
        }
      }
    }
    if (valid) presets[name] = preset as unknown as BindingPreset;
  }
  return presets;
}
