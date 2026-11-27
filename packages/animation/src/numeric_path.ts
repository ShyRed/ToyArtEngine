/**
 * Numeric paths: "component.field[.sub]" strings that address a number inside Component data.
 *
 * A path is compiled once per World against the registry's schemas into a {@link CompiledPath}
 * (component name plus the property keys to walk). The tween System reads and writes through the
 * cached compiled path: one Map lookup per tween, no allocation (see tween_system.ts for the one
 * V8 caveat about number fields not named x, y or z).
 *
 * @module
 */

import {
  type ComponentName,
  type ComponentTypes,
  didYouMean,
  type Entity,
  type FieldDef,
  type Fields,
  type Quat,
  type RegistryView,
  type World,
} from "@toyart/core";
import { animationErrors } from "./animation_errors.ts";

type NumericPaths<T, P extends string, D extends unknown[] = []> = D["length"] extends 4 ? never : {
  [K in keyof T & string]: T[K] extends number ? `${P}${K}`
    : T[K] extends Quat ? never // quaternions are never tweened component-wise
    : T[K] extends readonly unknown[] ? never
    : T[K] extends object ? NumericPaths<T[K], `${P}${K}.`, [...D, 0]>
    : never;
}[keyof T & string];

/** Every "component.field[.sub]" path ending in a number: "transform.position.y", "mesh.offset.scale.y", "mover.speed". */
export type NumericPath = {
  [C in ComponentName]: NumericPaths<ComponentTypes[C], `${C}.`>;
}[ComponentName];

/**
 * Internal: a path checked against one registry. `keys` are the property names below the
 * Component data, ending at the number (`["position", "y"]` for "transform.position.y").
 */
export interface CompiledPath {
  readonly path: string;
  readonly component: string;
  readonly keys: readonly string[];
}

/**
 * Internal: the object holding the number (the parent of the last key), or undefined if the
 * Component is missing. Hot paths write `holder[lastKey(compiled)] = value` themselves instead of
 * calling {@link writePath}, so no double is passed to a function V8 might not inline.
 */
export function holderOf(
  compiled: CompiledPath,
  entity: Entity,
): Record<string, number> | undefined {
  // Entity Component keys are readonly in the public type; the accessor only touches fields inside.
  let node = (entity as unknown as Record<string, Record<string, unknown> | undefined>)[
    compiled.component
  ];
  const keys = compiled.keys;
  for (let i = 0; node !== undefined && i < keys.length - 1; i++) {
    node = node[keys[i]] as Record<string, unknown> | undefined;
  }
  return node as Record<string, number> | undefined;
}

/** Internal: the key of the number inside {@link holderOf}'s object. */
export function lastKey(compiled: CompiledPath): string {
  return compiled.keys[compiled.keys.length - 1];
}

/** True when the Entity currently carries the Component the path starts with. */
export function hasPathTarget(compiled: CompiledPath, entity: Entity): boolean {
  return (entity as unknown as Record<string, unknown>)[compiled.component] !== undefined;
}

/** Read the number at the path. The caller checks {@link hasPathTarget} first. Allocation-free. */
export function readPath(compiled: CompiledPath, entity: Entity): number {
  const keys = compiled.keys;
  return holderOf(compiled, entity)![keys[keys.length - 1]];
}

/** Write the number at the path. The caller checks {@link hasPathTarget} first. Allocation-free. */
export function writePath(compiled: CompiledPath, entity: Entity, value: number): void {
  const keys = compiled.keys;
  holderOf(compiled, entity)![keys[keys.length - 1]] = value;
}

/** The kinds a path may pass through on its way to a number, and why the others are rejected. */
function rejectionReason(field: FieldDef): string | undefined {
  switch (field.kind) {
    case "integer":
      return "integer fields cannot be tweened (a tween writes fractional values)";
    case "tick":
      return "tick fields cannot be tweened (they hold absolute Tick numbers)";
    case "quat":
      return "quaternion fields are never tweened component-wise; tween an Euler field such as mesh.offset.rotationDeg instead";
    case "list":
    case "range":
      return "list and range fields cannot be tweened";
    case "optional":
    case "variant":
      return `${field.kind} fields cannot be tweened (the value may be absent or change shape)`;
    case "record":
      return field.keys === undefined
        ? "record fields without fixed keys cannot be tweened (the key may be absent)"
        : undefined;
    case "number":
    case "vec2":
    case "vec3":
    case "object":
      return undefined;
    default:
      return `${field.kind} fields are not numeric`;
  }
}

/**
 * Internal: compile a path against the registry (TAE5001 when invalid).
 *
 * Valid paths end in a `number` field, in `x`/`y` (`z`) of a `vec2`/`vec3` field, possibly nested in
 * `object` fields or `record` fields with fixed `keys`. `integer`, `tick`, `quat`, `list`, `range`,
 * `optional` and `variant` fields are rejected. Allocates (setup-time); use {@link compiledPathFor}
 * for the cached form.
 */
export function compilePath(registry: RegistryView, path: string): CompiledPath {
  const fail = (reason: string, candidates: readonly string[] = []) =>
    animationErrors.tweenPathInvalid({ path, reason, candidates });

  if (typeof path !== "string") throw fail("the path is not a string");
  const segments = path.split(".");
  if (segments.length < 2 || segments.some((s) => s.length === 0)) {
    throw fail('expected "component.field[.sub]" with no empty segments');
  }
  const [componentName, ...keys] = segments;
  const component = registry.component(componentName);
  if (component === undefined) {
    throw fail(
      `no Component named "${componentName}" is registered`,
      registry.similarNames("component", componentName),
    );
  }

  let fields: Fields = component.fields;
  let where = componentName;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const isLast = i === keys.length - 1;
    const field: FieldDef | undefined = Object.hasOwn(fields, key) ? fields[key] : undefined;
    if (field === undefined) {
      const names = Object.keys(fields);
      throw fail(`"${where}" has no field "${key}"`, didYouMean(key, names));
    }
    where = `${where}.${key}`;
    const rejected = rejectionReason(field);
    if (rejected !== undefined) throw fail(`"${where}" is a ${field.kind} field: ${rejected}`);

    switch (field.kind) {
      case "number":
        if (!isLast) throw fail(`"${where}" is a number; nothing is below it`);
        return { path, component: componentName, keys };
      case "vec2":
      case "vec3": {
        const axes = field.kind === "vec2" ? ["x", "y"] : ["x", "y", "z"];
        if (isLast) {
          throw fail(`"${where}" is a ${field.kind}; add one component (${axes.join(", ")})`);
        }
        const axis = keys[i + 1];
        if (!axes.includes(axis) || i + 1 !== keys.length - 1) {
          throw fail(
            `"${where}" is a ${field.kind}; the path must end in one of ${axes.join(", ")}`,
            didYouMean(axis, axes),
          );
        }
        return { path, component: componentName, keys };
      }
      case "object":
        if (isLast) throw fail(`"${where}" is an object; name a number field inside it`);
        fields = field.fields;
        break;
      case "record": {
        if (isLast) throw fail(`"${where}" is a record; name one of its keys`);
        const recordKeys: readonly string[] = field.keys ?? [];
        const recordKey = keys[i + 1];
        if (!recordKeys.includes(recordKey)) {
          throw fail(`"${where}" has no key "${recordKey}"`, didYouMean(recordKey, recordKeys));
        }
        // Treat the record as an object whose fields are its keys, all of the value's kind.
        fields = Object.fromEntries(recordKeys.map((k) => [k, field.value]));
        break;
      }
    }
  }
  throw fail(`"${where}" does not end in a number field`);
}

/** Valid paths compiled per World (invalid paths are never cached; they throw at every compile). */
const pathCaches = new WeakMap<World, Map<string, CompiledPath>>();

/** Internal: the World's path cache (one WeakMap lookup; the tween System calls it once per run). */
export function pathCacheOf(world: World): Map<string, CompiledPath> {
  let cache = pathCaches.get(world);
  if (cache === undefined) {
    cache = new Map();
    pathCaches.set(world, cache);
  }
  return cache;
}

/** Internal: the cached compiled path for this World, compiling it on first use (TAE5001 when invalid). */
export function compiledPathFor(world: World, path: string): CompiledPath {
  const cache = pathCacheOf(world);
  let compiled = cache.get(path);
  if (compiled === undefined) {
    compiled = compilePath(world.registry, path);
    cache.set(path, compiled);
  }
  return compiled;
}
