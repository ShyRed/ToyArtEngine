/**
 * The demo's String Tables (M05 contract §10, §16.7): English and German have the same keys with the
 * same message arguments, every plural covers what the language needs, and the parts counter reads
 * right for 0, 1 and 2 parts in both languages.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { compareStringTables, compileMessage, type StringTableDocument } from "@toyart/engine";

const stringsDir = new URL("../content/strings/", import.meta.url);

async function table(locale: "en" | "de"): Promise<StringTableDocument> {
  return JSON.parse(await Deno.readTextFile(new URL(`${locale}.strings.json`, stringsDir)));
}

Deno.test("en and de: no missing key, no incomplete plural, no argument mismatch", async () => {
  const report = compareStringTables([await table("en"), await table("de")], "en");
  assertEquals(report, { missing: [], incompletePlurals: [], mismatched: [] });
});

Deno.test("the parts counter for 0, 1 and 2 parts in English and German", async () => {
  const expected = {
    en: ["0 parts of 11", "1 part of 11", "2 parts of 11"],
    de: ["0 Teile von 11", "1 Teil von 11", "2 Teile von 11"],
  };
  for (const locale of ["en", "de"] as const) {
    const message = compileMessage((await table(locale)).strings["hud.parts"]);
    assertEquals(
      [0, 1, 2].map((count) => message.format({ count, max: 11 }, locale)),
      expected[locale],
    );
  }
});

Deno.test("every table is named data.strings-<locale> and holds its own locale", async () => {
  for (const locale of ["en", "de"] as const) {
    const document = await table(locale);
    assertEquals([document.id, document.locale], [`data.strings-${locale}`, locale]);
  }
});
