/**
 * Bench (report only, `deno task bench`, M04 §17.5): canonical MessagePack encode and decode of a
 * 200-Entity Level-shaped document, next to `formatDocument`. Budget: <= 1 ms each.
 *
 * @module
 */

import { benchLevelDocument } from "./bench_documents.ts";
import { decodeDocumentBinary, encodeDocumentBinary } from "./binary_document.ts";
import { formatDocument } from "./canonical_json.ts";

const document = benchLevelDocument(200);
const bytes = encodeDocumentBinary(document);

Deno.bench("encodeDocumentBinary: 200 Entities", { group: "binary" }, () => {
  encodeDocumentBinary(document);
});

Deno.bench("decodeDocumentBinary: 200 Entities", { group: "binary" }, () => {
  decodeDocumentBinary(bytes);
});

Deno.bench(
  "formatDocument: 200 Entities (canonical JSON, for comparison)",
  { group: "binary" },
  () => {
    formatDocument(document);
  },
);
