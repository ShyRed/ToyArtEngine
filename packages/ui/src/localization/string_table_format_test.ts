import { assert, assertEquals, assertThrows } from "@std/assert";
import { loadDocument } from "@toyart/assets";
import { isToyArtError } from "@toyart/core";
import { stringTableFormat } from "./string_table_format.ts";

function raw(locale: string, strings: Record<string, string>) {
  return { type: "stringTable", formatVersion: 1, id: "data.strings-test", locale, strings };
}

function problemsOf(value: unknown) {
  const error = assertThrows(() => loadDocument(stringTableFormat, value, { registry: null }));
  if (!isToyArtError(error)) throw error;
  assertEquals(error.code, "TAE7201");
  return error.problems;
}

Deno.test("a valid String Table loads frozen", () => {
  const table = loadDocument(
    stringTableFormat,
    raw("de-AT", { "menu.resume": "Weiter", "hud.parts": "{n, plural, other {# Teile}}" }),
    { registry: null },
  );
  assertEquals(table.locale, "de-AT");
  assertEquals(table.strings["menu.resume"], "Weiter");
  assert(Object.isFrozen(table.strings));
});

Deno.test("locales follow the BCP 47 subset", () => {
  for (const locale of ["en", "de", "de-AT", "zh-Hant-TW", "es-419", "fil"]) {
    loadDocument(stringTableFormat, raw(locale, {}), { registry: null });
  }
  for (const locale of ["EN", "de_AT", "de-at", "english", "d"]) {
    assertEquals(problemsOf(raw(locale, {})).map((p) => p.path), ["locale"]);
  }
});

Deno.test("keys are dotted camelCase segments of at most 128 characters", () => {
  const problems = problemsOf(raw("en", {
    "Menu.resume": "x",
    "menu..resume": "x",
    "menu resume": "x",
    ["a".repeat(129)]: "x",
    "menu.resume-2.ok": "fine",
  }));
  assertEquals(problems.length, 4);
  for (const problem of problems) assert(problem.path.startsWith("strings."));
});

Deno.test("every message compiles; a parse error is a problem with its offset", () => {
  const problems = problemsOf(raw("en", {
    ok: "{n, plural, one {#} other {#}}",
    broken: "{n, plural, one {#}}",
    unbalanced: "oops }",
  }));
  assertEquals(problems.map((p) => p.path).sort(), ["strings.broken", "strings.unbalanced"]);
  assert(problems.find((p) => p.path === "strings.broken")!.message.includes("offset 19"));
});

Deno.test("messages longer than 2,000 characters are rejected", () => {
  const problems = problemsOf(raw("en", { long: "x".repeat(2001) }));
  assertEquals(problems.length, 1);
  assertEquals(problems[0].path, "strings.long");
});
