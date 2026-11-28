import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { counterClockwise, cutoutPolygonProblem, signedArea } from "./cutout_polygon.ts";

const square = [{ x: -1, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 2 }, { x: -1, y: 2 }];

Deno.test("cutoutPolygonProblem: valid simple polygons in either winding", () => {
  assertEquals(cutoutPolygonProblem(square), null);
  assertEquals(cutoutPolygonProblem([...square].reverse()), null);
  assertEquals(cutoutPolygonProblem([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }]), null);
});

Deno.test("cutoutPolygonProblem: < 3 points, > 64 points, zero area, self-intersecting", () => {
  assertStringIncludes(cutoutPolygonProblem(square.slice(0, 2)) ?? "", "at least 3");
  const many = Array.from({ length: 65 }, (_, i) => ({
    x: Math.cos((i / 65) * Math.PI * 2),
    y: Math.sin((i / 65) * Math.PI * 2) + 1,
  }));
  assertStringIncludes(cutoutPolygonProblem(many) ?? "", "at most 64");
  assertStringIncludes(
    cutoutPolygonProblem([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }]) ?? "",
    "zero area",
  );
  const bowTie = [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 0 }, { x: 0, y: 1 }];
  assertStringIncludes(cutoutPolygonProblem(bowTie) ?? "", "self-intersecting");
  const repeated = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }];
  assert(cutoutPolygonProblem(repeated) !== null);
});

Deno.test("counterClockwise: reverses clockwise input only", () => {
  assertEquals(signedArea(square), 4);
  assertEquals(counterClockwise(square), square);
  assertEquals(counterClockwise([...square].reverse()), [...square].reverse().reverse());
  assert(signedArea(counterClockwise([...square].reverse())) > 0);
});
