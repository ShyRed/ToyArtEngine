import { assert, assertEquals } from "@std/assert";
import { insideAnyAvoidShape, insideAvoidShape } from "./avoid_shapes.ts";

Deno.test("circles, rects and segments contain points, grown by expand", () => {
  const circle = { kind: "circle", center: { x: 1, y: 1 }, radius: 1 } as const;
  assert(insideAvoidShape(1.5, 1, circle));
  assert(!insideAvoidShape(2.2, 1, circle));
  assert(insideAvoidShape(2.2, 1, circle, 0.3));
  const rect = { kind: "rect", min: { x: 0, y: 0 }, max: { x: 2, y: 1 } } as const;
  assert(insideAvoidShape(1, 0.5, rect));
  assert(!insideAvoidShape(1, 1.2, rect));
  assert(insideAvoidShape(1, 1.2, rect, 0.25));
  const segment = {
    kind: "segment",
    a: { x: 0, y: 0 },
    b: { x: 4, y: 0 },
    halfWidth: 0.5,
  } as const;
  assert(insideAvoidShape(2, 0.4, segment));
  assert(!insideAvoidShape(4.6, 0, segment));
  assert(insideAvoidShape(4.4, 0, segment));
});

Deno.test("insideAnyAvoidShape checks every shape", () => {
  const shapes = [
    { kind: "circle", center: { x: 0, y: 0 }, radius: 1 },
    { kind: "rect", min: { x: 5, y: 5 }, max: { x: 6, y: 6 } },
  ] as const;
  assertEquals([insideAnyAvoidShape(0, 0, shapes), insideAnyAvoidShape(5.5, 5.5, shapes)], [
    true,
    true,
  ]);
  assertEquals(insideAnyAvoidShape(3, 3, shapes), false);
});
