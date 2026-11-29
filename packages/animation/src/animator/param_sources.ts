/**
 * Param sources (M04 §13.2, §13.3 step 1): a graph param's `source` ("characterState.velocity")
 * compiled once against the registry into a direct accessor, so the animator reads Component values
 * by name without string work per Tick (animation never imports physics).
 *
 * A source ends in a `number`, `integer`, `boolean` or `enum` field, or in a `vec3` field read
 * through `measure` (`length`, `lengthXZ`, `x`, `y`, `z`), possibly nested in `object` fields or
 * fixed-key `record` fields. A boolean param reads a boolean field, or an enum field compared with
 * `equals`.
 *
 * @module
 */

import {
  didYouMean,
  type Entity,
  type FieldDef,
  type Fields,
  type RegistryView,
  type ValidationProblem,
} from "@toyart/core";

/** Leaf kinds of a compiled source. */
const LEAF_NUMBER = 0;
const LEAF_BOOLEAN = 1;
const LEAF_ENUM = 2;
const LEAF_VEC3 = 3;

/** Measures of a vec3 source. */
const MEASURE_VALUE = 0;
const MEASURE_LENGTH = 1;
const MEASURE_LENGTH_XZ = 2;
const MEASURE_X = 3;
const MEASURE_Y = 4;
const MEASURE_Z = 5;

const MEASURES: Readonly<Record<string, number>> = {
  value: MEASURE_VALUE,
  length: MEASURE_LENGTH,
  lengthXZ: MEASURE_LENGTH_XZ,
  x: MEASURE_X,
  y: MEASURE_Y,
  z: MEASURE_Z,
};

/** A compiled param source: where the value lives and how it becomes a number. */
export interface ParamSource {
  readonly path: string;
  readonly component: string;
  /** Property keys from the Component data down to the object holding the leaf. */
  readonly keys: readonly string[];
  /** The leaf's key inside that object. */
  readonly leafKey: string;
  readonly leaf: number;
  readonly measure: number;
  /** Enum member a boolean param compares with (null otherwise). */
  readonly equals: string | null;
}

/** What a source is compiled for. */
export interface ParamSourceRequest {
  readonly path: string;
  /** "number" or "boolean" (triggers have no source). */
  readonly kind: "number" | "boolean";
  readonly measure?: string;
  readonly equals?: string;
}

/** Unwraps optional fields: a source never reads an optional value. */
function isOptional(def: FieldDef): boolean {
  return def.kind === "optional";
}

/** The child fields an object or fixed-key record passes through, or undefined. */
function childFields(def: FieldDef): Fields | ((key: string) => FieldDef | undefined) | undefined {
  if (def.kind === "object") return def.fields;
  if (def.kind === "record" && def.keys !== undefined) {
    const keys = def.keys;
    const value = def.value;
    return (key) => keys.includes(key) ? value : undefined;
  }
  return undefined;
}

/**
 * Compile `request.path` against `registry`. Pushes problems (path `where`) and returns null when
 * the source is invalid. Setup-time (allocates).
 */
export function compileParamSource(
  registry: RegistryView,
  request: ParamSourceRequest,
  where: string,
  problems: ValidationProblem[],
): ParamSource | null {
  const fail = (message: string): null => {
    problems.push({ path: where, message: `source "${request.path}": ${message}` });
    return null;
  };
  const segments = request.path.split(".");
  if (segments.length < 2 || segments.some((segment) => segment.length === 0)) {
    return fail('expected "component.field[.sub]"');
  }
  const [componentName, ...keys] = segments;
  const component = registry.component(componentName);
  if (component === undefined) {
    const candidates = registry.similarNames("component", componentName);
    const hint = candidates.length === 0 ? "" : ` (did you mean "${candidates.join('", "')}"?)`;
    return fail(`no Component named "${componentName}" is registered${hint}`);
  }
  let fields: Fields | ((key: string) => FieldDef | undefined) = component.fields;
  let def: FieldDef | undefined;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    def = typeof fields === "function"
      ? fields(key)
      : Object.hasOwn(fields, key)
      ? fields[key]
      : undefined;
    if (def === undefined) {
      const names = typeof fields === "function" ? [] : Object.keys(fields);
      const candidates = didYouMean(key, names);
      const hint = candidates.length === 0 ? "" : ` (did you mean "${candidates.join('", "')}"?)`;
      return fail(`"${segments.slice(0, i + 1).join(".")}" is not a field${hint}`);
    }
    if (isOptional(def)) return fail(`"${key}" is optional; a source needs a value every Tick`);
    if (i < keys.length - 1) {
      const next = childFields(def);
      if (next === undefined) return fail(`"${key}" is a ${def.kind} field and has no sub-fields`);
      fields = next;
    }
  }
  return leafSource(request, componentName, keys, def!, fail);
}

/** The compiled source for the leaf field `def`, or a problem. */
function leafSource(
  request: ParamSourceRequest,
  component: string,
  keys: readonly string[],
  def: FieldDef,
  fail: (message: string) => null,
): ParamSource | null {
  const measureName = request.measure ?? "value";
  const measure = Object.hasOwn(MEASURES, measureName) ? MEASURES[measureName] : -1;
  if (measure < 0) return fail(`unknown measure "${measureName}"`);
  const base = {
    path: request.path,
    component,
    keys: keys.slice(0, -1),
    leafKey: keys[keys.length - 1],
    measure,
    equals: null,
  };
  if (def.kind === "vec3") {
    if (request.kind !== "number") return fail("a boolean param cannot read a vec3 field");
    if (measure === MEASURE_VALUE) {
      return fail('a vec3 field needs a measure ("length", "lengthXZ", "x", "y" or "z")');
    }
    return { ...base, leaf: LEAF_VEC3 };
  }
  if (measure !== MEASURE_VALUE) {
    return fail(`measure "${measureName}" applies to vec3 fields only`);
  }
  switch (def.kind) {
    case "number":
    case "integer":
      if (request.kind !== "number") return fail(`a boolean param cannot read a ${def.kind} field`);
      return { ...base, leaf: LEAF_NUMBER };
    case "boolean":
      if (request.equals !== undefined) return fail('"equals" applies to enum fields only');
      return { ...base, leaf: LEAF_BOOLEAN };
    case "enum": {
      if (request.kind !== "boolean" || request.equals === undefined) {
        return fail('an enum field is read by a boolean param with "equals"');
      }
      if (!def.values.includes(request.equals)) {
        return fail(`"${request.equals}" is not a member (${def.values.join(", ")})`);
      }
      return { ...base, leaf: LEAF_ENUM, equals: request.equals };
    }
    default:
      return fail(`a ${def.kind} field is not a number, boolean or enum value`);
  }
}

/**
 * Write the source's value on `entity` into `out[index]`, or `defaults[index]` when the Entity lacks
 * the Component. Allocation-free: the number is stored, never returned (V8 boxes a double returned
 * from a call it does not inline), and vec3 components are read by name. A fractional `number` leaf
 * is read through its key, which stays allocation-free while a Game sources one such field shape
 * (the tween System has the same caveat); vec3, boolean and enum sources never allocate.
 */
export function readParamSource(
  source: ParamSource,
  entity: Entity,
  out: Float64Array,
  defaults: Float64Array,
  index: number,
): void {
  // Entity Component keys are typed per name; a source reads them by its compiled name.
  let node = (entity as unknown as Record<string, Record<string, unknown> | undefined>)[
    source.component
  ];
  const keys = source.keys;
  for (let i = 0; node !== undefined && i < keys.length; i++) {
    node = node[keys[i]] as Record<string, unknown> | undefined;
  }
  if (node === undefined) {
    out[index] = defaults[index];
    return;
  }
  const value = node[source.leafKey];
  switch (source.leaf) {
    case LEAF_BOOLEAN:
      out[index] = value === true ? 1 : 0;
      return;
    case LEAF_ENUM:
      out[index] = value === source.equals ? 1 : 0;
      return;
    case LEAF_VEC3:
      writeVec3Measure(value as { x: number; y: number; z: number }, source.measure, out, index);
      return;
    default:
      out[index] = value as number;
  }
}

/** One measure of a vec3 into `out[index]` (named loads only). */
function writeVec3Measure(
  v: { x: number; y: number; z: number },
  measure: number,
  out: Float64Array,
  index: number,
): void {
  switch (measure) {
    case MEASURE_LENGTH:
      out[index] = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
      return;
    case MEASURE_LENGTH_XZ:
      out[index] = Math.sqrt(v.x * v.x + v.z * v.z);
      return;
    case MEASURE_X:
      out[index] = v.x;
      return;
    case MEASURE_Y:
      out[index] = v.y;
      return;
    default:
      out[index] = v.z;
  }
}
