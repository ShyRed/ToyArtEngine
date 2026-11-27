/**
 * Compile-time checks of schema inference and phase/event typing (§14.2). Every
 * `@ts-expect-error` line must fail to compile.
 *
 * The quaternion tween path case lives with animation (`@toyart/animation` tween tests), because
 * core may not import animation.
 */

import { assert } from "@std/assert";
import { type ComponentData, defineComponent } from "./component.ts";
import type { EntityId } from "./entity.ts";
import { field, type FieldsData, type Hex, type Quat, type Vec2, type Vec3 } from "./schema.ts";
import { defineSystem } from "../schedule/system.ts";

/** True when A and B are the same type. */
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true
  : false;
function expectType<T extends true>(_value?: T): void {}

const Toy = defineComponent("typeToy", {
  doc: "Type test Component.",
  fields: {
    speed: field.number(),
    count: field.integer(),
    end: field.tick(),
    on: field.boolean(),
    label: field.string(),
    mode: field.enum(["walk", "run"]),
    version: field.literal(2),
    tint: field.color(),
    key: field.hex(),
    flat: field.vec2(),
    position: field.vec3(),
    rotation: field.quat(),
    bounce: field.range(),
    target: field.entity(),
    path: field.list(field.vec3(), { maxLength: 4 }),
    look: field.object({ yaw: field.number() }),
    weights: field.record(field.number(), { keys: ["a", "b"] }),
    shape: field.variant("type", {
      box: { size: field.vec3() },
      sphere: { radius: field.number() },
    }, { default: "box" }),
    note: field.optional(field.string()),
  },
});

type ToyData = ComponentData<typeof Toy>;

expectType<
  Equals<ToyData, {
    speed: number;
    count: number;
    end: number;
    on: boolean;
    label: string;
    mode: "walk" | "run";
    version: 2;
    tint: string;
    key: Hex;
    flat: Vec2;
    position: Vec3;
    rotation: Quat;
    bounce: [number, number];
    target: EntityId | null;
    path: Vec3[];
    look: { yaw: number };
    weights: Record<"a" | "b", number>;
    shape: ({ type: "box" } & { size: Vec3 }) | ({ type: "sphere" } & { radius: number });
    note?: string;
  }>
>();

/** Never called: the body only has to type-check. */
function typeCases(toy: ToyData): void {
  // @ts-expect-error wrong field type.
  toy.speed = "fast";
  // @ts-expect-error not one of the enum values.
  toy.mode = "fly";
  // @ts-expect-error a raw number is not an EntityId.
  toy.target = 5;
  toy.target = null;
  if (toy.shape.type === "sphere") toy.shape.radius = 2;
  // @ts-expect-error a box has no radius.
  if (toy.shape.type === "box") toy.shape.radius = 2;
  toy.note = undefined;

  // A wide `Fields` annotation keeps the data type open (no TS2589).
  const wide: FieldsData<{ readonly [name: string]: ReturnType<typeof field.number> }> = {};
  void wide;

  defineSystem({
    phase: "tick",
    run(_world, ctx) {
      const step: number = ctx.dt + ctx.time.fixedDelta + ctx.time.tick;
      // @ts-expect-error Tick Systems get TickTime, which has no alpha.
      void ctx.time.alpha;
      // @ts-expect-error no event is declared in `reads`.
      ctx.events.read("anything");
      void step;
    },
  });
  defineSystem({
    phase: "render",
    run(_world, ctx) {
      const alpha: number = ctx.time.alpha;
      void alpha;
    },
  });
}

Deno.test("schema type cases compile (see the @ts-expect-error lines)", () => {
  assert(typeof typeCases === "function");
});
