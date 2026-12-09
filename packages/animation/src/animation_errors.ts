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
  animationGraphUnavailable: errorTemplate<
    { entity: number; uid: string; graph: string; cause: string }
  >()({
    code: "TAE5006",
    title: "Animation Graph unavailable",
    level: "error",
    what: (p) =>
      `The animator on Entity ${p.entity}${
        p.uid === "" ? "" : ` ("${p.uid}")`
      } cannot use graph "${p.graph}": ${p.cause}.`,
    why: () =>
      "The graph is unknown, failed to load or failed to compile, so the Entity keeps its bind pose.",
    fix: () => "Import the graph or correct `animator.graph` (anim.* Asset IDs).",
  }),
  unknownClip: errorTemplate<
    { graph: string; clip: string; mesh: string; candidates: readonly string[] }
  >()({
    code: "TAE5007",
    title: "Unknown clip",
    level: "error",
    what: (p) =>
      `Graph "${p.graph}" uses clip "${p.clip}" that mesh "${p.mesh}" does not have.${
        hint(p.candidates)
      }`,
    why: () => "Clip names come from the mesh's manifest entry (meta.clips).",
    fix: () => "Use a clip the mesh has, or re-export the mesh with that clip.",
  }),
  unknownAnimatorParam: errorTemplate<
    { graph: string; param: string; candidates: readonly string[] }
  >()({
    code: "TAE5008",
    title: "Unknown animator param",
    level: "error",
    what: (p) => `Param "${p.param}" is not declared in graph "${p.graph}".${hint(p.candidates)}`,
    why: () => "States, transitions and code may only use params the graph declares.",
    fix: () => "Declare the param in the graph's `params`, or fix the name.",
  }),
  invalidAnimationGraph: errorTemplate<{ graph: string; count: number }>()({
    code: "TAE5009",
    title: "Invalid Animation Graph",
    level: "error",
    what: (p) => `Graph "${p.graph}" has ${p.count} problem(s).`,
    why: () =>
      "Graphs compile against the mesh's clips, bones and morphs and the registered Components, and every problem is reported at once.",
    fix: () => "Fix each listed problem (paths point into the graph document).",
  }),
  animatorWithoutSkin: errorTemplate<{ entity: number }>()({
    code: "TAE5010",
    title: "Animator without skin",
    level: "warn",
    what: (p) => `Entity ${p.entity} has \`animator\` but no skinned \`model\`.`,
    why: () => "The animator evaluates, but nothing moves until the Entity draws a skinned model.",
    fix: () => "Add a `model` with a skinned mesh Asset, or remove the animator.",
  }),
  animatorWithToyLocomotion: errorTemplate<{ entity: number }>()({
    code: "TAE5011",
    title: "Animator with toyLocomotion",
    level: "warn",
    what: (p) =>
      `Entity ${p.entity} has \`animator\` and \`toyLocomotion\`; the toyLocomotion layer is skipped.`,
    why: () => "The clips already step; a procedural hop on top would double the walk cycle.",
    fix: () => "Remove `toyLocomotion` from the Entity to silence this.",
  }),
  unknownMaskBone: errorTemplate<
    { graph: string; layer: string; bone: string; mesh: string; candidates: readonly string[] }
  >()({
    code: "TAE5012",
    title: "Unknown mask bone",
    level: "error",
    what: (p) =>
      `Layer "${p.layer}" of graph "${p.graph}" masks bone "${p.bone}", which mesh "${p.mesh}" does not have.${
        hint(p.candidates)
      }`,
    why: () => "Bone names come from the mesh's manifest entry (meta.bones).",
    fix: () => "Use a bone the mesh has.",
  }),
  unknownToyRigBone: errorTemplate<{ site: string; bone: string; candidates: readonly string[] }>()(
    {
      code: "TAE5013",
      title: "Unknown Toy Rig bone",
      level: "error",
      what: (p) =>
        `${p.site} targets bone "${p.bone}", which the Toy Rig does not have.${hint(p.candidates)}`,
      why: () =>
        "Toy Figures share one rig (TOY_RIG_BONES); clips and graphs of mesh.toy-figure may target only its 14 bones.",
      fix: () =>
        "Use a TOY_RIG_BONES name (root, hips, spine, chest, neck, head, the arm and leg bones).",
    },
  ),
} as const;

/** Typed factories for every animation error. */
export const animationErrors = defineErrors(animationErrorTemplates);
