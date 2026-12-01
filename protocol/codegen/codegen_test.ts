/**
 * Codegen tests (M09 contract §15.2): DSL validation, the lock rules (TAE8201) and the fixtures'
 * coverage. `deno task codegen:check` keeps the committed outputs current.
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { enumType, message, struct, t } from "../dsl.ts";
import * as schema from "../schema.ts";
import { generateFixtures } from "./fixtures.ts";
import { breakingChanges, lockOf, type ProtocolLock, resolveLock } from "./lock.ts";
import { buildModel, ProtocolSchemaError, type SchemaModule } from "./model.ts";

function problemsOf(module: SchemaModule): readonly string[] {
  const error = assertThrows(() => buildModel(module), ProtocolSchemaError);
  return error.problems;
}

function assertProblem(module: SchemaModule, pattern: RegExp): void {
  const problems = problemsOf(module);
  assert(problems.some((p) => pattern.test(p)), `no problem matches ${pattern}: ${problems}`);
}

Deno.test("the real schema resolves", () => {
  const model = buildModel(schema);
  assertEquals(model.version, 1);
  assertEquals(model.messages.length, 18);
  assertEquals(model.messages.map((m) => m.id), Array.from({ length: 18 }, (_, i) => i + 1));
});

Deno.test("DSL validation: ids, names, cases and limits", () => {
  const ping = message(1, "Ping", "", "toServer", { clientTimeMs: "int64" });
  assertProblem(
    { protocolVersion: 1, messages: [ping, message(1, "Other", "", "toServer", {})] },
    /Duplicate message id 1/,
  );
  assertProblem(
    { protocolVersion: 1, messages: [ping, message(2, "Ping", "", "toClient", {})] },
    /Duplicate message name Ping/,
  );
  assertProblem(
    { protocolVersion: 1, messages: [message(10000, "Big", "", "toServer", {})] },
    /1\.\.9999/,
  );
  assertProblem(
    { protocolVersion: 1, messages: [message(0, "Zero", "", "toServer", {})] },
    /1\.\.9999/,
  );
  assertProblem(
    { protocolVersion: 1, messages: [message(1, "lower", "", "toServer", {})] },
    /PascalCase/,
  );
  assertProblem(
    { protocolVersion: 1, messages: [message(1, "Msg", "", "toServer", { Bad: "bool" })] },
    /camelCase/,
  );
  assertProblem(
    { protocolVersion: 1, messages: [message(1, "Msg", "", "toServer", { s: t.string(0) })] },
    /positive integer/,
  );
  assertProblem(
    {
      protocolVersion: 1,
      messages: [message(1, "Msg", "", "toServer", { n: t.int32({ min: 5, max: 1 }) })],
    },
    /greater than max/,
  );
  assertProblem(
    {
      protocolVersion: 1,
      messages: [message(1, "Msg", "", "toServer", { n: t.uint32({ min: -1 }) })],
    },
    /uint32 range/,
  );
  assertProblem({ protocolVersion: 0, messages: [ping] }, /protocolVersion/);
});

Deno.test("DSL validation: optionals, enums and exports", () => {
  assertProblem(
    {
      protocolVersion: 1,
      messages: [
        message(1, "Msg", "", "toServer", { o: t.optional(t.optional("bool")) }),
      ],
    },
    /optional may not wrap optional/,
  );
  assertProblem(
    {
      protocolVersion: 1,
      messages: [message(1, "Msg", "", "toServer", { a: t.array(t.optional("bool"), 4) })],
    },
    /arrays of optional/,
  );
  const empty = enumType("Empty", "", []);
  assertProblem(
    {
      protocolVersion: 1,
      Empty: empty,
      messages: [message(1, "Msg", "", "toServer", { e: empty })],
    },
    /at least one value/,
  );
  const badValue = enumType("Kind", "", ["Upper"]);
  assertProblem(
    {
      protocolVersion: 1,
      Kind: badValue,
      messages: [message(1, "Msg", "", "toServer", { e: badValue })],
    },
    /Kind\.Upper must be camelCase/,
  );
  const hidden = struct("Hidden", "", { x: "int32" });
  assertProblem(
    { protocolVersion: 1, messages: [message(1, "Msg", "", "toServer", { h: hidden })] },
    /Struct Hidden .* is not exported/,
  );
  const a = struct("Same", "", { x: "int32" });
  const b = struct("Same", "", { y: "int32" });
  assertProblem(
    { protocolVersion: 1, A: a, B: b, messages: [message(1, "Msg", "", "toServer", { a, b })] },
    /Duplicate struct name Same/,
  );
  assertProblem(
    { protocolVersion: 1, messages: [message(1, "Msg", "", "toServer", { messageId: "int32" })] },
    /clashes with a generated C# member/,
  );
});

function lock(version: number, edit?: (base: ProtocolLock) => ProtocolLock): ProtocolLock {
  const base = lockOf({ ...buildModel(schema), version }, "hash");
  return edit === undefined ? base : edit(base);
}

function assertBreaking(previous: ProtocolLock, next: ProtocolLock, pattern: RegExp): void {
  const error = assertThrows(() => resolveLock(previous, next));
  if (!isToyArtError(error, "TAE8201")) throw error;
  assert(pattern.test(error.message), error.message);
  assert(error.message.includes("bump protocolVersion in protocol/schema.ts"));
}

Deno.test("lock: appending fields, messages, structs and enum values is allowed", () => {
  const previous = lock(1);
  const next = lock(1, (base) => ({
    ...base,
    messages: [
      ...base.messages.map((m) =>
        m.name === "Ping" ? { ...m, fields: [...m.fields, { name: "extra", type: "bool" }] } : m
      ),
      { id: 99, name: "Later", direction: "toClient", fields: [] },
    ],
    structs: [...base.structs, { name: "LaterStruct", fields: [] }],
    enums: base.enums.map((e) => ({ ...e, values: [...e.values, "appended"] })),
  }));
  assertEquals(breakingChanges(previous, next), []);
  assertEquals(resolveLock(previous, next), next);
  assertEquals(resolveLock(undefined, next), next);
});

Deno.test("lock: breaking changes at the same version fail with TAE8201", () => {
  const previous = lock(1);
  type Fields = { name: string; type: string }[];
  const edit = (name: string, change: (fields: Fields) => Fields) =>
    lock(1, (base) => ({
      ...base,
      messages: base.messages.map((m) =>
        m.name === name ? { ...m, fields: change([...m.fields]) } : m
      ),
    }));
  assertBreaking(
    previous,
    edit("Pong", (f) => f.slice(0, 1)),
    /field 1 "serverTimeMs" was removed/,
  );
  assertBreaking(previous, edit("Pong", (f) => [f[1], f[0]]), /renamed or reordered/);
  assertBreaking(
    previous,
    edit("Pong", (f) => [f[0], { ...f[1], name: "serverMs" }]),
    /renamed or reordered/,
  );
  assertBreaking(
    previous,
    edit("Pong", (f) => [f[0], { ...f[1], type: "int32" }]),
    /changed its type from int64 to int32/,
  );
  assertBreaking(
    previous,
    lock(1, (base) => ({
      ...base,
      messages: base.messages.map((m) => (m.name === "Ping" ? { ...m, id: 50 } : m)),
    })),
    /changed its id from 1 to 50/,
  );
  assertBreaking(
    previous,
    lock(1, (base) => ({ ...base, messages: base.messages.filter((m) => m.name !== "Ping") })),
    /message Ping was removed/,
  );
  assertBreaking(
    previous,
    lock(1, (base) => ({ ...base, structs: base.structs.filter((s) => s.name !== "NetVector") })),
    /struct NetVector was removed/,
  );
  assertBreaking(
    previous,
    lock(1, (base) => ({
      ...base,
      enums: base.enums.map((e) =>
        e.name === "ServerMode" ? { ...e, values: [...e.values].reverse() } : e
      ),
    })),
    /enum ServerMode: value 0 "rooms"/,
  );
});

Deno.test("lock: a limit change is not a type change", () => {
  const model = buildModel(schema);
  const widened = {
    ...model,
    messages: model.messages.map((m) =>
      m.name === "RoomRefused"
        ? {
          ...m,
          fields: m.fields.map((f) =>
            f.name === "code" ? { ...f, type: { kind: "string" as const, maxLength: 99 } } : f
          ),
        }
        : m
    ),
  };
  assertEquals(breakingChanges(lockOf(model, "a"), lockOf(widened, "b")), []);
});

Deno.test("lock: a higher version rewrites the lock, a lower one fails", () => {
  const previous = lock(1);
  const rewritten = lock(2, (base) => ({ ...base, messages: base.messages.slice(1) }));
  assertEquals(resolveLock(previous, rewritten), rewritten);
  assertBreaking(lock(2), lock(1), /went down from 2 to 1/);
});

Deno.test("fixtures cover every integer width, exact floats, strings and bytes sizes", () => {
  const file = generateFixtures(buildModel(schema));
  const hex = file.cases.map((c) => c.msgpack).join(" ");
  for (const code of ["cc", "cd", "ce", "cf", "d0", "d1", "d2", "d3", "c4", "c5"]) {
    assert(hex.split(" ").includes(code), `no ${code} in the fixtures`);
  }
  const json = JSON.stringify(file.cases);
  assert(json.includes("toy-ä✓"));
  assert(json.includes('"data":""'), "no 0-byte blob");
  assertEquals(file.cases.length, 36);
  assert(file.cases.some((c) => c.name === "Snapshot.empty"));
});

Deno.test("fixtures with a float field use exact floats", () => {
  const sample = struct("Sample", "", { f: "float32", d: "float64" });
  const model = buildModel({
    protocolVersion: 1,
    Sample: sample,
    messages: [message(1, "Msg", "", "toServer", { sample, list: t.array(sample, 4) })],
  });
  const json = JSON.stringify(generateFixtures(model).cases[0].json);
  assert(json.includes("0.5") && json.includes("-2.25") && json.includes("1024.125"), json);
});
