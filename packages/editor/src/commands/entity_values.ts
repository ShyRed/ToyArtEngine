/**
 * Captured values with Entity references kept by Stable ID (E6): commands store what they replace
 * in this form, so undo after a despawn and respawn points references at the respawned Entity
 * (whose EntityId changed).
 *
 * @module
 */

import type { EntityId, FieldDef, Fields, World } from "@toyart/core";

/** A captured Entity reference: by Stable ID, or by EntityId for a target without one. */
export interface CapturedRef {
  readonly $editorRef: string | null;
  readonly $editorId: EntityId | null;
}

function isCapturedRef(value: unknown): value is CapturedRef {
  return typeof value === "object" && value !== null && Object.hasOwn(value, "$editorRef");
}

/** The Entity with Stable ID `uid`, or undefined. */
export function entityByUid(world: World, uid: string) {
  const id = world.resource("stableIds").get(uid);
  return id === undefined ? undefined : world.get(id);
}

/** A deep copy of `value` (a value of field `def`) with Entity references captured. */
export function captureField(world: World, def: FieldDef, value: unknown): unknown {
  return mapRefs(def, value, (id) => {
    if (id === null) return null;
    const target = world.get(id);
    const uid = target?.uid?.value;
    return { $editorRef: uid ?? null, $editorId: uid === undefined ? id : null };
  });
}

/** A deep copy of Component data with Entity references captured. */
export function captureData(world: World, fields: Fields, data: unknown): unknown {
  return captureField(world, { kind: "object", fields }, data);
}

/** The live form of a captured value: references resolve by Stable ID now (null when gone). */
export function restoreField(world: World, def: FieldDef, captured: unknown): unknown {
  return mapRefs(def, captured, (ref) => {
    if (!isCapturedRef(ref)) return typeof ref === "number" ? ref : null;
    if (ref.$editorRef !== null) {
      return world.resource("stableIds").get(ref.$editorRef) ?? null;
    }
    return ref.$editorId !== null && world.get(ref.$editorId) !== undefined ? ref.$editorId : null;
  });
}

/** The live form of captured Component data. */
export function restoreData(world: World, fields: Fields, captured: unknown): unknown {
  return restoreField(world, { kind: "object", fields }, captured);
}

/**
 * The live form of a value an editor UI produced: in `entity` fields a string is a Stable ID
 * (resolved now; unknown ones become null), a number stays an EntityId.
 */
export function resolveInput(world: World, def: FieldDef, value: unknown): unknown {
  return mapRefs(def, value, (ref) => {
    if (typeof ref === "string") return world.resource("stableIds").get(ref) ?? null;
    if (isCapturedRef(ref)) return restoreField(world, { kind: "entity" }, ref);
    return typeof ref === "number" ? ref : null;
  });
}

/** Every EntityId held by an `entity` field of Component data (nulls skipped). */
export function referencedIds(fields: Fields, data: unknown): EntityId[] {
  const ids: EntityId[] = [];
  mapRefs({ kind: "object", fields }, data, (ref) => {
    if (typeof ref === "number") ids.push(ref as EntityId);
    return ref;
  });
  return ids;
}

/** Deep copy of `value`, with `map` applied to every value of an `entity` field. */
// deno-lint-ignore no-explicit-any
function mapRefs(def: FieldDef, value: unknown, map: (ref: any) => unknown): unknown {
  if (value === undefined) return undefined;
  switch (def.kind) {
    case "entity":
      return map(value);
    case "optional":
      return mapRefs(def.field, value, map);
    case "list":
      return Array.isArray(value) ? value.map((item) => mapRefs(def.item, item, map)) : copy(value);
    case "object":
      return mapObject(def.fields, value, map);
    case "record": {
      if (!isObject(value)) return copy(value);
      const out: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(value)) out[key] = mapRefs(def.value, item, map);
      return out;
    }
    case "variant": {
      if (!isObject(value)) return copy(value);
      const tag = value[def.tag];
      const fields = typeof tag === "string" && Object.hasOwn(def.cases, tag) ? def.cases[tag] : {};
      return mapObject(fields, value, map);
    }
    default:
      return copy(value);
  }
}

// deno-lint-ignore no-explicit-any
function mapObject(fields: Fields, value: unknown, map: (ref: any) => unknown): unknown {
  if (!isObject(value)) return copy(value);
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = Object.hasOwn(fields, key) ? mapRefs(fields[key], item, map) : copy(item);
  }
  return out;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Deep copy of plain data (the JSON-like values Components hold; -0 and non-finite kept). */
export function copy(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(copy);
  if (isObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = copy(item);
    return out;
  }
  return value;
}
