/**
 * Component data commands (M08 §5): `setFieldCommand` writes one field, `setComponentCommand`
 * adds, replaces or removes a whole Component. Both validate the new data before touching the
 * World and capture the old data at `do` time with Entity references kept by Stable ID.
 *
 * @module
 */

import {
  type ComponentName,
  type Entity,
  type FieldDef,
  type RegisteredComponent,
  ToyArtError,
  validateData,
  type World,
} from "@toyart/core";
import type { EditorCommand, MergeableCommand } from "./command.ts";
import { commandLabels } from "./command_labels.ts";
import {
  captureData,
  captureField,
  copy,
  entityByUid,
  resolveInput,
  restoreData,
  restoreField,
} from "./entity_values.ts";
import { fieldAtPath, parseFieldPath, valueAtPath, writeAtPath } from "./field_path.ts";

/** The live Entity with Stable ID `uid`; throws when there is none. */
export function requireEntity(world: World, uid: string): Entity {
  const entity = entityByUid(world, uid);
  if (entity === undefined) throw new Error(`No live Entity has the Stable ID "${uid}".`);
  return entity;
}

/** The registered Component `name`; throws when unknown. */
export function requireComponent(world: World, name: string): RegisteredComponent {
  const component = world.registry.component(name);
  if (component === undefined) throw new Error(`No Component "${name}" is registered.`);
  return component;
}

/** Throws a TAE1003-style error when `data` does not satisfy the Component's schema. */
function assertValid(component: RegisteredComponent, data: unknown): void {
  const problems = validateData(component.fields, data, component.name);
  if (problems.length > 0) {
    throw new ToyArtError({
      code: "TAE1003",
      title: "Invalid Component data",
      what: `The new "${component.name}" data is invalid: ${problems[0].message}`,
      why: "Editor commands validate data before they change the World.",
      fix: "Correct the value (the problems list each path).",
      problems,
    });
  }
}

/** Component data of an Entity as a mutable record (or undefined). */
function dataOf(entity: Entity, name: string): Record<string, unknown> | undefined {
  return (entity as unknown as Record<string, Record<string, unknown> | undefined>)[name];
}

/** A command writing `value` at `path` of `uid`'s Component `component`. */
class SetFieldCommand implements MergeableCommand {
  readonly label: string;
  readonly mergeKey: string;
  #value: unknown;
  /** Captured old value: `{ had: false }` when the optional key was absent. */
  #previous: { readonly had: boolean; readonly value: unknown } | null = null;

  constructor(
    readonly uid: string,
    readonly component: string,
    readonly path: string,
    value: unknown,
  ) {
    this.#value = copy(value);
    this.label = commandLabels.setField(component, path);
    this.mergeKey = `field:${uid}:${component}:${path}`;
  }

  do(world: World): void {
    const { entity, component, steps, def } = this.#target(world);
    const data = dataOf(entity, component.name)!;
    const parent = valueAtPath(data, steps.slice(0, -1));
    const key = steps[steps.length - 1];
    const had = typeof parent === "object" && parent !== null && Object.hasOwn(parent, key);
    const current = valueAtPath(data, steps);
    const next = resolveInput(world, def, this.#value);
    const candidate = copy(data) as Record<string, unknown>;
    if (!writeAtPath(candidate, steps, next)) {
      throw new Error(`"${this.component}.${this.path}" has no parent value to write into.`);
    }
    assertValid(component, candidate);
    this.#previous = { had, value: captureField(world, def, current) };
    writeAtPath(data, steps, copy(next));
  }

  undo(world: World): void {
    const previous = this.#previous;
    if (previous === null) return;
    const { entity, component, steps, def } = this.#target(world);
    const data = dataOf(entity, component.name)!;
    const value = previous.had ? restoreField(world, def, previous.value) : undefined;
    writeAtPath(data, steps, value);
  }

  absorb(next: MergeableCommand): void {
    if (next instanceof SetFieldCommand) this.#value = next.#value;
  }

  #target(world: World) {
    const entity = requireEntity(world, this.uid);
    const component = requireComponent(world, this.component);
    if (component.name === "uid") throw new Error("The Stable ID is not edited through fields.");
    if (dataOf(entity, component.name) === undefined) {
      throw new Error(`Entity "${this.uid}" has no "${this.component}" Component.`);
    }
    const steps = parseFieldPath(this.path);
    const def: FieldDef | null = steps === null
      ? null
      : fieldAtPath(component.fields, steps, dataOf(entity, component.name));
    if (steps === null || steps.length === 0 || def === null) {
      throw new Error(`"${this.path}" is not a field path of "${this.component}".`);
    }
    return { entity, component, steps, def };
  }
}

/**
 * Writes `value` at the field `path` ("position.x", "items[2]") of `uid`'s `component`. In
 * `entity` fields a string value is a Stable ID. Consecutive writes of the same field inside a
 * gesture merge into one entry.
 */
export function setFieldCommand(
  uid: string,
  component: string,
  path: string,
  value: unknown,
): EditorCommand {
  return new SetFieldCommand(uid, component, path, value);
}

/** data undefined removes the Component; otherwise adds or replaces it. */
export function setComponentCommand(
  uid: string,
  component: string,
  data: unknown | undefined,
): EditorCommand {
  const wanted = data === undefined ? undefined : copy(data);
  let previous: { readonly had: boolean; readonly data: unknown } | null = null;
  const apply = (world: World, value: unknown | undefined) => {
    const entity = requireEntity(world, uid);
    const name = component as ComponentName;
    if (value === undefined) world.remove(entity, name);
    else world.add(entity, name, value as never);
  };
  return {
    label: data === undefined
      ? commandLabels.removeComponent(component)
      : commandLabels.setComponent(component),
    do(world) {
      const entity = requireEntity(world, uid);
      const registered = requireComponent(world, component);
      if (registered.name === "uid") throw new Error("The Stable ID Component is not edited.");
      const current = dataOf(entity, component);
      let next: unknown = undefined;
      if (wanted !== undefined) {
        next = restoreData(world, registered.fields, resolveData(world, registered, wanted));
      }
      previous = {
        had: current !== undefined,
        data: current === undefined ? undefined : captureData(world, registered.fields, current),
      };
      apply(world, next);
    },
    undo(world) {
      if (previous === null) return;
      const registered = requireComponent(world, component);
      const value = previous.had ? restoreData(world, registered.fields, previous.data) : undefined;
      apply(world, value);
    },
  };
}

/** The input data with Stable ID strings in entity fields resolved, then captured again. */
function resolveData(world: World, component: RegisteredComponent, data: unknown): unknown {
  const live = resolveInput(world, { kind: "object", fields: component.fields }, data);
  return captureData(world, component.fields, live);
}
