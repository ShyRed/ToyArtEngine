/**
 * The sandbox String Tables (M05 contract §16.6, UI-08): `en` and `de` have the same keys and the
 * same message arguments, plural forms are complete for both locales, and every key the sandbox UI
 * code names exists.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { compareStringTables, compileMessage, type StringTableDocument } from "@toyart/engine";

async function table(locale: string): Promise<StringTableDocument> {
  const url = new URL(`../../content/strings/${locale}.strings.json`, import.meta.url);
  return JSON.parse(await Deno.readTextFile(url)) as StringTableDocument;
}

const en = await table("en");
const de = await table("de");

Deno.test("en and de match: no missing key, no argument mismatch, complete plurals", () => {
  const report = compareStringTables([en, de], "en");
  assertEquals(report.missing, []);
  assertEquals(report.mismatched, []);
  assertEquals(report.incompletePlurals, []);
  assertEquals(Object.keys(de.strings).sort(), Object.keys(en.strings).sort());
});

Deno.test("the gear counter pluralizes in both locales", () => {
  const format = (doc: StringTableDocument, count: number) =>
    compileMessage(doc.strings["hud.gears"]).format({ count }, doc.locale);
  assertEquals([0, 1, 2].map((n) => format(en, n)), ["0 gears", "1 gear", "2 gears"]);
  assertEquals([0, 1, 2].map((n) => format(de, n)), ["0 Zahnräder", "1 Zahnrad", "2 Zahnräder"]);
});

Deno.test("every String Table key named in the sandbox UI code exists in en", async () => {
  const keys = new Set<string>();
  for await (const entry of Deno.readDir(new URL("./", import.meta.url))) {
    if (!/\.tsx?$/.test(entry.name) || entry.name.endsWith("_test.ts")) continue;
    const source = await Deno.readTextFile(new URL(entry.name, import.meta.url));
    for (
      const match of source.matchAll(
        /"((?:menu|hud|hint|theme|rebind|prompt|speech|preset|language|sandbox\.account)\.[A-Za-z.]+)"/g,
      )
    ) {
      keys.add(match[1]);
    }
  }
  const engineOnly = ["language.en", "language.de"];
  const missing = [...keys].filter((key) => !(key in en.strings) && !engineOnly.includes(key));
  assertEquals(missing, []);
});
