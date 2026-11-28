/**
 * Test fixture for `hash_world_test.ts` and `hash_world_alloc_test.ts` (not exported by `mod.ts`):
 * one Component with every field kind of the §3.5 canonical encoding table, and a Plugin that
 * registers it next to a small tag-like Component.
 *
 * The names carry a `hashTest` prefix: every file of one `deno check` run shares one program, so the
 * augmentation must not collide with Game or fixture names (see `test_world.ts`).
 *
 * @module
 */

import { definePlugin } from "../schedule/plugin.ts";
import type { Plugin } from "../schedule/plugin.ts";
import { type ComponentData, defineComponent } from "./component.ts";
import { field } from "./schema.ts";

/** Every field kind of the §3.5 table, with non-default values in {@link everyKindSample}. */
export const HashTestEveryKind = defineComponent("hashTestEveryKind", {
  doc: "Test-only Component with every hashable field kind.",
  fields: {
    number: field.number(),
    integer: field.integer(),
    tick: field.tick(),
    range: field.range(),
    flag: field.boolean(),
    text: field.string(),
    mode: field.enum(["idle", "run", "jump"]),
    version: field.literal(2),
    tagName: field.literal("toy"),
    tint: field.color(),
    hex: field.hex(),
    offset: field.vec2(),
    position: field.vec3(),
    rotation: field.quat(),
    nested: field.object({ a: field.number(), b: field.string() }),
    scores: field.record(field.number()),
    axes: field.record(field.boolean(), { keys: ["y", "x"] }),
    items: field.list(field.integer(), { maxLength: 8 }),
    note: field.optional(field.string()),
    shape: field.variant("kind", {
      box: { size: field.vec3() },
      sphere: { radius: field.number() },
    }, { default: "box" }),
    target: field.entity(),
  },
});

/** A second, small Component (sorts before `hashTestEveryKind` by name). */
export const HashTestCounter = defineComponent("hashTestCounter", {
  doc: "Test-only counter.",
  fields: { count: field.integer() },
});

/** A visual-only Component (M03 §2.1): outside the default hashWorld set. */
export const HashTestVisual = defineComponent("hashTestVisual", {
  doc: "Test-only visual Component.",
  visual: true,
  fields: { wobble: field.number() },
});

declare module "../../mod.ts" {
  interface ComponentTypes {
    hashTestEveryKind: ComponentData<typeof HashTestEveryKind>;
    hashTestCounter: ComponentData<typeof HashTestCounter>;
    hashTestVisual: ComponentData<typeof HashTestVisual>;
  }
}

/** Registers the fixture Components. */
export const hashTestPlugin: Plugin = definePlugin({
  name: "hashTest",
  components: [HashTestEveryKind, HashTestCounter, HashTestVisual],
});

/** A sample of {@link HashTestEveryKind} with a non-default value in every field. */
export function everyKindSample(): ComponentData<typeof HashTestEveryKind> {
  return {
    number: 1.5,
    integer: -7,
    tick: 42,
    range: [-1, 2.25],
    flag: true,
    text: "wind-up",
    mode: "run",
    version: 2,
    tagName: "toy",
    tint: "felt-grass",
    hex: "#a1b2c3",
    offset: { x: 0.5, y: -0.25 },
    position: { x: 10, y: 0.1, z: -3 },
    rotation: { x: 0, y: 0.7071067811865476, z: 0, w: 0.7071067811865476 },
    nested: { a: 3, b: "gear" },
    scores: { zeta: 1, alpha: 2, mid: 3 },
    axes: { y: true, x: false },
    items: [1, 2, 3],
    note: "hello",
    shape: { kind: "sphere", radius: 0.4 },
    target: null,
  };
}
