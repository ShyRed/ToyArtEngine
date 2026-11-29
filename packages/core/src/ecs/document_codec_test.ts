/**
 * The document codec (M04 §4.5, WLD-04, D7): purposes, compact defaults, references as strings,
 * `-0` paths, non-finite numbers, decoding with reference reports and problems, `setFieldAtPath`
 * and Tick rebasing.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { ValidationProblem } from "../errors/toyart_error.ts";
import { sampleData } from "../testing/sample_data.ts";
import { defineComponent } from "./component.ts";
import {
  decodeComponentData,
  encodeComponentData,
  rebaseTickFields,
  setFieldAtPath,
} from "./document_codec.ts";
import type { EntityId } from "./entity.ts";
import { createData } from "./field_values.ts";
import { field } from "./schema.ts";

const Rig = defineComponent("codecRig", {
  doc: "Test-only: one field of every interesting kind.",
  fields: {
    speed: field.number({ default: 2 }),
    count: field.integer({ default: 0 }),
    label: field.string({ default: "" }),
    position: field.vec3(),
    target: field.entity(),
    targets: field.list(field.object({ who: field.entity(), weight: field.number() }), {
      maxLength: 8,
    }),
    look: field.object({ tint: field.color({ default: "cream" }), gloss: field.number() }),
    extra: field.optional(field.object({ size: field.number({ default: 1 }) })),
    shape: field.variant("type", {
      box: { size: field.number({ default: 1 }) },
      ball: { radius: field.number({ default: 0.5 }) },
    }, { default: "box" }),
    weights: field.record(field.number()),
    startedAt: field.tick(),
    velocity: field.number({ runtime: true, doc: "State: integrated speed." }),
  },
});

const refs = new Map<EntityId, string>([[7 as EntityId, "player"], [8 as EntityId, "~8"]]);
const refOf = (entity: EntityId): string | null => refs.get(entity) ?? null;

Deno.test("authored: compact, runtime fields and tick fields dropped, refs as strings", () => {
  const data = createData(Rig.fields, {
    speed: 3,
    target: 7 as EntityId,
    targets: [{ who: 8 as EntityId, weight: 0 }],
    extra: {},
    startedAt: 40,
    velocity: 5,
  });
  const problems: ValidationProblem[] = [];
  const encoded = encodeComponentData(Rig, data, { purpose: "authored", refOf }, problems);
  assertEquals(problems, []);
  assertEquals(encoded, {
    speed: 3,
    target: "player",
    targets: [{ who: "~8" }],
    extra: {},
  });
});

Deno.test("an all-default Component is {} when authored; save writes every field", () => {
  const data = createData(Rig.fields);
  assertEquals(encodeComponentData(Rig, data, { purpose: "authored", refOf }, []), {});
  const saved = encodeComponentData(Rig, data, { purpose: "save", refOf }, []);
  assertEquals(
    Object.keys(saved).sort(),
    Object.keys(Rig.fields).sort().filter((key) => key !== "extra"),
  );
  assertEquals(saved.velocity, 0, "save keeps runtime fields");
  assertEquals(saved.shape, { type: "box", size: 1 });
});

Deno.test("a variant other than the default case keeps its tag; defaults inside it are omitted", () => {
  const data = createData(Rig.fields, { shape: { type: "ball" } });
  assertEquals(
    encodeComponentData(Rig, data, { purpose: "authored", refOf }, []).shape,
    { type: "ball" },
  );
});

Deno.test("-0: authored writes 0 silently; save and dump record the paths", () => {
  const data = createData(Rig.fields, {
    speed: -0,
    position: { x: -0, y: 1, z: 0 },
    targets: [{ who: null, weight: -0 }],
  });
  const authored = encodeComponentData(Rig, data, {
    purpose: "authored",
    refOf,
    negativeZeroPaths: [],
  }, []);
  assertEquals(Object.is(authored.speed, -0), false);
  const paths: string[] = [];
  const saved = encodeComponentData(
    Rig,
    data,
    {
      purpose: "save",
      refOf,
      negativeZeroPaths: paths,
    },
    [],
    "entities[2].codecRig",
  );
  assertEquals(paths, [
    "entities[2].codecRig.speed",
    "entities[2].codecRig.position.x",
    "entities[2].codecRig.targets[0].weight",
  ]);
  assert(Object.is(saved.speed, 0));
  assertEquals(JSON.stringify(saved).includes("-0"), false);
});

Deno.test("non-finite numbers: TAE7208 problems, except as strings in dumps with nonFinitePaths", () => {
  const data = createData(Rig.fields, { speed: Number.NaN, position: { x: Infinity, y: 0, z: 0 } });
  const problems: ValidationProblem[] = [];
  encodeComponentData(Rig, data, { purpose: "save", refOf }, problems, "e");
  assertEquals(problems.map((problem) => problem.path), ["e.speed", "e.position.x"]);
  assert(problems.every((problem) => problem.message.startsWith("TAE7208")));
  const nonFinite: string[] = [];
  const dumped = encodeComponentData(
    Rig,
    data,
    { purpose: "dump", refOf, nonFinitePaths: nonFinite },
    [],
    "e",
  );
  assertEquals([dumped.speed, (dumped.position as { x: unknown }).x], ["NaN", "Infinity"]);
  assertEquals(nonFinite, ["e.speed", "e.position.x"]);
  const authoredProblems: ValidationProblem[] = [];
  encodeComponentData(
    Rig,
    data,
    { purpose: "authored", refOf, nonFinitePaths: [] },
    authoredProblems,
  );
  assertEquals(authoredProblems.length, 2, "nonFinitePaths is ignored outside dumps");
});

Deno.test("decode: default filling, refs reported with field paths and nulled", () => {
  const seen: [readonly (string | number)[], string][] = [];
  const problems: ValidationProblem[] = [];
  const value = { target: "player", targets: [{ who: "~3" }, { who: null }], speed: 4 };
  const data = decodeComponentData(Rig, value, {
    purpose: "authored",
    onRef: (path, ref) => seen.push([path, ref]),
  }, problems);
  assertEquals(problems, []);
  assertEquals(seen, [[["target"], "player"], [["targets", 0, "who"], "~3"]]);
  assertEquals([data.target, data.speed, data.label], [null, 4, ""]);
  assertEquals(value.target, "player", "the input is not mutated");
  setFieldAtPath(data, ["targets", 0, "who"], 12 as EntityId);
  setFieldAtPath(data, ["target"], 7 as EntityId);
  assertEquals([(data.targets as { who: unknown }[])[0].who, data.target], [12, 7]);
});

Deno.test("decode: runtime fields in authored documents and unknown keys are problems", () => {
  const problems: ValidationProblem[] = [];
  decodeComponentData(
    Rig,
    { velocity: 3, sped: 2, startedAt: 5 },
    {
      purpose: "authored",
      onRef: () => {},
    },
    problems,
    "entities[1].codecRig",
  );
  assertEquals(problems.map((problem) => problem.path).sort(), [
    "entities[1].codecRig.sped",
    "entities[1].codecRig.startedAt",
    "entities[1].codecRig.velocity",
  ]);
  assert(problems.some((problem) => problem.message.includes('did you mean "speed"')));
  const saveProblems: ValidationProblem[] = [];
  decodeComponentData(
    Rig,
    { velocity: 3, startedAt: 5 },
    { purpose: "save", onRef: () => {} },
    saveProblems,
  );
  assertEquals(saveProblems, [], "save documents keep runtime state");
});

Deno.test("rebaseTickFields moves every tick >= 0 by delta, nested ones included; -1 stays", () => {
  const Timers = defineComponent("codecTimers", {
    doc: "Test-only timers.",
    fields: {
      endsAt: field.tick(),
      never: field.tick(),
      list: field.list(field.object({ at: field.tick() }), { maxLength: 4 }),
      byName: field.record(field.tick()),
      maybe: field.optional(field.tick()),
    },
  });
  const data = createData(Timers.fields, {
    endsAt: 10,
    list: [{ at: 0 }, { at: -1 }],
    byName: { a: 3 },
    maybe: 2,
  }) as Record<string, unknown>;
  rebaseTickFields(Timers, data, 100);
  assertEquals(data, {
    endsAt: 110,
    never: -1,
    list: [{ at: 100 }, { at: -1 }],
    byName: { a: 103 },
    maybe: 102,
  });
});

Deno.test("round trip through JSON for seeded sample data: save bit for bit, authored up to -0", () => {
  for (let seed = 1; seed <= 25; seed++) {
    const sample = sampleData(Rig.fields, seed, { entity: 7 as EntityId });
    const original = createData(Rig.fields, sample as never) as Record<string, unknown>;
    for (const purpose of ["save", "authored"] as const) {
      const negativeZeroPaths: string[] = [];
      const problems: ValidationProblem[] = [];
      const encoded = encodeComponentData(Rig, original, {
        purpose,
        refOf,
        negativeZeroPaths,
      }, problems);
      const parsed = JSON.parse(JSON.stringify(encoded));
      const pending: [readonly (string | number)[], string][] = [];
      const decoded = decodeComponentData(Rig, parsed, {
        purpose,
        onRef: (fieldPath, ref) => pending.push([fieldPath, ref]),
      }, problems);
      for (const [fieldPath, ref] of pending) {
        setFieldAtPath(decoded, fieldPath, ref === "player" ? 7 as EntityId : null);
      }
      for (const zeroPath of negativeZeroPaths) {
        setFieldAtPath(decoded, toFieldPath(zeroPath), -0 as unknown as EntityId);
      }
      assertEquals(problems, [], `seed ${seed} ${purpose}`);
      const expected = { ...original };
      if (purpose === "authored") Object.assign(expected, { velocity: 0, startedAt: -1 });
      const want = purpose === "save" ? expected : zeroToPositive(expected);
      assert(sameBits(decoded, want), `seed ${seed} ${purpose}: ${show(decoded)} vs ${show(want)}`);
    }
  }
});

/** "targets[0].weight" -> ["targets", 0, "weight"]. */
function toFieldPath(path: string): (string | number)[] {
  return path.split(/[.[\]]/).filter((part) => part !== "").map((part) =>
    /^[0-9]+$/.test(part) ? Number(part) : part
  );
}

/** -0 -> 0 everywhere (the authored round trip writes 0). */
function zeroToPositive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(zeroToPositive);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, zeroToPositive(item)]),
    );
  }
  return Object.is(value, -0) ? 0 : value;
}

/** Deep equality that tells -0 from 0 and ignores keys whose value is undefined. */
function sameBits(a: unknown, b: unknown): boolean {
  if (typeof a === "number" || typeof b === "number") return Object.is(a, b);
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => sameBits(item, b[i]));
  }
  if (typeof a === "object" && a !== null && typeof b === "object" && b !== null) {
    const keysA = Object.keys(a).filter((key) => (a as Record<string, unknown>)[key] !== undefined);
    const keysB = Object.keys(b).filter((key) => (b as Record<string, unknown>)[key] !== undefined);
    return keysA.length === keysB.length &&
      keysA.every((key) =>
        sameBits((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
      );
  }
  return a === b;
}

/** JSON with -0 spelled out, for failure messages. */
function show(value: unknown): string {
  return JSON.stringify(value, (_key, item) => (Object.is(item, -0) ? "-0" : item));
}
