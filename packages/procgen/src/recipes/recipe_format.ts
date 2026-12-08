/**
 * The `recipe` Data Document format (PROC-02, PROC-16; M11 contract §6.1, ADR 0077):
 * `*.recipe.json`, format version 1, asset type `recipe`. The Plugin `procgen` registers it, so the
 * import pipeline gives each Project Recipe an Asset ID and a manifest entry.
 *
 * Every body rule lives in `validate` (the body is mostly unions core `Fields` cannot express), and
 * the JSON Schema is written by hand from the same rules.
 *
 * @module
 */

import { defineDocumentFormat, type DocumentFormat } from "@toyart/assets";
import type { ValidationProblem } from "@toyart/core";
import { procgenErrors } from "../procgen_errors.ts";
import type { RecipeDocument } from "./recipe_document.ts";
import {
  collectRecipeProblems,
  MAX_PLACEMENT_VARIANTS,
  MIN_PLACEMENT_VARIANTS,
  RECIPE_FILE_SUFFIX,
} from "./recipe_rules.ts";

/** The current `recipe` format version. */
export const RECIPE_FORMAT_VERSION = 1;

const NAME_PATTERN = "^[a-z][a-z0-9-]*(\\.[a-z][a-z0-9-]*)+$";
const CAMEL_PATTERN = "^[a-z][a-zA-Z0-9]*$";
const ASSET_ID = { type: "string", pattern: "^recipe\\.[a-z0-9]+(-[a-z0-9]+)*$" };

/** The `recipe` document format: type "recipe", ".recipe.json", asset type "recipe". */
export const recipeFormat: DocumentFormat<RecipeDocument> = defineDocumentFormat<RecipeDocument>({
  type: "recipe",
  formatVersion: RECIPE_FORMAT_VERSION,
  doc:
    "A Recipe (PROC-02): one Generator with params, or a list of cosmetic and critical steps; a seed-less single-Generator Recipe is a Generator Preset.",
  assetType: "recipe",
  fileSuffix: RECIPE_FILE_SUFFIX,
  fields: {},
  migrations: [],
  validate(body, ctx, problems) {
    collectRecipeProblems(body, ctx.file, problems);
  },
  jsonSchema: () => recipeJsonSchema(),
});

/**
 * Checks a Recipe document against the format (envelope `type` and `formatVersion` included) and
 * returns it. Every problem is listed in one TAE7904. `file` enables the name/file name rule.
 */
export function validateRecipeDocument(value: unknown, file?: string): RecipeDocument {
  const problems: ValidationProblem[] = [];
  const record = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  if (record.type !== "recipe") problems.push({ path: "type", message: 'expected "recipe"' });
  if (record.formatVersion !== RECIPE_FORMAT_VERSION) {
    problems.push({ path: "formatVersion", message: `expected ${RECIPE_FORMAT_VERSION}` });
  }
  collectRecipeProblems(value, file, problems);
  if (problems.length > 0) {
    throw procgenErrors.invalidRecipe({
      name: typeof record.name === "string" ? record.name : (file ?? "?"),
      reason: `${problems.length} problem(s)`,
    }, problems);
  }
  return value as RecipeDocument;
}

/** The JSON Schema of `*.recipe.json` (`schemas/recipe.schema.json`, Projects' `content/schemas/`). */
export function recipeJsonSchema(): Record<string, unknown> {
  const recipeName = { type: "string", pattern: NAME_PATTERN };
  const version = { type: "integer", minimum: 1 };
  const params = {
    type: "object",
    description:
      "Partial Generator params; a number param may be a [min, max] range sampled by the seed.",
  };
  const placement = {
    type: "object",
    properties: {
      recipe: { ...recipeName, description: "A single-Generator Recipe to place." },
      weight: { type: "number", exclusiveMinimum: 0, description: "Relative weight." },
      variants: {
        type: "integer",
        minimum: MIN_PLACEMENT_VARIANTS,
        maximum: MAX_PLACEMENT_VARIANTS,
        description: "Distinct meshes for this Recipe in this step (default 4).",
      },
      variation: {
        type: "object",
        properties: {
          yawDegrees: { type: "number", minimum: 0 },
          scale: { type: "number", minimum: 0 },
          lightness: { type: "number", minimum: 0 },
          hueDegrees: { type: "number", minimum: 0 },
        },
        additionalProperties: false,
      },
    },
    required: ["recipe", "weight"],
    additionalProperties: false,
  };
  const step = {
    type: "object",
    properties: {
      id: { type: "string", pattern: CAMEL_PATTERN },
      side: { enum: ["cosmetic", "critical"] },
      generator: { type: "string", pattern: CAMEL_PATTERN },
      generatorVersion: version,
      params,
      input: {
        type: "object",
        properties: {
          points: { type: ["string", "null"] },
          avoid: { type: "array", items: { type: "string" } },
        },
        required: ["points", "avoid"],
        additionalProperties: false,
      },
      place: { type: "array", items: placement },
    },
    required: ["id", "side", "generator", "generatorVersion", "params", "input", "place"],
    additionalProperties: false,
  };
  return {
    $id: "recipe.schema.json",
    $schema: "https://json-schema.org/draft/2020-12/schema",
    description: recipeFormat.doc,
    type: "object",
    properties: {
      $schema: { type: "string", description: "Path of this schema (ignored when loading)." },
      type: { const: "recipe" },
      formatVersion: { const: RECIPE_FORMAT_VERSION },
      id: { ...ASSET_ID, description: "Asset ID of a Project Recipe (shipped presets have none)." },
      formerIds: { type: "array", items: ASSET_ID, description: "IDs before a rename." },
      name: { ...recipeName, description: "<kind>.<name>; equals the file name." },
      doc: { type: "string" },
      tags: { type: "array", items: { type: "string" } },
      generator: { type: ["string", "null"], pattern: CAMEL_PATTERN },
      generatorVersion: { type: ["integer", "null"], minimum: 1 },
      extends: { type: ["string", "null"], pattern: NAME_PATTERN },
      seed: { type: ["integer", "null"], minimum: 0, maximum: 4294967295 },
      params,
      steps: { type: "array", items: step },
      impostor: {
        type: "boolean",
        description:
          "Marks the output as an Impostor species: distant instances draw as baked cards (optional, default false).",
      },
    },
    required: [
      "type",
      "formatVersion",
      "name",
      "doc",
      "tags",
      "generator",
      "generatorVersion",
      "extends",
      "seed",
      "params",
      "steps",
    ],
    additionalProperties: false,
  };
}
