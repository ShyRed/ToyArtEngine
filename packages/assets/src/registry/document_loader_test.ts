/**
 * The built-in document loader (AST-07, M04 §10.7): byte limit (TAE7210), JSON syntax errors with
 * line and column (TAE7003), the format chosen by the envelope (TAE7012), the format's asset type
 * (TAE7005) and the document's own `id` (TAE7201).
 *
 * @module
 */

import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { captureLogs, isToyArtError, type ToyArtError } from "@toyart/core";
import { defineDocumentFormat } from "../documents/document_format.ts";
import { createAssetRegistry } from "./asset_registry.ts";
import { MANIFEST_MAX_BYTES, parseDocumentBytes } from "./document_loader.ts";
import {
  bytesOf,
  entryFor,
  manifestOf,
  memorySource,
  noteFormat,
  noteText,
} from "./test_support.ts";

const at = { id: "data.x", file: "x.note.json" };

Deno.test("parseDocumentBytes: TAE7210 above maxBytes (before decoding), BOM tolerated", () => {
  const error = assertThrows(() => parseDocumentBytes(bytesOf('{"a":1}'), at, 3)) as ToyArtError;
  assert(isToyArtError(error, "TAE7210"));
  assertEquals([error.details.limit, error.details.value], ["maxBytes", 7]);
  assertEquals(parseDocumentBytes(bytesOf('\uFEFF{"a":1}'), at, 100), { a: 1 });
  assertEquals(MANIFEST_MAX_BYTES, 16 * 1024 * 1024);
});

Deno.test("parseDocumentBytes: TAE7003 with line and column for a syntax error, and for non-UTF-8 bytes", () => {
  const error = assertThrows(() =>
    parseDocumentBytes(bytesOf('{\n  "a": 1,\n  "b" 2\n}'), at, 1000)
  ) as ToyArtError;
  assert(isToyArtError(error, "TAE7003"));
  assert(/line 3, column 7/.test(String(error.details.cause)), String(error.details.cause));
  const binary = assertThrows(() =>
    parseDocumentBytes(new Uint8Array([0x7b, 0xff, 0x7d]), at, 1000)
  );
  assert(isToyArtError(binary, "TAE7003"));
});

/** A registry serving one `data.x` document with `text` (its manifest hash matches). */
async function oneDocument(text: string) {
  const registry = createAssetRegistry({
    source: memorySource({ "x.note.json": text }),
    manifest: manifestOf({ "data.x": await entryFor("data", "x.note.json", text) }),
  });
  registry.formats.register(noteFormat);
  return registry;
}

/** The error `document("data.x")` rejects with. */
async function loadError(text: string): Promise<ToyArtError> {
  const registry = await oneDocument(text);
  const logs = captureLogs();
  try {
    return await assertRejects(() => registry.document("data.x")) as ToyArtError;
  } finally {
    logs.dispose();
  }
}

Deno.test("the envelope type picks the format: unknown types are TAE7012 with did-you-mean", async () => {
  const error = await loadError(
    JSON.stringify({ type: "test.nots", formatVersion: 1, id: "data.x" }),
  );
  assert(isToyArtError(error, "TAE7012"));
  assertEquals(error.details.candidates, ["test.note"]);
});

Deno.test("a format of another asset type is TAE7005; a document whose id differs is TAE7201", async () => {
  const registry = await oneDocument(
    JSON.stringify({ type: "test.level", formatVersion: 1, id: "data.x" }),
  );
  registry.formats.register(defineDocumentFormat({
    type: "test.level",
    formatVersion: 1,
    doc: "A level-typed test format.",
    assetType: "level",
    fileSuffix: ".tl.json",
    fields: {},
    migrations: [],
  }));
  const logs = captureLogs();
  try {
    assert(isToyArtError(await assertRejects(() => registry.document("data.x")), "TAE7005"));
  } finally {
    logs.dispose();
  }
  const wrongId = await loadError(noteText("data.y", "hi"));
  assert(isToyArtError(wrongId, "TAE7201"));
  assertEquals(wrongId.problems[0].path, "id");
});

Deno.test("a too-new document is TAE7202 (never a best-effort load)", async () => {
  const error = await loadError(
    JSON.stringify({ type: "test.note", formatVersion: 2, id: "data.x" }),
  );
  assert(isToyArtError(error, "TAE7202"));
});
