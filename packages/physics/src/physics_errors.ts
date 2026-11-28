/**
 * The physics error catalog (TAE6xxx): TAE60xx lifecycle and options, TAE61xx bodies and helpers,
 * TAE62xx Character Controllers, TAE63xx queries and events, TAE64xx joints (M02 contract §12).
 * Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate, formatDidYouMean as hint } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const physicsErrorTemplates = {
  physicsNotReady: errorTemplate<{ tick: number }>()({
    code: "TAE6001",
    title: "Physics not ready",
    level: "warn",
    what: (p) => `Tick ${p.tick} ran before the physics Plugin finished loading Rapier.`,
    why: () =>
      "Rapier loads asynchronously in the Plugin's load hook; Ticks before start() resolved simulate no physics.",
    fix: () => "await game.start() before stepping.",
  }),
  rapierLoadFailed: errorTemplate<{ reason: string; cause: unknown }>()({
    code: "TAE6002",
    title: "Rapier load failed",
    level: "error",
    what: (p) => `The physics Plugin could not load Rapier: ${p.reason}.`,
    why: () => "The Rapier module could not be imported or initialized.",
    fix: () =>
      "Check that the bundle contains the Rapier chunk and that the Content Security Policy allows WASM compilation ('wasm-unsafe-eval').",
  }),
  invalidPhysicsOptions: errorTemplate<{ site: string }>()({
    code: "TAE6003",
    title: "Invalid physics options",
    level: "error",
    what: (p) => `${p.site} got invalid physics options.`,
    why: () =>
      "Gravity must be finite, layer names camelCase, unique and at most 16, ignored pairs and camera blocking layers must name known layers, and the event cap and solver iterations must be in range.",
    fix: () => "Fix each problem listed below, or omit the option to use its default.",
  }),
  physicsWorldPoisoned: errorTemplate<{ tick: number; cause: unknown }>()({
    code: "TAE6004",
    title: "Physics world poisoned",
    level: "error",
    what: (p) =>
      `A Rapier call failed in Tick ${p.tick}; the Rapier World was rebuilt from Components.`,
    why: () =>
      "A Rapier call threw (usually a removed object was touched), which poisons the World.",
    fix: () =>
      "Report it with the logged cause. A second poison within 60 Ticks stops the System (TAE1107).",
  }),
  physicsResetWithBodies: errorTemplate<{ entities: number }>()({
    code: "TAE6005",
    title: "Physics reset with bodies",
    level: "error",
    what: (p) => `physics.reset() was called while ${p.entities} physics Entities exist.`,
    why: () => "Resetting the Rapier World would orphan live bodies.",
    fix: () => "Despawn the physics Entities first (game.loadLevel does).",
  }),
  entityIdBeyondPairKeys: errorTemplate<{ entity: number; limit: number }>()({
    code: "TAE6006",
    title: "EntityId beyond the physics pair keys",
    level: "error",
    what: (p) =>
      `Entity ${p.entity} got a physics body, but physics event pair keys are unique only for EntityIds below ${p.limit}.`,
    why: () =>
      "EntityIds are never reused, and trigger, contact and one-way bookkeeping key a pair as first × 2^26 + second: above the limit two different pairs can share a key, so exits may be dropped or attributed to the wrong pair.",
    fix: () =>
      "Pool short-lived Entities (projectiles, effects) instead of spawning new ones; a new Game starts the ids again. Reported once per Game.",
  }),
  unknownCollisionLayer: errorTemplate<
    { layer: string; site: string; candidates: readonly string[] }
  >()({
    code: "TAE6101",
    title: "Unknown collision layer",
    level: "error",
    what: (p) => `Collision Layer "${p.layer}" in ${p.site}.`,
    why: (p) => `No Collision Layer with this name is registered.${hint(p.candidates)}`,
    fix: () =>
      'Add it to createGame({ physics: { layers } }) and augment CollisionLayers on "@toyart/engine", or fix the name.',
  }),
  invalidColliderShape: errorTemplate<{ entity: number; reason: string }>()({
    code: "TAE6102",
    title: "Invalid collider shape",
    level: "error",
    what: (p) => `The collider of Entity ${p.entity} was not built: ${p.reason}.`,
    why: () =>
      "The shape data is inconsistent (index range, heights count, a hull Rapier rejects, or a trimesh on a dynamic body).",
    fix: () => "Fix the shape data, or use convexHull or compound for dynamic bodies.",
  }),
  physicsWithoutTransform: errorTemplate<{ entity: number; component: string }>()({
    code: "TAE6103",
    title: "Physics without transform",
    level: "error",
    what: (p) => `Entity ${p.entity} has ${p.component} but no transform.`,
    why: () => "Bodies, colliders and Character Controllers need a pose.",
    fix: () => "Spawn the Entity with a transform Component.",
  }),
  physicsBodyWithParent: errorTemplate<{ entity: number }>()({
    code: "TAE6104",
    title: "Physics body with parent",
    level: "warn",
    what: (p) => `Entity ${p.entity} has a rigidBody and a parent; no body was built.`,
    why: () => "core.hierarchy would overwrite the simulated transform.",
    fix: () => "Remove the parent; use a compound collider or a joint instead.",
  }),
  conflictingPhysicsComponents: errorTemplate<{ entity: number; components: readonly string[] }>()({
    code: "TAE6105",
    title: "Conflicting physics Components",
    level: "error",
    what: (p) =>
      `Entity ${p.entity} has characterController together with ${
        p.components.join(" and ")
      }; nothing was built.`,
    why: () => "A Character Controller builds its own body and capsule.",
    fix: () => "Remove rigidBody and collider from the character.",
  }),
  colliderAutoFitWithoutMesh: errorTemplate<{ entity: number }>()({
    code: "TAE6106",
    title: "Collider auto-fit without mesh",
    level: "error",
    what: (p) => `Entity ${p.entity} has collider shape "auto" but no mesh; no collider was built.`,
    why: () => 'shape.kind "auto" fits the collider to mesh.shape and mesh.size.',
    fix: () => "Add a mesh, or choose an explicit shape (box, sphere, capsule, ...).",
  }),
  noPhysicsBody: errorTemplate<{ entity: number; helper: string }>()({
    code: "TAE6107",
    title: "No physics body",
    level: "warn",
    what: (p) => `${p.helper} on Entity ${p.entity} did nothing.`,
    why: () =>
      "The target has no dynamic body or Character Controller (spawned this Tick, fixed, kinematic, or no physics Components).",
    fix: () => "Apply it from the next Tick, or to a dynamic body or Character Controller.",
  }),
  platformPathNeedsKinematicBody: errorTemplate<{ entity: number; kind: string }>()({
    code: "TAE6108",
    title: "Platform path needs kinematic body",
    level: "warn",
    what: (p) => `Entity ${p.entity} has a platformPath but its body kind is ${p.kind}.`,
    why: () => 'Only rigidBody kind "kinematicPosition" follows a platformPath.',
    fix: () => 'Set rigidBody.kind to "kinematicPosition".',
  }),
  invalidPhysicsHelperArguments: errorTemplate<{ helper: string }>()({
    code: "TAE6109",
    title: "Invalid physics helper arguments",
    level: "error",
    what: (p) => `${p.helper} got invalid arguments.`,
    why: () => "Vectors must be finite, radii positive and stun times not negative.",
    fix: () => "Pass finite values in range (each problem is listed below).",
  }),
  invalidCharacterShape: errorTemplate<{ entity: number; height: number; radius: number }>()({
    code: "TAE6201",
    title: "Invalid character shape",
    level: "error",
    what: (p) =>
      `The Character Controller of Entity ${p.entity} has height ${p.height} and radius ${p.radius}; nothing was built.`,
    why: () => "A capsule's total height must be at least 2 × radius.",
    fix: () => "Increase characterController.height or decrease characterController.radius.",
  }),
  invalidQueryArguments: errorTemplate<{ query: string }>()({
    code: "TAE6301",
    title: "Invalid query arguments",
    level: "error",
    what: (p) => `physics.${p.query}() got invalid arguments.`,
    why: () =>
      "Positions and distances must be finite, the direction nonzero, maxDistance not negative and shape sizes positive.",
    fix: () => "Pass finite values and a nonzero direction (each problem is listed below).",
  }),
  contactEventsDropped: errorTemplate<{ dropped: number; cap: number }>()({
    code: "TAE6302",
    title: "Contact events dropped",
    level: "warn",
    what: (p) =>
      `${p.dropped} physics events were dropped by the cap of ${p.cap} per type and Tick.`,
    why: () =>
      "More than maxContactEventsPerTick enters or impacts of one type happened in one Tick.",
    fix: () =>
      "Turn off contactEvents where not needed, raise impactThreshold, or raise physics.maxContactEventsPerTick.",
  }),
  invalidJoint: errorTemplate<{ entity: number; reason: string }>()({
    code: "TAE6401",
    title: "Invalid joint",
    level: "error",
    what: (p) => `The joint of Entity ${p.entity} was not built: ${p.reason}.`,
    why: () =>
      "joint.other must be another Entity with a body, the axis nonzero and limits.min <= limits.max.",
    fix: () => "Fix the joint data.",
  }),
} as const;

/** Typed factories for every physics error: `throw physicsErrors.invalidQueryArguments({ query }, problems)`. */
export const physicsErrors = defineErrors(physicsErrorTemplates);
