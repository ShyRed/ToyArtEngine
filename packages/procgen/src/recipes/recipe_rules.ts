/**
 * The format rules of a `recipe` document (M11 contract §6.1, TAE7904): everything that can be
 * checked without the Generator registry. Generator names and param schemas are checked at
 * resolution (§6.3). Collects every problem; never throws.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";

/** `<kind>.<name>`: lower-case kebab segments joined by dots, at least two. */
export const RECIPE_NAME_PATTERN: RegExp = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;
/** The file suffix of Recipe documents. */
export const RECIPE_FILE_SUFFIX = ".recipe.json";
/** Fewest and most variants of one placement. */
export const MIN_PLACEMENT_VARIANTS = 1;
/** Most variants of one placement. */
export const MAX_PLACEMENT_VARIANTS = 16;
/** Variants of a placement that does not say. */
export const DEFAULT_PLACEMENT_VARIANTS = 4;
/** Fewest Impostor Variants a Recipe may set (M23 §4.6). */
export const MIN_IMPOSTOR_VARIANTS = 1;
/** Most Impostor Variants a Recipe may set (M23 §4.6). */
export const MAX_IMPOSTOR_VARIANTS = 16;
/** The problem path of an invalid `impostorVariants` (TAE7966 when it is the only problem). */
export const IMPOSTOR_VARIANTS_PATH = "impostorVariants";
/** The Generator whose steps may `place` without `input.points` (it outputs points itself). */
export const POINTS_GENERATOR = "decorScatter";

const CAMEL_CASE = /^[a-z][a-zA-Z0-9]*$/;

/** Most critical steps one Recipe may have: `CriticalData` carries at most 16 outputs (M12 §5.2). */
export const MAX_CRITICAL_STEPS = 16;

/** Longest critical step id: `CriticalOutput.stepId` carries at most 32 characters (M12 §5.2). */
export const MAX_CRITICAL_STEP_ID_LENGTH = 32;
const UINT32_MAX = 4294967295;
const ENVELOPE_KEYS = ["$schema", "type", "formatVersion", "id", "formerIds"];
const BODY_KEYS = [
  "name",
  "doc",
  "tags",
  "generator",
  "generatorVersion",
  "extends",
  "seed",
  "params",
  "steps",
  "impostor",
  "impostorVariants",
];
const STEP_KEYS = ["id", "side", "generator", "generatorVersion", "params", "input", "place"];
const INPUT_KEYS = ["points", "avoid"];
const PLACEMENT_KEYS = ["recipe", "weight", "variants", "variation"];
const VARIATION_KEYS = ["yawDegrees", "scale", "lightness", "hueDegrees"];

type Problems = ValidationProblem[];
type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isVersion(value: unknown): boolean {
  return Number.isSafeInteger(value) && (value as number) >= 1;
}

function unknownKeys(value: Json, allowed: readonly string[], path: string, out: Problems): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      out.push({ path: path === "" ? key : `${path}.${key}`, message: `unknown key "${key}"` });
    }
  }
}

/** The Recipe name a file must hold: its base name before ".recipe.json", or null. */
export function recipeNameOfFile(file: string): string | null {
  const base = file.replaceAll("\\", "/").split("/").pop() ?? "";
  return base.endsWith(RECIPE_FILE_SUFFIX) ? base.slice(0, -RECIPE_FILE_SUFFIX.length) : null;
}

/** Pushes every format problem of a Recipe body (the envelope's `type`/`formatVersion` excepted). */
export function collectRecipeProblems(
  body: unknown,
  file: string | undefined,
  out: Problems,
): void {
  if (!isObject(body)) {
    out.push({ path: "", message: "a Recipe is a JSON object" });
    return;
  }
  unknownKeys(body, [...ENVELOPE_KEYS, ...BODY_KEYS], "", out);
  checkHead(body, file, out);
  if (body.impostor !== undefined && typeof body.impostor !== "boolean") {
    out.push({ path: "impostor", message: "expected true or false (M21: an Impostor species)" });
  }
  checkImpostorVariants(body, out);
  // A missing key is a problem of its own (not a step Recipe), like the schema says.
  const hasGenerator = Object.hasOwn(body, "generator");
  if (!hasGenerator) {
    out.push({ path: "generator", message: "expected a camelCase Generator name or null" });
  }
  const single = hasGenerator && body.generator !== null;
  const steps = body.steps;
  if (!Array.isArray(steps)) {
    out.push({ path: "steps", message: "expected a list of steps ([] for a single Generator)" });
  } else if (single && steps.length > 0) {
    out.push({ path: "steps", message: "a Recipe has either a generator or steps, not both" });
  } else if (!single && steps.length === 0) {
    out.push({ path: "generator", message: "a Recipe needs a generator or at least one step" });
  } else {
    checkSteps(steps, out);
  }
  if (single) {
    if (typeof body.generator !== "string" || !CAMEL_CASE.test(body.generator)) {
      out.push({ path: "generator", message: "expected a camelCase Generator name or null" });
    }
    if (!isVersion(body.generatorVersion)) {
      out.push({ path: "generatorVersion", message: "expected an integer >= 1" });
    }
  } else {
    if (body.generatorVersion !== null) {
      out.push({ path: "generatorVersion", message: "must be null when generator is null" });
    }
    if (body.extends !== null && body.extends !== undefined) {
      out.push({ path: "extends", message: "only single-Generator Recipes extend another" });
    }
    if (isObject(body.params) && Object.keys(body.params).length > 0) {
      out.push({ path: "params", message: "a step Recipe keeps its params in its steps" });
    }
  }
}

/** `impostorVariants`: an integer 1..16, only next to `"impostor": true` (M23 §4.6, TAE7966). */
function checkImpostorVariants(body: Json, out: Problems): void {
  const variants = body.impostorVariants;
  if (variants === undefined) return;
  if (
    !(Number.isSafeInteger(variants) && (variants as number) >= MIN_IMPOSTOR_VARIANTS &&
      (variants as number) <= MAX_IMPOSTOR_VARIANTS)
  ) {
    out.push({
      path: IMPOSTOR_VARIANTS_PATH,
      message: `expected an integer ${MIN_IMPOSTOR_VARIANTS}..${MAX_IMPOSTOR_VARIANTS} (TAE7966)`,
      received: JSON.stringify(variants),
    });
  } else if (body.impostor !== true) {
    out.push({
      path: IMPOSTOR_VARIANTS_PATH,
      message: 'only a Recipe with "impostor": true has Impostor Variants (TAE7966)',
    });
  }
}

/** name, file name, doc, tags, extends, seed, params. */
function checkHead(body: Json, file: string | undefined, out: Problems): void {
  const name = body.name;
  if (typeof name !== "string" || !RECIPE_NAME_PATTERN.test(name)) {
    out.push({
      path: "name",
      message: 'expected "<kind>.<name>": lower-case kebab segments joined by dots',
      received: JSON.stringify(name),
    });
  } else if (file !== undefined) {
    const expected = recipeNameOfFile(file);
    if (expected !== name) {
      out.push({
        path: "name",
        message: `the name must equal the file name: "${name}${RECIPE_FILE_SUFFIX}"`,
        received: file,
      });
    }
  }
  if (typeof body.doc !== "string") out.push({ path: "doc", message: "expected a string" });
  if (!Array.isArray(body.tags) || body.tags.some((tag) => typeof tag !== "string")) {
    out.push({ path: "tags", message: "expected a list of strings" });
  }
  const parent = body.extends;
  if (parent !== null && (typeof parent !== "string" || !RECIPE_NAME_PATTERN.test(parent))) {
    out.push({ path: "extends", message: "expected a Recipe name or null" });
  } else if (parent !== null && parent === name) {
    out.push({ path: "extends", message: "a Recipe cannot extend itself" });
  }
  const seed = body.seed;
  if (
    seed !== null &&
    !(Number.isSafeInteger(seed) && (seed as number) >= 0 && (seed as number) <= UINT32_MAX)
  ) {
    out.push({ path: "seed", message: "expected a uint32 or null" });
  }
  if (!isObject(body.params)) out.push({ path: "params", message: "expected an object" });
}

/** Ids, sides, versions, input references, placements. */
function checkSteps(steps: readonly unknown[], out: Problems): void {
  const earlier: string[] = [];
  steps.forEach((step, index) => {
    const path = `steps[${index}]`;
    if (!isObject(step)) {
      out.push({ path, message: "expected a step object" });
      return;
    }
    unknownKeys(step, STEP_KEYS, path, out);
    const id = step.id;
    if (typeof id !== "string" || !CAMEL_CASE.test(id)) {
      out.push({ path: `${path}.id`, message: "expected a camelCase step id" });
    } else if (earlier.includes(id)) {
      out.push({ path: `${path}.id`, message: `duplicate step id "${id}"` });
    }
    if (step.side !== "cosmetic" && step.side !== "critical") {
      out.push({ path: `${path}.side`, message: 'expected "cosmetic" or "critical"' });
    } else if (
      step.side === "critical" && typeof id === "string" &&
      id.length > MAX_CRITICAL_STEP_ID_LENGTH
    ) {
      out.push({
        path: `${path}.id`,
        message: `a critical step id has at most ${MAX_CRITICAL_STEP_ID_LENGTH} characters`,
      });
    }
    if (typeof step.generator !== "string" || !CAMEL_CASE.test(step.generator)) {
      out.push({ path: `${path}.generator`, message: "expected a camelCase Generator name" });
    }
    if (!isVersion(step.generatorVersion)) {
      out.push({ path: `${path}.generatorVersion`, message: "expected an integer >= 1" });
    }
    if (!isObject(step.params)) out.push({ path: `${path}.params`, message: "expected an object" });
    const points = checkInput(step.input, earlier, `${path}.input`, out);
    checkPlacements(step, points, path, out);
    if (typeof id === "string") earlier.push(id);
  });
  const critical = steps.filter((step) => isObject(step) && step.side === "critical").length;
  if (critical > MAX_CRITICAL_STEPS) {
    out.push({
      path: "steps",
      message: `${critical} critical steps; a Recipe has at most ${MAX_CRITICAL_STEPS}`,
    });
  }
}

/** Checks `input`; returns its `points` reference (null when none or invalid). */
function checkInput(input: unknown, earlier: readonly string[], path: string, out: Problems) {
  if (!isObject(input)) {
    out.push({ path, message: "expected { points, avoid }" });
    return null;
  }
  unknownKeys(input, INPUT_KEYS, path, out);
  const points = input.points;
  if (points !== null && (typeof points !== "string" || !earlier.includes(points))) {
    out.push({ path: `${path}.points`, message: "expected null or the id of an earlier step" });
  }
  if (!Array.isArray(input.avoid)) {
    out.push({ path: `${path}.avoid`, message: "expected a list of earlier step ids" });
  } else {
    input.avoid.forEach((ref, i) => {
      if (typeof ref !== "string" || !earlier.includes(ref)) {
        out.push({ path: `${path}.avoid[${i}]`, message: "expected the id of an earlier step" });
      }
    });
  }
  return typeof points === "string" ? points : null;
}

/** `place` only where there are points; weights > 0; variants 1..16; known variation keys. */
function checkPlacements(step: Json, points: string | null, path: string, out: Problems): void {
  const place = step.place;
  if (!Array.isArray(place)) {
    out.push({ path: `${path}.place`, message: "expected a list of placements" });
    return;
  }
  if (place.length > 0 && step.generator !== POINTS_GENERATOR && points === null) {
    out.push({
      path: `${path}.place`,
      message: `only steps that output points (${POINTS_GENERATOR}) or read input.points place`,
    });
  }
  place.forEach((placement, i) => {
    const at = `${path}.place[${i}]`;
    if (!isObject(placement)) {
      out.push({ path: at, message: "expected a placement object" });
      return;
    }
    unknownKeys(placement, PLACEMENT_KEYS, at, out);
    if (typeof placement.recipe !== "string" || !RECIPE_NAME_PATTERN.test(placement.recipe)) {
      out.push({ path: `${at}.recipe`, message: "expected a Recipe name" });
    }
    const weight = placement.weight;
    if (typeof weight !== "number" || !(weight > 0) || !Number.isFinite(weight)) {
      out.push({ path: `${at}.weight`, message: "expected a finite number > 0" });
    }
    const variants = placement.variants;
    if (
      variants !== undefined &&
      !(Number.isSafeInteger(variants) && (variants as number) >= MIN_PLACEMENT_VARIANTS &&
        (variants as number) <= MAX_PLACEMENT_VARIANTS)
    ) {
      out.push({ path: `${at}.variants`, message: "expected an integer 1..16" });
    }
    const variation = placement.variation;
    if (variation !== undefined) {
      if (!isObject(variation)) {
        out.push({ path: `${at}.variation`, message: "expected an object" });
        return;
      }
      unknownKeys(variation, VARIATION_KEYS, `${at}.variation`, out);
      for (const key of VARIATION_KEYS) {
        const value = variation[key];
        if (
          value !== undefined &&
          !(typeof value === "number" && value >= 0 && Number.isFinite(value))
        ) {
          out.push({ path: `${at}.variation.${key}`, message: "expected a finite number >= 0" });
        }
      }
    }
  });
}
