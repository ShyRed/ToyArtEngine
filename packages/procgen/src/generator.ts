/**
 * The Generator contract (PROC-01, M03 contract §5): named, versioned, pure Cosmetic Generators.
 *
 * @module
 */

import type { Fields, FieldsData } from "@toyart/core";
import { startupErrors } from "./startup_errors.ts";

/** A Cosmetic Generator: named, versioned, pure. Output need not match across clients (ADR 0017),
 *  but MUST be identical for the same (seed, params, input) within one build. */
export interface GeneratorDefinition<F extends Fields, I, O> {
  /** camelCase, unique per registry. */
  readonly name: string;
  /** Generator Version, integer >= 1. Bump whenever the output for the same inputs changes. */
  readonly version: number;
  readonly doc: string;
  /** Parameter schema in core field.* terms (units, ranges, defaults). */
  readonly params: F;
  /** Pure: no Math.random, Date, performance.now, globals or I/O. Randomness only from
   *  `new SeededRandom(seed)` (core, ADR 0026). `params` arrive validated with defaults filled. */
  run(seed: number, params: Readonly<FieldsData<F>>, input: I): O;
  /** What run() returns, for runners, render and the catalog (M11 §6.5). Default "data". */
  readonly output?: GeneratorOutputKind;
  /** Names of string params whose value is a Recipe name; runners resolve each and pass it in
   *  `input.recipes` (M11 §6.5). */
  readonly recipeParams?: readonly string[];
}

/** What a Generator returns: a GeneratedMesh, ScatterPoints, a GeneratedFigure (M21) or other data. */
export type GeneratorOutputKind = "mesh" | "points" | "figure" | "data";

/** A defined Generator. */
export interface Generator<F extends Fields = Fields, I = void, O = unknown>
  extends GeneratorDefinition<F, I, O> {
  /** "<name>@<version>", e.g. "cutoutOutline@1". */
  readonly id: string;
}

const CAMEL_CASE = /^[a-z][a-zA-Z0-9]*$/;

/** Identity helper with validation of name (camelCase) and version (integer >= 1): throws TAE7902. */
export function defineGenerator<F extends Fields, I = void, O = unknown>(
  definition: GeneratorDefinition<F, I, O>,
): Generator<F, I, O> {
  const name = String(definition.name);
  if (!CAMEL_CASE.test(name)) {
    throw startupErrors.invalidGenerator({ name, reason: "the name must be camelCase" });
  }
  if (!Number.isInteger(definition.version) || definition.version < 1) {
    throw startupErrors.invalidGenerator({
      name,
      reason: `version ${String(definition.version)} is not an integer >= 1`,
    });
  }
  return Object.freeze({ ...definition, id: `${name}@${definition.version}` });
}
