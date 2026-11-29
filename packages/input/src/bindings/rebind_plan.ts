/**
 * Planning one `input.bindings.rebind` (INP-07, M05 contract §8.4): the new Binding list of the
 * target, its conflicts, how "swap" and "unbind" resolve them, and the menu safeguard. Planning
 * changes nothing; `bindings_control.ts` applies an accepted plan in one step.
 *
 * @module
 */

import {
  type Binding,
  bindingDevice,
  type BindingDimension,
  bindingDimension,
  formatBinding,
  isKeyCode,
  type KeyCode,
  parseBinding,
  quotedBinding,
} from "../bindings.ts";
import { bindingControls } from "../contexts/control_routing.ts";
import { KEY_COMPOSITES } from "../input_runtime_devices.ts";
import { inputErrors } from "../input_errors.ts";
import { type BindingConflict, type ConflictModel, findConflicts } from "./conflicts.ts";
import { menuSafeguardViolations } from "./menu_safeguard.ts";

/** A composite part name. */
export type CompositePart = "up" | "down" | "left" | "right" | "negative" | "positive";
/** A resolved conflict, with `fallback: "unbind"` when "swap" could not swap it. */
export type ResolvedConflict = BindingConflict & { readonly fallback?: "unbind" };

/** What a rebind would do. */
export type RebindPlan =
  | { readonly applied: false; readonly conflicts: readonly BindingConflict[] }
  | {
    readonly applied: true;
    /** New lists per changed target (the rebound target first). */
    readonly changes: ReadonlyMap<string, readonly Binding[]>;
    readonly resolved: readonly ResolvedConflict[];
  };

/** The model a plan reads: the conflict model plus target dimensions. */
export interface RebindModel extends ConflictModel {
  dimensionOf(target: string): BindingDimension;
}

const PARTS_2D: readonly CompositePart[] = ["up", "down", "left", "right"];
const PARTS_1D: readonly CompositePart[] = ["negative", "positive"];

/** A keyboard composite as an object (string composites expanded), or null for other Bindings. */
export function asComposite(binding: Binding): Exclude<Binding, string> | null {
  if (typeof binding === "object") return binding;
  const keys = KEY_COMPOSITES[binding];
  if (keys === undefined) return null;
  const [up, down, left, right] = keys as readonly KeyCode[];
  return { composite: "2d", up, down, left, right };
}

/** The key of `part` in a composite, or null when the composite has no such part. */
function partKey(binding: Binding, part: CompositePart): KeyCode | null {
  const composite = asComposite(binding);
  if (composite === null) return null;
  const parts = composite.composite === "2d" ? PARTS_2D : PARTS_1D;
  if (!parts.includes(part)) return null;
  return (composite as unknown as Record<string, KeyCode>)[part];
}

/** `binding` with the key of `part` replaced (the composite must have that part). */
function withPart(binding: Binding, part: CompositePart, key: KeyCode): Binding {
  return { ...asComposite(binding)!, [part]: key } as Binding;
}

/** The list without duplicates (by canonical string), first occurrence kept. */
export function dedupe(list: readonly Binding[]): Binding[] {
  const seen = new Set<string>();
  return list.filter((binding) => {
    const key = formatBinding(binding);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** `list` without `control`: exact Bindings removed, and composites that read it as a key. */
function unbindControl(list: readonly Binding[], control: string): Binding[] {
  return list.filter((binding) => !bindingControls(binding).includes(control));
}

/**
 * Plan `rebind(target, binding, { part, onConflict })`. Throws TAE3002 for an unknown control and
 * TAE3016 for an impossible `part` or a Binding of the wrong dimension; returns the refused or the
 * accepted plan otherwise.
 */
export function planRebind(
  model: RebindModel,
  target: string,
  raw: Binding,
  part: CompositePart | undefined,
  onConflict: "refuse" | "swap" | "unbind",
): RebindPlan {
  const binding = parseBinding(raw);
  const list = model.bindingsOf(target);
  const dimension = model.dimensionOf(target);
  let next: Binding[];
  let previous: Binding | null = null;
  let previousKey: KeyCode | null = null;
  let contested: string[];
  if (part !== undefined) {
    if (!isKeyCode(binding)) {
      throw invalidRebind(
        target,
        `${quotedBinding(binding)} is not a key, so it cannot fill a part`,
      );
    }
    const index = list.findIndex((entry) => partKey(entry, part) !== null);
    if (index < 0) throw invalidRebind(target, `it has no keyboard composite with part "${part}"`);
    previousKey = partKey(list[index], part);
    next = [...list];
    next[index] = withPart(list[index], part, binding);
    contested = [binding];
  } else {
    const actual = bindingDimension(binding);
    if (actual !== dimension) {
      throw invalidRebind(
        target,
        `${quotedBinding(binding)} is a ${actual} Binding and the target needs ${dimension}`,
      );
    }
    const device = bindingDevice(binding);
    const index = list.findIndex((entry) => bindingDevice(entry) === device);
    next = [...list];
    if (index < 0) next.push(binding);
    else {
      previous = list[index];
      next[index] = binding;
    }
    contested = bindingControls(binding);
  }
  const conflicts = findConflicts(model, target, contested);
  const reserved = conflicts.some((conflict) => conflict.kind === "reserved");
  if (conflicts.length > 0 && (onConflict === "refuse" || reserved)) {
    return { applied: false, conflicts };
  }
  const changes = new Map<string, Binding[]>([[target, dedupe(next)]]);
  const resolved: ResolvedConflict[] = [];
  for (const conflict of conflicts) {
    const other = String(conflict.target);
    const control = String(conflict.control);
    const current = changes.get(other) ?? model.bindingsOf(other).slice();
    if (!current.some((entry) => bindingControls(entry).includes(control))) {
      resolved.push(conflict); // an earlier resolution (a whole composite swapped) freed it already
      continue;
    }
    const swapped = onConflict === "swap"
      ? swapInto(model, current, other, control, dimension, part, previous, previousKey, binding)
      : null;
    changes.set(other, dedupe(swapped ?? unbindControl(current, control)));
    resolved.push(
      swapped === null && onConflict === "swap" ? { ...conflict, fallback: "unbind" } : conflict,
    );
  }
  const violations: BindingConflict[] = [];
  for (const [changed, after] of changes) {
    violations.push(
      ...menuSafeguardViolations(
        changed,
        model.bindingsOf(changed),
        after,
        model.contextOf(changed),
      ),
    );
  }
  if (violations.length > 0) return { applied: false, conflicts: violations };
  return { applied: true, changes, resolved };
}

/**
 * "swap" for one conflict: the other target receives what the rebound target gives up, when both
 * have the same dimension. Null when that is impossible (the caller falls back to "unbind").
 */
function swapInto(
  model: RebindModel,
  current: readonly Binding[],
  other: string,
  control: string,
  dimension: BindingDimension,
  part: CompositePart | undefined,
  previous: Binding | null,
  previousKey: KeyCode | null,
  binding: Binding,
): Binding[] | null {
  if (model.dimensionOf(other) !== dimension) return null;
  if (part !== undefined) {
    if (previousKey === null) return null;
    const index = current.findIndex((entry) => partKey(entry, part) === control);
    if (index < 0) return null;
    const next = [...current];
    next[index] = withPart(current[index], part, previousKey);
    return next;
  }
  if (previous === null) return null;
  const whole = formatBinding(binding);
  const index = current.findIndex((entry) =>
    formatBinding(entry) === control || formatBinding(entry) === whole
  );
  if (index < 0) return null;
  const next = [...current];
  next[index] = previous;
  return next;
}

function invalidRebind(target: string, reason: string) {
  return inputErrors.invalidRebind({ target, reason });
}
