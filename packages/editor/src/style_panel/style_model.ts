/**
 * The style panel's logic (EDT-16, M08 §15.1): the Level's Preset Blend as slider weights, the
 * Style setting a slider change writes, the compare captures and "Save as Style Preset".
 *
 * @module
 */

import { formatDocument } from "@toyart/assets";
import {
  dioramaPreset,
  storybookPreset,
  type StyleOverride,
  type StylePreset,
  type StylePresetId,
  type StyleSpec,
} from "@toyart/style";
import type { ProjectDocumentsClient, PutResult } from "../save/seams.ts";
import { normalizeBlend } from "../levels/new_level.ts";

/** The Style Presets every Game has registered (the shipped ones). */
export const SHIPPED_PRESET_IDS: readonly string[] = [dioramaPreset.id, storybookPreset.id];

/** Style Preset id -> weight (not necessarily normalised). */
export type BlendWeights = Readonly<Record<string, number>>;

/** The weights of a Style setting: a preset id or object weighs 1, a blend its weights. */
export function blendOf(spec: StyleSpec | undefined): BlendWeights {
  if (spec === undefined) return { [dioramaPreset.id]: 1 };
  if (typeof spec === "string") return { [spec]: 1 };
  if ("blend" in spec) return { ...spec.blend };
  return { [spec.id]: 1 };
}

/** The overrides of a Style setting (only blends carry them). */
export function overridesOf(spec: StyleSpec | undefined): readonly StyleOverride[] {
  if (spec === undefined || typeof spec === "string" || !("blend" in spec)) return [];
  const overrides = spec.overrides;
  if (overrides === undefined) return [];
  return Array.isArray(overrides) ? overrides : [overrides as StyleOverride];
}

/** One slider per preset: the shipped ones, then any other preset the blend names. */
export function sliderPresetIds(
  weights: BlendWeights,
  extra: readonly string[] = [],
): readonly string[] {
  const ids = [...SHIPPED_PRESET_IDS, ...extra];
  for (const id of Object.keys(weights)) if (!ids.includes(id)) ids.push(id);
  return ids;
}

/** Weights with `id` set to `weight` (clamped to 0..1). */
export function withWeight(weights: BlendWeights, id: string, weight: number): BlendWeights {
  return { ...weights, [id]: Math.min(1, Math.max(0, Number.isFinite(weight) ? weight : 0)) };
}

/**
 * The Style setting the sliders and overrides describe: `{ blend, overrides? }` with the blend
 * normalised; null when every weight is 0 (the change is refused, the setting stays).
 */
export function styleSpecOf(
  weights: BlendWeights,
  overrides: readonly StyleOverride[] = [],
): StyleSpec | null {
  const blend = normalizeBlend(weights);
  if (blend === null) return null;
  return overrides.length === 0 ? { blend } : { blend, overrides };
}

/** One compare capture: what was rendered and the image. */
export interface StyleCapture {
  readonly label: string;
  readonly image: Blob;
}

/**
 * Captures the current view once per preset and once with the blend (`style.set`, one capture
 * each), then restores `current`. The style is restored even when a capture fails.
 */
export async function compareStyles(input: {
  readonly style: { set(spec: StyleSpec): void };
  readonly capture: () => Promise<Blob>;
  readonly presetIds: readonly string[];
  readonly blend: StyleSpec;
  readonly current: StyleSpec;
}): Promise<readonly StyleCapture[]> {
  const captures: StyleCapture[] = [];
  const targets: [string, StyleSpec][] = [
    // Registered custom presets are named by id too; StylePresetId lists only the shipped ones.
    ...input.presetIds.map((id): [string, StyleSpec] => [id, id as StylePresetId]),
    ["blend", input.blend],
  ];
  try {
    for (const [label, spec] of targets) {
      input.style.set(spec);
      captures.push({ label, image: await input.capture() });
    }
  } finally {
    input.style.set(input.current);
  }
  return captures;
}

/** The Data Document "Save as Style Preset" writes (`data.style-<name>`, §15.1). */
export interface StylePresetDocument {
  readonly type: "stylePreset";
  readonly formatVersion: 2;
  readonly id: string;
  readonly preset: StylePreset;
}

/** Why `name` cannot name a Style Preset document, or null. */
export function presetNameProblem(name: string): string | null {
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) && name.length <= 80
    ? null
    : "Use lower-case letters, digits and single hyphens (for example warm-yard).";
}

/** The document of a materialised preset saved under `name` (the preset's id becomes `name`). */
export function stylePresetDocument(name: string, preset: StylePreset): StylePresetDocument {
  const problem = presetNameProblem(name);
  if (problem !== null) throw new RangeError(`Invalid Style Preset name "${name}": ${problem}`);
  return {
    type: "stylePreset",
    formatVersion: 2,
    id: `data.style-${name}`,
    preset: { ...preset, id: name },
  };
}

/** Writes the Style Preset document (create when `revision` is null, else update). */
export async function saveStylePreset(
  documents: ProjectDocumentsClient,
  document: StylePresetDocument,
  revision: string | null,
): Promise<PutResult> {
  return await documents.put(document.id, formatDocument(document), revision);
}
