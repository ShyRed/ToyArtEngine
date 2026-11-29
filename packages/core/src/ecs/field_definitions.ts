/**
 * Checks of field definitions themselves (internal): the `field.*` builders and `defineComponent`
 * call {@link checkFieldDefinition} so a schema can never describe impossible data (TAE1005).
 *
 * @module
 */

import { coreErrors } from "../errors/core_errors.ts";
import type { ValidationProblem } from "../errors/toyart_error.ts";
import { validateFieldValue } from "./field_values.ts";
import type { FieldDef, Fields, StringField } from "./schema.ts";

/** Every field kind, for the "unknown kind" message. */
const FIELD_KINDS: readonly string[] = [
  "number",
  "integer",
  "boolean",
  "string",
  "enum",
  "literal",
  "color",
  "hex",
  "vec2",
  "vec3",
  "quat",
  "range",
  "entity",
  "tick",
  "list",
  "object",
  "record",
  "variant",
  "optional",
];

/** Throw TAE1005 naming `path` and the first broken rule of `def` (recursively for nested fields). */
export function checkFieldDefinition(def: FieldDef, path: string): void {
  const reason = findProblem(def, path);
  if (reason !== undefined) {
    throw coreErrors.invalidFieldDefinition({ path: reason.path, reason: reason.reason });
  }
}

/** Throw TAE1005 for the first broken field of a schema; paths are `<prefix>.<field>`. */
export function checkFields(fields: Fields, prefix: string): void {
  if (typeof fields !== "object" || fields === null || Array.isArray(fields)) {
    throw coreErrors.invalidFieldDefinition({ path: prefix, reason: "fields must be an object" });
  }
  for (const key of Object.keys(fields)) checkFieldDefinition(fields[key], `${prefix}.${key}`);
}

interface Problem {
  readonly path: string;
  readonly reason: string;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** The first problem of a default value, phrased for the definition ("default ..."). */
function defaultProblem(def: FieldDef, value: unknown, path: string): Problem | undefined {
  const problems: ValidationProblem[] = [];
  validateFieldValue(def, value, path, problems);
  if (problems.length === 0) return undefined;
  const first = problems[0];
  return { path, reason: `default is invalid (${first.path}: ${first.message})` };
}

function boundsProblem(
  def: { readonly min?: number; readonly max?: number },
  path: string,
): Problem | undefined {
  if (def.min !== undefined && !isFiniteNumber(def.min)) {
    return { path, reason: `min must be a finite number, got ${String(def.min)}` };
  }
  if (def.max !== undefined && !isFiniteNumber(def.max)) {
    return { path, reason: `max must be a finite number, got ${String(def.max)}` };
  }
  if (def.min !== undefined && def.max !== undefined && def.min > def.max) {
    return { path, reason: `min ${def.min} is greater than max ${def.max}` };
  }
  return undefined;
}

function maxLengthProblem(maxLength: unknown, path: string): Problem | undefined {
  if (typeof maxLength !== "number" || !Number.isSafeInteger(maxLength) || maxLength < 0) {
    return { path, reason: `maxLength must be an integer >= 0, got ${String(maxLength)}` };
  }
  return undefined;
}

function findProblem(def: FieldDef, path: string): Problem | undefined {
  if (typeof def !== "object" || def === null) {
    return { path, reason: "a field definition must be an object built by field.*()" };
  }
  switch (def.kind) {
    case "number":
      if (def.step !== undefined && (!isFiniteNumber(def.step) || def.step <= 0)) {
        return { path, reason: `step must be a finite number > 0, got ${String(def.step)}` };
      }
      return boundsProblem(def, path) ?? defaultProblem(def, def.default, path);
    case "integer":
      return boundsProblem(def, path) ?? defaultProblem(def, def.default, path);
    case "string":
      if (def.maxLength !== undefined) {
        const problem = maxLengthProblem(def.maxLength, path);
        if (problem !== undefined) return problem;
      }
      return stringFormatDefinitionProblem(def, path) ?? defaultProblem(def, def.default, path);
    case "enum": {
      if (!Array.isArray(def.values) || def.values.length === 0) {
        return { path, reason: "an enum needs at least one value" };
      }
      const seen = new Set<string>();
      for (const value of def.values) {
        if (typeof value !== "string") {
          return { path, reason: `enum values must be strings, got ${String(value)}` };
        }
        if (seen.has(value)) return { path, reason: `enum value "${value}" appears twice` };
        seen.add(value);
      }
      return defaultProblem(def, def.default, path);
    }
    case "literal":
      if (typeof def.value !== "string" && !isFiniteNumber(def.value)) {
        return {
          path,
          reason: `a literal must be a string or a finite number, got ${String(def.value)}`,
        };
      }
      return undefined;
    case "boolean":
    case "color":
    case "hex":
    case "vec2":
    case "vec3":
    case "quat":
      return defaultProblem(def, def.default, path);
    case "range":
      return boundsProblem(def, path) ?? defaultProblem(def, def.default, path);
    case "entity":
    case "tick":
      return undefined;
    case "list": {
      const problem = maxLengthProblem(def.maxLength, path) ??
        findProblem(def.item, `${path}[]`);
      if (problem !== undefined) return problem;
      return defaultProblem(def, def.default, path);
    }
    case "object":
      return fieldsProblem(def.fields, path);
    case "record": {
      const problem = findProblem(def.value, `${path}{}`);
      if (problem !== undefined) return problem;
      if (def.keys !== undefined) {
        const seen = new Set<string>();
        for (const key of def.keys) {
          if (typeof key !== "string" || key === "") {
            return { path, reason: "record keys must be non-empty strings" };
          }
          if (seen.has(key)) return { path, reason: `record key "${key}" appears twice` };
          seen.add(key);
        }
      }
      return undefined;
    }
    case "variant": {
      if (typeof def.tag !== "string" || def.tag === "") {
        return { path, reason: "a variant tag must be a non-empty string" };
      }
      if (typeof def.cases !== "object" || def.cases === null) {
        return { path, reason: "variant cases must be an object" };
      }
      const caseNames = Object.keys(def.cases);
      if (caseNames.length === 0) return { path, reason: "a variant needs at least one case" };
      if (!Object.hasOwn(def.cases, def.default)) {
        return {
          path,
          reason: `default case "${String(def.default)}" is not one of ${
            caseNames.map((name) => `"${name}"`).join(", ")
          }`,
        };
      }
      for (const caseName of caseNames) {
        const caseFields = def.cases[caseName];
        if (Object.hasOwn(caseFields, def.tag)) {
          return {
            path: `${path}.${caseName}`,
            reason: `case fields may not contain the tag key "${def.tag}"`,
          };
        }
        const problem = fieldsProblem(caseFields, `${path}.${caseName}`);
        if (problem !== undefined) return problem;
      }
      return undefined;
    }
    case "optional":
      if (typeof def.field === "object" && def.field !== null && def.field.kind === "entity") {
        return {
          path,
          reason:
            "field.optional(field.entity()) is not allowed: an entity field is already null when it has no reference",
        };
      }
      return findProblem(def.field, path);
    default: {
      const kind = (def as { kind?: unknown }).kind;
      return {
        path,
        reason: `unknown field kind ${JSON.stringify(kind)} (expected one of ${
          FIELD_KINDS.join(", ")
        })`,
      };
    }
  }
}

/** format, assetType and dependency of a string field (M04 §4.2). */
function stringFormatDefinitionProblem(def: StringField, path: string): Problem | undefined {
  const format: unknown = def.format;
  if (format !== undefined && format !== "assetId" && format !== "stableId") {
    return { path, reason: `format must be "assetId" or "stableId", got ${String(format)}` };
  }
  if (format !== "assetId" && (def.assetType !== undefined || def.dependency !== undefined)) {
    return { path, reason: 'assetType and dependency need format "assetId" (use field.assetId())' };
  }
  if (def.dependency !== undefined && typeof def.dependency !== "boolean") {
    return { path, reason: `dependency must be a boolean, got ${String(def.dependency)}` };
  }
  return undefined;
}

function fieldsProblem(fields: Fields, prefix: string): Problem | undefined {
  if (typeof fields !== "object" || fields === null || Array.isArray(fields)) {
    return { path: prefix, reason: "fields must be an object" };
  }
  for (const key of Object.keys(fields)) {
    const problem = findProblem(fields[key], `${prefix}.${key}`);
    if (problem !== undefined) return problem;
  }
  return undefined;
}
