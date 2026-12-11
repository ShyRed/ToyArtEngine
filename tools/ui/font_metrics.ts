/**
 * Reads the metrics of a WOFF2 font and computes the descriptors of its fallback face (M22
 * contract §4.3): `size-adjust`, `ascent-override`, `descent-override` and `line-gap-override` for
 * a `"<Family> Fallback"` face on a local system font, so text laid out in the fallback takes the
 * same room as text in the web font and the swap moves nothing.
 *
 * The width is the capsize-style `xWidthAvg`: the advance widths of the lowercase Latin letters and
 * the space, weighted by their frequency in English text (`cmap` + `hmtx`). Arial's 904/2048 and
 * Courier New's 1229/2048 are the same measure. `OS/2.xAvgCharWidth` is read too, but modern fonts
 * average it over every glyph, which overstates the width of running text.
 *
 * @module
 */

import { readWoff2Tables, type Woff2Table } from "./woff2_tables.ts";

/** The metrics of a font, in font units. */
export interface FontUnitsMetrics {
  /** `head.unitsPerEm`. */
  readonly unitsPerEm: number;
  /** `hhea.ascender` (positive). */
  readonly ascender: number;
  /** `hhea.descender` (negative or 0). */
  readonly descender: number;
  /** `hhea.lineGap`. */
  readonly lineGap: number;
  /** `OS/2.xAvgCharWidth`. */
  readonly xAvgCharWidth: number;
  /** Frequency-weighted advance of `a`-`z` and the space (capsize's `xWidthAvg`), rounded. */
  readonly xWidthAvg: number;
}

/** A local system font a fallback face is built on. */
export interface FallbackFontMetrics {
  readonly unitsPerEm: number;
  /** Capsize's `xWidthAvg` of the font. */
  readonly xWidthAvg: number;
}

/** Arial's metrics: the fallback of the sans-serif families. */
export const ARIAL_METRICS: FallbackFontMetrics = { unitsPerEm: 2048, xWidthAvg: 904 };

/** Courier New's metrics: the fallback of the monospace family. */
export const COURIER_NEW_METRICS: FallbackFontMetrics = { unitsPerEm: 2048, xWidthAvg: 1229 };

/** The `@font-face` descriptors of a fallback face, as percentages (2 decimals). */
export interface FallbackFaceMetrics {
  readonly sizeAdjust: number;
  readonly ascentOverride: number;
  readonly descentOverride: number;
  readonly lineGapOverride: number;
}

/** Frequency of the lowercase letters and the space in English text (capsize's weighting). */
// deno-fmt-ignore
const CHARACTER_WEIGHTS: Readonly<Record<string, number>> = {
  a: 0.0668, b: 0.0122, c: 0.0228, d: 0.0348, e: 0.1039, f: 0.0182, g: 0.0165, h: 0.0499,
  i: 0.057, j: 0.0013, k: 0.0063, l: 0.0329, m: 0.0197, n: 0.0552, o: 0.0614, p: 0.0158,
  q: 0.0008, r: 0.049, s: 0.0518, t: 0.0741, u: 0.0226, v: 0.008, w: 0.0193, x: 0.0012,
  y: 0.0162, z: 0.0006, " ": 0.1818,
};

function tableView(tables: Map<string, Woff2Table>, tag: string, minBytes: number): DataView {
  const table = tables.get(tag);
  if (table === undefined || table.bytes.byteLength < minBytes) {
    throw new Error(`font has no complete "${tag}" table`);
  }
  if (table.transformed) throw new Error(`font stores "${tag}" transformed; it is not read`);
  return new DataView(table.bytes.buffer, table.bytes.byteOffset, table.bytes.byteLength);
}

/** A `cmap` lookup: character code to glyph id (0 when the font has no glyph). */
type GlyphLookup = (codePoint: number) => number;

function format4Lookup(cmap: DataView, start: number): GlyphLookup {
  const segCount = cmap.getUint16(start + 6) / 2;
  const endCodes = start + 14;
  const startCodes = endCodes + segCount * 2 + 2;
  const idDeltas = startCodes + segCount * 2;
  const idRangeOffsets = idDeltas + segCount * 2;
  return (codePoint) => {
    for (let segment = 0; segment < segCount; segment++) {
      if (cmap.getUint16(endCodes + segment * 2) < codePoint) continue;
      const first = cmap.getUint16(startCodes + segment * 2);
      if (first > codePoint) return 0;
      const delta = cmap.getInt16(idDeltas + segment * 2);
      const rangeOffsetAt = idRangeOffsets + segment * 2;
      const rangeOffset = cmap.getUint16(rangeOffsetAt);
      if (rangeOffset === 0) return (codePoint + delta) & 0xffff;
      const glyph = cmap.getUint16(rangeOffsetAt + rangeOffset + (codePoint - first) * 2);
      return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
    }
    return 0;
  };
}

function format12Lookup(cmap: DataView, start: number): GlyphLookup {
  const groups = cmap.getUint32(start + 12);
  return (codePoint) => {
    for (let group = 0; group < groups; group++) {
      const at = start + 16 + group * 12;
      const first = cmap.getUint32(at);
      if (codePoint >= first && codePoint <= cmap.getUint32(at + 4)) {
        return cmap.getUint32(at + 8) + codePoint - first;
      }
    }
    return 0;
  };
}

/** The best Unicode subtable of `cmap`: format 12, else format 4. */
function readCmap(cmap: DataView): GlyphLookup {
  const subtables = cmap.getUint16(2);
  let format4: number | undefined;
  for (let i = 0; i < subtables; i++) {
    const platform = cmap.getUint16(4 + i * 8);
    const encoding = cmap.getUint16(6 + i * 8);
    const offset = cmap.getUint32(8 + i * 8);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode) continue;
    const format = cmap.getUint16(offset);
    if (format === 12) return format12Lookup(cmap, offset);
    if (format === 4) format4 ??= offset;
  }
  if (format4 === undefined) throw new Error("font has no Unicode cmap subtable (format 4 or 12)");
  return format4Lookup(cmap, format4);
}

/** Frequency-weighted advance width of {@link CHARACTER_WEIGHTS} in font units. */
function weightedAdvance(tables: Map<string, Woff2Table>, numberOfHMetrics: number): number {
  const glyphOf = readCmap(tableView(tables, "cmap", 4));
  const hmtx = tableView(tables, "hmtx", numberOfHMetrics * 4);
  let sum = 0;
  let weights = 0;
  for (const [character, weight] of Object.entries(CHARACTER_WEIGHTS)) {
    const glyph = glyphOf(character.codePointAt(0)!);
    if (glyph === 0) throw new Error(`font has no glyph for "${character}"`);
    const metric = Math.min(glyph, numberOfHMetrics - 1);
    sum += hmtx.getUint16(metric * 4) * weight;
    weights += weight;
  }
  return sum / weights;
}

/** Reads `head`, `hhea`, `OS/2`, `cmap` and `hmtx` of a WOFF2 file. */
export function readFontMetrics(file: Uint8Array): FontUnitsMetrics {
  const tables = readWoff2Tables(file);
  const head = tableView(tables, "head", 54);
  const hhea = tableView(tables, "hhea", 36);
  const os2 = tableView(tables, "OS/2", 4);
  return {
    unitsPerEm: head.getUint16(18),
    ascender: hhea.getInt16(4),
    descender: hhea.getInt16(6),
    lineGap: hhea.getInt16(8),
    xAvgCharWidth: os2.getInt16(2),
    xWidthAvg: Math.round(weightedAdvance(tables, hhea.getUint16(34))),
  };
}

function percent(value: number): number {
  return Math.round(value * 10000) / 100;
}

/**
 * The fallback face's descriptors: `size-adjust` scales the fallback's average text width to the
 * web font's, and the vertical overrides are the web font's metrics divided by that scale (the
 * browser multiplies them by `size-adjust` again).
 */
export function fallbackFaceMetrics(
  font: FontUnitsMetrics,
  fallback: FallbackFontMetrics,
): FallbackFaceMetrics {
  const sizeAdjust = (font.xWidthAvg / font.unitsPerEm) /
    (fallback.xWidthAvg / fallback.unitsPerEm);
  return {
    sizeAdjust: percent(sizeAdjust),
    ascentOverride: percent(font.ascender / font.unitsPerEm / sizeAdjust),
    descentOverride: percent(Math.abs(font.descender) / font.unitsPerEm / sizeAdjust),
    lineGapOverride: percent(font.lineGap / font.unitsPerEm / sizeAdjust),
  };
}
