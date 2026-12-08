/**
 * Merges a Game's InputOptions over {@link defaultInputOptions} and validates the result once, when
 * the input Plugin is created (so `createGame` fails fast with every problem listed).
 *
 * Internal module: the input Plugin and the device adapters read the resolved options.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import type { ToyArtError } from "@toyart/core";
import {
  type Binding,
  type BindingDimension,
  bindingDimension,
  bindingForLog,
  describeValue,
  parseBinding,
} from "./bindings.ts";
import { defaultInputOptions, type InputOptions } from "./default_bindings.ts";
import { inputErrors } from "./input_errors.ts";
import type { BindingPreset } from "./bindings/binding_presets.ts";
import { resolveBindingPresets } from "./bindings/resolve_presets.ts";
import { resolveToggleActions } from "./toggle_actions.ts";
import {
  resolveBindingContexts,
  type ResolvedBindingContext,
} from "./contexts/context_definitions.ts";

/** One Action with its Bindings, in options order. */
export interface ResolvedAction {
  readonly name: string;
  readonly bindings: readonly Binding[];
}
/** One Axis with its dimension and Bindings, in options order. */
export interface ResolvedAxis {
  readonly name: string;
  readonly dimension: "1d" | "2d";
  readonly bindings: readonly Binding[];
}
/** InputOptions with every default filled in and every Binding checked. */
export interface ResolvedInputOptions {
  /** Default names first (in default order), then names the Game added (in its order). */
  readonly actions: readonly ResolvedAction[];
  readonly axes: readonly ResolvedAxis[];
  readonly deadzone: number;
  readonly touchControls: "auto" | "on" | "off";
  readonly pointerLock: "off" | "onClick";
  /** Longest press that still counts as a tap, in seconds (Input.tapped). */
  readonly tapSeconds: number;
  /** Longest gap between two tap presses that makes a double tap, in seconds. */
  readonly doubleTapSeconds: number;
  /** Binding Contexts ("gameplay" first), every Action and Axis owned by exactly one (M05 §8.2). */
  readonly contexts: readonly ResolvedBindingContext[];
  /** Binding Presets by name: the engine's plus the Game's (M05 §8.5). */
  readonly presets: Readonly<Record<string, BindingPreset>>;
  /**
   * The Project's Touch Layouts as given (M18 §12.2); the lazy touch runtime checks them
   * (`resolveTouchLayouts`, TAE3021) when the controls first show.
   */
  readonly touchLayouts: InputOptions["touchLayouts"];
  /** Button Actions hold-to-toggle applies to (M18 §13.6; checked, TAE3022), without duplicates. */
  readonly toggleActions: readonly string[];
}

/** Default stick deadzone (radial, rescaled). */
export const DEFAULT_DEADZONE = 0.15;
/** Default InputOptions.tapSeconds. */
export const DEFAULT_TAP_SECONDS = 0.2;
/** Default InputOptions.doubleTapSeconds. */
export const DEFAULT_DOUBLE_TAP_SECONDS = 0.3;
/** Smallest and largest accepted tapSeconds / doubleTapSeconds. */
const TAP_SECONDS_RANGE = [0.01, 2] as const;

/** A problem plus the error it would raise on its own (the first one decides the thrown code). */
interface Finding {
  readonly problem: ValidationProblem;
  readonly error: ToyArtError;
}

/**
 * Merge `options` over the defaults per name (`[]` unbinds) and validate everything at once.
 * The first problem decides the thrown code (TAE3002 unknown Binding, TAE3003 dimension mismatch,
 * TAE3005 malformed option); the error's `problems` lists every problem found.
 */
export function resolveInputOptions(options: InputOptions): ResolvedInputOptions {
  const findings: Finding[] = [];
  const actions = resolveActions(options.actions, findings);
  const axes = resolveAxes(options.axes, findings);
  const deadzone = resolveDeadzone(options.deadzone, findings);
  const touchControls = resolveEnum(
    "input.touchControls",
    options.touchControls,
    ["auto", "on", "off"] as const,
    "auto",
    findings,
  );
  const pointerLock = resolveEnum(
    "input.pointerLock",
    options.pointerLock,
    ["off", "onClick"] as const,
    "off",
    findings,
  );
  const tapSeconds = resolveSeconds(
    "input.tapSeconds",
    options.tapSeconds,
    DEFAULT_TAP_SECONDS,
    findings,
  );
  const doubleTapSeconds = resolveSeconds(
    "input.doubleTapSeconds",
    options.doubleTapSeconds,
    DEFAULT_DOUBLE_TAP_SECONDS,
    findings,
  );
  const dimensions = new Map<string, BindingDimension>([
    ...actions.map((action) => [action.name, "button"] as const),
    ...axes.map((axis) => [axis.name, axis.dimension] as const),
  ]);
  const presets = resolveBindingPresets(
    options.presets,
    dimensions,
    (option, value, expected) => invalidOption(findings, option, value, expected),
  );
  if (findings.length > 0) {
    const first = findings[0].error;
    const problems = findings.map((finding) => finding.problem);
    throw rebuild(first, problems);
  }
  const contexts = resolveBindingContexts(
    defaultInputOptions.contexts,
    options.contexts,
    actions.map((action) => action.name),
    axes.map((axis) => axis.name),
  );
  const toggleActions = resolveToggleActions(
    options.toggleActions,
    actions.map((action) => action.name),
    axes.map((axis) => axis.name),
  );
  return {
    touchLayouts: options.touchLayouts,
    toggleActions,
    actions,
    axes,
    deadzone,
    touchControls,
    pointerLock,
    tapSeconds,
    doubleTapSeconds,
    contexts,
    presets,
  };
}

/** The same error, rebuilt with the full problem list. */
function rebuild(error: ToyArtError, problems: readonly ValidationProblem[]): ToyArtError {
  const params = error.details as never;
  switch (error.code) {
    case "TAE3002":
      return inputErrors.unknownBinding(params, problems);
    case "TAE3003":
      return inputErrors.bindingDimensionMismatch(params, problems);
    default:
      return inputErrors.invalidInputOption(params, problems);
  }
}

function resolveActions(
  overrides: InputOptions["actions"],
  findings: Finding[],
): ResolvedAction[] {
  const merged = new Map<string, unknown>(Object.entries(defaultInputOptions.actions));
  if (overrides !== undefined) {
    if (!isPlainObject(overrides)) {
      invalidOption(findings, "input.actions", overrides, "an object of Action name -> Binding[]");
    } else {
      for (const [name, bindings] of Object.entries(overrides)) merged.set(name, bindings);
    }
  }
  const resolved: ResolvedAction[] = [];
  for (const [name, bindings] of merged) {
    const path = `input.actions.${name}`;
    const checked = checkBindings(path, name, bindings, "button", findings);
    resolved.push({ name, bindings: checked });
  }
  return resolved;
}

function resolveAxes(overrides: InputOptions["axes"], findings: Finding[]): ResolvedAxis[] {
  const defaults = new Map<string, "1d" | "2d">(
    Object.entries(defaultInputOptions.axes).map(([name, axis]) => [name, axis.dimension]),
  );
  const merged = new Map<string, unknown>(Object.entries(defaultInputOptions.axes));
  if (overrides !== undefined) {
    if (!isPlainObject(overrides)) {
      invalidOption(
        findings,
        "input.axes",
        overrides,
        "an object of Axis name -> { dimension, bindings }",
      );
    } else {
      for (const [name, axis] of Object.entries(overrides)) merged.set(name, axis);
    }
  }
  const resolved: ResolvedAxis[] = [];
  for (const [name, axis] of merged) {
    const path = `input.axes.${name}`;
    if (!isPlainObject(axis) || (axis.dimension !== "1d" && axis.dimension !== "2d")) {
      invalidOption(findings, path, axis, '{ dimension: "1d" | "2d", bindings: Binding[] }');
      continue;
    }
    const dimension = axis.dimension;
    const expected = defaults.get(name);
    if (expected !== undefined && expected !== dimension) {
      add(
        findings,
        {
          path: `${path}.dimension`,
          message: `"${name}" is a ${expected} Axis (InputAxes), not ${dimension}.`,
          expected,
          received: dimension,
        },
        inputErrors.bindingDimensionMismatch({
          name,
          binding: `dimension "${dimension}"`,
          expected,
          actual: dimension,
        }),
      );
      continue;
    }
    const bindings = checkBindings(`${path}.bindings`, name, axis.bindings, dimension, findings);
    resolved.push({ name, dimension, bindings });
  }
  return resolved;
}

/** Parse every Binding of one name and check its dimension; returns the valid ones. */
function checkBindings(
  path: string,
  name: string,
  value: unknown,
  expected: BindingDimension,
  findings: Finding[],
): Binding[] {
  if (!Array.isArray(value)) {
    invalidOption(findings, path, value, "a list of Bindings ([] unbinds)");
    return [];
  }
  const checked: Binding[] = [];
  value.forEach((raw: unknown, index) => {
    const at = `${path}[${index}]`;
    let binding: Binding;
    try {
      binding = parseBinding(raw);
    } catch (error) {
      const toyArt = error as ToyArtError;
      add(findings, { path: at, message: toyArt.why, received: describeValue(raw) }, toyArt);
      return;
    }
    const actual = bindingDimension(binding);
    if (actual !== expected) {
      const text = bindingForLog(binding);
      add(findings, {
        path: at,
        message: `${text} is a ${actual} Binding; "${name}" needs ${expected} Bindings.`,
        expected,
        received: actual,
      }, inputErrors.bindingDimensionMismatch({ name, binding: text, expected, actual }));
      return;
    }
    checked.push(binding);
  });
  return checked;
}

function resolveDeadzone(value: unknown, findings: Finding[]): number {
  if (value === undefined) return DEFAULT_DEADZONE;
  if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value < 1) return value;
  invalidOption(findings, "input.deadzone", value, "a number in 0 (inclusive) to 1 (exclusive)");
  return DEFAULT_DEADZONE;
}

function resolveSeconds(
  option: string,
  value: unknown,
  fallback: number,
  findings: Finding[],
): number {
  if (value === undefined) return fallback;
  const [min, max] = TAP_SECONDS_RANGE;
  if (typeof value === "number" && value >= min && value <= max) return value;
  invalidOption(findings, option, value, `a number of seconds in ${min}..${max}`);
  return fallback;
}

function resolveEnum<const T extends string>(
  option: string,
  value: unknown,
  allowed: readonly T[],
  fallback: T,
  findings: Finding[],
): T {
  if (value === undefined) return fallback;
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  invalidOption(findings, option, value, allowed.map((a) => `"${a}"`).join(" or "));
  return fallback;
}

function invalidOption(
  findings: Finding[],
  option: string,
  value: unknown,
  expected: string,
): void {
  const received = describeValue(value);
  add(
    findings,
    { path: option, message: `Expected ${expected}.`, expected, received },
    inputErrors.invalidInputOption({ option, value: received, expected }),
  );
}

function add(findings: Finding[], problem: ValidationProblem, error: ToyArtError): void {
  findings.push({ problem, error });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
