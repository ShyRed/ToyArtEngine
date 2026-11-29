import { assertEquals, assertNotEquals } from "@std/assert";
import { FakeUiDocument, type FakeUiElement } from "../testing/fake_dom.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";
import { dioramaPreset, storybookPreset } from "@toyart/style";
import { themeVariables } from "../theme/theme_variables.ts";
import { createGlyphTemplateCache, glyphNodeOf, instantiateGlyph } from "./glyph_templates.ts";

Deno.test("the cache builds a tree once per key", () => {
  const cache = createGlyphTemplateCache();
  let builds = 0;
  const build = () => {
    builds += 1;
    return glyphNodeOf({ kind: "key", label: "E" }, "position");
  };
  const first = cache.get("KeyE|position|0", build);
  const second = cache.get("KeyE|position|0", build);
  assertEquals(builds, 1);
  assertEquals(first, second);
  cache.get("KeyE|numbered|0", build);
  cache.get("KeyE|position|1", build);
  assertEquals(builds, 3, "style and set version are part of the key");
  assertEquals(cache.size, 3);
  cache.clear();
  assertEquals(cache.size, 0);
});

Deno.test("each render builds fresh elements from the cached tree", () => {
  const document = new FakeUiDocument();
  const node = glyphNodeOf({ kind: "key", label: "Leertaste" }, "position");
  const a = instantiateGlyph(node, document) as FakeUiElement;
  const b = instantiateGlyph(node, document) as FakeUiElement;
  assertNotEquals(a, b);
  assertEquals(a.querySelector("text")!.textContent, "Leertaste");
  assertEquals(b.querySelector("text")!.textContent, "Leertaste");
});

Deno.test("labels are text content, never markup", () => {
  const document = new FakeUiDocument();
  const svg = instantiateGlyph(
    glyphNodeOf({ kind: "text", label: "<b>x</b>" }, "position"),
    document,
  );
  const text = (svg as FakeUiElement).querySelector("text")!;
  assertEquals(text.textContent, "<b>x</b>");
  assertEquals(text.children.length, 0);
});

Deno.test("ui.glyphs.render follows the style, the locale and the set version", () => {
  const { game, ui, document } = createTestUi();
  const doc = document!;
  const south = () =>
    JSON.stringify(
      (ui.glyphs.render("Gamepad.South", doc) as FakeUiElement).children.map((c) =>
        c.getAttribute("d")
      ),
    );
  const position = south();
  ui.glyphs.gamepadStyle = "numbered";
  const numbered = south();
  assertNotEquals(position, numbered);
  ui.glyphs.gamepadStyle = "position";
  assertEquals(south(), position);
  const space = () =>
    (ui.glyphs.render("Space", doc) as FakeUiElement).querySelector("text")!.textContent;
  assertEquals(space(), "Space");
  ui.localization.setLocale("de");
  assertEquals(space(), "Leertaste");
  game.stop();
});

Deno.test("keycap labels are UI Theme text on panel (axe cannot measure SVG text, §19.2 exit 7)", () => {
  for (
    const description of [{ kind: "key", label: "E" }, { kind: "text", label: "Esc" }] as const
  ) {
    const node = glyphNodeOf(description, "position");
    const background = node.children!.find((child) =>
      child.attributes.some(([name, value]) => name === "data-role" && value === "bg")
    )!;
    const label = node.children!.find((child) => child.tag === "text")!;
    assertEquals(new Map(background.attributes).get("fill"), "var(--toy-glyph-bg, #fff)");
    assertEquals(new Map(label.attributes).get("fill"), "currentColor");
  }
  // The keycap background is the panel colour in both presets, so the label/background contrast
  // is the text/panel contrast that theme_variables_test.ts holds to 4.5:1.
  for (const preset of [dioramaPreset, storybookPreset]) {
    const values = themeVariables(preset.ui);
    assertEquals(values["--toy-glyph-bg"], values["--toy-color-panel"], preset.id);
  }
});
