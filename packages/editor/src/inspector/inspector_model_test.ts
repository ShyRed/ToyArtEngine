/**
 * The inspector model (M08 §10.1, §21.1): every Component a full engine Game registers maps to a
 * model with no `custom` widget; every FieldDef kind maps to a widget; runtime fields are omitted;
 * registered field editors apply by path and by kind; the Add Component menu lists Behaviors
 * first; quaternions edit as Euler degrees; field input is validated with TAE codes.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createData, defineComponent, field, type RegisteredComponent } from "@toyart/core";
import { h } from "preact";
import { headlessGame } from "../editor_test_support.ts";
import type { FieldEditor } from "../extensions/define_extension.ts";
import {
  eulerDegToQuat,
  parseNumberInput,
  quatToEulerDeg,
  validateFieldInput,
} from "./field_input.ts";
import {
  addableComponents,
  type FieldWidget,
  inspectedComponents,
  inspectorModel,
  type NamedWidget,
} from "./inspector_model.ts";

/** Every widget kind in a model, depth first. */
function kinds(widgets: readonly NamedWidget[]): string[] {
  const out: string[] = [];
  const visit = (widget: FieldWidget) => {
    out.push(widget.kind);
    if (widget.kind === "list") visit(widget.item);
    if (widget.kind === "record") visit(widget.value);
    if (widget.kind === "optional") visit(widget.field);
    if (widget.kind === "object") widget.fields.forEach((named) => visit(named.widget));
    if (widget.kind === "variant") {
      Object.values(widget.cases).forEach((cases) => cases.forEach((named) => visit(named.widget)));
    }
  };
  widgets.forEach((named) => visit(named.widget));
  return out;
}

/** A Component using every FieldDef kind. */
const Everything = defineComponent("editorEverything", {
  doc: "Test Component with every field kind.",
  fields: {
    n: field.number({ min: 0, max: 5, step: 0.5, unit: "m" }),
    i: field.integer({ default: 1, min: 1 }),
    b: field.boolean(),
    s: field.string({ maxLength: 8 }),
    asset: field.assetId("mesh"),
    stable: field.stableId(),
    e: field.enum(["a", "b"]),
    lit: field.literal("x"),
    color: field.color(),
    hex: field.hex(),
    v2: field.vec2(),
    v3: field.vec3({ unit: "m" }),
    q: field.quat(),
    r: field.range({ default: [0, 1] }),
    target: field.entity(),
    timer: field.tick(),
    state: field.number({ runtime: true, doc: "State: runtime only." }),
    list: field.list(field.number(), { maxLength: 4 }),
    obj: field.object({ inner: field.boolean() }),
    rec: field.record(field.integer()),
    variant: field.variant("kind", { on: { power: field.number() }, off: {} }, { default: "off" }),
    maybe: field.optional(field.string()),
  },
});

/** The registered form of a definition (what the registry hands the inspector). */
function registered(): RegisteredComponent {
  return {
    name: Everything.name as never,
    plugin: "test",
    doc: Everything.doc,
    fields: Everything.fields,
    behavior: false,
    visual: false,
    version: 1,
    migrations: [],
    authored: true,
    persist: true,
    formerNames: [],
  };
}

Deno.test("every FieldDef kind maps to a widget; runtime fields are omitted", () => {
  const model = inspectorModel(registered());
  const names = model.map((named) => named.name);
  assert(!names.includes("timer") && !names.includes("state"));
  const byName = Object.fromEntries(model.map((named) => [named.name, named.widget]));
  assertEquals(byName.n, { kind: "number", path: "n", min: 0, max: 5, step: 0.5, unit: "m" });
  assertEquals(byName.asset, { kind: "assetId", path: "asset", assetType: "mesh" });
  assertEquals(byName.stable, { kind: "stableId", path: "stable" });
  assertEquals(byName.color, { kind: "color", path: "color", paletteSlots: true });
  assertEquals(byName.hex, { kind: "color", path: "hex", paletteSlots: false });
  assertEquals(byName.list, {
    kind: "list",
    path: "list",
    item: { kind: "number", path: "list[]" },
    maxLength: 4,
  });
  assertEquals(byName.maybe, {
    kind: "optional",
    path: "maybe",
    field: { kind: "text", path: "maybe" },
  });
  assertEquals((byName.variant as { cases: Record<string, unknown> }).cases.on, [
    { name: "power", widget: { kind: "number", path: "variant.power" } },
  ]);
  assert(!kinds(model).includes("custom"));
});

Deno.test("every Component of a full engine Game gets a model without custom widgets", async () => {
  const game = await headlessGame();
  try {
    const components = game.registry.components().filter((component) => component.authored);
    assert(components.length > 20, "the engine registers its built-in Components");
    for (const component of components) {
      const model = inspectorModel(component);
      assert(!kinds(model).includes("custom"), component.name);
    }
  } finally {
    game.stop();
  }
});

Deno.test("field editors apply by Component path and by kind", () => {
  const editor = (name: string, appliesTo: string): FieldEditor => ({
    name,
    appliesTo,
    render: () => h("span", null),
  });
  const editors = new Map([
    ["editorEverything.v3", editor("curve", "editorEverything.v3")],
    ["kind:color", editor("swatch", "kind:color")],
    ["kind:assetId", editor("picker", "kind:assetId")],
  ]);
  const byName = Object.fromEntries(
    inspectorModel(registered(), editors).map((named) => [named.name, named.widget]),
  );
  assertEquals(byName.v3, { kind: "custom", path: "v3", editor: "curve" });
  assertEquals(byName.color, { kind: "custom", path: "color", editor: "swatch" });
  assertEquals(byName.asset, { kind: "custom", path: "asset", editor: "picker" });
  assertEquals(byName.v2.kind, "vec2");
});

Deno.test("the inspector shows authored Components; Add lists Behaviors first", async () => {
  const game = await headlessGame();
  try {
    const entity = game.world.spawn({ uid: { value: "x" }, transform: {}, name: { value: "X" } });
    const components = game.registry.components();
    const shown = inspectedComponents(components, entity as unknown as Record<string, unknown>);
    assertEquals(shown.map((component) => component.name).sort(), ["name", "transform"]);
    const addable = addableComponents(
      components,
      entity as unknown as Record<string, unknown>,
      "hid",
    );
    assertEquals([...addable.behaviors, ...addable.components].map((c) => c.name), ["hidden"]);
    assert(addable.behaviors.every((component) => component.behavior));
  } finally {
    game.stop();
  }
});

Deno.test("quaternions edit as XYZ Euler degrees; numbers parse strictly", () => {
  const q = eulerDegToQuat({ x: 10, y: -35, z: 80 });
  const euler = quatToEulerDeg(q);
  assertAlmostEquals(euler.x, 10, 1e-6);
  assertAlmostEquals(euler.y, -35, 1e-6);
  assertAlmostEquals(euler.z, 80, 1e-6);
  assertEquals(parseNumberInput(" -1.5 "), -1.5);
  assertEquals(parseNumberInput("1e2"), 100);
  assertEquals(parseNumberInput("12abc"), null);
  assertEquals(parseNumberInput(""), null);
});

Deno.test("field input is validated against the schema with TAE codes", () => {
  const component = registered();
  const data = { ...createData(component.fields, {}), n: 1, s: "ok" };
  assertEquals(validateFieldInput(component, { ...data }, "n", 2), []);
  const tooBig = validateFieldInput(component, { ...data }, "n", 9);
  assert(tooBig.length > 0 && tooBig[0].message.startsWith("TAE"));
  assert(validateFieldInput(component, { ...data }, "s", "far too long").length > 0);
  assert(validateFieldInput(component, { ...data }, "nope.x", 1).length > 0);
});
