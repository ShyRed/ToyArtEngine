import { assertEquals } from "@std/assert";
import { languageOf, resolveLocale } from "./resolve_locale.ts";

Deno.test("an exact match wins", () => {
  assertEquals(resolveLocale(["de-AT"], ["de", "de-AT", "en"], "en"), "de-AT");
});

Deno.test("de-AT falls back to de by language subtag", () => {
  assertEquals(resolveLocale(["de-AT"], ["de", "en"], "en"), "de");
});

Deno.test("a language request finds a regional table", () => {
  assertEquals(resolveLocale(["de"], ["de-CH", "en"], "en"), "de-CH");
});

Deno.test("requested locales are tried in order before the fallback", () => {
  assertEquals(resolveLocale(["fr-FR", "de-DE", "en"], ["de", "en"], "en"), "de");
  assertEquals(resolveLocale(["fr", "it"], ["de", "en"], "en"), "en");
  assertEquals(resolveLocale([], ["de", "en"], "de"), "de");
});

Deno.test("matching ignores case and keeps the available spelling", () => {
  assertEquals(resolveLocale(["DE-at"], ["de-AT", "en"], "en"), "de-AT");
  assertEquals(resolveLocale(["", "EN-us"], ["de", "en"], "de"), "en");
});

Deno.test("languageOf lowercases the first subtag", () => {
  assertEquals(languageOf("de-AT"), "de");
  assertEquals(languageOf("ZH-Hant-TW"), "zh");
  assertEquals(languageOf("en"), "en");
});
