/**
 * The base of the style stack (M03 contract §4.3): the Preset Blend of a StyleSpec as a weighted
 * mean in vector space, plus its static overrides applied at full weight, in order.
 *
 * `buildStyleBase` validates everything it touches, so a failure throws before any state changes:
 * TAE4003 (unknown preset id), TAE4005 (bad weights), TAE4006 (unknown palette id), TAE4001 (an
 * invalid preset or override), TAE4012 (blend contributors or an override disagree on
 * `camera.projection`).
 *
 * @module
 */

import { resolveStyleWith } from "../resolve_style.ts";
import { expandPaletteOverride, type PaletteLookup } from "../resolve_style.ts";
import { styleErrors } from "../style_errors.ts";
import type { StyleOverride, StylePreset } from "../style_preset.ts";
import type { StyleRegistry } from "../style_registry.ts";
import { isStyleBlendSpec, normalizeBlend, overridesOf } from "../style_blend.ts";
import { expandMood } from "../moods/expand_mood.ts";
import type { StyleSpec } from "../style_spec.ts";
import { blendWeight, weightedMean } from "../vector/blend_vectors.ts";
import { encodeOverrideResolved, type StyleContribution } from "../vector/encode_override.ts";
import { encodeStyle } from "../vector/encode_style.ts";
import {
  type DensePalette,
  meanPalette,
  paletteEntries,
  type PaletteSlotIndex,
} from "../vector/palette_vector.ts";
import { STYLE_LAYOUT } from "../vector/style_layout.ts";
import { applyContribution, type RefResolver, type StyleFrame } from "./apply_contribution.ts";

/** A resolved base: vectors, references and the discrete template, plus its summary. */
export interface StyleBase extends StyleFrame {
  /** Discrete source of the materialized preset: heaviest preset plus the static overrides. */
  readonly template: Readonly<StylePreset>;
  /**
   * The presets a `mood` override takes its Lighting Mood from (M21 §4.2): the blend's presets,
   * heaviest first.
   */
  readonly moodSources: readonly Readonly<StylePreset>[];
  /** Normalized blend weights by preset id. */
  readonly blend: Readonly<Record<string, number>>;
  /** Number of static overrides. */
  readonly overrides: number;
  /** camera.projection shared by every contributor. */
  readonly projection: string;
  /** Distinguishes bases for the discrete-change signature (a new number per base). */
  readonly token: number;
}

/** What building a base needs from its StyleState (or from a pure resolution). */
export interface BaseContext {
  readonly registry: StyleRegistry;
  readonly index: PaletteSlotIndex;
  readonly resolver: RefResolver;
}

let nextToken = 1;

/** Static overrides apply at full weight. */
const FULL_WEIGHT = blendWeight(1);

/** Palette ids looked up in `registry` (TAE4006). */
export function registryLookup(registry: StyleRegistry): PaletteLookup {
  return (id) => registry.palette(id);
}

/** The base of `spec` plus `extraOverrides` (applied after the spec's own overrides). */
export function buildStyleBase(
  spec: StyleSpec,
  extraOverrides: readonly StyleOverride[],
  context: BaseContext,
): StyleBase {
  const { registry, index, resolver } = context;
  const lookup = registryLookup(registry);
  const contributors = contributorsOf(spec, registry, lookup);
  const heaviest = heaviestOf(contributors);
  const projection = heaviest.preset.camera.projection;
  for (const contributor of contributors) {
    if (contributor.weight > 0 && contributor.preset.camera.projection !== projection) {
      throw styleErrors.projectionNotBlendable({
        site: "A Preset Blend",
        from: projection,
        to: contributor.preset.camera.projection,
      });
    }
  }
  // M21 §4.2: every contributor's Lighting Mood is expanded before it is blended.
  const moodSources = moodSourcesOf(contributors);
  const overrides = [...(isStyleBlendSpec(spec) ? overridesOf(spec) : []), ...extraOverrides]
    .map((override) => expandMood(expandPaletteOverride(override, lookup), moodSources));
  const expanded = contributors.map((contributor) => expandMood(contributor.preset));
  const heaviestExpanded = expanded[contributors.indexOf(heaviest)];
  let template: Readonly<StylePreset> = heaviestExpanded;
  const contributions: StyleContribution[] = [];
  for (const override of overrides) {
    const overrideProjection = override?.camera?.projection;
    if (overrideProjection !== undefined && overrideProjection !== projection) {
      throw styleErrors.projectionNotBlendable({
        site: "A static style override",
        from: projection,
        to: overrideProjection,
      });
    }
    const encoded = encodeOverrideResolved(override, template, index);
    contributions.push(encoded.contribution);
    template = encoded.resolved;
  }
  const weights = contributors.map((contributor) => contributor.weight);
  const vector = new Float64Array(STYLE_LAYOUT.size);
  weightedMean(vector, expanded.map((preset) => encodeStyle(preset)), weights);
  const entries = contributors.map((c) => paletteEntries(c.preset.palette.slots, index));
  const palette: DensePalette = meanPalette(entries, weights, index.size);
  const refs = STYLE_LAYOUT.colorRefs.map((path) => refAt(heaviestExpanded, path));
  const frame: StyleFrame = { vector, palette, refs };
  for (const contribution of contributions) {
    applyContribution(frame, contribution, FULL_WEIGHT, resolver);
  }
  return {
    ...frame,
    template,
    moodSources,
    blend: Object.fromEntries(contributors.map((c) => [c.id, c.weight])),
    overrides: overrides.length,
    projection,
    token: nextToken++,
  };
}

/** Runs `build`; when it throws, slot names it added to `index` are removed again. */
export function withIndexRollback<T>(index: PaletteSlotIndex, build: () => T): T {
  const size = index.size;
  try {
    return build();
  } catch (error) {
    index.truncate(size);
    throw error;
  }
}

/** A frozen copy of an evaluated base (a transition's `fromBase`, a cancelled transition). */
export function snapshotBase(
  frame: Readonly<StyleFrame>,
  summary: Pick<StyleBase, "template" | "moodSources" | "blend" | "overrides" | "projection">,
): StyleBase {
  return {
    vector: frame.vector.slice(),
    palette: { values: frame.palette.values.slice(), defined: frame.palette.defined.slice() },
    refs: frame.refs.slice(),
    template: summary.template,
    moodSources: summary.moodSources,
    blend: summary.blend,
    overrides: summary.overrides,
    projection: summary.projection,
    token: nextToken++,
  };
}

interface Contributor {
  readonly id: string;
  readonly preset: Readonly<StylePreset>;
  readonly weight: number;
}

function contributorsOf(
  spec: StyleSpec,
  registry: StyleRegistry,
  lookup: PaletteLookup,
): Contributor[] {
  if (typeof spec === "string") return [{ id: spec, preset: registry.preset(spec), weight: 1 }];
  if (isStyleBlendSpec(spec)) {
    return Object.entries(normalizeBlend(spec.blend)).map(([id, weight]) => ({
      id,
      preset: registry.preset(id),
      weight,
    }));
  }
  const preset = resolveStyleWith(spec, [], lookup);
  return [{ id: preset.id, preset, weight: 1 }];
}

/** The heaviest contributor; ties go to the later key (§4.3 discrete rule). */
function heaviestOf(contributors: readonly Contributor[]): Contributor {
  let best = contributors[0];
  for (const contributor of contributors) {
    if (contributor.weight >= best.weight) best = contributor;
  }
  return best;
}

/** The contributors' presets, heaviest first (ties: the later key first, like {@link heaviestOf}). */
function moodSourcesOf(contributors: readonly Contributor[]): Readonly<StylePreset>[] {
  return contributors
    .map((contributor, index) => ({ contributor, index }))
    .sort((a, b) => b.contributor.weight - a.contributor.weight || b.index - a.index)
    .map((entry) => entry.contributor.preset);
}

function refAt(preset: Readonly<StylePreset>, path: string): string {
  let value: unknown = preset;
  for (const segment of path.split(".")) {
    value = (value as Record<string, unknown> | undefined)?.[segment];
  }
  return typeof value === "string" ? value : "#FFFFFF";
}
