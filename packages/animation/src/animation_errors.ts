/**
 * The animation error catalog (TAE5xxx). Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate, formatDidYouMean as hint } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const animationErrorTemplates = {
  tweenPathInvalid: errorTemplate<
    { path: string; reason: string; candidates: readonly string[] }
  >()({
    code: "TAE5001",
    title: "Invalid tween path",
    level: "error",
    what: (p) => `Tween path "${p.path}": ${p.reason}.`,
    why: (p) =>
      `A tween path names a registered Component and ends in a number field or one component of a vec2/vec3 field; integer, tick, quat and list fields cannot be tweened.${
        hint(p.candidates)
      }`,
    fix: () =>
      'Check the path against registry.component(name).fields, for example "transform.position.y" or "mesh.offset.scale.y".',
  }),
  tweenTargetMissing: errorTemplate<{ entity: number; path: string }>()({
    code: "TAE5002",
    title: "Tween target missing",
    level: "warn",
    what: (p) =>
      `Entity ${p.entity} no longer has the Component tween "${p.path}" writes; the tween was removed.`,
    why: () => "The Component was removed while the tween was running.",
    fix: () =>
      "Call cancelTweens() before removing the Component, or ignore this warning if it is intended.",
  }),
  invalidTweenOptions: errorTemplate<{ path: string; reason: string }>()({
    code: "TAE5003",
    title: "Invalid tween options",
    level: "error",
    what: (p) => `tween("${p.path}"): ${p.reason}.`,
    why: () =>
      "A tween needs exactly one of `to`/`by`, duration >= 0, delay >= 0 and an integer repeat >= -1.",
    fix: () => "Fix the options, for example tween(world, e, path, { to: 1, duration: 0.3 }).",
  }),
  feelOutsideTick: errorTemplate<{ call: string; phase: string }>()({
    code: "TAE5004",
    title: "Feel trigger outside a Tick",
    level: "error",
    what: (p) => `${p.call} was called in phase ${p.phase}.`,
    why: () => "Triggers are Tick stamps; outside a Tick there is no deterministic start.",
    fix: () =>
      "Call it from a Tick System, an event reader in postTick, or a Level setup via a one-Tick deferred System.",
  }),
  unknownFeelKind: errorTemplate<{ call: string; kind: string; candidates: readonly string[] }>()({
    code: "TAE5005",
    title: "Unknown feel kind",
    level: "error",
    what: (p) => `${p.call} with the unknown kind "${p.kind}".`,
    why: (p) => `Squash kinds and cutout actions are fixed sets.${hint(p.candidates)}`,
    fix: () => "Use a SquashKind or a CutoutAction.",
  }),
} as const;

/** Typed factories for every animation error. */
export const animationErrors = defineErrors(animationErrorTemplates);
