/**
 * Bench (report only, `deno task bench`, M04 §17.5): `loadDocument` of a 200-Entity Level-shaped
 * document from its JSON text (size check, parse, normalize, envelope, migrate from version 1,
 * validate, freeze). Budget: <= 8 ms.
 *
 * @module
 */

import { field } from "@toyart/core";
import { benchLevelDocument } from "./bench_documents.ts";
import { defineDocumentFormat } from "./document_format.ts";
import { loadDocument } from "./load_document.ts";

/** A stand-in for the `level` format: one migration and an entity list validated by `validate`. */
const benchFormat = defineDocumentFormat<{ entities: readonly unknown[] }>({
  type: "level",
  formatVersion: 2,
  doc: "Bench-only Level stand-in.",
  assetType: "level",
  fileSuffix: ".level.json",
  fields: { componentVersions: field.record(field.integer({ default: 1, min: 1 })) },
  migrations: [{ from: 1, doc: "No change.", migrate: (body) => body }],
  validate(body, _ctx, problems) {
    if (!Array.isArray(body.entities)) {
      problems.push({ path: "entities", message: "expected a list" });
    }
  },
});

const current = JSON.stringify(benchLevelDocument(200));
const versionOne = JSON.stringify({ ...benchLevelDocument(200), formatVersion: 1 });

Deno.bench(
  "loadDocument: 200-Entity Level text, current version",
  { group: "loadDocument" },
  () => {
    loadDocument(benchFormat, current, { registry: null });
  },
);

Deno.bench("loadDocument: 200-Entity Level text, migrated from version 1", {
  group: "loadDocument",
}, () => {
  loadDocument(benchFormat, versionOne, { registry: null });
});
