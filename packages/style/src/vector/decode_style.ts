/**
 * Decoding a Style Vector back into a StylePreset (M03 contract §4.3), for `style.preset` and
 * `resolveStyleSpec`.
 *
 * The **template** supplies everything the vector does not hold: the discrete fields (strings,
 * StyleColor references, `camera.projection`), which optional objects exist, list and band lengths,
 * the DoF case, and every boolean or enum (from the heaviest contributor, §4.3 discrete rule). Every
 * numeric leaf, hex color and Palette Slot present in the template is then overwritten from the
 * vectors (except the strength of a "none" detail recipe), so a single preset with no layers
 * decodes to a preset deepEqual to its source. Angles are wrapped by whole turns into their
 * field's range, so the decoded preset always validates.
 *
 * @module
 */

import type { Hex } from "@toyart/core";
import type { StylePreset } from "../style_preset.ts";
import type { DensePalette } from "./palette_vector.ts";
import { oklabToHex } from "./oklab.ts";
import { STYLE_CHANNEL_SOURCES, type StyleChannelSource } from "./style_layout.ts";

const HEX = /^#[0-9A-Fa-f]{6}$/;

/**
 * A new StylePreset: `template` with every number, hex color and Palette Slot taken from
 * `vector` and `palette` (`slotNames[i]` names slot i; slots not defined are left out).
 */
export function decodeStyle(
  vector: Readonly<Float64Array>,
  template: Readonly<StylePreset>,
  palette: Readonly<DensePalette>,
  slotNames: readonly string[],
): StylePreset {
  const preset = structuredClone(template) as StylePreset;
  for (const source of STYLE_CHANNEL_SOURCES) decodeChannel(preset, vector, source);
  const slots: Record<string, Hex> = {};
  for (let slot = 0; slot < slotNames.length && slot < palette.defined.length; slot++) {
    if (palette.defined[slot] !== 1) continue;
    const at = slot * 3;
    slots[slotNames[slot]] = oklabToHex(
      palette.values[at],
      palette.values[at + 1],
      palette.values[at + 2],
    );
  }
  preset.palette.slots = slots;
  return preset;
}

function decodeChannel(
  preset: StylePreset,
  vector: Readonly<Float64Array>,
  source: StyleChannelSource,
): void {
  const { channel } = source;
  if (source.variantTag !== undefined || channel.kind === "weight") return;
  const variant = source.variantCase;
  if (variant !== undefined) {
    const holder = read(preset, variant.segments) as Record<string, unknown> | undefined;
    if (holder?.[variant.tag] !== variant.name) return;
  }
  const parent = read(preset, source.segments.slice(0, -1));
  if (typeof parent !== "object" || parent === null) return;
  const key = source.segments[source.segments.length - 1];
  const holder = parent as Record<string, unknown>;
  const current = holder[key];
  const offset = channel.offset;
  if (channel.kind === "color") {
    if (typeof current !== "string") return;
    // A StyleColor reference that is not a hex stays a reference (discrete, §4.3).
    if (source.field.kind === "color" && !HEX.test(current)) return;
    holder[key] = oklabToHex(vector[offset], vector[offset + 1], vector[offset + 2]);
    return;
  }
  if (source.index !== undefined) {
    decodeElement(preset, holder, key, source.index, channel.path, vector[offset]);
    return;
  }
  // A "none" recipe is encoded as strength 0 (§4.1): the authored strength stays as it was.
  if (key === "strength" && holder.recipe === "none") return;
  if (typeof current !== "number") return;
  holder[key] = channel.kind === "angle" && source.field.kind === "number"
    ? wrapIntoRange(vector[offset], source.field)
    : vector[offset];
}

/**
 * An angle moved by whole turns into its field's range (the vector keeps angles unwrapped and
 * continuous: a blend of 280° and 20° may hold 370°, which the preset writes as 10°).
 */
function wrapIntoRange(
  degrees: number,
  field: { readonly min?: number; readonly max?: number },
): number {
  let value = degrees;
  const max = field.max ?? Infinity;
  const min = field.min ?? -Infinity;
  while (value > max) value -= 360;
  while (value < min) value += 360;
  return value;
}

/** A range, number list or band element; bands keep the template's lengths (unpadded). */
function decodeElement(
  preset: StylePreset,
  holder: Record<string, unknown>,
  key: string,
  index: number,
  path: string,
  value: number,
): void {
  if (path.startsWith("shading.bands.")) {
    const bands = preset.shading.bands;
    if (bands === undefined) return;
    const list = path.startsWith("shading.bands.values.") ? bands.values : bands.thresholds;
    if (index < list.length) list[index] = value;
    return;
  }
  const list = holder[key];
  if (Array.isArray(list) && index < list.length && typeof list[index] === "number") {
    list[index] = value;
  }
}

function read(root: unknown, segments: readonly string[]): unknown {
  let value = root;
  for (const segment of segments) {
    if (typeof value !== "object" || value === null) return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  return value;
}
