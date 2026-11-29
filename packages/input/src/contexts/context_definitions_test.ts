import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import type { InputOptions } from "../default_bindings.ts";
import { resolveInputOptions } from "../resolve_input_options.ts";
import { createTestInput } from "../testing/fakes.ts";

/** Options with Game-defined names (the type maps are not augmented in these tests). */
function options(value: unknown): InputOptions {
  return value as InputOptions;
}

Deno.test("context definitions: built-ins own their targets; gameplay owns everything unclaimed", () => {
  const resolved = resolveInputOptions({});
  const byName = new Map(resolved.contexts.map((context) => [context.name, context]));
  assertEquals(resolved.contexts[0].name, "gameplay");
  assertEquals(byName.get("gameplay")!.actions, ["jump", "interact", "dash", "pause"]);
  assertEquals(byName.get("gameplay")!.axes, ["move", "look", "zoom"]);
  assertEquals(byName.get("menu")!.actions, [
    "menuUp",
    "menuDown",
    "menuLeft",
    "menuRight",
    "menuConfirm",
    "menuBack",
  ]);
  assertEquals(byName.get("menu")!.below, "block");
  assertEquals(byName.get("blocked")!.actions, []);
  assertEquals(byName.get("blocked")!.below, "block");
  assertEquals(byName.get("editor")!.below, "block");
});

Deno.test("context definitions (I6): every Action and Axis belongs to exactly one context", () => {
  const resolved = resolveInputOptions(options({
    actions: { accept: ["KeyF"], throwToy: ["KeyQ"] },
    contexts: { prompt: { actions: ["accept"], below: "pass" } },
  }));
  const owners = new Map<string, string[]>();
  for (const context of resolved.contexts) {
    for (const target of [...context.actions, ...context.axes]) {
      owners.set(target, [...(owners.get(target) ?? []), context.name]);
    }
  }
  const targets = [...resolved.actions.map((a) => a.name), ...resolved.axes.map((a) => a.name)];
  for (const target of targets) assertEquals(owners.get(target)?.length, 1, target);
  assertEquals(owners.get("accept"), ["prompt"]);
  assertEquals(owners.get("throwToy"), ["gameplay"]);
  const { input } = createTestInput(options({
    actions: { accept: ["KeyF"] },
    contexts: { prompt: { actions: ["accept"], below: "pass" } },
  }));
  assertEquals(input.bindings.contextOf("accept" as never), "prompt");
  assertEquals(input.bindings.contextOf("menuBack"), "menu");
  assertEquals(input.bindings.contextOf("move"), "gameplay");
});

Deno.test("context definitions: Game lists append to a built-in; below replaces; over defaults to gameplay", () => {
  const resolved = resolveInputOptions(options({
    actions: { menuTab: ["Tab"], accept: ["KeyF"] },
    contexts: {
      menu: { actions: ["menuTab"] },
      prompt: { actions: ["accept"], below: "pass" },
      inventory: { doc: "Inventory grid", below: "block" },
      gameplay: { doc: "Walking around" },
    },
  }));
  const byName = new Map(resolved.contexts.map((context) => [context.name, context]));
  assertEquals(byName.get("menu")!.actions.at(-1), "menuTab");
  assertEquals(byName.get("menu")!.actions.length, 7);
  assertEquals(byName.get("prompt")!.over, "gameplay");
  assertEquals(byName.get("inventory")!.over, null, "over is ignored for block contexts");
  assertEquals(byName.get("gameplay")!.doc, "Walking around");
});

Deno.test("context definitions: an explicit over names the context a pass context sits on", () => {
  const resolved = resolveInputOptions(options({
    actions: { accept: ["KeyF"], swim: ["KeyG"] },
    contexts: {
      water: { actions: ["swim"] },
      prompt: { actions: ["accept"], below: "pass", over: "water" },
    },
  }));
  assertEquals(resolved.contexts.find((c) => c.name === "prompt")!.over, "water");
});

Deno.test("context definitions: TAE3011 lists every problem", () => {
  const error = assertThrows(() =>
    resolveInputOptions(options({
      actions: { accept: ["KeyF"] },
      contexts: {
        prompt: { actions: ["accept", "missing"], below: "pass", over: "nowhere" },
        other: { actions: ["accept"], axes: ["nope"] },
        Bad_Name: {},
        gameplay: { actions: ["jump"] },
        editor: { doc: "mine" },
      },
    }))
  );
  assert(isToyArtError(error));
  assertEquals(error.code, "TAE3011");
  const messages = error.problems.map((problem) => `${problem.path}: ${problem.message}`);
  const expected = [
    "input.contexts.Bad_Name: names are camelCase",
    'input.contexts.gameplay: "gameplay" may only set doc: it owns every unclaimed target',
    'input.contexts.editor: "editor" is reserved for the M08 editor',
    'input.contexts.prompt.actions: unknown Action "missing"',
    'input.contexts.prompt.over: unknown context "nowhere"',
    'input.contexts.other.actions: "accept" already belongs to context "prompt"',
    'input.contexts.other.axes: unknown Axis "nope"',
  ];
  for (const message of expected) assert(messages.includes(message), message);
  assertEquals(messages.length, expected.length, messages.join("\n"));
});
