/**
 * Encoding a Style Override (or a whole Style Preset used as a layer) into a Style Vector plus a
 * mask: a **contribution** of the layer stack (M03 contract §4.3).
 *
 * The mask marks the floats the override sets. StyleColor channels are not in the mask: a
 * contribution keeps its own reference strings (`refs`) and the layer stack resolves them per Tick
 * against the palette after the contribution (its own slots and keys first, then the value below),
 * which is also how a palette change re-resolves the references it does not set itself.
 *
 * @module
 */

import type { Hex } from "@toyart/core";
import { mergeAndValidateStyle } from "../resolve_style.ts";
import type { StyleOverride, StylePreset } from "../style_preset.ts";
import { PALETTE_KEYS } from "../style_color.ts";
import { FLOAT_IS_COLOR_REF } from "./channel_tables.ts";
import { encodeStyle } from "./encode_style.ts";
import { type PaletteEntries, paletteEntries, type PaletteSlotIndex } from "./palette_vector.ts";
import { STYLE_CHANNEL_SOURCES, STYLE_LAYOUT, type StyleChannelSource } from "./style_layout.ts";

/** One contributor of the layer stack: values, mask, references and Palette Slots. */
export interface StyleContribution {
  /** A full Style Vector; only floats whose mask entry is 1 are applied. */
  readonly values: Float64Array;
  /** Per float: 1 = set by this contribution (StyleColor floats are never set here, see `refs`). */
  readonly mask: Uint8Array;
  /** Own StyleColor reference per `STYLE_LAYOUT.colorRefs` entry (undefined = not set). */
  readonly refs: readonly (string | undefined)[];
  /** Own Palette Slots. */
  readonly palette: PaletteEntries;
  /** True when it sets a Palette Slot or a palette key (then it re-resolves references below). */
  readonly paletteChanges: boolean;
  /** The override as data for the materialized preset (camera.projection removed). */
  readonly override: Readonly<StyleOverride>;
  /** The camera.projection it sets, if any (TAE4012 rules, §4.1). */
  readonly projection: string | undefined;
}

/**
 * Encodes `override` (palette already expanded to an object) on top of `template`: the override is
 * merged and validated (TAE4001), encoded, and masked to the channels it sets. Branch-local DoF
 * channels are masked only for the DoF case in effect after the merge.
 */
export function encodeOverride(
  override: Readonly<StyleOverride>,
  template: Readonly<StylePreset>,
  index: PaletteSlotIndex,
): StyleContribution {
  return encodeOverrideResolved(override, template, index).contribution;
}

/** {@link encodeOverride} plus the merged, validated preset (the next override's template). */
export function encodeOverrideResolved(
  override: Readonly<StyleOverride>,
  template: Readonly<StylePreset>,
  index: PaletteSlotIndex,
): { readonly contribution: StyleContribution; readonly resolved: StylePreset } {
  // The template already carries its Mood, and the caller expanded the override's (M21 §4.2).
  const resolved = mergeAndValidateStyle(template, [override as StyleOverride]);
  const values = encodeStyle(resolved);
  const mask = new Uint8Array(STYLE_LAYOUT.size);
  for (const source of STYLE_CHANNEL_SOURCES) {
    if (touches(override, resolved, source)) markChannel(mask, source);
  }
  const palette = typeof override.palette === "object" ? override.palette : undefined;
  const slots = palette?.slots as Record<string, Hex> | undefined;
  const paletteChanges = (slots !== undefined && Object.keys(slots).length > 0) ||
    PALETTE_KEYS.some((key) => palette?.[key] !== undefined);
  const contribution: StyleContribution = {
    values,
    mask,
    refs: STYLE_LAYOUT.colorRefs.map((path) => stringAt(override, path.split("."))),
    palette: paletteEntries(slots, index),
    paletteChanges,
    override: withoutProjection(override),
    projection: override.camera?.projection,
  };
  return { contribution, resolved };
}

/** A whole Style Preset as a contribution (a Style Zone naming a preset id): every channel. */
export function encodePresetContribution(
  preset: Readonly<StylePreset>,
  index: PaletteSlotIndex,
): StyleContribution {
  const values = encodeStyle(preset);
  const mask = new Uint8Array(STYLE_LAYOUT.size);
  for (const source of STYLE_CHANNEL_SOURCES) {
    const variant = source.variantCase;
    if (variant !== undefined && read(preset, variant.segments, variant.tag) !== variant.name) {
      continue;
    }
    markChannel(mask, source);
  }
  const { id: _id, ...override } = structuredClone(preset) as StylePreset;
  return {
    values,
    mask,
    refs: STYLE_LAYOUT.colorRefs.map((path) => stringAt(preset, path.split("."))),
    palette: paletteEntries(preset.palette.slots, index),
    paletteChanges: true,
    override: withoutProjection(override as StyleOverride),
    projection: preset.camera.projection,
  };
}

function markChannel(mask: Uint8Array, source: StyleChannelSource): void {
  const { offset, kind } = source.channel;
  const width = kind === "color" ? 3 : 1;
  if (FLOAT_IS_COLOR_REF[offset] === 1) return;
  mask.fill(1, offset, offset + width);
}

/** Whether `override` sets the value of channel `source` (see the module doc for the rules). */
function touches(
  override: Readonly<StyleOverride>,
  resolved: Readonly<StylePreset>,
  source: StyleChannelSource,
): boolean {
  const path = source.channel.path;
  const segments = source.segments;
  if (source.variantTag !== undefined) {
    return read(override, segments, source.variantTag) !== undefined;
  }
  const variant = source.variantCase;
  if (variant !== undefined) {
    const patch = read(override, variant.segments);
    if (patch === undefined) return false;
    if (read(resolved, variant.segments, variant.tag) !== variant.name) return false;
    // A patch that names the case replaces the whole object (resolve_style.ts): every field is set.
    return read(patch, [variant.tag]) !== undefined || read(override, segments) !== undefined;
  }
  if (path.startsWith("shading.bands.")) return read(override, ["shading", "bands"]) !== undefined;
  if (path.startsWith("materials.") && path.endsWith(".wrap")) {
    if (read(override, segments) !== undefined) return true;
    return read(override, ["shading", "wrap"]) !== undefined &&
      read(resolved, segments) === undefined;
  }
  if (path.startsWith("materials.") && path.endsWith(".microDetail.strength")) {
    return read(override, segments) !== undefined ||
      read(override, [...segments.slice(0, -1), "recipe"]) !== undefined;
  }
  return read(override, segments) !== undefined;
}

function stringAt(root: unknown, segments: readonly string[]): string | undefined {
  const value = read(root, segments);
  return typeof value === "string" ? value : undefined;
}

function read(root: unknown, segments: readonly string[], last?: string): unknown {
  let value = root;
  for (const segment of segments) {
    if (typeof value !== "object" || value === null) return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  if (last === undefined) return value;
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)[last]
    : undefined;
}

function withoutProjection(override: Readonly<StyleOverride>): Readonly<StyleOverride> {
  const copy = structuredClone(override) as StyleOverride & { camera?: Record<string, unknown> };
  if (copy.camera !== undefined) delete copy.camera.projection;
  return copy;
}
