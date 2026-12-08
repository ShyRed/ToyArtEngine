/**
 * Style specs and their pure resolution (STY-04, M03 contract §4.2).
 *
 * A spec is one Style Preset (by id or as an object) or a Preset Blend with overrides. Resolution
 * runs the same vector math as the `style` Resource (§4.3): the weighted mean of the presets, the
 * overrides on top, then the vector decoded back into a StylePreset (numbers and colors from the
 * vector, discrete fields from the heaviest preset; ties go to the later key).
 *
 * @module
 */

import { buildStyleBase } from "./layers/style_base.ts";
import { RefResolver } from "./layers/apply_contribution.ts";
import { dioramaPreset } from "./presets/diorama.ts";
import { resolveStyle } from "./resolve_style.ts";
import type { StyleOverride, StylePreset, StylePresetId } from "./style_preset.ts";
import { createStyleRegistry, type StyleRegistry } from "./style_registry.ts";
import { decodeStyle } from "./vector/decode_style.ts";
import { PaletteSlotIndex } from "./vector/palette_vector.ts";

/** What a Game's style is: one Style Preset, or a Preset Blend with overrides. */
export type StyleSpec = StylePresetId | StylePreset | StyleBlendSpec;

/** A Preset Blend with optional overrides (the exit-criterion shape). */
export interface StyleBlendSpec {
  /** Style Preset id -> weight. Weights are normalized to sum 1; each must be finite and >= 0, the
   *  sum > 0 (TAE4005). Ids: shipped presets or presets registered with registerPreset. */
  readonly blend: Readonly<Record<string, number>>;
  /** Applied in order on top of the blend (palette may be a registered palette id). */
  readonly overrides?: StyleOverride | readonly StyleOverride[];
}

/**
 * Pure: the materialized StylePreset of a spec (shipped registry unless one is given). Throws
 * TAE4001, TAE4003, TAE4005, TAE4006 and TAE4012 (blend contributors or an override disagree on
 * `camera.projection`).
 */
export function resolveStyleSpec(spec: StyleSpec, registry?: StyleRegistry): StylePreset {
  const known = registry ?? createStyleRegistry();
  const index = new PaletteSlotIndex();
  const base = buildStyleBase(spec, [], {
    registry: known,
    index,
    resolver: new RefResolver(index),
  });
  return decodeStyle(base.vector, base.template, base.palette, index.names);
}

/**
 * A full preset from a partial one: missing fields from Diorama v3, then validated (TAE4001,
 * TAE4015). A partial that sets `moods` gets only its own Moods (and must set `mood` to one of
 * them unless it keeps a Diorama Mood id); one without `moods` gets Diorama's.
 */
export function completeStylePreset(partial: StyleOverride & { id: string }): StylePreset {
  const base = partial.moods === undefined
    ? dioramaPreset as StylePreset
    : { ...(dioramaPreset as StylePreset), moods: {} };
  return resolveStyle(base, [partial]);
}
