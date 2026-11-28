/**
 * Applying one contribution (static override, Style Layer or Style Zone) to the evaluated style at
 * a weight (M03 contract §4.3), allocation-free once every reference string has been seen.
 *
 * Order per contribution:
 * 1. StyleColor channels. A reference the contribution sets resolves against its own palette
 *    first (palette key it sets, slot it defines), else against the palette below it. When the
 *    contribution changes the palette, every reference it does not set (the discrete string below)
 *    is re-resolved against its slots and keys the same way and lerped by its weight; a hex
 *    reference never moves with the palette. A reference string itself switches at weight >= 0.5.
 * 2. Every masked channel: `lerpMasked`.
 * 3. Its Palette Slots (a slot it does not define keeps the value below).
 *
 * @module
 */

import { PALETTE_KEYS, type PaletteKey } from "../style_color.ts";
import { type BlendWeight, lerpMasked } from "../vector/blend_vectors.ts";
import { COLOR_REF_OFFSETS, PALETTE_KEY_OFFSETS } from "../vector/channel_tables.ts";
import type { StyleContribution } from "../vector/encode_override.ts";
import { hexToOklab } from "../vector/oklab.ts";
import {
  applyPaletteEntries,
  type DensePalette,
  entryOf,
  type PaletteSlotIndex,
} from "../vector/palette_vector.ts";

/** The evaluated style a stack writes into: Style Vector, Palette Vector, reference strings. */
export interface StyleFrame {
  vector: Float64Array;
  palette: DensePalette;
  /** Current discrete StyleColor reference per `STYLE_LAYOUT.colorRefs` entry. */
  readonly refs: string[];
}

const REF_HEX = 0;
const REF_KEY = 1;
const REF_SLOT = 2;
const HEX = /^#[0-9A-Fa-f]{6}$/;

/** What a reference string resolves through. */
interface RefDescriptor {
  readonly kind: typeof REF_HEX | typeof REF_KEY | typeof REF_SLOT;
  /** OKLab of a hex reference. */
  readonly oklab: Float64Array;
  /** Offset of the `palette.<key>` channel of a key reference. */
  readonly keyOffset: number;
  /** Slot name of a slot reference. */
  readonly slot: string;
  /** Slot index once known (-1 until the slot name appears in the index). */
  slotIndex: number;
}

/** Caches one descriptor per reference string (allocates only for strings not seen before). */
export class RefResolver {
  readonly #descriptors = new Map<string, RefDescriptor>();
  readonly #index: PaletteSlotIndex;

  constructor(index: PaletteSlotIndex) {
    this.#index = index;
  }

  /**
   * The descriptor of `ref`, with its slot index refreshed when the slot appeared meanwhile, or
   * when the index no longer names this slot (a failed call rolled the index back and the index
   * was reused by another slot name).
   */
  describe(ref: string): RefDescriptor {
    let descriptor = this.#descriptors.get(ref);
    if (descriptor === undefined) {
      const isKey = (PALETTE_KEYS as readonly string[]).includes(ref);
      descriptor = {
        kind: HEX.test(ref) ? REF_HEX : isKey ? REF_KEY : REF_SLOT,
        oklab: HEX.test(ref) ? hexToOklab(ref) : new Float64Array(3),
        keyOffset: isKey ? PALETTE_KEY_OFFSETS[ref as PaletteKey] : -1,
        slot: ref,
        slotIndex: -1,
      };
      this.#descriptors.set(ref, descriptor);
    }
    if (
      descriptor.kind === REF_SLOT &&
      (descriptor.slotIndex < 0 || this.#index.names[descriptor.slotIndex] !== descriptor.slot)
    ) {
      descriptor.slotIndex = this.#index.indexOf(descriptor.slot);
    }
    return descriptor;
  }
}

/** Applies `contribution` to `frame` at `weight` (0 = nothing, >= 1 = its exact values). */
export function applyContribution(
  frame: StyleFrame,
  contribution: StyleContribution,
  weight: BlendWeight,
  resolver: RefResolver,
): void {
  if (!(weight[0] > 0)) return;
  applyColorRefs(frame, contribution, weight, resolver);
  lerpMasked(frame.vector, contribution.values, weight, contribution.mask);
  applyPaletteEntries(frame.palette, contribution.palette, weight);
}

function applyColorRefs(
  frame: StyleFrame,
  contribution: StyleContribution,
  weight: BlendWeight,
  resolver: RefResolver,
): void {
  const w = weight[0];
  const { refs, mask, values, palette, paletteChanges } = contribution;
  const vector = frame.vector;
  for (let i = 0; i < COLOR_REF_OFFSETS.length; i++) {
    const own = refs[i];
    if (own === undefined && !paletteChanges) continue;
    const descriptor = resolver.describe(own ?? frame.refs[i]);
    let source: Readonly<Float64Array> | null = null;
    let at = 0;
    if (descriptor.kind === REF_HEX) {
      if (own !== undefined) source = descriptor.oklab;
    } else if (descriptor.kind === REF_KEY) {
      if (mask[descriptor.keyOffset] === 1) {
        source = values;
        at = descriptor.keyOffset;
      } else if (own !== undefined) {
        source = vector;
        at = descriptor.keyOffset;
      }
    } else {
      const slot = descriptor.slotIndex;
      const entry = entryOf(palette, slot);
      if (entry >= 0) {
        source = palette.values;
        at = entry * 3;
      } else if (own !== undefined && slot >= 0 && frame.palette.defined[slot] === 1) {
        source = frame.palette.values;
        at = slot * 3;
      }
    }
    if (source !== null) {
      const offset = COLOR_REF_OFFSETS[i];
      for (let c = 0; c < 3; c++) {
        if (w >= 1) vector[offset + c] = source[at + c];
        else vector[offset + c] += (source[at + c] - vector[offset + c]) * w;
      }
    }
    if (own !== undefined && w >= 0.5) frame.refs[i] = own;
  }
}
