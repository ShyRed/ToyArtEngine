/**
 * `input.bindings` (INP-07, A11Y-01, M05 contract §8.4): reading, rebinding, resetting and
 * persisting a Game's Bindings, Binding Presets and the Glyph lookup.
 *
 * Every change recompiles control routing at once (a control held during the change is suppressed
 * until it goes up) and throws TAE3017 inside Tick phases; reads work everywhere. Conflicts are
 * data (`BindingConflict[]`), never exceptions, and the menu safeguard keeps `menuConfirm`,
 * `menuBack`, `menuUp` and `menuDown` reachable on every device kind.
 *
 * @module
 */

import { didYouMean, getLogger, isToyArtError } from "@toyart/core";
import {
  type Binding,
  bindingDevice,
  type BindingDeviceKind,
  type BindingDimension,
  bindingDimension,
  formatBinding,
  parseBinding,
  parseBindingString,
  quotedBinding,
} from "../bindings.ts";
import { inputErrors } from "../input_errors.ts";
import type { ResolvedInputOptions } from "../resolve_input_options.ts";
import type { RoutingHost } from "../contexts/binding_contexts.ts";
import { bindingControls } from "../contexts/control_routing.ts";
import {
  type BindingConflict,
  type BindingTarget,
  findConflicts,
  scanAllConflicts,
} from "./conflicts.ts";
import { describeViolations, menuSafeguardViolations } from "./menu_safeguard.ts";
import { type CompositePart, dedupe, planRebind, type ResolvedConflict } from "./rebind_plan.ts";
import { presetBindings } from "./binding_presets.ts";

export type { BindingConflict, BindingTarget } from "./conflicts.ts";

/** Options of `rebind`. */
export interface RebindOptions {
  /** For a composite of an Axis: which key to replace. Omit to replace a whole Binding. */
  readonly part?: CompositePart;
  /**
   * Default "refuse": change nothing and return the conflicts. "swap": the other target receives
   * this target's previous Binding of the same device kind when both targets have the same dimension
   * (button ↔ button, or the same composite part of two Axes of the same dimension); otherwise, or
   * when there is no previous Binding, swap falls back to "unbind" for that conflict and reports it
   * in `resolved` with `fallback: "unbind"`. "unbind": the other target loses the control (a
   * composite that reads it is removed as a whole, see the implementation note in contract §8.4).
   * Reserved conflicts are never resolved.
   */
  readonly onConflict?: "refuse" | "swap" | "unbind";
}

/** What `rebind` did. */
export type RebindResult =
  | { readonly applied: true; readonly resolved: readonly ResolvedConflict[] }
  | { readonly applied: false; readonly conflicts: readonly BindingConflict[] };

/** `input.bindings`: every change recompiles routing at once; changes throw TAE3017 inside Ticks. */
export interface BindingsControl {
  /** Current Bindings of a target (frozen; the same array until the target changes). */
  of(target: BindingTarget): readonly Binding[];
  /** The Game's resolved defaults (createGame input options over the engine defaults). */
  defaults(target: BindingTarget): readonly Binding[];
  /** The context owning the target. */
  contextOf(target: BindingTarget): string;
  /** Every target, Actions first, in declaration order. */
  readonly targets: readonly BindingTarget[];
  /**
   * Replaces a target's list (TAE3002 unknown control, TAE3003 dimension). No conflict check
   * between targets, but the menu safeguard applies: a list that breaks it throws TAE3016.
   */
  set(target: BindingTarget, bindings: readonly Binding[]): void;
  /**
   * Replaces the target's first Binding whose device kind equals bindingDevice(binding) (appends
   * when it has none; with `part`, replaces that key of its first keyboard composite). Throws
   * TAE3016 for a `part` on a target without a keyboard composite, a non-key control with `part`,
   * or a Binding of the wrong dimension (a single key or button on an Axis without `part`, an Axis
   * composite on an Action); TAE3002 for an unknown control.
   */
  rebind(target: BindingTarget, binding: Binding, options?: RebindOptions): RebindResult;
  /** Conflicts `binding` would cause on `target`, without changing anything. */
  conflicts(target: BindingTarget, binding: Binding): readonly BindingConflict[];
  /**
   * Every conflict among the current Bindings (after load(), a Game update or set()); recomputed on
   * change. Each entry names a target that uses a contested control (one entry per such target,
   * reserved controls included), so a settings UI can mark every affected row.
   */
  allConflicts(): readonly BindingConflict[];
  /** Back to defaults (one target, or all). The menu safeguard applies (TAE3016). */
  reset(target?: BindingTarget): void;
  /** Applies a Binding Preset (TAE3014 unknown, TAE3016 menu safeguard); "default" equals reset(). */
  applyPreset(name: string): void;
  /** Name of the last applied preset ("default" initially). */
  readonly preset: string;
  /** Targets whose list differs from the defaults, as canonical Binding strings (JSON-safe). */
  overrides(): Readonly<Record<string, readonly string[]>>;
  /**
   * Replaces all overrides. Every per-target problem skips that target with a warning and keeps its
   * default: unknown target (TAE3015), bad string (TAE3012), unknown control (TAE3002), wrong
   * dimension (TAE3003), an override that breaks the menu safeguard (TAE3016, logged as warn).
   * Then runs a full conflict scan and logs TAE3018 once per conflict found. `options.preset` is the
   * preset name to remember (settings restore it with the overrides it produced; TAE3014 when
   * unknown); without it `preset` becomes "default". No Binding of the preset is applied here.
   */
  load(
    overrides: Readonly<Record<string, readonly string[]>>,
    options?: { readonly preset?: string },
  ): void;
  /** Marks a control as reserved by an owner until the returned release runs. */
  reserve(control: Binding, owner: string): () => void;
  /** The control a Glyph shows: the first Binding of the device kind, or null. Allocation-free. */
  glyphControl(target: BindingTarget, device: BindingDeviceKind): Binding | null;
  /** Increments on every change. */
  readonly version: number;
  /** Called after every change (rebind, set, reset, preset, load). */
  onChange(listener: () => void): () => void;
}

/** The control plus what the engine reserves (read by the keyboard adapter and automation). */
export interface BindingsControlRuntime extends BindingsControl {
  /** Reserved controls (single control ids) and their owners. */
  readonly reserved: ReadonlyMap<string, string>;
}

/** The `input.bindings` object of one runtime. */
export function createBindingsControl(
  host: RoutingHost,
  options: ResolvedInputOptions,
): BindingsControlRuntime {
  const log = getLogger("input");
  const defaults = new Map<string, readonly Binding[]>();
  const dimensions = new Map<string, BindingDimension>();
  for (const { name, bindings } of options.actions) {
    defaults.set(name, Object.freeze([...bindings]));
    dimensions.set(name, "button");
  }
  for (const { name, dimension, bindings } of options.axes) {
    defaults.set(name, Object.freeze([...bindings]));
    dimensions.set(name, dimension);
  }
  const current = new Map(defaults);
  const contexts = new Map<string, string>();
  for (const context of options.contexts) {
    for (const target of [...context.actions, ...context.axes]) contexts.set(target, context.name);
  }
  const targets = [...defaults.keys()] as BindingTarget[];
  const reserved = new Map<string, string>();
  const listeners = new Set<() => void>();
  let version = 0;
  let preset = "default";
  let cachedConflicts: { version: number; list: readonly BindingConflict[] } | null = null;

  const contextOf = (target: string): string => contexts.get(target) ?? "gameplay";
  const model = () => ({
    targets,
    contexts: options.contexts,
    contextOf,
    bindingsOf: (target: string): readonly Binding[] => current.get(target) ?? [],
    reserved,
    dimensionOf: (target: string) => dimensions.get(target)!,
  });
  const known = (target: string): readonly Binding[] => {
    const list = current.get(target);
    if (list === undefined) {
      throw inputErrors.unknownInputName({
        kind: "Action",
        name: String(target),
        candidates: didYouMean(String(target), targets),
      });
    }
    return list;
  };
  const changed = () => {
    version += 1;
    host.setRouting();
    for (const listener of [...listeners]) listener();
  };
  const write = (target: string, list: readonly Binding[]) => {
    current.set(target, Object.freeze([...list]));
  };
  /** TAE3016 when replacing every listed list breaks the menu safeguard. */
  const assertSafeguard = (next: ReadonlyMap<string, readonly Binding[]>, site: string) => {
    const violations = [...next].flatMap(([target, after]) =>
      menuSafeguardViolations(target, current.get(target)!, after, contextOf(target))
    );
    if (violations.length > 0) {
      throw inputErrors.invalidRebind({ target: site, reason: describeViolations(violations) });
    }
  };
  /** The list checked for unknown controls (TAE3002) and the target's dimension (TAE3003). */
  const checkList = (target: string, bindings: readonly unknown[]): Binding[] => {
    const expected = dimensions.get(target)!;
    return bindings.map((raw) => {
      const binding = parseBinding(raw);
      const actual = bindingDimension(binding);
      if (actual !== expected) {
        throw inputErrors.bindingDimensionMismatch({
          name: target,
          binding: quotedBinding(binding),
          expected,
          actual,
        });
      }
      return binding;
    });
  };

  return {
    targets,
    reserved,
    get version() {
      return version;
    },
    get preset() {
      return preset;
    },
    of: (target) => known(target),
    defaults(target) {
      known(target);
      return defaults.get(target)!;
    },
    contextOf(target) {
      known(target);
      return contextOf(target);
    },
    set(target, bindings) {
      host.assertRoutingChangeAllowed(`input.bindings.set("${target}")`);
      known(target);
      const list = dedupe(checkList(target, bindings));
      assertSafeguard(new Map([[target, list]]), String(target));
      write(target, list);
      changed();
    },
    rebind(target, binding, rebindOptions) {
      host.assertRoutingChangeAllowed(`input.bindings.rebind("${target}")`);
      known(target);
      const plan = planRebind(
        model(),
        target,
        binding,
        rebindOptions?.part,
        rebindOptions?.onConflict ?? "refuse",
      );
      if (!plan.applied) return { applied: false, conflicts: plan.conflicts };
      for (const [name, list] of plan.changes) write(name, list);
      changed();
      return { applied: true, resolved: plan.resolved };
    },
    conflicts(target, binding) {
      known(target);
      return findConflicts(model(), target, bindingControls(parseBinding(binding)));
    },
    allConflicts() {
      if (cachedConflicts === null || cachedConflicts.version !== version) {
        cachedConflicts = { version, list: Object.freeze(scanAllConflicts(model()).conflicts) };
      }
      return cachedConflicts.list;
    },
    reset(target) {
      host.assertRoutingChangeAllowed("input.bindings.reset()");
      if (target !== undefined) known(target);
      const names: readonly string[] = target === undefined ? targets : [target];
      const next = new Map(names.map((name) => [name, defaults.get(name)!]));
      assertSafeguard(next, target === undefined ? "reset()" : String(target));
      for (const [name, list] of next) current.set(name, list);
      if (target === undefined) preset = "default";
      changed();
    },
    applyPreset(name) {
      host.assertRoutingChangeAllowed(`input.bindings.applyPreset("${name}")`);
      if (name === "default") {
        const next = new Map(targets.map((target) => [target as string, defaults.get(target)!]));
        assertSafeguard(next, 'applyPreset("default")');
        for (const [target, list] of next) current.set(target, list);
        preset = "default";
        changed();
        return;
      }
      const chosen = options.presets[name];
      if (chosen === undefined) {
        throw inputErrors.unknownBindingPreset({
          name,
          names: ["default", ...Object.keys(options.presets)],
        });
      }
      const next = new Map<string, readonly Binding[]>();
      for (const [target, strings] of Object.entries(chosen.bindings)) {
        const list = current.get(target);
        if (list === undefined) continue; // a preset may name targets this Game does not have
        next.set(
          target,
          dedupe(presetBindings(list, chosen.device, strings.map(parseBindingString))),
        );
      }
      assertSafeguard(next, `applyPreset("${name}")`);
      for (const [target, list] of next) write(target, list);
      preset = name;
      changed();
    },
    overrides() {
      const result: Record<string, readonly string[]> = {};
      for (const [target, list] of current) {
        const base = defaults.get(target)!;
        const same = list.length === base.length &&
          list.every((entry, i) => formatBinding(entry) === formatBinding(base[i]));
        if (!same) result[target] = list.map(formatBinding);
      }
      return result;
    },
    load(overrides, loadOptions) {
      host.assertRoutingChangeAllowed("input.bindings.load()");
      const presetName = loadOptions?.preset ?? "default";
      if (presetName !== "default" && options.presets[presetName] === undefined) {
        throw inputErrors.unknownBindingPreset({
          name: presetName,
          names: ["default", ...Object.keys(options.presets)],
        });
      }
      preset = presetName;
      for (const [target, list] of defaults) current.set(target, list);
      for (const [target, strings] of Object.entries(overrides)) {
        if (!current.has(target)) {
          log.warn(inputErrors.staleBindingOverride({ target }));
          continue;
        }
        try {
          const list = dedupe(checkList(target, strings.map(parseBindingString)));
          const violations = menuSafeguardViolations(
            target,
            defaults.get(target)!,
            list,
            contextOf(target),
          );
          if (violations.length > 0) {
            log.warn(
              inputErrors.invalidRebind({ target, reason: describeViolations(violations) }),
            );
            continue;
          }
          write(target, list);
        } catch (error) {
          if (!isToyArtError(error)) throw error;
          log.warn(error);
        }
      }
      for (const group of scanAllConflicts(model()).groups) {
        log.warn(inputErrors.bindingConflictDetected({
          control: group.control,
          targets: group.parties,
        }));
      }
      changed();
    },
    reserve(control, owner) {
      host.assertRoutingChangeAllowed("input.bindings.reserve()");
      const keys = bindingControls(parseBinding(control));
      for (const key of keys) reserved.set(key, owner);
      let released = false;
      return () => {
        if (released) return;
        host.assertRoutingChangeAllowed("release of input.bindings.reserve()");
        released = true;
        for (const key of keys) if (reserved.get(key) === owner) reserved.delete(key);
      };
    },
    glyphControl(target, device) {
      const list = current.get(target);
      if (list === undefined) return null;
      for (let i = 0; i < list.length; i++) {
        if (bindingDevice(list[i]) === device) return list[i];
      }
      return null;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
