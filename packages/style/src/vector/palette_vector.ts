/**
 * The Palette Vector (M03 contract §4.1.1): OKLab triples for every Palette Slot name known to the
 * style stack (the union of every contributor), next to the Style Vector.
 *
 * - {@link PaletteSlotIndex}: slot name -> index, append-only, so indices stay stable until
 *   `layoutVersion` changes (a new slot name appeared).
 * - {@link PaletteEntries}: one contributor's own slots (sparse), built once per contributor.
 * - {@link DensePalette}: values and "defined" flags per slot index (base, transition ends, the
 *   evaluated result). A slot missing from a layer keeps the value below it; a slot defined by no
 *   contributor is written as {@link MISSING_COLOR} by the state (TAE4002 logged once).
 *
 * @module
 */

import type { Hex } from "@toyart/core";
import type { BlendWeight } from "./blend_vectors.ts";
import { hexToOklab } from "./oklab.ts";

/** OKLab triples for every Palette Slot name known to the stack (union of all contributors). */
export interface PaletteVectorView {
  /** This Tick's colors: 3 OKLab floats (L, a, b) per slot, at `3 · indexOf(slot)`. */
  readonly values: Readonly<Float64Array>;
  /** Last Tick's colors, same layout; render lerps previous -> values by the Frame alpha. */
  readonly previous: Readonly<Float64Array>;
  /** Slot index, or -1. Stable until layoutVersion changes. */
  indexOf(slot: string): number;
  /** Number of slot names known (the arrays hold 3 floats per slot). */
  readonly slotCount: number;
}

/** The magenta every renderer draws for a slot no contributor defines (TAE4002). */
export const MISSING_COLOR = "#FF00FF";

/** {@link MISSING_COLOR} in OKLab. */
export const MISSING_OKLAB: Readonly<Float64Array> = hexToOklab(MISSING_COLOR);

/** Slot name -> index, append-only (internal; one per StyleState or resolution). */
export class PaletteSlotIndex {
  /** Slot names by index. */
  readonly names: string[] = [];
  readonly #indices = new Map<string, number>();

  /** Number of known slot names. */
  get size(): number {
    return this.names.length;
  }

  /** Index of `name`, or -1. */
  indexOf(name: string): number {
    return this.#indices.get(name) ?? -1;
  }

  /** Index of `name`, appended when new. */
  add(name: string): number {
    const known = this.#indices.get(name);
    if (known !== undefined) return known;
    this.names.push(name);
    this.#indices.set(name, this.names.length - 1);
    return this.names.length - 1;
  }

  /** Forgets every name added after the first `size` (rolls back a failed resolution). */
  truncate(size: number): void {
    while (this.names.length > size) this.#indices.delete(this.names.pop()!);
  }
}

/** One contributor's own Palette Slots (sparse). */
export interface PaletteEntries {
  /** Slot index of each entry. */
  readonly indices: Readonly<Int32Array>;
  /** OKLab triple of each entry. */
  readonly values: Readonly<Float64Array>;
  /** Entry number by slot index, -1 when the contributor does not define the slot. Indices at or
   *  past its length were added later, so the contributor does not define them either. */
  readonly position: Readonly<Int32Array>;
}

/** The entries of `slots` (absent: none); new slot names are added to `index`. */
export function paletteEntries(
  slots: Readonly<Record<string, Hex>> | undefined,
  index: PaletteSlotIndex,
): PaletteEntries {
  const names = slots === undefined ? [] : Object.keys(slots);
  const indices = new Int32Array(names.map((name) => index.add(name)));
  const values = new Float64Array(names.length * 3);
  names.forEach((name, i) => hexToOklab(slots![name], values, i * 3));
  const position = new Int32Array(index.size).fill(-1);
  indices.forEach((slot, i) => (position[slot] = i));
  return { indices, values, position };
}

/** Entry number of `slot` in `entries`, or -1. */
export function entryOf(entries: PaletteEntries, slot: number): number {
  return slot >= 0 && slot < entries.position.length ? entries.position[slot] : -1;
}

/** OKLab values and "defined" flags per slot index. */
export interface DensePalette {
  values: Float64Array;
  defined: Uint8Array;
}

/** An all-undefined palette for `capacity` slots. */
export function createDensePalette(capacity: number): DensePalette {
  return { values: new Float64Array(capacity * 3), defined: new Uint8Array(capacity) };
}

/** A copy of `palette` grown to `capacity` slots (new slots undefined). */
export function resizeDensePalette(palette: DensePalette, capacity: number): DensePalette {
  if (palette.defined.length === capacity) return palette;
  const grown = createDensePalette(capacity);
  grown.values.set(palette.values.subarray(0, Math.min(palette.values.length, capacity * 3)));
  grown.defined.set(palette.defined.subarray(0, Math.min(palette.defined.length, capacity)));
  return grown;
}

/** `target = source` (same capacity). */
export function copyDensePalette(target: DensePalette, source: Readonly<DensePalette>): void {
  target.values.set(source.values);
  target.defined.set(source.defined);
}

/**
 * Applies a contributor's slots at weight `w`: a slot defined below lerps toward the entry; a slot
 * nobody below defines takes the entry's value at once (there is nothing to lerp from).
 */
export function applyPaletteEntries(
  target: DensePalette,
  entries: PaletteEntries,
  weight: BlendWeight,
): void {
  const w = weight[0];
  if (!(w > 0)) return;
  const { indices, values } = entries;
  for (let e = 0; e < indices.length; e++) {
    const slot = indices[e];
    const at = slot * 3;
    const from = e * 3;
    if (target.defined[slot] === 0 || w >= 1) {
      target.values[at] = values[from];
      target.values[at + 1] = values[from + 1];
      target.values[at + 2] = values[from + 2];
      target.defined[slot] = 1;
    } else {
      target.values[at] += (values[from] - target.values[at]) * w;
      target.values[at + 1] += (values[from + 1] - target.values[at + 1]) * w;
      target.values[at + 2] += (values[from + 2] - target.values[at + 2]) * w;
    }
  }
}

/**
 * The base Palette Vector of a Preset Blend: each slot averaged over the presets that define it,
 * with their weights renormalized among them (§4.1.1).
 */
export function meanPalette(
  contributors: readonly PaletteEntries[],
  weights: readonly number[],
  capacity: number,
): DensePalette {
  const palette = createDensePalette(capacity);
  const totals = new Float64Array(capacity);
  contributors.forEach((entries, k) => {
    const weight = weights[k];
    if (!(weight > 0)) return;
    for (let e = 0; e < entries.indices.length; e++) {
      const slot = entries.indices[e];
      totals[slot] += weight;
      for (let c = 0; c < 3; c++) {
        palette.values[slot * 3 + c] += entries.values[e * 3 + c] * weight;
      }
    }
  });
  for (let slot = 0; slot < capacity; slot++) {
    if (totals[slot] <= 0) continue;
    palette.defined[slot] = 1;
    for (let c = 0; c < 3; c++) palette.values[slot * 3 + c] /= totals[slot];
  }
  // A slot only one preset defines keeps its exact value (no division round-off).
  contributors.forEach((entries, k) => {
    if (!(weights[k] > 0)) return;
    for (let e = 0; e < entries.indices.length; e++) {
      const slot = entries.indices[e];
      if (totals[slot] === weights[k]) {
        palette.values.set(entries.values.subarray(e * 3, e * 3 + 3), slot * 3);
      }
    }
  });
  return palette;
}

/**
 * Base transition lerp `out = a + (b - a) t` per slot; a slot defined on one side only takes that
 * side's value. `out.defined` = defined on either side.
 */
export function lerpDensePalettes(
  out: DensePalette,
  a: Readonly<DensePalette>,
  b: Readonly<DensePalette>,
  weight: BlendWeight,
): void {
  const t = weight[0];
  const capacity = out.defined.length;
  for (let slot = 0; slot < capacity; slot++) {
    const inA = a.defined[slot] === 1;
    const inB = b.defined[slot] === 1;
    out.defined[slot] = inA || inB ? 1 : 0;
    for (let c = 0; c < 3; c++) {
      const i = slot * 3 + c;
      if (inA && inB) out.values[i] = a.values[i] + (b.values[i] - a.values[i]) * t;
      else if (inA) out.values[i] = a.values[i];
      else if (inB) out.values[i] = b.values[i];
    }
  }
}
