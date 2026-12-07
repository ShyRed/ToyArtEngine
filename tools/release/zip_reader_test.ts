/**
 * `zip_reader.ts`: entry listing and stored and deflated entries, with an archive comment.
 *
 * @module
 */

import { assertEquals, assertRejects, assertThrows } from "@std/assert";
import { listZipEntries, readZipEntry } from "./zip_reader.ts";
import { buildTestZip } from "./zip_test_support.ts";

Deno.test("listZipEntries and readZipEntry read stored and deflated entries", async () => {
  const text = 'export const ENGINE_VERSION = "0.1.0";\n'.repeat(20);
  const zip = await buildTestZip([
    { name: "a.nuspec", text: "<package />" },
    { name: "engine/engine/src/engine_version.g.ts", text, deflate: true },
  ], "a comment");
  const entries = listZipEntries(zip);
  assertEquals(entries.map((entry) => [entry.name, entry.method]), [
    ["a.nuspec", 0],
    ["engine/engine/src/engine_version.g.ts", 8],
  ]);
  const decoder = new TextDecoder();
  assertEquals(decoder.decode(await readZipEntry(zip, entries[0])), "<package />");
  assertEquals(decoder.decode(await readZipEntry(zip, entries[1])), text);
});

Deno.test("listZipEntries rejects bytes that are not a zip", () => {
  assertThrows(() => listZipEntries(new TextEncoder().encode("not a zip at all, sorry")), Error);
});

Deno.test("readZipEntry rejects an unknown compression method", async () => {
  const zip = await buildTestZip([{ name: "x", text: "x" }]);
  const [entry] = listZipEntries(zip);
  await assertRejects(() => readZipEntry(zip, { ...entry, method: 12 }), Error, "method 12");
});
