/**
 * The String Table check of `assets:import` (M05 contract §10.4, UI-08): mismatched message
 * arguments fail with one TAE9504 listing every problem; missing keys and incomplete plurals are
 * TAE9502 warnings; the document step runs it over a project's `stringTable` documents with the
 * project's default locale.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { formatDocument } from "@toyart/assets";
import { defineProject } from "@toyart/engine";
import type { StringTableDocument } from "@toyart/ui";
import { importDocuments } from "./import_documents.ts";
import { checkStringTables } from "./string_table_check.ts";

/** A String Table document. */
function table(locale: string, strings: Record<string, string>): StringTableDocument {
  return { type: "stringTable", formatVersion: 1, id: `data.strings-${locale}`, locale, strings };
}

const EN = table("en", {
  "hud.parts": "{count, plural, one {# part} other {# parts}} of {max}",
  "menu.resume": "Resume",
});

Deno.test("no tables, or matching tables: nothing to report", () => {
  assertEquals(checkStringTables([], "en"), { warnings: [], errors: [] });
  const de = table("de", {
    "hud.parts": "{count, plural, one {# Teil} other {# Teile}} von {max}",
    "menu.resume": "Weiter",
  });
  assertEquals(checkStringTables([EN, de], "en"), { warnings: [], errors: [] });
});

Deno.test("a key missing in a locale is a TAE9502 warning naming the key and locale", () => {
  const de = table("de", {
    "hud.parts": "{count, plural, one {# Teil} other {# Teile}} von {max}",
  });
  const { warnings, errors } = checkStringTables([EN, de], "en");
  assertEquals(errors, []);
  assertEquals(warnings.map((warning) => warning.code), ["TAE9502"]);
  assert(warnings[0].message.includes("menu.resume") && warnings[0].message.includes('"de"'));
});

Deno.test("mismatched arguments fail with one TAE9504 listing every problem", () => {
  const de = table("de", {
    "hud.parts": "{anzahl, plural, one {# Teil} other {# Teile}} von {max}",
    "menu.resume": "Weiter {name}",
  });
  const { errors } = checkStringTables([EN, de], "en");
  assertEquals(errors.map((error) => error.code), ["TAE9504"]);
  assertEquals(
    errors[0].problems.map((problem) => problem.path).sort(),
    ["de: strings.hud.parts", "de: strings.menu.resume"],
  );
});

Deno.test("a plural lacking a category its locale needs is a warning (Polish without few and many)", () => {
  const pl = table("pl", {
    "hud.parts": "{count, plural, one {# część} other {# części}} z {max}",
    "menu.resume": "Wznów",
  });
  const { warnings, errors } = checkStringTables([EN, pl], "en");
  assertEquals(errors, []);
  assertEquals(warnings.map((warning) => warning.code), ["TAE9502"]);
  const message = warnings[0].problems[0].message;
  assert(message.includes("few") && message.includes("many"), message);
});

Deno.test("the document step checks a project's String Tables with its default locale", async () => {
  const project = defineProject({
    name: "strings-fixture",
    projectUrl: new URL("./fixture/toyart.project.ts", import.meta.url).href,
    ui: { defaultLocale: "en" },
  });
  const de = table("de", { "hud.parts": "{anzahl} Teile", "menu.resume": "Weiter" });
  const result = await importDocuments({
    project,
    documents: [
      { file: "strings/de.strings.json", text: formatDocument(de as never) },
      { file: "strings/en.strings.json", text: formatDocument(EN as never) },
    ],
    binaryEntries: {},
    migrate: false,
    check: true,
  });
  assertEquals(Object.keys(result.entries).sort(), ["data.strings-de", "data.strings-en"]);
  assertEquals(result.errors.map((error) => error.code), ["TAE9504"]);
});
