/**
 * `DocumentLimits` (M04 §3.3 R6, D16): every limit is checked before anything recursive or
 * allocating runs: byte length before `JSON.parse` / decode, then depth, keys, items, strings and
 * entity counts while normalizing (TAE7210 with the limit and the path); MessagePack bin and ext
 * values are never allowed (TAE7209). `maxExpandedEntities` is checked by the Prefab resolver
 * (`world/src/prefabs/resolve_prefab_test.ts`).
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, ToyArtError, type ValidationProblem } from "@toyart/core";
import { encode } from "@msgpack/msgpack";
import { decodeDocumentBinary, encodeDocumentBinary } from "./binary_document.ts";
import { defineDocumentFormat } from "./document_format.ts";
import { DEFAULT_DOCUMENT_LIMITS, type DocumentLimits } from "./document_limits.ts";
import { loadDocument } from "./load_document.ts";
import { normalizeDocumentValue } from "./normalize.ts";

const small: DocumentLimits = {
  maxBytes: 200,
  maxDepth: 4,
  maxEntitiesPerDocument: 3,
  maxExpandedEntities: 3,
  maxStringLength: 8,
  maxKeysPerObject: 5,
};

const listFormat = defineDocumentFormat({
  type: "limitTest",
  formatVersion: 1,
  doc: "Test-only.",
  fileSuffix: ".limit.json",
  fields: {},
  migrations: [],
  validate() {},
});

function limitProblems(value: unknown, limits: DocumentLimits = small): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  normalizeDocumentValue(value, problems, "", { limits });
  return problems.filter((problem) => problem.message.startsWith("TAE7210"));
}

function throwsCode(fn: () => unknown, code: string): ToyArtError {
  const error = assertThrows(fn, ToyArtError);
  assert(
    isToyArtError(error, code as never),
    `expected ${code}, got ${error.code}: ${error.message}`,
  );
  return error;
}

Deno.test("the defaults of M04 §3.3", () => {
  assertEquals(DEFAULT_DOCUMENT_LIMITS, {
    maxBytes: 8 * 1024 * 1024,
    maxDepth: 64,
    maxEntitiesPerDocument: 20_000,
    maxExpandedEntities: 20_000,
    maxStringLength: 65_536,
    maxKeysPerObject: 10_000,
  });
  assert(Object.isFrozen(DEFAULT_DOCUMENT_LIMITS));
});

Deno.test("maxDepth, maxKeysPerObject (keys and items), maxStringLength (values and keys)", () => {
  assertEquals(limitProblems({ a: { b: { c: 1 } } }), []);
  const deep = limitProblems({ a: { b: { c: { d: {} } } } });
  assertEquals(deep.map((problem) => problem.path), ["a.b.c.d"]);
  assert(deep[0].message.includes("maxDepth"));
  assertEquals(limitProblems({ k: { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 } })[0].path, "k");
  assertEquals(limitProblems({ list: [1, 2, 3, 4, 5, 6] })[0].path, "list");
  assertEquals(limitProblems({ s: "123456789" })[0].path, "s");
  assertEquals(limitProblems({ "123456789": 1 })[0].path, "123456789");
  assertEquals(limitProblems({ s: "12345678", "12345678": 1 }), [], "the limits are inclusive");
});

Deno.test("maxEntitiesPerDocument: the root's entities array", () => {
  const entities = (count: number) => Array.from({ length: count }, () => ({}));
  assertEquals(limitProblems({ entities: entities(3) }), []);
  const problems = limitProblems({ entities: entities(4) }, { ...small, maxKeysPerObject: 100 });
  assertEquals(problems.map((problem) => problem.path), ["entities"]);
  assert(problems[0].message.includes("maxEntitiesPerDocument"));
  assertEquals(
    limitProblems({ nested: { entities: entities(4) } }, { ...small, maxKeysPerObject: 100 }),
    [],
  );
});

Deno.test("loadDocument: maxBytes before JSON.parse (TAE7210); other limits inside one TAE7201", () => {
  const text = JSON.stringify({ type: "limitTest", formatVersion: 1, pad: "x".repeat(300) });
  const tooBig = throwsCode(
    () => loadDocument(listFormat, text, { registry: null, limits: small }),
    "TAE7210",
  );
  assertEquals(tooBig.details.limit, "maxBytes");
  // Multi-byte text: 70 characters of 3 UTF-8 bytes each are 210 bytes.
  const wide = `{"type":"limitTest","formatVersion":1,"t":"${"€".repeat(70)}"}`;
  throwsCode(() => loadDocument(listFormat, wide, { registry: null, limits: small }), "TAE7210");
  const deep = { type: "limitTest", formatVersion: 1, a: { b: { c: { d: 1 } } } };
  const invalid = throwsCode(
    () => loadDocument(listFormat, deep, { registry: null, limits: small }),
    "TAE7201",
  );
  assert(invalid.problems.some((problem) => problem.message.startsWith("TAE7210")));
});

Deno.test("decodeDocumentBinary: maxBytes, map and array lengths and strings are TAE7210", () => {
  const document = { type: "limitTest", formatVersion: 1, list: [1, 2, 3, 4, 5, 6] };
  const bytes = encodeDocumentBinary(document);
  throwsCode(() => decodeDocumentBinary(bytes, { ...small, maxBytes: 10 }), "TAE7210");
  throwsCode(() => decodeDocumentBinary(bytes, small), "TAE7210");
  const manyKeys = encode({ type: "t", formatVersion: 1, a: 1, b: 2, c: 3, d: 4 });
  throwsCode(() => decodeDocumentBinary(manyKeys, small), "TAE7210");
  const longString = encode({ type: "t", formatVersion: 1, s: "123456789" });
  throwsCode(() => decodeDocumentBinary(longString, small), "TAE7210");
  const deep = encode({ type: "t", formatVersion: 1, a: { b: { c: { d: 1 } } } });
  throwsCode(() => decodeDocumentBinary(deep, small), "TAE7210");
});

Deno.test("decodeDocumentBinary: bin and ext values are rejected (TAE7209), whatever their size", () => {
  const withBin = encode({ type: "t", formatVersion: 1, data: new Uint8Array([1, 2, 3]) });
  throwsCode(() => decodeDocumentBinary(withBin), "TAE7209");
  const withDate = encode({ type: "t", formatVersion: 1, at: new Date(0) });
  throwsCode(() => decodeDocumentBinary(withDate), "TAE7209");
});

Deno.test("a long text document is checked by size before it is parsed (no recursion on deep input)", () => {
  const deepText = `{"type":"limitTest","formatVersion":1,"a":${"[".repeat(100_000)}${
    "]".repeat(100_000)
  }}`;
  throwsCode(
    () =>
      loadDocument(listFormat, deepText, { registry: null, limits: { ...small, maxBytes: 1000 } }),
    "TAE7210",
  );
});
