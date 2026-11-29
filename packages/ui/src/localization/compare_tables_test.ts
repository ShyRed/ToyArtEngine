import { assertEquals } from "@std/assert";
import { compareStringTables } from "./compare_tables.ts";
import type { StringTableDocument } from "./string_table_format.ts";

function table(locale: string, strings: Record<string, string>): StringTableDocument {
  return { type: "stringTable", formatVersion: 1, id: `data.strings-${locale}`, locale, strings };
}

Deno.test("matching tables report nothing", () => {
  const report = compareStringTables([
    table("en", { "hud.parts": "{count, plural, one {# part} other {# parts}} of {max}" }),
    table("de", { "hud.parts": "{count, plural, one {# Teil} other {# Teile}} von {max}" }),
  ], "en");
  assertEquals(report, { missing: [], incompletePlurals: [], mismatched: [] });
});

Deno.test("keys missing in another locale are listed", () => {
  const report = compareStringTables([
    table("en", { "menu.resume": "Resume", "menu.quit": "Quit" }),
    table("de", { "menu.resume": "Weiter" }),
  ], "en");
  assertEquals(report.missing, [{ locale: "de", key: "menu.quit" }]);
});

Deno.test("several tables of one locale merge", () => {
  const report = compareStringTables([
    table("en", { a: "A", b: "B" }),
    table("de", { a: "A" }),
    { ...table("de", { b: "B" }), id: "data.strings-de-extra" },
  ], "en");
  assertEquals(report.missing, []);
});

Deno.test("argument names and kinds must match the default locale (TAE9504 data)", () => {
  const report = compareStringTables([
    table("en", { "hud.parts": "{count, plural, other {# parts}} of {max}", greet: "Hi {name}" }),
    table("de", { "hud.parts": "{count} von {max}", greet: "Hallo {nom}" }),
  ], "en");
  assertEquals(report.mismatched, [
    { locale: "de", key: "greet", expected: "name:string", actual: "nom:string" },
    {
      locale: "de",
      key: "hud.parts",
      expected: "count:plural, max:string",
      actual: "count:string, max:string",
    },
  ]);
});

Deno.test("a Polish table without few and many is an incomplete plural", () => {
  const report = compareStringTables([
    table("en", { "hud.parts": "{count, plural, one {# part} other {# parts}}" }),
    table("pl", { "hud.parts": "{count, plural, =0 {brak} one {# część} other {# części}}" }),
  ], "en");
  assertEquals(report.incompletePlurals, [
    { locale: "pl", key: "hud.parts", argument: "count", missingCategories: ["few", "many"] },
  ]);
});

Deno.test("ordinal categories are checked with ordinal rules", () => {
  const report = compareStringTables([
    table("en", { place: "{n, selectordinal, one {#st} other {#th}}" }),
  ], "en");
  assertEquals(report.incompletePlurals, [
    { locale: "en", key: "place", argument: "n", missingCategories: ["two", "few"] },
  ]);
});

Deno.test("nested plurals inside select are checked", () => {
  const report = compareStringTables([
    table("en", { x: "{g, select, a {{n, plural, other {#}}} other {}}" }),
  ], "en");
  assertEquals(report.incompletePlurals, [
    { locale: "en", key: "x", argument: "n", missingCategories: ["one"] },
  ]);
});
