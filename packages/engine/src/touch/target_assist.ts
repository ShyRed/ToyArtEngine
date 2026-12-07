/**
 * Target Assist (INP-16, A11Y-07; M18 contract §12.6): `game.targetAssist`. Sticky aim slows the
 * `look` Axis near an Assist Target; auto-face turns the Player Character toward the nearest one
 * when a listed Action is pressed without move input. Active on touch input or when `alwaysOn`
 * (the Aim Assist setting).
 *
 * This module validates the options (TAE9048) and holds the switch; the sticky aim and auto-face
 * Systems and `nearestTarget` (null until then) come with the touch stream.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import type { ActionName } from "@toyart/input";
import type { Entity } from "@toyart/core";
import { targetAssistErrors } from "./target_assist_errors.ts";

/** Options of `game.targetAssist.configure` and `createGame({ targetAssist })`. */
export interface TargetAssistOptions {
  /** Slow look input while the aim ray passes within radiusPx of a target's screen point. */
  readonly stickyAim?: { readonly radiusPx?: number; readonly slowdown?: number };
  /** When one of `actions` is pressed with no move input, face the nearest target within rangeM. */
  readonly autoFace?: { readonly rangeM?: number; readonly actions?: readonly ActionName[] };
}

/** `game.targetAssist`. */
export interface TargetAssist {
  /** True on touch input (input.device === "touch") or when alwaysOn. */
  readonly active: boolean;
  /** Settings `aimAssist`. */
  alwaysOn: boolean;
  /** Replaces the options; TAE9048 on invalid values. */
  configure(options: TargetAssistOptions): void;
  /** The highest-weight, then nearest, `assistTarget` Entity within rangeM of `from`; null if none. */
  nearestTarget(from: Entity, rangeM: number): Entity | null;
}

/** The options with their defaults: sticky aim 48 px at half speed, auto-face 6 m with no Actions. */
export interface ResolvedTargetAssistOptions {
  readonly stickyAim: { readonly radiusPx: number; readonly slowdown: number };
  readonly autoFace: { readonly rangeM: number; readonly actions: readonly ActionName[] };
}

/** Checks `options` and fills the defaults; TAE9048 lists every problem at once. */
export function resolveTargetAssistOptions(
  options: TargetAssistOptions,
  site: string,
): ResolvedTargetAssistOptions {
  const problems: ValidationProblem[] = [];
  const sticky = options.stickyAim ?? {};
  const face = options.autoFace ?? {};
  const radiusPx = sticky.radiusPx ?? 48;
  const slowdown = sticky.slowdown ?? 0.5;
  const rangeM = face.rangeM ?? 6;
  const actions = face.actions ?? [];
  const positive = (value: number) => typeof value === "number" && value > 0 && value < Infinity;
  if (!positive(radiusPx)) problems.push({ path: "stickyAim.radiusPx", message: "a number > 0" });
  if (!(typeof slowdown === "number" && slowdown >= 0 && slowdown <= 1)) {
    problems.push({ path: "stickyAim.slowdown", message: "a number in 0..1" });
  }
  if (!positive(rangeM)) problems.push({ path: "autoFace.rangeM", message: "a number > 0" });
  if (!Array.isArray(actions) || actions.some((action) => typeof action !== "string")) {
    problems.push({ path: "autoFace.actions", message: "a list of Action names" });
  }
  if (problems.length > 0) throw targetAssistErrors.invalidTargetAssistOptions({ site }, problems);
  return { stickyAim: { radiusPx, slowdown }, autoFace: { rangeM, actions: [...actions] } };
}

/** Internal: `game.targetAssist` of one Game (see the module doc). */
export class TargetAssistState implements TargetAssist {
  alwaysOn = false;
  options: ResolvedTargetAssistOptions;
  readonly #isTouch: () => boolean;

  constructor(isTouch: () => boolean) {
    this.options = resolveTargetAssistOptions({}, "createGame({ targetAssist })");
    this.#isTouch = isTouch;
  }

  get active(): boolean {
    return this.alwaysOn || this.#isTouch();
  }

  /** `site` names the caller in TAE9048 (createGame passes its option). */
  configure(options: TargetAssistOptions, site = "game.targetAssist.configure()"): void {
    this.options = resolveTargetAssistOptions(options, site);
  }

  nearestTarget(_from: Entity, _rangeM: number): Entity | null {
    return null;
  }
}
