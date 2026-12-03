/**
 * Built-in Components (CORE-13): `transform`, `parent`, `name`, `hidden`, `uid` (M04 §4.3), and
 * the Floating Origin Resource type.
 *
 * @module
 */

import { type ComponentData, defineComponent } from "./component.ts";
import { field, type Vec3 } from "./schema.ts";

/** World Position (float64, absolute: never Floating Origin relative), rotation and scale. */
export const Transform = defineComponent("transform", {
  doc: "Where an Entity is in the Game World: float64 World Position, rotation and scale.",
  fields: {
    position: field.vec3({ unit: "m", doc: "World Position (float64, absolute)." }),
    rotation: field.quat({ doc: "World rotation (unit quaternion)." }),
    scale: field.vec3({ default: { x: 1, y: 1, z: 1 } }),
  },
});
/** Makes `transform` follow a parent Entity. core.hierarchy overwrites the child's transform every Tick. */
export const Parent = defineComponent("parent", {
  doc:
    "Attaches this Entity to a parent; its transform is computed from the parent's and these local offsets.",
  fields: {
    entity: field.entity({ doc: "Parent Entity." }),
    position: field.vec3({ unit: "m", doc: "Local position." }),
    rotation: field.quat({ doc: "Local rotation." }),
    scale: field.vec3({ default: { x: 1, y: 1, z: 1 }, doc: "Local scale." }),
  },
});
/** Human-readable label for logs, the editor and automation (`findByName`, `find({ name })`). */
export const Name = defineComponent("name", {
  doc: "Human-readable label.",
  fields: { value: field.string({ maxLength: 64 }) },
});
/** Tag: not drawn (still simulated). */
export const Hidden = defineComponent("hidden", { doc: "Not drawn; still simulated.", fields: {} });

/** "uid": the Entity's Stable ID. Written as "id" in documents; authored: false (the key is not a Component key there). */
export const Uid = defineComponent("uid", {
  doc:
    'The Entity\x27s Stable ID: survives saving, loading and (M09) the network; documents write it as "id".',
  fields: { value: field.stableId() },
  authored: false,
});

/** Recenters snap to multiples of this, m; procedural patterns are periodic with it (ADR 0088, M13 §6.1). */
export const FLOATING_ORIGIN_TILE_M = 1024;

/** Resource "floatingOrigin". Zero in M01; M13 Recenters move it. */
export interface FloatingOrigin {
  readonly position: Readonly<Vec3>;
  /** Incremented on every Recenter. */
  readonly version: number;
}

declare module "./type_maps.ts" {
  interface ComponentTypes {
    transform: ComponentData<typeof Transform>;
    parent: ComponentData<typeof Parent>;
    name: ComponentData<typeof Name>;
    hidden: ComponentData<typeof Hidden>;
    uid: ComponentData<typeof Uid>;
  }
}
