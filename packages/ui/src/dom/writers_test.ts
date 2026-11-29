/**
 * DOM writers (UI-02, M05 contract §5.1, I1): each writer renders once in the first flush and then
 * writes its target only in a flush where its value changed, at most once; `text` creates the
 * element's Text child once and then writes only `Text.data`; numbers follow the locale and are
 * re-written once when `localization.version` changes, strings are not; `attribute`, `toggleClass`,
 * `styleVariable` and `hidden` map their values as documented.
 *
 * @module
 */

import { assert, assertEquals, assertFalse, assertStrictEquals } from "@std/assert";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";
import type { FakeUiText } from "../testing/fake_dom.ts";
import type { StringTableDocument } from "../localization/string_table_format.ts";

/** A minimal German String Table, so "de" resolves. */
function germanTable(): StringTableDocument {
  return {
    type: "stringTable",
    formatVersion: 1,
    id: "data.strings-writers-de",
    locale: "de",
    strings: { "writersTest.hello": "Hallo" },
  };
}

function setup() {
  const test = createTestUi();
  const flush = () => uiRuntimeInternal(test.ui).flushFrame();
  return { ...test, document: test.document!, flush };
}

Deno.test("text on a Text node writes data once per change; an equal value writes nothing", () => {
  const { game, ui, document, flush } = setup();
  try {
    const cell = ui.cell("a");
    const node = document.createTextNode("");
    const bound = ui.text(node, () => cell.value, { label: "t" });
    assertEquals(node.writes, 0, "nothing before the first flush");
    flush();
    assertEquals([node.data, node.writes, bound.label], ["a", 1, "t"]);
    flush();
    cell.set("b");
    cell.set("c");
    flush();
    assertEquals([node.data, node.writes], ["c", 2]);
  } finally {
    game.stop();
  }
});

Deno.test("text on an element creates its Text child once, then writes only Text.data", () => {
  const { game, ui, document, flush } = setup();
  try {
    const cell = ui.cell("one");
    const element = document.createElement("span");
    element.append(document.createElement("b"), "x");
    ui.text(element, () => cell.value);
    flush();
    assertEquals(element.textContent, "one");
    assertEquals(element.childNodes.length, 1);
    const child = element.firstChild as FakeUiText;
    const childrenWrites = element.writes.children;
    cell.set("two");
    flush();
    assertStrictEquals(element.firstChild, child, "the same Text node");
    assertEquals([child.data, child.writes, element.writes.children], ["two", 1, childrenWrites]);
  } finally {
    game.stop();
  }
});

Deno.test("text reuses an element's only Text child instead of replacing it", () => {
  const { game, ui, document, flush } = setup();
  try {
    const element = document.createElement("span");
    const existing = document.createTextNode("old");
    element.append(existing);
    ui.text(element, () => "new");
    flush();
    assertStrictEquals(element.firstChild, existing);
    assertEquals(existing.data, "new");
  } finally {
    game.stop();
  }
});

Deno.test("numbers are formatted with the locale and re-written once on a locale change; strings are not", () => {
  const { game, ui, document, flush } = setup();
  try {
    ui.localization.addTable(germanTable());
    const cell = ui.cell(1234.5);
    const number = document.createTextNode("");
    const label = document.createTextNode("");
    const bound = ui.text(number, () => cell.value);
    ui.text(label, () => "Parts");
    flush();
    assertEquals(number.data, ui.localization.formatNumber(1234.5));
    const writes = [number.writes, label.writes];
    ui.localization.setLocale("de");
    flush();
    assertEquals(number.data, new Intl.NumberFormat(ui.localization.locale).format(1234.5));
    assertEquals([number.writes, label.writes], [writes[0] + 1, writes[1]]);
    cell.set(7);
    flush();
    flush();
    assertEquals(number.writes, writes[0] + 2, "one write per change, never two in a flush");
    assertEquals(bound.value, 7);
  } finally {
    game.stop();
  }
});

Deno.test("a locale change and a value change in the same Frame write once (I1)", () => {
  const { game, ui, document, flush } = setup();
  try {
    ui.localization.addTable(germanTable());
    const cell = ui.cell(1000);
    const number = document.createTextNode("");
    ui.text(number, () => cell.value);
    flush();
    const writes = number.writes;
    cell.set(2000);
    ui.localization.setLocale("de");
    flush();
    assertEquals(number.writes, writes + 1);
  } finally {
    game.stop();
  }
});

Deno.test("attribute: strings and numbers set, true writes an empty value, null and false remove", () => {
  const { game, ui, document, flush } = setup();
  try {
    const cell = ui.cell<string | number | boolean | null>("polite");
    const element = document.createElement("div");
    ui.attribute(element, "aria-live", () => cell.value);
    flush();
    assertEquals(element.getAttribute("aria-live"), "polite");
    cell.set(3);
    flush();
    assertEquals(element.getAttribute("aria-live"), "3");
    cell.set(true);
    flush();
    assertEquals(element.getAttribute("aria-live"), "");
    cell.set(false);
    flush();
    assertFalse(element.hasAttribute("aria-live"));
    const writes = element.writes.attributes;
    cell.set(null);
    flush();
    assertEquals(element.writes.attributes, writes, "removing a missing attribute writes nothing");
  } finally {
    game.stop();
  }
});

Deno.test("toggleClass, styleVariable and hidden write only on change", () => {
  const { game, ui, document, flush } = setup();
  try {
    const on = ui.cell(true);
    const size = ui.cell<string | number | null>("12px");
    const element = document.createElement("div");
    ui.toggleClass(element, "toy-active", () => on.value);
    ui.styleVariable(element, "--toy-size", () => size.value);
    ui.hidden(element, () => !on.value);
    flush();
    assert(element.classList.contains("toy-active"));
    assertEquals(element.style.getPropertyValue("--toy-size"), "12px");
    assertFalse(element.hasAttribute("hidden"));
    const counts = { ...element.writes };
    flush();
    flush();
    assertEquals(element.writes, counts, "unchanged values write nothing");
    on.set(false);
    size.set(4);
    flush();
    assertFalse(element.classList.contains("toy-active"));
    assert(element.hasAttribute("hidden"));
    assertEquals(element.style.getPropertyValue("--toy-size"), "4");
    size.set(null);
    flush();
    assertEquals(element.style.getPropertyValue("--toy-size"), "");
    assertEquals(element.writes.style, counts.style + 2);
  } finally {
    game.stop();
  }
});

Deno.test("headless without a document: text on an element falls back to textContent", () => {
  const { game, ui } = createTestUi({ document: null });
  try {
    const written: string[] = [];
    const element = {
      tagName: "SPAN",
      firstChild: null,
      childNodes: [],
      set textContent(value: string) {
        written.push(value);
      },
    };
    ui.text(element as never, () => "hi");
    uiRuntimeInternal(ui).flushFrame();
    assertEquals(written, ["hi"]);
  } finally {
    game.stop();
  }
});
