import { assert, assertEquals, assertThrows } from "@std/assert";
import { loadDocument } from "@toyart/assets";
import { isToyArtError } from "@toyart/core";
import { FakeUiDocument, type FakeUiElement } from "../testing/fake_dom.ts";
import { glyphSetFormat } from "./glyph_set_format.ts";
import { glyphNodeOf, instantiateGlyph } from "./glyph_templates.ts";

function set(glyphs: Record<string, unknown>) {
  return { type: "glyphSet", formatVersion: 1, id: "data.glyphs-felt", glyphs };
}

function problemsOf(value: unknown) {
  const error = assertThrows(() => loadDocument(glyphSetFormat, value, { registry: null }));
  if (!isToyArtError(error)) throw error;
  assertEquals(error.code, "TAE7201");
  return error.problems.map((problem) => problem.path);
}

const FELT = set({
  "KeyE": { kind: "key", label: "E" },
  "Gamepad.South": { kind: "face", position: "south" },
  "Touch.ButtonA": {
    kind: "shape",
    viewBox: [0, 0, 32, 32],
    paths: [
      { d: "M16 3a13 13 0 1 0 0.01 0Z", role: "bg" },
      { d: "M10 23l6-14 6 14M12.5 18h7", role: "fg" },
    ],
  },
  "WASD": { kind: "text", label: "Move" },
});

Deno.test("the contract's example Glyph Set loads", () => {
  const document = loadDocument(glyphSetFormat, FELT, { registry: null });
  assertEquals(document.glyphs["KeyE"], { kind: "key", label: "E" });
  assertEquals(document.glyphs["Touch.ButtonA"].kind, "shape");
});

Deno.test("path data is commands and numbers only: markup is rejected", () => {
  const paths = problemsOf(set({
    "Touch.ButtonA": {
      kind: "shape",
      viewBox: [0, 0, 32, 32],
      paths: [{ d: "<script>alert(1)</script>", role: "fg" }, {
        d: 'M0 0"/><g onload="x',
        role: "bg",
      }],
    },
  }));
  assertEquals(paths, ["glyphs.Touch.ButtonA.paths[0].d", "glyphs.Touch.ButtonA.paths[1].d"]);
});

Deno.test("keys must be known control ids; composites are not Glyph Set keys", () => {
  assertEquals(problemsOf(set({ "Gamepad.Souht": { kind: "key", label: "x" } })), [
    "glyphs.Gamepad.Souht",
  ]);
  assertEquals(problemsOf(set({ "2d:KeyI/KeyK/KeyJ/KeyL": { kind: "key", label: "x" } })), [
    "glyphs.2d:KeyI/KeyK/KeyJ/KeyL",
  ]);
});

Deno.test("labels have 1 to 12 characters; viewBox and path counts are checked", () => {
  assertEquals(problemsOf(set({ KeyE: { kind: "key", label: "" } })), ["glyphs.KeyE.label"]);
  assertEquals(problemsOf(set({ KeyE: { kind: "text", label: "x".repeat(13) } })), [
    "glyphs.KeyE.label",
  ]);
  assertEquals(
    problemsOf(set({ KeyE: { kind: "shape", viewBox: [0, 0, 0, 32], paths: [] } })),
    ["glyphs.KeyE.viewBox"],
  );
  const many = Array.from({ length: 17 }, () => ({ d: "M0 0h1", role: "fg" }));
  assert(
    problemsOf(set({ KeyE: { kind: "shape", viewBox: [0, 0, 32, 32], paths: many } })).length > 0,
  );
});

Deno.test("the kind decides which fields are allowed", () => {
  const problems = problemsOf(set({ KeyE: { kind: "key", label: "E", position: "south" } }));
  assert(problems.length > 0);
  assert(problems.every((path) => path.startsWith("glyphs.KeyE")));
});

Deno.test("a loaded shape renders through createElementNS with its path data as attributes", () => {
  const document = loadDocument(glyphSetFormat, FELT, { registry: null });
  const fake = new FakeUiDocument();
  const svg = instantiateGlyph(
    glyphNodeOf(document.glyphs["Touch.ButtonA"], "position"),
    fake,
  ) as FakeUiElement;
  assertEquals(svg.getAttribute("viewBox"), "0 0 32 32");
  assertEquals(svg.children.map((child) => [child.tagName, child.getAttribute("d")]), [
    ["path", "M16 3a13 13 0 1 0 0.01 0Z"],
    ["path", "M10 23l6-14 6 14M12.5 18h7"],
  ]);
});
