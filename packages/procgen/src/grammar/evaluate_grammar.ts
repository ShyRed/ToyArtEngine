/**
 * Grammar evaluation (PROC-07; M11 contract §10.1): rewrites scopes breadth-first from `Lot`
 * until only terminals remain, collecting the attachments.
 *
 * @module
 */

import { type Seed, SeededRandom, type Vec3 } from "@toyart/core";
import { procgenErrors } from "../procgen_errors.ts";
import { objectSeed } from "../seeds/seed_hierarchy.ts";
import type {
  GrammarFace,
  GrammarPiece,
  GrammarRule,
  GrammarShape,
  GrammarSize,
} from "./grammar_rules.ts";

/** Grammar limits: rewrite depth and shapes per evaluation (TAE7912 beyond). */
export const GRAMMAR_LIMITS = { maxDepth: 16, maxShapes: 4096 } as const;

/** Something an `attach` placed on a scope. */
export interface GrammarAttachment {
  readonly piece: GrammarPiece;
  readonly at: GrammarFace;
  /** The scope the piece is attached to. */
  readonly scope: GrammarShape;
}

/** What an evaluation produced. */
export interface GrammarResult {
  /** Shapes no rule rewrote, in creation order. */
  readonly terminals: readonly GrammarShape[];
  /** Attachments in evaluation order. */
  readonly attachments: readonly GrammarAttachment[];
}

/** Options of {@link evaluateGrammar}. */
export interface GrammarOptions {
  readonly seed: Seed;
  /** Numeric params a size may name. */
  readonly params: Readonly<Record<string, number>>;
  /** Lot footprint: the Lot is (−width/2, 0, −depth/2) with size (width, 0, depth). */
  readonly lot: { readonly width: number; readonly depth: number };
  readonly maxDepth?: number;
  readonly maxShapes?: number;
}

/** A resolved size: absolute meters or a relative weight. */
type Size = { readonly kind: "absolute" | "relative"; readonly value: number };

const NUMBER = /^-?\d+(\.\d+)?$/;
const RELATIVE = /^(\d+(\.\d+)?)r$/;
const AXIS_INDEX = { x: "x", y: "y", z: "z" } as const;

/**
 * Evaluates `rules` from the symbol `Lot`. Several rules for a symbol: one is picked by weight
 * with `new SeededRandom(objectSeed(seed, shape.id))`. Fails with TAE7912 for an unknown param
 * name, a non-positive size or weight, a relative size outside split, depth > 16 or > 4096
 * shapes. Every rule's sizes are checked before evaluation starts.
 */
export function evaluateGrammar(
  rules: readonly GrammarRule[],
  options: GrammarOptions,
): GrammarResult {
  const maxDepth = options.maxDepth ?? GRAMMAR_LIMITS.maxDepth;
  const maxShapes = options.maxShapes ?? GRAMMAR_LIMITS.maxShapes;
  const resolve = (rule: GrammarRule, value: GrammarSize, allowRelative: boolean) =>
    resolveSize(rule.symbol, value, options.params, allowRelative);
  const bySymbol = new Map<string, GrammarRule[]>();
  for (const rule of rules) {
    checkRule(rule, resolve);
    const list = bySymbol.get(rule.symbol) ?? [];
    list.push(rule);
    bySymbol.set(rule.symbol, list);
  }
  let created = 0;
  const shape = (
    symbol: string,
    min: Vec3,
    size: Vec3,
    index: number,
    count: number,
    depth: number,
  ) => {
    if (created >= maxShapes) throw limitError(symbol, `more than ${maxShapes} shapes`);
    return { symbol, min, size, index, count, depth, id: created++ };
  };
  const queue: GrammarShape[] = [
    shape(
      "Lot",
      { x: -options.lot.width / 2, y: 0, z: -options.lot.depth / 2 },
      {
        x: options.lot.width,
        y: 0,
        z: options.lot.depth,
      },
      0,
      1,
      0,
    ),
  ];
  const terminals: GrammarShape[] = [];
  const attachments: GrammarAttachment[] = [];
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    const candidates = bySymbol.get(current.symbol);
    if (candidates === undefined) {
      terminals.push(current);
      continue;
    }
    if (current.depth >= maxDepth) throw limitError(current.symbol, `depth above ${maxDepth}`);
    const rule = pickRule(candidates, objectSeed(options.seed, current.id));
    const child = (symbol: string, min: Vec3, size: Vec3, index = 0, count = 1) =>
      queue.push(shape(symbol, min, size, index, count, current.depth + 1));
    switch (rule.op) {
      case "extrude":
        child(rule.then, current.min, {
          ...current.size,
          y: resolve(rule, rule.height, false).value,
        });
        break;
      case "split":
        splitShape(
          current,
          rule.axis,
          rule.parts.map((part) => ({
            size: resolve(rule, part.size, true),
            then: part.then ?? null,
          })),
          child,
        );
        break;
      case "repeat": {
        const axis = AXIS_INDEX[rule.axis];
        const extent = current.size[axis];
        const count = Math.max(
          1,
          Math.floor(extent / resolve(rule, rule.size, false).value + 1e-9),
        );
        for (let i = 0; i < count; i++) {
          child(
            rule.then,
            { ...current.min, [axis]: current.min[axis] + (extent * i) / count },
            {
              ...current.size,
              [axis]: extent / count,
            },
            i,
            count,
          );
        }
        break;
      }
      case "attach":
        attachments.push({ piece: rule.piece, at: rule.at, scope: current });
        if (rule.then !== undefined && rule.then !== "") {
          child(rule.then, current.min, current.size);
        }
        break;
    }
  }
  return { terminals, attachments };
}

function splitShape(
  shape: GrammarShape,
  axisName: "x" | "y" | "z",
  parts: readonly { size: Size; then: string | null }[],
  child: (symbol: string, min: Vec3, size: Vec3, index: number, count: number) => void,
): void {
  const axis = AXIS_INDEX[axisName];
  const extent = shape.size[axis];
  const absolute = parts.reduce(
    (sum, p) => sum + (p.size.kind === "absolute" ? p.size.value : 0),
    0,
  );
  const relative = parts.reduce(
    (sum, p) => sum + (p.size.kind === "relative" ? p.size.value : 0),
    0,
  );
  const scale = absolute > extent && absolute > 0 ? extent / absolute : 1;
  const rest = Math.max(0, extent - absolute * scale);
  let offset = shape.min[axis];
  parts.forEach((part, index) => {
    const length = part.size.kind === "absolute"
      ? part.size.value * scale
      : relative > 0
      ? (rest * part.size.value) / relative
      : 0;
    if (part.then !== null && part.then !== "" && length > 1e-9) {
      child(
        part.then,
        { ...shape.min, [axis]: offset },
        { ...shape.size, [axis]: length },
        index,
        parts.length,
      );
    }
    offset += length;
  });
}

function pickRule(candidates: readonly GrammarRule[], seed: Seed): GrammarRule {
  if (candidates.length === 1) return candidates[0];
  const weights = candidates.map((rule) => rule.weight ?? 1);
  const total = weights.reduce((sum, w) => sum + w, 0);
  let roll = new SeededRandom(seed).float() * total;
  for (let i = 0; i < candidates.length; i++) {
    roll -= weights[i];
    if (roll < 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

function checkRule(
  rule: GrammarRule,
  resolve: (rule: GrammarRule, value: GrammarSize, allowRelative: boolean) => Size,
): void {
  if (rule.weight !== undefined && !(rule.weight > 0)) {
    throw procgenErrors.invalidGrammar({
      symbol: rule.symbol,
      reason: `weight ${rule.weight} is not > 0`,
    });
  }
  if (rule.op === "extrude") resolve(rule, rule.height, false);
  if (rule.op === "repeat") resolve(rule, rule.size, false);
  if (rule.op === "split") { for (const part of rule.parts) resolve(rule, part.size, true); }
}

/** Resolves a size; TAE7912 for unknown names, non-positive values or misplaced weights. */
function resolveSize(
  symbol: string,
  value: GrammarSize,
  params: Readonly<Record<string, number>>,
  allowRelative: boolean,
): Size {
  let size: Size;
  if (typeof value === "number") size = { kind: "absolute", value };
  else {
    const text = value.trim();
    const relative = RELATIVE.exec(text);
    if (relative !== null) {
      if (!allowRelative) {
        throw procgenErrors.invalidGrammar({
          symbol,
          reason: `relative size "${text}" outside split`,
        });
      }
      size = { kind: "relative", value: Number(relative[1]) };
    } else if (NUMBER.test(text)) size = { kind: "absolute", value: Number(text) };
    else if (Object.hasOwn(params, text)) size = { kind: "absolute", value: params[text] };
    else {
      throw procgenErrors.invalidGrammar({
        symbol,
        reason: `unknown param "${text}" (known: ${Object.keys(params).sort().join(", ")})`,
      });
    }
  }
  if (!Number.isFinite(size.value) || size.value <= 0) {
    throw procgenErrors.invalidGrammar({ symbol, reason: `size ${String(value)} is not > 0` });
  }
  return size;
}

function limitError(symbol: string, reason: string) {
  return procgenErrors.invalidGrammar({ symbol, reason: `limit exceeded: ${reason}` });
}
