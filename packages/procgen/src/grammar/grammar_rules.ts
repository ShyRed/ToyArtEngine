/**
 * Building grammar rules (PROC-07; M11 contract §10.1): four operators (`extrude`, `split`,
 * `repeat`, `attach`) over axis-aligned scopes. Rules are data in the Generator Preset.
 *
 * @module
 */

import { field, type Vec3 } from "@toyart/core";
import { KIT_PIECE_KINDS, type KitPieceKind } from "../kit/kit_piece_kinds.ts";

/**
 * A number, a numeric string ("1.2"), the name of a numeric building param ("floorHeight"), or
 * "<n>r" (relative weight, split only). Presets write strings (the params schema has no
 * number-or-string field).
 */
export type GrammarSize = number | string;

/** Kit Piece kinds and toy parts an `attach` can place. */
export const GRAMMAR_PIECES = [...KIT_PIECE_KINDS, "door", "window", "chimney"] as const;

/** Something an `attach` places. */
export type GrammarPiece = KitPieceKind | "door" | "window" | "chimney";

/** Where an `attach` places: every outer vertical face, one face, the top or the bottom. */
export const GRAMMAR_FACES = ["faces", "front", "back", "left", "right", "top", "bottom"] as const;

/** One `attach` location. */
export type GrammarFace = typeof GRAMMAR_FACES[number];

/** One rule. Several rules for one symbol are picked by `weight` (default 1). */
export type GrammarRule =
  | {
    readonly symbol: string;
    readonly weight?: number;
    readonly op: "extrude";
    readonly height: GrammarSize;
    readonly then: string;
  }
  | {
    readonly symbol: string;
    readonly weight?: number;
    readonly op: "split";
    readonly axis: "x" | "y" | "z";
    /** `then` null, absent or "" leaves a gap. */
    readonly parts: readonly { readonly size: GrammarSize; readonly then?: string | null }[];
  }
  | {
    readonly symbol: string;
    readonly weight?: number;
    readonly op: "repeat";
    readonly axis: "x" | "y" | "z";
    readonly size: GrammarSize;
    readonly then: string;
  }
  | {
    readonly symbol: string;
    readonly weight?: number;
    readonly op: "attach";
    readonly piece: GrammarPiece;
    readonly at: GrammarFace;
    /** Follow-up symbol on the same scope (chains several attaches, e.g. a chimney on a roof). */
    readonly then?: string;
  };

/** An axis-aligned scope in building space (meters, +Z front). */
export interface GrammarShape {
  readonly symbol: string;
  readonly min: Vec3;
  readonly size: Vec3;
  /** Position among its siblings and their count (split and repeat parts). */
  readonly index: number;
  readonly count: number;
  /** Unique per evaluation (creation order); seeds rule choice and attachments. */
  readonly id: number;
  /** Rewrite depth: 0 for the Lot. */
  readonly depth: number;
}

const AXES = ["x", "y", "z"] as const;
const size = () =>
  field.string({ default: "1", maxLength: 64, doc: "Size: number, param or <n>r." });
const symbol = () => field.string({ default: "Lot", maxLength: 64 });
const weight = () => field.optional(field.number({ default: 1, min: 0 }));

/** The params-schema field of a rules list (a variant per operator, tagged by `op`). */
export function grammarRulesField(defaults: readonly GrammarRule[]) {
  return field.list(grammarRuleField, {
    maxLength: 256,
    default: defaults as never,
    doc: "Grammar rules, rewritten breadth-first from the symbol Lot.",
  });
}

const grammarRuleField = field.variant("op", {
  extrude: { symbol: symbol(), weight: weight(), height: size(), then: symbol() },
  split: {
    symbol: symbol(),
    weight: weight(),
    axis: field.enum(AXES, { default: "y" }),
    parts: field.list(
      field.object({ size: size(), then: field.optional(field.string({ maxLength: 64 })) }),
      { maxLength: 64 },
    ),
  },
  repeat: {
    symbol: symbol(),
    weight: weight(),
    axis: field.enum(AXES, { default: "y" }),
    size: size(),
    then: symbol(),
  },
  attach: {
    symbol: symbol(),
    weight: weight(),
    piece: field.enum(GRAMMAR_PIECES, { default: "wall" }),
    at: field.enum(GRAMMAR_FACES, { default: "faces" }),
    then: field.optional(field.string({ maxLength: 64 })),
  },
}, { default: "attach" });

/**
 * The cottage grammar (the default of `building@1`): a floor slab, walls per storey with a door
 * in the middle of the ground floor front, windows by `windowChance`, a roof and a chimney.
 */
export const COTTAGE_RULES: readonly GrammarRule[] = [
  { symbol: "Lot", op: "attach", piece: "floor", at: "bottom", then: "House" },
  { symbol: "House", op: "extrude", height: "totalHeight", then: "Shell" },
  { symbol: "Shell", op: "attach", piece: "roof", at: "top", then: "Chimney" },
  { symbol: "Chimney", op: "attach", piece: "chimney", at: "top", then: "Storeys" },
  {
    symbol: "Storeys",
    op: "split",
    axis: "y",
    parts: [{ size: "floorHeight", then: "Ground" }, { size: "1r", then: "Upper" }],
  },
  { symbol: "Upper", op: "repeat", axis: "y", size: "floorHeight", then: "Storey" },
  { symbol: "Ground", op: "attach", piece: "door", at: "front", then: "Storey" },
  { symbol: "Storey", op: "attach", piece: "wall", at: "faces" },
];
