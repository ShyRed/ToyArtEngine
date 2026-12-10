/**
 * Binding conflicts as data (INP-07, M05 contract §8.4): a control used by two targets of one
 * conflict scope, or a control the engine reserves. Conflicts are reported, never silently
 * resolved (I7).
 *
 * Conflict scope of a target: its own context, every `below: "pass"` context defined to sit directly
 * above it (`over`, default "gameplay"), and, for a pass context, the context it sits over. A
 * blocking context never conflicts with what lies below it (Escape is `pause` in gameplay and
 * `menuBack` in menu by design).
 *
 * @module
 */

import type { Binding } from "../bindings.ts";
import { bindingControls } from "../contexts/control_routing.ts";
import type { ResolvedBindingContext } from "../contexts/context_definitions.ts";
import type { ActionName, AxisName } from "../input_names.ts";

/** An Action or an Axis. */
export type BindingTarget = ActionName | AxisName;

/** One conflict a Binding change would cause (or the current Bindings have). */
export interface BindingConflict {
  /** "binding": another target of the same context uses the control; "reserved": the engine uses it. */
  readonly kind: "binding" | "reserved";
  /** The contested control (a single control id, never a composite). */
  readonly control: Binding;
  /** The other target (null for "reserved"). */
  readonly target: BindingTarget | null;
  readonly context: string;
  /**
   * Owner of a reserved control: "editor", "debugOverlay", "physicsDebug", "devTools",
   * "devConsole", "menu" (the menu safeguard), or a Game's name.
   */
  readonly reservedBy: string | null;
}

/** No conflicts (frozen, shared). */
export const NO_CONFLICTS: readonly BindingConflict[] = /* @__PURE__ */ Object.freeze([]);

/** What a conflict scan reads: a (possibly hypothetical) set of Bindings and the context model. */
export interface ConflictModel {
  /** Every target, Actions first. */
  readonly targets: readonly string[];
  readonly contexts: readonly ResolvedBindingContext[];
  contextOf(target: string): string;
  bindingsOf(target: string): readonly Binding[];
  /** Reserved controls (single control ids) and their owners. */
  readonly reserved: ReadonlyMap<string, string>;
}

/** The contexts whose targets can be active together with `context`'s targets (§8.4). */
export function conflictScope(
  context: string,
  contexts: readonly ResolvedBindingContext[],
): ReadonlySet<string> {
  const scope = new Set<string>([context]);
  for (const other of contexts) {
    if (other.below === "pass" && other.over === context) scope.add(other.name);
    if (other.name === context && other.below === "pass" && other.over !== null) {
      scope.add(other.over);
    }
  }
  return scope;
}

/** True when any Binding of `target` reads `control`. */
function usesControl(model: ConflictModel, target: string, control: string): boolean {
  for (const binding of model.bindingsOf(target)) {
    if (bindingControls(binding).includes(control)) return true;
  }
  return false;
}

/**
 * The conflicts `controls` (single control ids) would cause on `target`: other targets of its
 * conflict scope using them, and reserved controls. One entry per (control, other target).
 */
export function findConflicts(
  model: ConflictModel,
  target: string,
  controls: readonly string[],
): BindingConflict[] {
  const context = model.contextOf(target);
  const scope = conflictScope(context, model.contexts);
  const found: BindingConflict[] = [];
  for (const control of new Set(controls)) {
    for (const other of model.targets) {
      if (other === target || !scope.has(model.contextOf(other))) continue;
      if (!usesControl(model, other, control)) continue;
      found.push({
        kind: "binding",
        control: control as Binding,
        target: other as BindingTarget,
        context: model.contextOf(other),
        reservedBy: null,
      });
    }
    const owner = model.reserved.get(control);
    if (owner !== undefined) {
      found.push({
        kind: "reserved",
        control: control as Binding,
        target: null,
        context,
        reservedBy: owner,
      });
    }
  }
  return found;
}

/** One conflict among the current Bindings, with every target that shares the control. */
export interface ConflictGroup {
  readonly control: string;
  /** The targets (and, for a reserved control, the owner) that share it, sorted. */
  readonly parties: readonly string[];
}

/**
 * Every conflict among the current Bindings. Each entry names a target that uses a contested
 * control (`target` is that target, also for reserved controls, so a settings UI can list them);
 * a binding conflict between two targets therefore yields one entry per target. `groups` lists
 * each conflict once (TAE3018).
 */
export function scanAllConflicts(
  model: ConflictModel,
): { readonly conflicts: readonly BindingConflict[]; readonly groups: readonly ConflictGroup[] } {
  const conflicts: BindingConflict[] = [];
  const groups = new Map<string, ConflictGroup>();
  for (const target of model.targets) {
    const context = model.contextOf(target);
    const controls = new Set(model.bindingsOf(target).flatMap(bindingControls));
    for (const control of controls) {
      const found = findConflicts(model, target, [control]);
      const others = found.filter((conflict) => conflict.kind === "binding");
      if (others.length > 0) {
        conflicts.push({
          kind: "binding",
          control: control as Binding,
          target: target as BindingTarget,
          context,
          reservedBy: null,
        });
        const parties = [target, ...others.map((conflict) => String(conflict.target))].sort();
        groups.set(`${control}|${parties.join(",")}`, { control, parties });
      }
      const owner = model.reserved.get(control);
      if (owner !== undefined) {
        conflicts.push({
          kind: "reserved",
          control: control as Binding,
          target: target as BindingTarget,
          context,
          reservedBy: owner,
        });
        groups.set(`${control}|${target}|${owner}`, { control, parties: [target, owner] });
      }
    }
  }
  return { conflicts, groups: [...groups.values()] };
}
