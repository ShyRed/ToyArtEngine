/**
 * The `animationGraph` format (v1, M04 §13.2, D2): `validate` owns `params` and `layers` (every
 * problem at once, unknown keys included), `fields` the rest, and `animationGraphJsonSchema`
 * describes both (kept off the format object so browser bundles leave it out).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { ValidationProblem } from "@toyart/core";
import { animationGraphFormat } from "./animation_graph_format.ts";
import { animationGraphJsonSchema } from "./animation_graph_schema.ts";
import { windupGraph } from "./animator_test_support.ts";

function problemsOf(body: unknown): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  animationGraphFormat.validate!(body as never, { registry: null }, problems);
  return problems;
}

Deno.test("the wind-up graph is valid", () => {
  assertEquals(problemsOf(windupGraph()), []);
  assertEquals(animationGraphFormat.type, "animationGraph");
  assertEquals(animationGraphFormat.formatVersion, 1);
  assertEquals(animationGraphFormat.assetType, "animationGraph");
  assertEquals(animationGraphFormat.fileSuffix, ".animgraph.json");
});

Deno.test("params: kinds, keys per kind, measure/equals need a source", () => {
  const doc = windupGraph();
  const problems = problemsOf({
    ...doc,
    params: {
      poke: { kind: "trigger", source: "characterState.grounded" },
      tilt: { kind: "angle" },
      lean: { measure: "lengthXZ" },
      flag: { kind: "boolean", default: 1 },
      "9lives": {},
    },
  });
  const paths = problems.map((problem) => problem.path);
  assertEquals(paths.sort(), [
    "params.9lives",
    "params.flag.default",
    "params.lean.measure",
    "params.poke.source",
    "params.tilt.kind",
  ]);
});

Deno.test("layers: count, unknown keys, states with exactly one motion, transitions to known states", () => {
  const doc = windupGraph();
  const layer = doc.layers[0];
  const problems = problemsOf({
    ...doc,
    layers: [{
      ...layer,
      blend: "multiply",
      states: { ...layer.states, both: { clip: "idle", blend1d: { param: "speed", points: [] } } },
      transitions: [
        { from: "air", to: "nowhere", when: [["grounded", "~", true]], fadeS: -1, sound: "x" },
      ],
    }, { ...layer }],
  });
  const paths = problems.map((problem) => problem.path);
  for (
    const expected of [
      "layers[0].blend",
      "layers[0].states.both",
      "layers[0].states.both.blend1d.points",
      "layers[0].transitions[0].to",
      "layers[0].transitions[0].when[0]",
      "layers[0].transitions[0].fadeS",
      "layers[0].transitions[0].sound",
      "layers[1].name",
    ]
  ) assert(paths.includes(expected), `${expected} in ${paths.join(", ")}`);
  assertEquals(problemsOf({ ...doc, layers: [] }).map((p) => p.path), ["layers"]);
  assertEquals(
    problemsOf({ ...doc, layers: [layer, layer, layer, layer, layer] }).map((p) => p.path)[0],
    "layers",
  );
});

Deno.test("animationGraphJsonSchema describes the envelope, params and layers", () => {
  assertEquals(
    animationGraphFormat.jsonSchema,
    undefined,
    "the builder is not on the runtime format",
  );
  const schema = animationGraphJsonSchema({
    registry: null,
    componentSchemaBase: "components/",
  });
  const properties = schema.properties as Record<string, Record<string, unknown>>;
  assertEquals(properties.type, { const: "animationGraph" });
  assertEquals(properties.formatVersion, { const: 1 });
  assertEquals(properties.layers.maxItems, 4);
  assert("additionalProperties" in properties.params);
  for (const key of ["model", "events", "blink", "params", "layers", "$schema", "id"]) {
    assert(key in properties, key);
  }
  assertEquals(schema.additionalProperties, false);
  assert((schema.required as string[]).includes("layers"));
});
