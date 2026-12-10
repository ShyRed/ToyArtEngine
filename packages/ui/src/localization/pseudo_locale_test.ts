/**
 * The Pseudo-locale (QA-23, M22 contract §19.2): `pseudoLocalize` accents letters, pads by 40 %
 * with `~` groups, wraps in `⟦ ⟧` and keeps placeholders; `qps` is listed in dev builds (Deno
 * tests count as dev) and resolves every key from the `en` chain, Game tables included, with the
 * arguments still formatted.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createTestUi, uiModulesLoaded } from "../testing/ui_test_kit.ts";
import { PSEUDO_EXPANSION, PSEUDO_LOCALE, pseudoLocalize } from "./pseudo_locale.ts";

/** Characters between the brackets that are not placeholder text. */
function visibleLength(text: string): number {
  return [...text.replace(/\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, "")].length;
}

Deno.test("pseudoLocalize accents, pads by 40 % and wraps in brackets", () => {
  const text = "Resume the game";
  const pseudo = pseudoLocalize(text);
  assert(pseudo.startsWith("⟦Ŕéšúmé ţĥé ĝámé"), pseudo);
  assert(pseudo.endsWith("⟧"));
  const inner = pseudo.slice(1, -1);
  assert(
    [...inner].length >= Math.ceil([...text].length * (1 + PSEUDO_EXPANSION)),
    `"${inner}" is at least 40 % longer`,
  );
  assert(/ ~{1,5}( ~{1,5})*$/.test(inner), "space-separated ~ groups of at most five");
  assertEquals(pseudoLocalize(text), pseudo, "deterministic");
});

Deno.test("placeholders, plural branches and Glyph arguments stay as they are", () => {
  assertEquals(pseudoLocalize("{count}").slice(0, 8), "⟦{count}");
  const plural = "{count, plural, one {# part} other {# parts}} of {max}";
  const pseudo = pseudoLocalize(plural);
  assert(pseudo.includes("{count, plural, one {# part} other {# parts}}"), pseudo);
  assert(pseudo.includes(" óf {max}"), pseudo);
  assert(pseudoLocalize("Press {action} to jump").includes("{action}"));
  assertEquals(visibleLength(plural), 4, "only ' of ' counts toward the padding");
});

Deno.test("qps is listed in dev builds and looks up every key through the en chain", async () => {
  const { game, ui } = createTestUi({ document: null });
  try {
    ui.localization.addTable({
      type: "stringTable",
      formatVersion: 1,
      id: "data.strings-test-en",
      locale: "en",
      strings: {
        "hud.parts": "{count, plural, one {# part} other {# parts}}",
        "menu.play": "Play",
      },
    });
    assert(ui.localization.locales.includes(PSEUDO_LOCALE));
    ui.localization.setLocale(PSEUDO_LOCALE);
    await uiModulesLoaded(ui); // the generator loads on demand (M22 §2.3)
    assertEquals(ui.localization.locale, PSEUDO_LOCALE);
    assertEquals(ui.localization.t("menu.play"), pseudoLocalize("Play"));
    const parts = ui.localization.t("hud.parts", { count: 3 });
    assert(parts.startsWith("⟦3 parts"), parts);
    const engine = ui.localization.t("engine.loading.title");
    assert(engine.startsWith("⟦Ļóáðíñĝ"), `engine tables too: ${engine}`);
    ui.localization.setLocale("en");
    assertEquals(ui.localization.t("menu.play"), "Play");
  } finally {
    game.stop();
  }
});
