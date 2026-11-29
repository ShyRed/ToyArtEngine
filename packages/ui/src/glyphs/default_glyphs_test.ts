import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { type Binding, parseBindingString } from "@toyart/input";
import { FakeUiDocument, type FakeUiElement } from "../testing/fake_dom.ts";
import { CONTROL_IDS, CONTROL_SHAPES } from "./control_shapes.ts";
import { defaultGlyph } from "./default_glyphs.ts";
import { GLYPH_PATH_DATA } from "./glyph_set_format.ts";
import { glyphNodeOf, instantiateGlyph, SVG_NAMESPACE } from "./glyph_templates.ts";
import type { GamepadGlyphStyle } from "./ui_glyphs.ts";

const STYLES: readonly GamepadGlyphStyle[] = ["position", "numbered"];

function render(control: Binding, style: GamepadGlyphStyle): FakeUiElement {
  const document = new FakeUiDocument();
  return instantiateGlyph(
    glyphNodeOf(defaultGlyph(control, style), style),
    document,
  ) as FakeUiElement;
}

function descendants(element: FakeUiElement): FakeUiElement[] {
  return element.children.flatMap((child) => [child, ...descendants(child)]);
}

Deno.test("every control id is a Binding string and has a shape", () => {
  assertEquals(CONTROL_IDS.length, Object.keys(CONTROL_SHAPES).length);
  for (const id of CONTROL_IDS) assertEquals(parseBindingString(id), id);
});

Deno.test("every control id renders an aria-hidden SVG 32 units high in both styles", () => {
  for (const style of STYLES) {
    for (const id of CONTROL_IDS) {
      const svg = render(id, style);
      assertEquals(svg.tagName, "svg", id);
      assertEquals(svg.namespaceURI, SVG_NAMESPACE, id);
      assertEquals(svg.getAttribute("aria-hidden"), "true", id);
      assertEquals(svg.getAttribute("focusable"), "false", id);
      assertEquals(svg.getAttribute("viewBox")!.split(" ")[3], "32", id);
      const paths = descendants(svg).filter((node) => node.tagName === "path");
      assert(paths.length > 0, `${id} draws something`);
      for (const path of paths) {
        assert(GLYPH_PATH_DATA.test(path.getAttribute("d")!), `${id}: ${path.getAttribute("d")}`);
        assert(["bg", "fg", "accent"].includes(path.getAttribute("data-role")!), id);
      }
    }
  }
});

Deno.test("colours come only from currentColor and the Glyph theme variables", () => {
  const allowed = new Set([
    "none",
    "currentColor",
    "var(--toy-glyph-bg, #fff)",
    "var(--toy-glyph-accent, currentColor)",
  ]);
  for (const id of CONTROL_IDS) {
    for (const node of descendants(render(id, "position"))) {
      for (const name of ["fill", "stroke"]) {
        const value = node.getAttribute(name);
        if (value !== null) assert(allowed.has(value), `${id} ${name}=${value}`);
      }
    }
  }
});

Deno.test("face buttons: a diamond with the bound position filled, or a numbered pad", () => {
  assertEquals(defaultGlyph("Gamepad.South", "position"), { kind: "face", position: "south" });
  const diamond = render("Gamepad.East", "position");
  const roles = descendants(diamond).map((node) => node.getAttribute("data-role"));
  assertEquals(roles.filter((role) => role === "accent").length, 1);
  assertEquals(roles.filter((role) => role === "fg").length, 3);
  const numbered = ["Gamepad.South", "Gamepad.East", "Gamepad.West", "Gamepad.North"].map((id) =>
    JSON.stringify(defaultGlyph(id as Binding, "numbered"))
  );
  assertEquals(new Set(numbered).size, 4, "each position draws its own digit");
  assert(numbered.every((glyph) => glyph.includes('"kind":"shape"')));
});

Deno.test("keycaps use the code's character or the English key name; wide labels grow", () => {
  assertEquals(defaultGlyph("KeyE", "position"), { kind: "key", label: "E" });
  assertEquals(defaultGlyph("Digit1", "position"), { kind: "key", label: "1" });
  assertEquals(defaultGlyph("Slash", "position"), { kind: "key", label: "/" });
  assertEquals(defaultGlyph("Space", "position"), { kind: "key", label: "Space" });
  const narrow = Number(render("KeyE", "position").getAttribute("viewBox")!.split(" ")[2]);
  const wide = Number(render("Backspace", "position").getAttribute("viewBox")!.split(" ")[2]);
  assertEquals(narrow, 32);
  assert(wide > narrow);
});

Deno.test("WASD, composites and touch buttons carry their labels as text", () => {
  const texts = (control: Binding) =>
    descendants(render(control, "position")).filter((node) => node.tagName === "text").map((
      node,
    ) => node.textContent);
  assertEquals(texts("WASD"), ["W", "A", "S", "D"]);
  assertEquals(texts({ composite: "2d", up: "KeyI", down: "KeyK", left: "KeyJ", right: "KeyL" }), [
    "I",
    "J",
    "K",
    "L",
  ]);
  assertEquals(texts({ composite: "1d", negative: "Minus", positive: "Equal" }), ["-", "="]);
  assertEquals(texts("Touch.ButtonA"), ["A"]);
  assertEquals(texts("Touch.ButtonB"), ["B"]);
  assertEquals(texts("Arrows"), []);
});

Deno.test("left and right controls draw differently", () => {
  const pairs: [Binding, Binding][] = [
    ["Gamepad.L1", "Gamepad.R1"],
    ["Gamepad.L2", "Gamepad.R2"],
    ["Gamepad.Select", "Gamepad.Start"],
    ["Gamepad.LeftStick", "Gamepad.RightStick"],
    ["Mouse.Left", "Mouse.Right"],
    ["Gamepad.DPadUp", "Gamepad.DPadDown"],
  ];
  for (const [a, b] of pairs) {
    assertNotEquals(
      JSON.stringify(defaultGlyph(a, "position")),
      JSON.stringify(defaultGlyph(b, "position")),
    );
  }
});
