import { assert, assertEquals, assertThrows } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { createGame } from "@toyart/engine";
import { createTestUi, uiModulesLoaded } from "../testing/ui_test_kit.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import type { StringTableDocument } from "./string_table_format.ts";

function table(locale: string, strings: Record<string, string>, id?: string): StringTableDocument {
  return {
    type: "stringTable",
    formatVersion: 1,
    id: id ?? `data.strings-test-${locale.toLowerCase()}`,
    locale,
    strings,
  };
}

const EN = table("en", {
  "hud.parts": "{count, plural, one {# part} other {# parts}} of {max}",
  "menu.resume": "Resume",
  "menu.quit": "Quit to title",
  "engine.dialog.yes": "Sure",
});
const DE = table("de", {
  "hud.parts": "{count, plural, one {# Teil} other {# Teile}} von {max}",
  "menu.resume": "Weiter",
});

function codes(records: readonly { code?: string }[]): string[] {
  return records.flatMap((record) => record.code?.startsWith("TAE95") ? [record.code] : []);
}

Deno.test("en and de plurals for 0, 1, 2 and 5 through t (exit criterion 5)", () => {
  const { game, ui } = createTestUi({ document: null });
  const l10n = ui.localization;
  l10n.addTable(EN);
  l10n.addTable(DE);
  const parts = (count: number) => l10n.t("hud.parts", { count, max: 5 });
  assertEquals([0, 1, 2, 5].map(parts), [
    "0 parts of 5",
    "1 part of 5",
    "2 parts of 5",
    "5 parts of 5",
  ]);
  l10n.setLocale("de");
  assertEquals([0, 1, 2, 5].map(parts), [
    "0 Teile von 5",
    "1 Teil von 5",
    "2 Teile von 5",
    "5 Teile von 5",
  ]);
  game.stop();
});

Deno.test("de-AT resolves to de and formats with German rules", () => {
  const { game, ui } = createTestUi({ document: null });
  const l10n = ui.localization;
  l10n.addTable(EN);
  l10n.addTable(DE);
  const logs = captureLogs();
  l10n.setLocale("de-AT");
  logs.dispose();
  assertEquals(codes(logs.records), []);
  assertEquals(l10n.requested, "de-AT");
  assertEquals(l10n.locale, "de");
  assertEquals(l10n.t("menu.resume"), "Weiter");
  assertEquals(l10n.formatNumber(12345.5), new Intl.NumberFormat("de").format(12345.5));
  game.stop();
});

Deno.test("a key missing in de falls back to the default locale's table", () => {
  const { game, ui } = createTestUi({ document: null });
  ui.localization.addTable(EN);
  ui.localization.addTable(DE);
  ui.localization.setLocale("de");
  assertEquals(ui.localization.t("menu.quit"), "Quit to title");
  game.stop();
});

Deno.test("engine tables come after every Game table of the chain; Games may override engine keys", async () => {
  const { game, ui } = createTestUi({ document: null });
  const l10n = ui.localization;
  assertEquals(l10n.t("engine.dialog.yes"), "Yes");
  l10n.setLocale("de");
  await uiModulesLoaded(ui);
  assertEquals(l10n.t("engine.dialog.yes"), "Ja");
  l10n.addTable(EN);
  assertEquals(
    l10n.t("engine.dialog.yes"),
    "Sure",
    "Game tables of the default locale come before engine tables",
  );
  l10n.setLocale("en");
  assertEquals(l10n.t("engine.dialog.yes"), "Sure");
  game.stop();
});

Deno.test("the German engine table loads on demand, counted by ui-modules (M22 §2.3)", async () => {
  const { game, ui } = createTestUi({ document: null });
  const l10n = ui.localization;
  const queue = uiRuntimeInternal(ui).modulesQueue;
  await uiModulesLoaded(ui);
  assertEquals(l10n.locales.includes("de"), true, "listed before it loads");
  const loadsBefore = queue.completed();
  l10n.setLocale("de");
  assertEquals(l10n.locale, "de");
  assertEquals(queue.pending(), 1);
  assertEquals(l10n.t("engine.dialog.yes"), "Yes", "English until the table is in");
  const version = l10n.version;
  await uiModulesLoaded(ui);
  assertEquals(l10n.version > version, true, "a new version re-localizes the texts");
  assertEquals(l10n.t("engine.dialog.yes"), "Ja");
  assertEquals(queue.completed(), loadsBefore + 1);
  l10n.setLocale("en");
  l10n.setLocale("de");
  assertEquals(queue.pending(), 0, "loaded once");
  game.stop();
});

Deno.test("the engine en table is the last fallback", () => {
  const { game, ui } = createTestUi({ document: null, ui: { defaultLocale: "pl" } });
  ui.localization.addTable(table("pl", { "menu.resume": "Wznów" }));
  assertEquals(ui.localization.locale, "pl");
  assertEquals(ui.localization.t("menu.resume"), "Wznów");
  assertEquals(ui.localization.t("engine.dialog.no"), "No");
  game.stop();
});

Deno.test("a missing key shows the key and logs TAE9502 once per key and locale", async () => {
  const { game, ui } = createTestUi({ document: null });
  const logs = captureLogs();
  assertEquals(ui.localization.t("hud.partz"), "hud.partz");
  ui.localization.t("hud.partz");
  ui.localization.setLocale("de");
  ui.localization.t("hud.partz"); // deferred until the German engine table is in (M22 §2.3)
  await uiModulesLoaded(ui);
  logs.dispose();
  assertEquals(codes(logs.records), ["TAE9502", "TAE9502"]);
  assertEquals(ui.localization.has("hud.partz"), false);
  assertEquals(ui.localization.has("engine.dialog.yes"), true);
  game.stop();
});

Deno.test("a missing argument renders as {name} and logs TAE9505 once", () => {
  const { game, ui } = createTestUi({ document: null });
  ui.localization.addTable(EN);
  const logs = captureLogs();
  assertEquals(ui.localization.t("hud.parts", { count: 2 }), "2 parts of {max}");
  ui.localization.t("hud.parts", { count: 3 });
  logs.dispose();
  assertEquals(codes(logs.records), ["TAE9505"]);
  game.stop();
});

Deno.test("setLocale of a locale without a table logs TAE9503 and resolves to the default", () => {
  const { game, ui } = createTestUi({ document: null });
  const logs = captureLogs();
  ui.localization.setLocale("fr");
  logs.dispose();
  assertEquals(codes(logs.records), ["TAE9503"]);
  assertEquals(ui.localization.locale, "en");
  assertEquals(ui.localization.requested, "fr");
  game.stop();
});

Deno.test("a pinned locale whose table arrives later resolves to it", () => {
  const { game, ui } = createTestUi({ document: null });
  const logs = captureLogs();
  ui.localization.setLocale("fr");
  ui.localization.addTable(table("fr", { "menu.resume": "Reprendre" }));
  logs.dispose();
  assertEquals(ui.localization.locale, "fr");
  assertEquals(ui.localization.t("menu.resume"), "Reprendre");
  game.stop();
});

Deno.test("setLocale(null) returns to the initial request order", () => {
  const { game, ui } = createTestUi({ document: null, ui: { locale: "de" } });
  const l10n = ui.localization;
  assertEquals(l10n.followsBrowser, true);
  assertEquals(l10n.requested, "de");
  assertEquals(l10n.locale, "de");
  l10n.setLocale("en");
  assertEquals(l10n.followsBrowser, false);
  assertEquals(l10n.locale, "en");
  l10n.setLocale(null);
  assertEquals(l10n.followsBrowser, true);
  assertEquals(l10n.requested, "de");
  assertEquals(l10n.locale, "de");
  game.stop();
});

Deno.test("version bumps on a locale change and a table load, not on a no-op setLocale", () => {
  const { game, ui } = createTestUi({ document: null });
  const l10n = ui.localization;
  let calls = 0;
  const stop = l10n.onChange(() => calls++);
  const start = l10n.version;
  l10n.setLocale("de");
  assertEquals(l10n.version, start + 1);
  l10n.setLocale("de");
  assertEquals(l10n.version, start + 1);
  l10n.setLocale("de-AT");
  assertEquals(l10n.version, start + 1, "same resolved locale");
  assertEquals(calls, 2, "the request changed, so listeners ran");
  l10n.addTable(DE);
  assertEquals(l10n.version, start + 2);
  stop();
  l10n.setLocale("en");
  assertEquals(calls, 3);
  game.stop();
});

Deno.test("locales lists engine and Game locales sorted (qps in dev builds, M22 §19.2)", () => {
  const { game, ui } = createTestUi({ document: null });
  assertEquals(ui.localization.locales, ["de", "en", "qps"]);
  ui.localization.addTable(table("de-AT", { a: "b" }));
  ui.localization.addTable(table("fr", { a: "b" }));
  assertEquals(ui.localization.locales, ["de", "de-AT", "en", "fr", "qps"]);
  game.stop();
});

Deno.test("addTable validates like a loaded document (TAE7201)", () => {
  const { game, ui } = createTestUi({ document: null });
  const error = assertThrows(() =>
    ui.localization.addTable(table("en", { bad: "{n, plural, one {x}}" }))
  );
  assert(String(error).includes("TAE7201"));
  game.stop();
});

Deno.test("formatNumber and formatDate use the resolved locale explicitly", () => {
  const { game, ui } = createTestUi({ document: null });
  const date = new Date(Date.UTC(2026, 10, 29));
  ui.localization.setLocale("de");
  assertEquals(ui.localization.formatNumber(1234.5), new Intl.NumberFormat("de").format(1234.5));
  assertEquals(
    ui.localization.formatNumber(0.5, { style: "percent" }),
    new Intl.NumberFormat("de", { style: "percent" }).format(0.5),
  );
  assertEquals(
    ui.localization.formatDate(date, { dateStyle: "long" }),
    new Intl.DateTimeFormat("de", { dateStyle: "long" }).format(date),
  );
  game.stop();
});

Deno.test("ui.message writes once per change of an argument or the locale", () => {
  const { game, ui, document } = createTestUi();
  ui.localization.addTable(EN);
  ui.localization.addTable(DE);
  const target = document!.createElement("span");
  let count = 1;
  const bound = ui.message(target, "hud.parts", { count: () => count, max: () => 5 });
  game.step(1);
  assertEquals(target.textContent, "1 part of 5");
  const node = target.firstChild as unknown as { writes: number };
  game.step(3);
  assertEquals(node.writes, 0, "unchanged: no write");
  count = 2;
  game.step(1);
  assertEquals(target.textContent, "2 parts of 5");
  assertEquals(node.writes, 1);
  ui.localization.setLocale("de");
  game.step(1);
  assertEquals(target.textContent, "2 Teile von 5");
  assertEquals(node.writes, 2);
  assertEquals(bound.changes, 2);
  game.stop();
});

Deno.test("the Overlay root's lang follows the locale", () => {
  const { game, ui } = createTestUi();
  game.step(1);
  const root = ui.layer("hud")!.parentElement!;
  assertEquals(root.getAttribute("lang"), "en");
  ui.localization.setLocale("de");
  game.step(1);
  assertEquals(root.getAttribute("lang"), "de");
  game.stop();
});

/** A headless Game whose asset source serves `files` (hashes unchecked). */
function gameWithTables(
  files: Map<string, string>,
  ui?: { readonly strings: readonly string[]; readonly locale?: string },
) {
  const entry = (file: string, hash: string) => ({
    type: "data" as const,
    file,
    hash,
    size: new TextEncoder().encode(files.get(file)!).byteLength,
    deps: [],
  });
  const manifest = (hash: string) => ({
    type: "assetManifest" as const,
    formatVersion: 3 as const,
    importer: 1,
    assets: {
      "data.strings-de": entry("strings/de.strings.json", hash),
    },
  });
  const game = createGame({
    headless: true,
    ui,
    assets: {
      manifest: manifest(`sha256-${"0".repeat(64)}`),
      verifyHashes: false,
      source: {
        description: "test memory",
        fetch(file) {
          const text = files.get(file);
          if (text === undefined) return Promise.reject(new Error(`no file ${file}`));
          return Promise.resolve(new TextEncoder().encode(text).buffer as ArrayBuffer);
        },
      },
    },
  });
  return { game, manifest };
}

Deno.test("load() adds tables by Asset ID; hot reload re-adds them and bumps the version", async () => {
  const files = new Map([[
    "strings/de.strings.json",
    JSON.stringify(table("de", { "menu.resume": "Weiter" }, "data.strings-de")),
  ]]);
  const { game, manifest } = gameWithTables(files);
  const l10n = game.ui.localization;
  await game.world.resource("assets").ready;
  await l10n.load(["data.strings-de"]);
  l10n.setLocale("de");
  await uiModulesLoaded(game.ui);
  assertEquals(l10n.t("menu.resume"), "Weiter");
  const before = l10n.version;
  files.set(
    "strings/de.strings.json",
    JSON.stringify(table("de", { "menu.resume": "Weiterspielen" }, "data.strings-de")),
  );
  const changed = new Promise<void>((resolve) => {
    const stop = l10n.onChange(() => {
      stop();
      resolve();
    });
  });
  game.world.resource("assets").setManifest(manifest(`sha256-${"1".repeat(64)}`));
  await changed;
  assertEquals(l10n.t("menu.resume"), "Weiterspielen");
  assertEquals(l10n.version, before + 1);
  game.stop();
});

Deno.test("keys looked up before the ui option tables load log TAE9502 only if still missing", async () => {
  const files = new Map([[
    "strings/de.strings.json",
    JSON.stringify(table("de", { "menu.resume": "Weiter" }, "data.strings-de")),
  ]]);
  const { game } = gameWithTables(files, { strings: ["data.strings-de"], locale: "de" });
  const l10n = game.ui.localization;
  const logs = captureLogs();
  // Text mounted during a Plugin's setup: the tables are not in yet.
  assertEquals(l10n.t("menu.resume"), "menu.resume");
  assertEquals(l10n.t("hud.partz"), "hud.partz");
  assertEquals(codes(logs.records), [], "nothing is reported while the tables load");
  await game.start();
  logs.dispose();
  assertEquals(l10n.has("menu.resume"), true);
  assertEquals(codes(logs.records), ["TAE9502"], "only the key no table has");
  assert(logs.records.some((record) => String(record.message).includes("hud.partz")));
  game.stop();
});

Deno.test("a locale only the ui option tables provide logs no TAE9503 when set before they load", async () => {
  const files = new Map([[
    "strings/de.strings.json",
    JSON.stringify(table("fr", { "menu.resume": "Reprendre" }, "data.strings-de")),
  ]]);
  const { game } = gameWithTables(files, { strings: ["data.strings-de"] });
  const l10n = game.ui.localization;
  const logs = captureLogs();
  l10n.setLocale("fr"); // as stored settings do during createGame
  await game.start();
  logs.dispose();
  assertEquals(l10n.locale, "fr");
  assertEquals(codes(logs.records), []);
  game.stop();
});

Deno.test("an opt-in engine table ranks with the engine tables: Game tables override it", () => {
  const { game, ui } = createTestUi({ document: null });
  const l10n = ui.localization;
  const before = l10n.version;
  l10n.addTable(table("en", { "engine.optIn.title": "Game title" }, "data.strings-game-en"));
  l10n.addEngineTable(
    table(
      "en",
      { "engine.optIn.title": "Engine title", "engine.optIn.only": "Only here" },
      "data.strings-opt-in-en",
    ),
  );
  l10n.addEngineTable(table("de", { "engine.optIn.only": "Nur hier" }, "data.strings-opt-in-de"));
  assert(l10n.version > before, "adding a table bumps the version");
  assertEquals(l10n.t("engine.optIn.title"), "Game title");
  assertEquals(l10n.t("engine.optIn.only"), "Only here");
  assert(l10n.locales.includes("de"));
  l10n.setLocale("de");
  assertEquals(l10n.t("engine.optIn.only"), "Nur hier");
  l10n.addEngineTable(table("de", { "engine.optIn.only": "Ersetzt" }, "data.strings-opt-in-de"));
  assertEquals(l10n.t("engine.optIn.only"), "Ersetzt", "the same id replaces the table");
  game.stop();
});
