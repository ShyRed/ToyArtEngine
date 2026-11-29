import { assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { FakeUiDocument, type FakeUiElement } from "../testing/fake_dom.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";
import type { StringTableDocument } from "./string_table_format.ts";

function table(locale: string, strings: Record<string, string>): StringTableDocument {
  return { type: "stringTable", formatVersion: 1, id: `data.strings-${locale}`, locale, strings };
}

const EN = table("en", {
  "menu.resume": "Resume",
  "menu.resumeHint": "Back to the game",
  "hud.total": "{count, plural, one {# gear} other {# gears}}",
  "title.pressToStart": "Press {glyph} to start",
});
const DE = table("de", {
  "menu.resume": "Weiter",
  "menu.resumeHint": "Zurück zum Spiel",
  "hud.total": "{count, plural, one {# Zahnrad} other {# Zahnräder}}",
  "title.pressToStart": "Drücke {glyph} zum Starten",
});

function setup() {
  const test = createTestUi();
  test.ui.localization.addTable(EN);
  test.ui.localization.addTable(DE);
  return { ...test, document: test.document! };
}

function element(document: FakeUiDocument, attributes: Record<string, string>): FakeUiElement {
  const created = document.createElement("span");
  for (const [name, value] of Object.entries(attributes)) created.setAttribute(name, value);
  return created;
}

Deno.test("mounted elements are translated now and once after setLocale (exit criterion 5)", () => {
  const { game, ui, document } = setup();
  const panel = document.createElement("div");
  const resume = element(document, { "data-toy-text": "menu.resume" });
  const hint = element(document, {
    "data-toy-label": "menu.resumeHint",
    "data-toy-title": "menu.resumeHint",
  });
  panel.append(resume, hint);
  ui.mount("center", panel);
  assertEquals(resume.textContent, "Resume");
  assertEquals(hint.getAttribute("aria-label"), "Back to the game");
  assertEquals(hint.getAttribute("title"), "Back to the game");
  game.step(2);
  const textWrites = resume.writes.text;
  const attributeWrites = hint.writes.attributes;
  game.step(2);
  assertEquals(resume.writes.text, textWrites, "no change: no write");
  ui.localization.setLocale("de");
  game.step(1);
  assertEquals(resume.textContent, "Weiter");
  assertEquals(hint.getAttribute("aria-label"), "Zurück zum Spiel");
  assertEquals(resume.writes.text, textWrites + 1, "one re-write per element");
  assertEquals(hint.writes.attributes, attributeWrites + 2, "aria-label and title once each");
  game.step(3);
  assertEquals(resume.writes.text, textWrites + 1);
  game.stop();
});

Deno.test("data-toy-args supplies static arguments", () => {
  const { game, ui, document } = setup();
  const total = element(document, {
    "data-toy-text": "hud.total",
    "data-toy-args": '{"count": 11}',
  });
  ui.mount("top", total);
  assertEquals(total.textContent, `${new Intl.NumberFormat("en").format(11)} gears`);
  ui.localization.setLocale("de");
  game.step(1);
  assertEquals(total.textContent, "11 Zahnräder");
  game.stop();
});

Deno.test("invalid data-toy-args logs TAE9508 once per element and renders without them", () => {
  const { game, ui, document } = setup();
  const logs = captureLogs();
  const total = element(document, { "data-toy-text": "hud.total", "data-toy-args": "{count: 11}" });
  const list = element(document, { "data-toy-text": "hud.total", "data-toy-args": "[1]" });
  ui.mount("top", total);
  ui.mount("top", list);
  ui.localization.setLocale("de");
  game.step(1);
  logs.dispose();
  assertEquals(total.textContent, "{count}");
  assertEquals(
    logs.records.filter((record) => record.code === "TAE9508").length,
    2,
    "once per element, not again after the locale switch",
  );
  game.stop();
});

Deno.test("data-toy-glyph-<arg> renders a <toy-glyph label=control> inside the text", () => {
  const { game, ui, document } = setup();
  const prompt = element(document, {
    "data-toy-text": "title.pressToStart",
    "data-toy-glyph-glyph": "menuConfirm",
  });
  ui.mount("center", prompt);
  const glyph = prompt.querySelector("toy-glyph")!;
  assertEquals(glyph.getAttribute("action"), "menuConfirm");
  assertEquals(glyph.getAttribute("label"), "control");
  assertEquals(prompt.childNodes.length, 3);
  assertEquals((prompt.childNodes[0] as unknown as { data: string }).data, "Press ");
  assertEquals((prompt.childNodes[2] as unknown as { data: string }).data, " to start");
  const childWrites = prompt.writes.children;
  game.step(2);
  assertEquals(prompt.writes.children, childWrites, "unchanged rich text is not rebuilt");
  ui.localization.setLocale("de");
  game.step(1);
  assertEquals(prompt.childNodes.length, 3);
  assertEquals((prompt.childNodes[0] as unknown as { data: string }).data, "Drücke ");
  const rebuilt = prompt.writes.children;
  assertEquals(rebuilt > childWrites, true, "rebuilt once for the new locale");
  game.step(2);
  assertEquals(prompt.writes.children, rebuilt);
  game.stop();
});

Deno.test("without a document a Glyph argument becomes the control label text", () => {
  const { game, ui } = createTestUi({ document: null });
  ui.localization.addTable(EN);
  const document = new FakeUiDocument();
  const prompt = element(document, {
    "data-toy-text": "title.pressToStart",
    "data-toy-glyph-glyph": "jump",
  });
  ui.localize(prompt);
  assertEquals(prompt.textContent, `Press ${ui.localization.t("engine.keycap.Space")} to start`);
  game.stop();
});

Deno.test("roots outside the Overlay re-translate until stopped", () => {
  const { game, ui } = createTestUi();
  ui.localization.addTable(EN);
  ui.localization.addTable(DE);
  const outside = new FakeUiDocument();
  const root = element(outside, { "data-toy-text": "menu.resume" });
  const stop = ui.localize(root);
  assertEquals(root.textContent, "Resume");
  ui.localization.setLocale("de");
  game.step(1);
  assertEquals(root.textContent, "Weiter");
  stop();
  ui.localization.setLocale("en");
  game.step(1);
  assertEquals(root.textContent, "Weiter");
  game.stop();
});
