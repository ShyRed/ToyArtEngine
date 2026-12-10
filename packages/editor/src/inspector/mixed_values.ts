/**
 * Several Entities in one inspector (EDT-30, M22 §9): the Components every selected Entity has,
 * whether a field's values differ (the mixed state), and writes that set one field on every
 * Entity in one undo step labelled "Set <Component>.<path> on <n> Entities".
 *
 * @module
 */

import type { RegisteredComponent } from "@toyart/core";
import { compositeCommand, type EditorCommand } from "../commands/command.ts";
import { commandLabels } from "../commands/command_labels.ts";
import { setFieldCommand } from "../commands/field_commands.ts";
import { parseFieldPath, valueAtPath } from "../commands/field_path.ts";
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

/** `command` under another label (the reset button's "Reset <Component>.<path>"). */
export function relabelled(command: EditorCommand, label: string): EditorCommand {
  return { label, do: (world) => command.do(world), undo: (world) => command.undo(world) };
}
