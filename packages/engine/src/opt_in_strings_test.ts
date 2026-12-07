/**
 * The opt-in engine String Tables (M16 contract §2.3, I15): valid tables with the same keys and
 * arguments in en and de, none of them in the eager engine tables, and added by the kit and the
 * default Screens so their keys resolve while a Game table still overrides them.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { loadDocument } from "@toyart/assets";
import { compareStringTables, stringTableFormat } from "@toyart/ui";
import { createGame } from "./create_game.ts";
import { createKitPlugin } from "./kit/kit_plugin.ts";
import { addOptInStrings, OPT_IN_STRING_TABLES } from "./opt_in_strings.ts";

const [EN, DE] = OPT_IN_STRING_TABLES;

Deno.test("the opt-in tables are valid, en and de match, and the eager tables do not repeat them", async () => {
  for (const table of OPT_IN_STRING_TABLES) {
    loadDocument(stringTableFormat, table, { registry: null });
  }
  assertEquals([EN.locale, DE.locale], ["en", "de"]);
  assertEquals(Object.keys(EN.strings).sort(), Object.keys(DE.strings).sort());
  assertEquals(compareStringTables(OPT_IN_STRING_TABLES, "en"), {
    missing: [],
    incompletePlurals: [],
    mismatched: [],
  });
  const eager = JSON.parse(
    await Deno.readTextFile(new URL("../../ui/strings/en.strings.json", import.meta.url)),
  ).strings;
  assertEquals(Object.keys(EN.strings).filter((key) => Object.hasOwn(eager, key)), []);
});

Deno.test("the kit adds the opt-in tables; a Game table still overrides a key", () => {
  const game = createGame({ headless: true, plugins: [createKitPlugin()] });
  try {
    const l10n = game.ui.localization;
    assertEquals(l10n.t("engine.kit.prompt.talk"), "Talk");
    l10n.addTable({
      type: "stringTable",
      formatVersion: 1,
      id: "data.strings-game-en",
      locale: "en",
      strings: { "engine.kit.prompt.talk": "Chat" },
    });
    addOptInStrings(game.ui); // adding again (installDefaultScreens after the kit) changes nothing
    assertEquals(l10n.t("engine.kit.prompt.talk"), "Chat");
    assert(l10n.has("engine.menu.play"));
  } finally {
    game.stop();
  }
});
