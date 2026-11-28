/**
 * Component data in document form (M04 §5.1, §7.2): compact objects whose entity fields hold
 * reference strings. Prefab layers merge in this form, references are rewritten in it, and Asset
 * IDs are collected from it, all through the Component schema. Internal module.
 *
 * Core's `createData` keeps reference strings as they are, so "expand, merge with `mergeData`,
 * encode compact again" gives core's merge semantics (objects field-wise, lists replaced whole,
 * a variant tag change replaces, `null` clears an optional field) without new merge code.
 *
 * @module
 */

import {
  createData,
  type DeepPartial,
  encodeComponentData,
  type EntityId,
  type FieldDef,
  type Fields,
  type FieldsData,
  mergeData,
  type RegisteredComponent,
  type ValidationProblem,
} from "@toyart/core";

/** True for a plain object (not an array, not null). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Identity reference writer: in document form, entity fields already hold strings. */
const keepReference = (value: EntityId): string => value as unknown as string;

/** Full document-form data (defaults filled, reference strings kept). */
export function expandDocumentData(
  component: RegisteredComponent,
  value: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return createData(
    component.fields,
    value as DeepPartial<FieldsData<Fields>>,
  ) as Record<string, unknown>;
}

/** Compact document form of full document-form data (fields equal to their default omitted). */
export function compactDocumentData(
  component: RegisteredComponent,
  full: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const problems: ValidationProblem[] = [];
  return encodeComponentData(component, full, {
    purpose: "authored",
    compact: true,
    refOf: keepReference,
  }, problems);
}

/**
 * `patch` merged over `base` (both compact document form; `base` undefined = all defaults), with
 * core mergeData semantics and `nullClearsOptional`. Returns a new compact object.
 */
export function mergeDocumentData(
  component: RegisteredComponent,
  base: Readonly<Record<string, unknown>> | undefined,
  patch: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const full = expandDocumentData(component, base ?? {});
  mergeData(
    component.fields,
    full as FieldsData<Fields>,
    patch as DeepPartial<FieldsData<Fields>>,
    {
      nullClearsOptional: true,
    },
  );
  return compactDocumentData(component, full);
}

/**
 * A copy of compact document-form data with every non-null reference string replaced by
 * `map(ref)` (null writes null). Values of the wrong shape are copied unchanged.
 */
export function mapDocumentReferences(
  fields: Fields,
  value: Readonly<Record<string, unknown>>,
  map: (ref: string) => string | null,
): Record<string, unknown> {
  return mapObject(fields, value, map, undefined);
}

function mapObject(
  fields: Fields,
  value: Readonly<Record<string, unknown>>,
  map: (ref: string) => string | null,
  skipKey: string | undefined,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    const item = value[key];
    const def = key !== skipKey && Object.hasOwn(fields, key) ? fields[key] : undefined;
    setOwn(out, key, def === undefined ? item : mapValue(def, item, map));
  }
  return out;
}

function mapValue(def: FieldDef, value: unknown, map: (ref: string) => string | null): unknown {
  switch (def.kind) {
    case "entity":
      return typeof value === "string" ? map(value) : value;
    case "list":
      return Array.isArray(value) ? value.map((item) => mapValue(def.item, item, map)) : value;
    case "object":
      return isRecord(value) ? mapObject(def.fields, value, map, undefined) : value;
    case "record": {
      if (!isRecord(value)) return value;
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(value)) setOwn(out, key, mapValue(def.value, value[key], map));
      return out;
    }
    case "variant": {
      if (!isRecord(value)) return value;
      const caseName = Object.hasOwn(value, def.tag) ? value[def.tag] : def.default;
      const caseFields = typeof caseName === "string" && Object.hasOwn(def.cases, caseName)
        ? def.cases[caseName]
        : undefined;
      return caseFields === undefined ? value : mapObject(caseFields, value, map, def.tag);
    }
    case "optional":
      return value === null || value === undefined ? value : mapValue(def.field, value, map);
    default:
      return value;
  }
}

/**
 * Calls `visit(ref, path)` for every non-null reference string of compact document-form data;
 * `path` is relative to `value` ("follow", "list[2].target").
 */
export function forEachDocumentReference(
  fields: Fields,
  value: Readonly<Record<string, unknown>>,
  visit: (ref: string, path: string) => void,
): void {
  mapObjectPaths(fields, value, "", (def, item, path) => {
    if (def.kind === "entity" && typeof item === "string") visit(item, path);
  });
}

/**
 * Calls `visit(id, dependency)` for every non-empty Asset ID string field (`format: "assetId"`)
 * of compact document-form data; `dependency` is false for links (`levelPortal.level`).
 */
export function forEachDocumentAssetId(
  fields: Fields,
  value: Readonly<Record<string, unknown>>,
  visit: (id: string, dependency: boolean) => void,
): void {
  mapObjectPaths(fields, value, "", (def, item) => {
    if (def.kind === "string" && def.format === "assetId" && typeof item === "string") {
      if (item !== "") visit(item, def.dependency !== false);
    }
  });
}

/** Walks every leaf field value with its definition and path. */
function mapObjectPaths(
  fields: Fields,
  value: Readonly<Record<string, unknown>>,
  path: string,
  visit: (def: FieldDef, value: unknown, path: string) => void,
  skipKey?: string,
): void {
  for (const key of Object.keys(value)) {
    if (key === skipKey || !Object.hasOwn(fields, key)) continue;
    walkValue(fields[key], value[key], path === "" ? key : `${path}.${key}`, visit);
  }
}

function walkValue(
  def: FieldDef,
  value: unknown,
  path: string,
  visit: (def: FieldDef, value: unknown, path: string) => void,
): void {
  switch (def.kind) {
    case "list":
      if (Array.isArray(value)) {
        value.forEach((item, i) => walkValue(def.item, item, `${path}[${i}]`, visit));
      }
      return;
    case "object":
      if (isRecord(value)) mapObjectPaths(def.fields, value, path, visit);
      return;
    case "record":
      if (isRecord(value)) {
        for (const key of Object.keys(value)) {
          walkValue(def.value, value[key], `${path}.${key}`, visit);
        }
      }
      return;
    case "variant": {
      if (!isRecord(value)) return;
      const caseName = Object.hasOwn(value, def.tag) ? value[def.tag] : def.default;
      if (typeof caseName === "string" && Object.hasOwn(def.cases, caseName)) {
        mapObjectPaths(def.cases[caseName], value, path, visit, def.tag);
      }
      return;
    }
    case "optional":
      if (value !== null && value !== undefined) walkValue(def.field, value, path, visit);
      return;
    default:
      visit(def, value, path);
  }
}

/** Defines an own enumerable property (never the `__proto__` setter, D16). */
export function setOwn(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}
