/**
 * Several Entities in one inspector (EDT-30, M22 §9): the Components every selected Entity has,
 * whether a field's values differ (the mixed state), and writes that set one field on every
 * Entity in one undo step labelled "Set <Component>.<path> on <n> Entities".
 *
 * @module
 */

import type { Quat, RegisteredComponent } from "@toyart/core";
import { compositeCommand, type EditorCommand } from "../commands/command.ts";
import { commandLabels } from "../commands/command_labels.ts";
import { setComponentCommand, setFieldCommand } from "../commands/field_commands.ts";
import { parseFieldPath, valueAtPath } from "../commands/field_path.ts";
import { eulerDegToQuat, quatToEulerDeg } from "./field_input.ts";
import { inspectedComponents } from "./inspector_model.ts";

/** The inspectable Components every record has, in the first record's order. */
export function sharedComponents(
  registered: readonly RegisteredComponent[],
  records: readonly Readonly<Record<string, unknown>>[],
): RegisteredComponent[] {
  if (records.length === 0) return [];
  const [first, ...rest] = records;
  return inspectedComponents(registered, first).filter((component) =>
    rest.every((record) => record[component.name] !== undefined)
  );
}

/** The values at `path` of each Component data. */
export function valuesAt(
  datas: readonly Readonly<Record<string, unknown>>[],
  path: string,
): unknown[] {
  const steps = parseFieldPath(path) ?? [];
  return datas.map((data) => valueAtPath(data, steps));
}

/** Structural equality of field values (plain data). */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    return Number.isNaN(a) && Number.isNaN(b);
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) =>
    Object.hasOwn(b, key) &&
    sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
  );
}

/** True when the Entities' values at `path` differ. */
export function isMixed(
  datas: readonly Readonly<Record<string, unknown>>[],
  path: string,
): boolean {
  const values = valuesAt(datas, path);
  return values.some((value) => !sameValue(value, values[0]));
}

/**
 * Writes `value` at `path` of `component` on every Entity in `uids`: one `setFieldCommand` for
 * one Entity ("Set transform.position"), else a composite labelled "… on <n> Entities".
 */
export function writeFieldCommand(
  uids: readonly string[],
  component: string,
  path: string,
  value: unknown,
): EditorCommand {
  if (uids.length === 1) return setFieldCommand(uids[0], component, path, value);
  return compositeCommand(
    commandLabels.setField(component, path, uids.length),
    uids.map((uid) => setFieldCommand(uid, component, path, value)),
  );
}

/**
 * Writes a value computed from each Entity's own data (`valueFor`) at `path`: an edit that changes
 * part of a structured value (one Euler axis of a rotation, an item appended to a list) keeps the
 * rest of every Entity's own value instead of copying the primary's. One undo step, labelled
 * like {@link writeFieldCommand}.
 */
export function writeEachFieldCommand(
  uids: readonly string[],
  datas: readonly Readonly<Record<string, unknown>>[],
  component: string,
  path: string,
  valueFor: (current: unknown) => unknown,
): EditorCommand {
  const steps = parseFieldPath(path) ?? [];
  const commands = uids.map((uid, index) =>
    setFieldCommand(uid, component, path, valueFor(valueAtPath(datas[index] ?? {}, steps)))
  );
  if (commands.length === 1) return commands[0];
  return compositeCommand(commandLabels.setField(component, path, uids.length), commands);
}

/**
 * Sets one Euler axis (degrees) of the `quat` at `path` on every Entity, each keeping its own
 * other two axes.
 */
export function writeQuatAxisCommand(
  uids: readonly string[],
  datas: readonly Readonly<Record<string, unknown>>[],
  component: string,
  path: string,
  axis: "x" | "y" | "z",
  degrees: number,
): EditorCommand {
  return writeEachFieldCommand(
    uids,
    datas,
    component,
    path,
    (current) => quatWithAxis(current, axis, degrees),
  );
}

/**
 * The rotation `current` (a `quat`; anything else counts as no rotation) with one Euler axis set
 * to `degrees`, the others kept.
 */
export function quatWithAxis(current: unknown, axis: "x" | "y" | "z", degrees: number): Quat {
  const rotation = isQuat(current) ? current : { x: 0, y: 0, z: 0, w: 1 };
  return eulerDegToQuat({ ...quatToEulerDeg(rotation), [axis]: degrees });
}

function isQuat(value: unknown): value is Quat {
  if (typeof value !== "object" || value === null) return false;
  const q = value as Record<string, unknown>;
  return ["x", "y", "z", "w"].every((key) => typeof q[key] === "number");
}

/** `list` (an Entity's own list value; not a list: empty) with `item` appended. */
export function withItem(list: unknown, item: unknown): unknown[] {
  return [...(Array.isArray(list) ? list : []), item];
}

/** `list` (an Entity's own list value; not a list: empty) without the item at `index`. */
export function withoutItem(list: unknown, index: number): unknown[] {
  return (Array.isArray(list) ? list : []).filter((_, at) => at !== index);
}

/**
 * Adds `component` with its defaults to the Entities whose record lacks it (an Entity that has it
 * keeps its data); null when every Entity has it. `records` are parallel to `uids`.
 */
export function addComponentCommand(
  uids: readonly string[],
  records: readonly Readonly<Record<string, unknown>>[],
  component: string,
): EditorCommand | null {
  const missing = uids.filter((_, index) => !Object.hasOwn(records[index] ?? {}, component));
  if (missing.length === 0) return null;
  const make = (uid: string) => setComponentCommand(uid, component, {});
  if (missing.length === 1) {
    return relabelled(make(missing[0]), commandLabels.addComponent(component));
  }
  return compositeCommand(
    `${commandLabels.addComponent(component)} to ${missing.length} Entities`,
    missing.map(make),
  );
}

/** `command` under another label (the reset button's "Reset <Component>.<path>"). */
export function relabelled(command: EditorCommand, label: string): EditorCommand {
  return { label, do: (world) => command.do(world), undo: (world) => command.undo(world) };
}
