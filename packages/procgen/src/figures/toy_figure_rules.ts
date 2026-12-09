/**
 * Rules of a Toy Figure spec (M21 contract §15.1, PROC-35): validation (TAE7964), the random spec
 * of a crowd figure (`randomToyFigureSpec`) and the conversion to and from `toyFigure@1` params.
 * Pure. Kept apart from `toy_figure_spec.ts`, which the eager `@toyart/procgen` entry re-exports.
 *
 * @module
 */

import { deriveSeed, SeededRandom } from "@toyart/core";
import { procgenErrors } from "../procgen_errors.ts";
import {
  FIGURE_PARTS,
  type FigurePartSlot,
  type ToyFigureArchetype,
  type ToyFigureSpec,
} from "./toy_figure_spec.ts";

/** Eye shapes of a Face Decal. */
export const FIGURE_EYES: readonly ToyFigureSpec["face"]["eyes"][] = ["dot", "oval", "button"];
/** Mouth sets of a Face Decal. */
export const FIGURE_MOUTHS: readonly ToyFigureSpec["face"]["mouth"][] = ["smile", "line", "open"];

const SLOT_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const PART_SLOTS: readonly FigurePartSlot[] = ["hat", "hair", "tool", "backpack"];
const COLOR_KEYS = ["body", "accent", "skin", "face"] as const;
const PROPORTIONS = ["headScale", "limbThickness", "bodyRoundness", "legLength"] as const;

/** Every problem of `spec` as text (empty when valid). Never throws. */
export function toyFigureSpecProblems(spec: unknown): string[] {
  const s = objectOf(spec);
  if (s === undefined) return ["the spec is not an object"];
  const problems: string[] = [];
  if (s.archetype !== "humanoid" && s.archetype !== "critter") {
    problems.push(`archetype: ${JSON.stringify(s.archetype)} is not humanoid or critter`);
  }
  if (!inRange(s.height, 0.4, 2)) problems.push(`height: ${String(s.height)} is not in 0.4..2 m`);
  for (const key of PROPORTIONS) {
    if (!inRange(s[key], 0, 1)) problems.push(`${key}: ${String(s[key])} is not in 0..1`);
  }
  problems.push(...partProblems(s.parts));
  const colors = objectOf(s.colors);
  for (const key of COLOR_KEYS) {
    const slot = colors?.[key];
    if (typeof slot !== "string" || !SLOT_NAME.test(slot)) {
      problems.push(`colors.${key}: ${JSON.stringify(slot)} is not a Palette Slot id`);
    }
  }
  const face = objectOf(s.face);
  if (!(FIGURE_EYES as readonly unknown[]).includes(face?.eyes)) {
    problems.push(`face.eyes: ${JSON.stringify(face?.eyes)} is not one of ${FIGURE_EYES}`);
  }
  if (!(FIGURE_MOUTHS as readonly unknown[]).includes(face?.mouth)) {
    problems.push(`face.mouth: ${JSON.stringify(face?.mouth)} is not one of ${FIGURE_MOUTHS}`);
  }
  const detail = s.detail;
  if (typeof detail !== "number" || !Number.isInteger(detail) || detail < 0 || detail > 3) {
    problems.push(`detail: ${String(detail)} is not an integer in 0..3`);
  }
  return problems;
}

function partProblems(value: unknown): string[] {
  const parts = objectOf(value);
  if (parts === undefined) return ["parts: not an object"];
  const problems: string[] = [];
  for (const key of Object.keys(parts)) {
    if (!(PART_SLOTS as readonly string[]).includes(key)) {
      problems.push(`parts.${key}: unknown slot (slots: ${PART_SLOTS.join(", ")})`);
    }
  }
  for (const slot of PART_SLOTS) {
    const part = parts[slot];
    if (part === null || part === undefined) continue;
    if (typeof part !== "string" || !FIGURE_PARTS[slot].includes(part)) {
      problems.push(
        `parts.${slot}: unknown part ${JSON.stringify(part)} (${FIGURE_PARTS[slot].join(", ")})`,
      );
    }
  }
  return problems;
}

/** Throws TAE7964 listing every problem of `spec`; `site` names the caller. */
export function validateToyFigureSpec(
  spec: unknown,
  site = "toyFigure",
): asserts spec is ToyFigureSpec {
  const problems = toyFigureSpecProblems(spec);
  if (problems.length > 0) throw procgenErrors.invalidToyFigureSpec({ site, problems });
}

/** Body and accent Palette Slots of random figures (shared slots: every preset has them). */
const BODY_SLOTS = [
  "hero-primary",
  "coral",
  "mint",
  "sky-blue",
  "lavender",
  "sunflower",
  "bubblegum",
  "tomato",
];
/** Skin Palette Slots of random humanoids. */
const SKIN_SLOTS = ["cream", "warm-paper", "light-wood", "bubblegum"];

/**
 * Pure: a valid spec from `seed` for crowds (the `toyFigure` Component's default when it stores no
 * spec). Heights 0.9–1.15 m (humanoid) or 0.5–0.75 m (critter), proportions 0.2–0.8, a few parts,
 * body and accent from shared accent slots, detail 2 (the glue replaces it with the Quality's).
 */
export function randomToyFigureSpec(seed: number, archetype: ToyFigureArchetype): ToyFigureSpec {
  const random = new SeededRandom(deriveSeed(seed, "toyFigure", archetype));
  const humanoid = archetype === "humanoid";
  const height = humanoid ? random.range(0.9, 1.15) : random.range(0.5, 0.75);
  const proportion = () => Math.round(random.range(0.2, 0.8) * 1000) / 1000;
  const part = (slot: FigurePartSlot, chance: number) =>
    random.chance(chance) ? random.pick(FIGURE_PARTS[slot]) : null;
  const body = random.pick(BODY_SLOTS);
  return {
    archetype,
    height: Math.round(height * 1000) / 1000,
    headScale: proportion(),
    limbThickness: proportion(),
    bodyRoundness: proportion(),
    legLength: proportion(),
    parts: {
      hat: part("hat", 0.45),
      hair: part("hair", humanoid ? 0.7 : 0.25),
      tool: part("tool", humanoid ? 0.35 : 0.1),
      backpack: part("backpack", humanoid ? 0.3 : 0.15),
    },
    colors: {
      body,
      accent: random.pick(BODY_SLOTS.filter((slot) => slot !== body)),
      skin: humanoid ? random.pick(SKIN_SLOTS) : body,
      face: "ink",
    },
    face: { eyes: random.pick(FIGURE_EYES), mouth: random.pick(FIGURE_MOUTHS) },
    detail: 2,
  };
}

/**
 * The `toyFigure@1` params of a spec: the same fields, with absent parts left out (a Generator's
 * field schema cannot hold null). {@link toyFigureSpecOfParams} turns them back.
 */
export function toyFigureParams(spec: ToyFigureSpec): Record<string, unknown> {
  const parts: Record<string, string> = {};
  for (const slot of PART_SLOTS) {
    const part = spec.parts[slot];
    if (part !== null) parts[slot] = part;
  }
  return { ...spec, parts, colors: { ...spec.colors }, face: { ...spec.face } };
}

/** The spec of `toyFigure@1` params (absent parts become null). */
export function toyFigureSpecOfParams(params: Readonly<Record<string, unknown>>): ToyFigureSpec {
  const parts = (objectOf(params.parts) ?? {}) as Partial<Record<FigurePartSlot, string>>;
  return {
    ...(params as unknown as ToyFigureSpec),
    parts: {
      hat: parts.hat ?? null,
      hair: parts.hair ?? null,
      tool: parts.tool ?? null,
      backpack: parts.backpack ?? null,
    },
  };
}

function inRange(value: unknown, min: number, max: number): boolean {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function objectOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}
