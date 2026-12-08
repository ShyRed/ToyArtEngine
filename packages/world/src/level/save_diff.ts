/**
 * The data side of saving a Level (M04 §6.8): live Components in authored document form, field-level
 * diffs against a resolved Prefab (removed Components and cleared optional fields as `null`, §4.2),
 * and "pins": every key a base patch already had is written again with its live value, even when it
 * equals the Prefab's, so an author's pin stays a pin. Internal module.
 *
 * @module
 */

import {
  encodeComponentData,
  type Entity,
  type EntityId,
  type FieldDef,
  type Fields,
  type RegisteredComponent,
  type ValidationProblem,
  type World,
} from "@toyart/core";
import { assetsErrors } from "@toyart/assets";
import { worldErrors } from "../world_errors.ts";
import { expandDocumentData, isRecord, setOwn } from "../entities/document_data.ts";
import { writesComponent } from "../entities/serialize_entities.ts";
import { isImplicitComponent } from "./implicit_components.ts";

/** Component name -> document-form data. */
export type ComponentMap = Record<string, Record<string, unknown>>;

/** Encodes live Components in authored form (references as Stable IDs, null without a uid). */
export class LiveEncoder {
  readonly #problems: ValidationProblem[] = [];
  readonly #refOf: (target: EntityId) => string | null;

  constructor(readonly world: World) {
    this.#refOf = (target) => {
      const uid = world.get(target)?.uid?.value;
      return typeof uid === "string" && uid !== "" ? uid : null;
    };
  }

  /**
   * The authored Components of `entity`, compact or full. An implicit Component that still holds
   * its defaults (`registerImplicitComponent`) is left out.
   */
  components(entity: Entity, compact: boolean): ComponentMap {
    const out: ComponentMap = {};
    for (const component of this.world.registry.components()) {
      if (!writesComponent("authored", component)) continue;
      const data = (entity as unknown as Record<string, unknown>)[component.name];
      if (data === undefined) continue;
      if (this.#isImplicitDefault(entity, component, data)) continue;
      setOwn(out, component.name, this.encode(component, data, compact));
    }
    return out;
  }

  #isImplicitDefault(entity: Entity, component: RegisteredComponent, data: unknown): boolean {
    if (!isImplicitComponent(this.world, entity, component.name)) return false;
    return Object.keys(this.encode(component, data, true)).length === 0;
  }

  encode(component: RegisteredComponent, data: unknown, compact: boolean): Record<string, unknown> {
    return encodeComponentData(
      component,
      data,
      {
        purpose: "authored",
        compact,
        refOf: this.#refOf,
      },
      this.#problems,
      component.name,
    );
  }

  /** Throws TAE7208 when a live value could not be written (a non-finite number). */
  finish(): void {
    if (this.#problems.length > 0) {
      const first = this.#problems[0];
      throw assetsErrors.nonSerializableValue(
        { path: first.path, value: first.message },
        this.#problems,
      );
    }
  }
}

/** Full authored form of compact document-form data (references kept). */
export function fullOf(
  component: RegisteredComponent,
  compact: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const problems: ValidationProblem[] = [];
  return encodeComponentData(component, expandDocumentData(component, compact), {
    purpose: "authored",
    compact: false,
    refOf: (value: EntityId) => value as unknown as string,
  }, problems);
}

/** Same JSON value (key order included; both sides come from the same encoder). */
function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The patch that turns `expected` (full authored form) into `live` (full authored form): changed
 * fields only, objects recursively, optional fields the live data lacks as null. `liveCompact` is
 * the same live data in compact form: a variant whose tag changed is written compact (the tag plus
 * its non-default fields), because merging a patch with a new tag starts from that case's defaults
 * (`mergeData`, M04 §4.2), so the short form loads to the same value. A record merges key-wise, so
 * a key the live record dropped is written as null when the record's values are optional; any other
 * dropped key cannot be written as a patch and throws TAE7311. `path` names the data in that error.
 */
export function diffFields(
  fields: Fields,
  live: Readonly<Record<string, unknown>>,
  expected: Readonly<Record<string, unknown>>,
  liveCompact?: Readonly<Record<string, unknown>>,
  path = "",
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(fields)) {
    const def = fields[key];
    const a = Object.hasOwn(live, key) ? live[key] : undefined;
    const b = Object.hasOwn(expected, key) ? expected[key] : undefined;
    if (same(a, b)) continue;
    if (a === undefined) {
      if (def.kind === "optional") setOwn(out, key, null);
      continue;
    }
    const compact = liveCompact !== undefined && Object.hasOwn(liveCompact, key)
      ? liveCompact[key]
      : undefined;
    setOwn(out, key, fieldPatch(def, a, b, compact, joinFieldPath(path, key)));
  }
  return out;
}

/** The patch of one changed field value `a` (live) against `b` (expected, possibly absent). */
function fieldPatch(
  def: FieldDef,
  a: unknown,
  b: unknown,
  compact: unknown,
  path: string,
): unknown {
  const inner: FieldDef = def.kind === "optional" ? def.field : def;
  if (!isRecord(a) || !isRecord(b)) return a;
  if (inner.kind === "object") {
    return diffFields(inner.fields, a, b, isRecord(compact) ? compact : undefined, path);
  }
  if (inner.kind === "variant" && a[inner.tag] !== b[inner.tag]) {
    return isRecord(compact) ? compact : { [inner.tag]: a[inner.tag] };
  }
  if (inner.kind === "record") return recordPatch(inner.value, a, b, path);
  return a;
}

/** A record patch: every live key (nested records and objects diffed), dropped keys as null. */
function recordPatch(
  value: FieldDef,
  a: Readonly<Record<string, unknown>>,
  b: Readonly<Record<string, unknown>>,
  path: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(a)) {
    const nested = value.kind === "optional" ? value.field : value;
    const keyPath = joinFieldPath(path, key);
    const merges = nested.kind === "record" || nested.kind === "object";
    setOwn(
      out,
      key,
      merges && Object.hasOwn(b, key) && !same(a[key], b[key])
        ? fieldPatch(value, a[key], b[key], undefined, keyPath)
        : a[key],
    );
  }
  for (const key of Object.keys(b)) {
    if (Object.hasOwn(a, key)) continue;
    if (value.kind !== "optional") {
      throw worldErrors.unsavableRemoval({ path: joinFieldPath(path, key) });
    }
    setOwn(out, key, null);
  }
  return out;
}

/** `path.key` (or `key` at the top). */
function joinFieldPath(path: string, key: string): string {
  return path === "" ? key : `${path}.${key}`;
}

/**
 * `patch` plus every key path of `pins` (a base patch) written with its value in `live` (full
 * form), following the field schema `fields`: a pinned optional field the live data lacks is
 * written as null (a cleared optional field); objects, same-case variants and records are pinned
 * key by key; a variant whose pinned case differs from the live case, vectors, lists and primitives
 * are written whole. A pinned record key the live record lacks keeps what `patch` says (the
 * removal `diffFields` wrote, or nothing when the Prefab never had it).
 */
export function pinKeys(
  fields: Fields,
  patch: Record<string, unknown>,
  live: Readonly<Record<string, unknown>>,
  pins: Readonly<Record<string, unknown>>,
  keepPinned: (pin: unknown, live: unknown) => boolean = () => false,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...patch };
  for (const key of Object.keys(pins)) {
    const pin = pins[key];
    const value = Object.hasOwn(live, key) ? live[key] : undefined;
    const def = Object.hasOwn(fields, key) ? fields[key] : undefined;
    if (keepPinned(pin, value)) {
      setOwn(out, key, pin);
    } else if (value === undefined) {
      // Only an optional field can be cleared; other fields are always present in full form, so a
      // missing one is not in the schema here (a pin of another variant case, say).
      if (def !== undefined && def.kind === "optional") setOwn(out, key, null);
    } else if (def === undefined || !isRecord(pin) || !isRecord(value)) {
      setOwn(out, key, value);
    } else {
      setOwn(out, key, pinField(def, out[key], value, pin, keepPinned));
    }
  }
  return out;
}

/** The pinned value of one field whose live value and pin are both objects. */
function pinField(
  def: FieldDef,
  current: unknown,
  value: Readonly<Record<string, unknown>>,
  pin: Readonly<Record<string, unknown>>,
  keepPinned: (pin: unknown, live: unknown) => boolean,
): unknown {
  const inner: FieldDef = def.kind === "optional" ? def.field : def;
  const start = isRecord(current) ? current : {};
  switch (inner.kind) {
    case "object":
      return pinKeys(inner.fields, start, value, pin, keepPinned);
    case "variant": {
      const liveCase = value[inner.tag];
      const pinCase = Object.hasOwn(pin, inner.tag) ? pin[inner.tag] : liveCase;
      const caseFields = typeof liveCase === "string" && Object.hasOwn(inner.cases, liveCase)
        ? inner.cases[liveCase]
        : undefined;
      // Another case: the whole live value (the patch already holds it whole when it changed).
      if (pinCase !== liveCase || caseFields === undefined) {
        return isRecord(current) ? current : value;
      }
      return pinKeys(caseFields, start, value, pin, keepPinned);
    }
    case "record": {
      const out: Record<string, unknown> = { ...start };
      for (const key of Object.keys(pin)) {
        if (Object.hasOwn(value, key)) setOwn(out, key, value[key]);
      }
      return out;
    }
    default:
      return value;
  }
}

/**
 * The instance patch of one entity: diffs of `live` (full) against `expected` (compact Prefab data
 * after enclosing patches), removed Components as null, then the base patch's pinned keys.
 */
export function instancePatch(
  world: World,
  live: { readonly full: ComponentMap; readonly compact: ComponentMap },
  expected: Readonly<Record<string, Readonly<Record<string, unknown>>>>,
  pins: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const names = new Set([
    ...Object.keys(live.full),
    ...Object.keys(expected),
    ...Object.keys(pins),
  ]);
  for (const name of names) {
    const component = world.registry.component(name);
    if (component === undefined) continue;
    const liveData = Object.hasOwn(live.full, name) ? live.full[name] : undefined;
    const expectedData = Object.hasOwn(expected, name) ? expected[name] : undefined;
    const pin = Object.hasOwn(pins, name) ? pins[name] : undefined;
    if (liveData === undefined) {
      if (expectedData !== undefined || pin !== undefined) setOwn(out, name, null);
      continue;
    }
    let patch = expectedData === undefined ? live.compact[name] : diffFields(
      component.fields,
      liveData,
      fullOf(component, expectedData),
      live.compact[name],
      name,
    );
    if (isRecord(pin)) patch = pinKeys(component.fields, patch, liveData, pin);
    const changed = expectedData === undefined || Object.keys(patch).length > 0;
    if (changed || pin !== undefined) setOwn(out, name, patch);
  }
  return out;
}
