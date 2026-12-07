/**
 * Codegen tests (M09 contract §15.2): DSL validation, the lock rules (TAE8201) and the fixtures'
 * coverage. `deno task codegen:check` keeps the committed outputs current.
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { criticalData, enumType, message, struct, t } from "../dsl.ts";
import * as schema from "../schema.ts";
import { cutString, generateFixtures } from "./fixtures.ts";
import { templateGameFiles, templateGames } from "../codegen.ts";
import {
  breakingChanges,
  lockOf,
  type ProtocolLock,
  resolveLock,
} from "../../packages/protocol/src/lock.ts";
import {
  buildModel,
  ProtocolSchemaError,
  type SchemaModule,
} from "../../packages/protocol/src/model.ts";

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
  assertEquals(model.version, 6);
  assertEquals(model.messages.length, 44);
  assertEquals(model.messages.map((m) => m.id), Array.from({ length: 44 }, (_, i) => i + 1));
  assertEquals(model.actions.map((a) => a.tag), [
    100,
    101,
    110,
    111,
    112,
    113,
    114,
    115,
    116,
    117,
    118,
  ]);
  assertEquals(model.events.map((e) => e.tag), [150, 151, 152, 153, 154, 155]);
  assertEquals(model.criticalData.map((c) => [c.tag, c.name]), [
    [200, "TerrainData"],
    [201, "LayoutData"],
    [202, "PlacementData"],
    [203, "WalkableData"],
  ]);
  // Critical Data payload structs are schema structs (types and codecs in both languages).
  assert(model.structs.some((s) => s.name === "TerrainData"));
});

Deno.test("DSL validation: Critical Data tags and payloads", () => {
  const ping = message(1, "Ping", "", "toServer", { clientTimeMs: "int64" });
  const engine = (tag: number) => ({
    protocolVersion: 1,
    messages: [ping],
    Item: criticalData(tag, "ItemData", "", { value: "int32" }),
  });
  assertEquals(buildModel(engine(250)).criticalData.map((c) => c.tag), [250]);
  assertProblem(engine(199), /tag 199 must be an integer in 200\.\.299/);
  assertProblem(engine(300), /tag 300 must be an integer in 200\.\.299/);
  const game = { protocolVersion: 1, Item: criticalData(250, "ItemData", "", {}) };
  const problems = (() => {
    try {
      buildModel(game, "game");
      return [];
    } catch (error) {
      return (error as ProtocolSchemaError).problems;
    }
  })();
  assert(problems.some((p) => /10000\.\./.test(p)), String(problems));
  assertEquals(
    buildModel({ protocolVersion: 1, Item: criticalData(10000, "ItemData", "", {}) }, "game")
      .criticalData[0].payload.name,
    "ItemData",
  );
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

Deno.test("lock: Critical Data payload types are locked like Game events", () => {
  const base = lockOf(buildModel(schema), "hash");
  assertEquals(base.criticalData?.map((c) => c.tag), [200, 201, 202, 203]);
  const renamed: ProtocolLock = {
    ...base,
    criticalData: base.criticalData!.map((c) => c.tag === 200 ? { ...c, name: "Heights" } : c),
  };
  assert(
    breakingChanges(base, renamed).some((c) => /Critical Data TerrainData was removed/.test(c)),
  );
  assertEquals(breakingChanges(base, base), []);
});

function lock(version: number, edit?: (base: ProtocolLock) => ProtocolLock): ProtocolLock {
  const base = lockOf({ ...buildModel(schema), version }, "hash");
  return edit === undefined ? base : edit(base);
}

function assertBreaking(previous: ProtocolLock, next: ProtocolLock, pattern: RegExp): void {
  const error = assertThrows(() => resolveLock(previous, next));
  if (!isToyArtError(error, "TAE8201")) throw error;
  assert(pattern.test(error.message), error.message);
  assert(error.message.includes("bump protocolVersion in the schema"));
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
  // Walk the values structurally: a raw byte search would also match blob payload bytes.
  const codes = new Set<number>();
  for (const fixture of file.cases) {
    const bytes = Uint8Array.from(fixture.msgpack.split(" "), (pair) => parseInt(pair, 16));
    assertEquals(walkMessagePack(bytes, 0, codes), bytes.length, fixture.name);
  }
  const wanted = [0xcc, 0xcd, 0xce, 0xcf, 0xd0, 0xd1, 0xd2, 0xd3, 0xc4, 0xc5, 0xd9, 0xda];
  for (const code of wanted) {
    assert(codes.has(code), `no value of type code ${code.toString(16)} in the fixtures`);
  }
  const json = JSON.stringify(file.cases);
  assert(json.includes("toy-ä✓"));
  const hello = file.cases.find((c) => c.name === "Hello")!.json.data;
  const tokenBytes = new TextEncoder().encode(String(hello.accessToken)).length;
  assert(tokenBytes >= 256, `the Hello access token is ${tokenBytes} bytes, not str16`);
  assert(json.includes('"data":""'), "no 0-byte blob");
  assertEquals(file.cases.length, 88);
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

Deno.test("cutString never splits a surrogate pair", () => {
  assertEquals(cutString("ab\u{1F9F8}c", 3), "ab");
  assertEquals(cutString("ab\u{1F9F8}c", 4), "ab\u{1F9F8}");
  assertEquals(cutString("toy", 8), "toy");
});

/**
 * Walks one MessagePack value at `offset` and adds the type code of every value to `codes` (the
 * fixed families by their first code: fixint 0x00, fixmap 0x80, fixarray 0x90, fixstr 0xa0,
 * negative fixint 0xe0). Returns the offset after the value.
 */
function walkMessagePack(bytes: Uint8Array, offset: number, codes: Set<number>): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const code = bytes[offset];
  if (code <= 0x7f) return mark(codes, 0x00, offset + 1);
  if (code >= 0xe0) return mark(codes, 0xe0, offset + 1);
  if (code <= 0x8f) {
    return walkItems(bytes, mark(codes, 0x80, offset + 1), (code & 0x0f) * 2, codes);
  }
  if (code <= 0x9f) return walkItems(bytes, mark(codes, 0x90, offset + 1), code & 0x0f, codes);
  if (code <= 0xbf) return mark(codes, 0xa0, offset + 1 + (code & 0x1f));
  codes.add(code);
  switch (code) {
    case 0xc0:
    case 0xc2:
    case 0xc3:
      return offset + 1;
    case 0xcc:
    case 0xd0:
      return offset + 2;
    case 0xcd:
    case 0xd1:
      return offset + 3;
    case 0xca:
    case 0xce:
    case 0xd2:
      return offset + 5;
    case 0xcb:
    case 0xcf:
    case 0xd3:
      return offset + 9;
    case 0xc4:
    case 0xd9:
      return offset + 2 + view.getUint8(offset + 1);
    case 0xc5:
    case 0xda:
      return offset + 3 + view.getUint16(offset + 1);
    case 0xc6:
    case 0xdb:
      return offset + 5 + view.getUint32(offset + 1);
    case 0xdc:
      return walkItems(bytes, offset + 3, view.getUint16(offset + 1), codes);
    case 0xdd:
      return walkItems(bytes, offset + 5, view.getUint32(offset + 1), codes);
    case 0xde:
      return walkItems(bytes, offset + 3, view.getUint16(offset + 1) * 2, codes);
    case 0xdf:
      return walkItems(bytes, offset + 5, view.getUint32(offset + 1) * 2, codes);
    default:
      throw new Error(`unexpected MessagePack type code ${code.toString(16)} at ${offset}`);
  }
}

function walkItems(bytes: Uint8Array, offset: number, count: number, codes: Set<number>): number {
  let next = offset;
  for (let index = 0; index < count; index++) next = walkMessagePack(bytes, next, codes);
  return next;
}

function mark(codes: Set<number>, code: number, next: number): number {
  codes.add(code);
  return next;
}

Deno.test("codegen covers the Game protocol of every template, the starters included (M16 §20.1)", async () => {
  const games = await templateGames();
  assertEquals(games.map((game) => game.root), [
    "templates/content/toyart-game/",
    "templates/content/toyart-openworld/",
    "templates/content/toyart-sidescroller/",
    "templates/content/toyart-topdown/",
  ]);
  assertEquals(
    templateGameFiles("toyart-topdown").cs,
    "templates/content/toyart-topdown/Server/Generated/GameProtocol.g.cs",
  );
});
