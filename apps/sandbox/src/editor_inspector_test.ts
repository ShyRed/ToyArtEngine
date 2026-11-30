/**
 * Exit criterion "the inspector renders every built-in Component without custom code" (M08 §21.1)
 * on the sandbox's own registry: every authored Component of the sandbox Project (engine and
 * sandbox Plugins) gets an inspector model built only from its schema, with no `custom` widget.
 *
 * @module
 */

import { assert } from "@std/assert";
import { createGame } from "@toyart/engine";
import { type FieldWidget, inspectorModel, type NamedWidget } from "@toyart/editor";
import { sandboxProject } from "../toyart.project.ts";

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

Deno.test("every authored Component of the sandbox gets a schema-only inspector model", async () => {
  const game = createGame({ headless: true, project: sandboxProject });
  await game.start();
  try {
    const components = game.registry.components().filter((component) => component.authored);
    assert(components.length > 20, `${components.length} authored Components`);
    for (const component of components) {
      assert(!kinds(inspectorModel(component)).includes("custom"), component.name);
    }
  } finally {
    game.stop();
  }
});
