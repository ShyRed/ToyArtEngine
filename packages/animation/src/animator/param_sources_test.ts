/**
 * Param sources (M04 §13.2, §13.3 step 1): compiled once against the registry, read per Tick from
 * the same Entity's Component (measure for vec3, booleans and enum `equals` as 0/1, the default when
 * the Component is absent).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createSimulation, type ValidationProblem } from "@toyart/core";
import { animatorTestComponents } from "./animator_test_support.ts";
import { compileParamSource, type ParamSourceRequest, readParamSource } from "./param_sources.ts";

const sim = createSimulation({ plugins: [animatorTestComponents] });
const world = sim.world;

function compile(request: ParamSourceRequest) {
  const problems: ValidationProblem[] = [];
  const source = compileParamSource(world.registry, request, "params.p.source", problems);
  return { source, problems };
}

function read(request: ParamSourceRequest, spawn: Record<string, unknown>, fallback = -7): number {
  const { source, problems } = compile(request);
  assertEquals(problems, []);
  const entity = world.spawn(spawn as never);
  const out = new Float64Array(1);
  readParamSource(source!, entity, out, Float64Array.of(fallback), 0);
  return out[0];
}

Deno.test("vec3 measures: length, lengthXZ, x, y, z", () => {
  const mover = { animatorTestMover: { velocity: { x: 3, y: 12, z: 4 } } };
  const path = "animatorTestMover.velocity";
  assertAlmostEquals(read({ path, kind: "number", measure: "length" }, mover), 13, 1e-12);
  assertEquals(read({ path, kind: "number", measure: "lengthXZ" }, mover), 5);
  assertEquals(read({ path, kind: "number", measure: "x" }, mover), 3);
  assertEquals(read({ path, kind: "number", measure: "y" }, mover), 12);
  assertEquals(read({ path, kind: "number", measure: "z" }, mover), 4);
});

Deno.test("numbers, booleans and enum equals; absent Component -> the default", () => {
  assertEquals(
    read({ path: "animatorTestMover.lean", kind: "number" }, { animatorTestMover: { lean: 0.25 } }),
    0.25,
  );
  assertEquals(
    read({ path: "animatorTestMover.grounded", kind: "boolean" }, {
      animatorTestMover: { grounded: false },
    }),
    0,
  );
  assertEquals(
    read({ path: "animatorTestMover.grounded", kind: "boolean" }, { animatorTestMover: {} }),
    1,
  );
  const hurt = { path: "animatorTestMover.mode", kind: "boolean" as const, equals: "hurt" };
  assertEquals(read(hurt, { animatorTestMover: { mode: "hurt" } }), 1);
  assertEquals(read(hurt, { animatorTestMover: { mode: "normal" } }), 0);
  assertEquals(read(hurt, { transform: {} }, 0.5), 0.5);
});

Deno.test("invalid sources report a problem at the given path (with did-you-mean)", () => {
  const cases: [ParamSourceRequest, string][] = [
    [{ path: "animatorTestMovr.lean", kind: "number" }, 'did you mean "animatorTestMover"'],
    [{ path: "animatorTestMover.leen", kind: "number" }, 'did you mean "lean"'],
    [{ path: "animatorTestMover.lean.x", kind: "number" }, "has no sub-fields"],
    [{ path: "animatorTestMover", kind: "number" }, 'expected "component.field[.sub]"'],
    [{ path: "animatorTestMover.velocity", kind: "boolean" }, "cannot read a vec3"],
    [
      { path: "animatorTestMover.mode", kind: "boolean", equals: "flying" },
      '"flying" is not a member',
    ],
    [{ path: "animatorTestMover.grounded", kind: "boolean", equals: "x" }, "enum fields only"],
    [{ path: "animatorTestMover.lean", kind: "number", measure: "sideways" }, "unknown measure"],
  ];
  for (const [request, expected] of cases) {
    const { source, problems } = compile(request);
    assertEquals(source, null, request.path);
    assertEquals(problems.length, 1, request.path);
    assertEquals(problems[0].path, "params.p.source");
    assert(problems[0].message.includes(expected), `${request.path}: ${problems[0].message}`);
  }
});
