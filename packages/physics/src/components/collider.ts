/**
 * The `collider` Component (PHY-03, PHY-06, PHY-07, PHY-14; M02 contract §4.4).
 *
 * Box sizes are full sizes and capsule heights total heights (caps included), like `mesh.size`;
 * only Rapier calls inside `src/backend/` use half extents.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** The primitive shapes, shared by `shape` and the parts of a `compound`. */
const primitive = {
  box: {
    size: field.vec3({
      default: { x: 1, y: 1, z: 1 },
      unit: "m",
      doc: "Full size (like mesh.size), times transform.scale.",
    }),
  },
  sphere: { radius: field.number({ default: 0.5, min: 0.001, unit: "m" }) },
  capsule: {
    height: field.number({
      default: 1,
      min: 0.002,
      unit: "m",
      doc: "Total height along Y, caps included.",
    }),
    radius: field.number({ default: 0.3, min: 0.001, unit: "m" }),
  },
  cylinder: {
    height: field.number({ default: 1, min: 0.001, unit: "m" }),
    radius: field.number({ default: 0.5, min: 0.001, unit: "m" }),
  },
};

/** A collision shape. With rigidBody it moves with the body; without, it is a static collider. */
export const Collider = defineComponent("collider", {
  doc:
    "A collision shape. With rigidBody it moves with the body; without, it is a static collider. Needs transform.",
  fields: {
    shape: field.variant("kind", {
      auto: {},
      ...primitive,
      convexHull: { points: field.list(field.vec3({ unit: "m" }), { maxLength: 256 }) },
      trimesh: {
        vertices: field.list(field.vec3({ unit: "m" }), { maxLength: 65536 }),
        indices: field.list(field.integer({ min: 0 }), { maxLength: 196608 }),
      },
      heightfield: {
        rows: field.integer({ default: 2, min: 2, max: 1024 }),
        columns: field.integer({ default: 2, min: 2, max: 1024 }),
        heights: field.list(field.number({ unit: "m" }), {
          maxLength: 1048576,
          doc: "rows × columns, row-major, Z then X.",
        }),
        size: field.vec3({
          default: { x: 10, y: 1, z: 10 },
          unit: "m",
          doc: "X/Z extent; y scales heights.",
        }),
      },
      compound: {
        parts: field.list(
          field.object({
            shape: field.variant("kind", primitive, { default: "box" }),
            position: field.vec3({ unit: "m" }),
            rotationDeg: field.vec3({ unit: "deg" }),
          }),
          { maxLength: 16 },
        ),
      },
    }, { default: "auto", doc: "auto fits mesh.shape and mesh.size (see the auto-fit table)." }),
    offset: field.object({
      position: field.vec3({ unit: "m" }),
      rotationDeg: field.vec3({ unit: "deg" }),
    }),
    layer: field.string({ default: "world", maxLength: 32, doc: "A CollisionLayer name." }),
    sensor: field.boolean({ doc: "Detects overlaps (triggerEntered/Exited) without blocking." }),
    friction: field.number({ default: 0.5, min: 0 }),
    restitution: field.number({ default: 0, min: 0, max: 1 }),
    frictionCombine: field.enum(["average", "min", "multiply", "max"], {
      doc: "Slippery surfaces need min or multiply (average with 0 still grips).",
    }),
    restitutionCombine: field.enum(["average", "min", "multiply", "max"]),
    density: field.number({
      default: 1,
      min: 0,
      unit: "kg/m3",
      doc: "Rapier density; a 1 m toy block weighs 1 kg at the default.",
    }),
    oneWay: field.boolean({
      doc: "Passable from below (world +Y is 'up'), droppable with down + jump. Any shape.",
    }),
    contactEvents: field.boolean({
      doc: "Emit contactStarted/contactEnded for this collider (off by default: they cost).",
    }),
    impactThreshold: field.number({
      default: 0,
      min: 0,
      unit: "N",
      doc: "> 0: emit contactImpact when the contact force exceeds it.",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    collider: ComponentData<typeof Collider>;
  }
}
