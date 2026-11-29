/**
 * `loadDocument` (M04 §3.4, AST-07, D2, D16): limits -> normalize -> envelope -> migrate -> fields
 * and format.validate -> deep-freeze; every problem in one TAE7201 (normalization problems
 * included); text and MessagePack inputs; Asset `id`/`formerIds` rules; unknown keys.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { field, isToyArtError, ToyArtError, type ValidationProblem } from "@toyart/core";
import { encodeDocumentBinary } from "./binary_document.ts";
import { defineDocumentFormat } from "./document_format.ts";
import { loadDocument } from "./load_document.ts";

interface Dialogue {
  readonly lines: readonly { speaker: string; text: string }[];
  readonly mood?: string;
  readonly cast: Record<string, unknown>;
}

/** A Game's own data asset format (§16.8): v1 had `entries`, v2 calls them `lines`. */
const dialogueFormat = defineDocumentFormat<Dialogue>({
  type: "myGame.dialogue",
  formatVersion: 2,
  doc: "Lines of dialogue.",
  assetType: "data",
  fileSuffix: ".dialogue.json",
  fields: {
    lines: field.list(
      field.object({ speaker: field.string({ maxLength: 32 }), text: field.string() }),
      { maxLength: 100 },
    ),
    mood: field.optional(field.enum(["calm", "angry"], { default: "calm" })),
  },
  migrations: [{
    from: 1,
    doc: "entries became lines.",
    moves: { entries: "lines" },
    migrate: ({ entries, ...rest }) => ({ ...rest, lines: entries }),
  }],
  validate(body, _ctx, problems: ValidationProblem[]) {
    if (typeof body.cast !== "object" || body.cast === null) {
      problems.push({ path: "cast", message: "expected an object of speakers" });
    }
  },
});

const valid = {
  $schema: "./dialogue.schema.json",
  type: "myGame.dialogue",
  formatVersion: 2,
  id: "data.intro",
  lines: [{ speaker: "mouse", text: "Hello" }],
  cast: { mouse: {} },
};

Deno.test("a valid document loads deep-frozen; text and MessagePack inputs give the same value", () => {
  const loaded = loadDocument(dialogueFormat, valid, { registry: null });
  assertEquals(loaded, valid);
  assert(Object.isFrozen(loaded) && Object.isFrozen(loaded.lines[0]));
  assert(loaded !== (valid as unknown), "a normalized copy, the input is untouched");
  assertEquals(loadDocument(dialogueFormat, JSON.stringify(valid), { registry: null }), loaded);
  assertEquals(
    loadDocument(dialogueFormat, encodeDocumentBinary(valid), { registry: null }),
    loaded,
  );
});

Deno.test("older documents are migrated before validation", () => {
  const v1 = {
    type: "myGame.dialogue",
    formatVersion: 1,
    id: "data.intro",
    entries: valid.lines,
    cast: {},
  };
  const loaded = loadDocument(dialogueFormat, v1, { registry: null });
  assertEquals([loaded.formatVersion, loaded.lines.length], [2, 1]);
});

Deno.test("every problem in one TAE7201: fields, format.validate, normalization, the Asset ID", () => {
  const broken = JSON.parse(`{
    "type": "myGame.dialogue", "formatVersion": 2, "id": "level.intro",
    "lines": [{ "speaker": 3, "txt": "x", "text": "y" }], "mood": "sad", "cast": null,
    "bad": { "__proto__": 1 }
  }`);
  const error = assertThrows(
    () =>
      loadDocument(dialogueFormat, broken, { registry: null, file: "content/intro.dialogue.json" }),
    ToyArtError,
  );
  assert(isToyArtError(error, "TAE7201"));
  assertEquals(error.problems.map((problem) => problem.path), ["bad.__proto__"]);
  assert(error.problems[0].message.startsWith("TAE7208"), "normalization runs first");

  delete broken.bad;
  const all = assertThrows(
    () => loadDocument(dialogueFormat, broken, { registry: null }),
    ToyArtError,
  );
  assertEquals(all.problems.map((problem) => problem.path).sort(), [
    "cast",
    "id",
    "lines[0].speaker",
    "lines[0].txt",
    "mood",
  ]);
  assertEquals(all.details.assetId, "level.intro");
});

Deno.test("Asset formats need an id of their type; formerIds are Asset IDs; non-Assets have neither", () => {
  const noId: Record<string, unknown> = { ...valid };
  delete noId.id;
  const missing = assertThrows(
    () => loadDocument(dialogueFormat, noId, { registry: null }),
    ToyArtError,
  );
  assertEquals(missing.problems.map((problem) => problem.path), ["id"]);
  const renamed = { ...valid, formerIds: ["data.old-intro", "mesh.wrong"] };
  const former = assertThrows(
    () => loadDocument(dialogueFormat, renamed, { registry: null }),
    ToyArtError,
  );
  assertEquals(former.problems.map((problem) => problem.path), ["formerIds[1]"]);

  const plain = defineDocumentFormat<{ value: number }>({
    type: "plainDoc",
    formatVersion: 1,
    doc: "Not an Asset.",
    fileSuffix: ".plain.json",
    fields: { value: field.number() },
    migrations: [],
  });
  assertEquals(
    loadDocument(plain, { type: "plainDoc", formatVersion: 1, value: 2 }, { registry: null }).value,
    2,
  );
  const withId = assertThrows(
    () =>
      loadDocument(
        plain,
        { type: "plainDoc", formatVersion: 1, value: 2, id: "data.x", extra: 1 },
        { registry: null },
      ),
    ToyArtError,
  );
  assertEquals(
    withId.problems.map((problem) => problem.path).sort(),
    ["extra", "id"],
    "unknown keys without validate",
  );
});

Deno.test("invalid JSON text is TAE7201; a newer version is TAE7202", () => {
  const text = assertThrows(
    () => loadDocument(dialogueFormat, "{ nope", { registry: null }),
    ToyArtError,
  );
  assert(isToyArtError(text, "TAE7201") && text.problems[0].message.startsWith("not valid JSON"));
  const newer = assertThrows(
    () => loadDocument(dialogueFormat, { ...valid, formatVersion: 3 }, { registry: null }),
    ToyArtError,
  );
  assert(isToyArtError(newer, "TAE7202"));
});
