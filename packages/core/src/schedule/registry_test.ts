import { assert, assertEquals, assertThrows } from "@std/assert";
import type { ComponentDefinition } from "../ecs/component.ts";
import { defineComponent } from "../ecs/component.ts";
import { defineResource } from "../ecs/resource.ts";
import { field } from "../ecs/schema.ts";
import { isToyArtError, ToyArtError } from "../errors/toyart_error.ts";
import { defineEvent } from "../events/event.ts";
import { defineBehavior, definePlugin, type Plugin } from "./plugin.ts";
import { Registry } from "./registry.ts";
import { defineSystem } from "./system.ts";

const noop = () => {};

const Mover = defineComponent("regMover", {
  doc: "Moves.",
  fields: { speed: field.number({ default: 1 }) },
});
const Spinner = defineComponent("regSpinner", { doc: "Spins.", fields: {} });
const Board = defineResource("regBoard", { doc: "A board.", create: () => ({ props: 0 }) });
const Bumped = defineEvent("regBumped", { doc: "Bumped.", fields: { speed: field.number() } });

function registryWith(...plugins: Plugin[]): Registry {
  const registry = new Registry();
  for (const plugin of plugins) registry.register(plugin);
  return registry;
}

/** Asserts `fn` throws the given code and returns the error. */
function throwsCode(fn: () => unknown, code: `TAE${number}`): ToyArtError {
  const error = assertThrows(fn, ToyArtError);
  assert(isToyArtError(error, code), `expected ${code}, got ${error.code}: ${error.message}`);
  return error;
}

Deno.test("the view lists everything registered, with its Plugin", () => {
  const hello = definePlugin({
    name: "hello",
    doc: "Hello.",
    components: [Mover],
    resources: [Board],
    events: [Bumped],
    systems: { move: noop, draw: defineSystem({ phase: "render", doc: "Draws.", run: noop }) },
  });
  const registry = registryWith(hello);
  assertEquals(registry.plugins().map(({ name, doc }) => ({ name, doc })), [
    { name: "hello", doc: "Hello." },
  ]);
  assertEquals<unknown>(registry.components(), [
    {
      name: "regMover",
      plugin: "hello",
      doc: "Moves.",
      fields: Mover.fields,
      behavior: false,
      visual: false,
      version: 1,
      migrations: [],
      authored: true,
      persist: true,
      formerNames: [],
    },
  ]);
  assertEquals(registry.component("regMover")?.fields, Mover.fields);
  assertEquals(registry.component("nope"), undefined);
  assertEquals(registry.resources().map(({ name, plugin, doc }) => ({ name, plugin, doc })), [
    { name: "regBoard", plugin: "hello", doc: "A board." },
  ]);
  assertEquals(
    registry.events().map(({ name, plugin, doc, fields }) => ({ name, plugin, doc, fields })),
    [{ name: "regBumped", plugin: "hello", doc: "Bumped.", fields: Bumped.fields }],
  );
  const [move, draw] = registry.systems();
  assertEquals(
    [move.name, move.plugin, move.phase, move.enabled, move.doc],
    ["hello.move", "hello", "tick", true, undefined],
  );
  assertEquals([draw.name, draw.phase, draw.doc], ["hello.draw", "render", "Draws."]);
});

Deno.test("a System's labels, reads and declared query names are listed", () => {
  const plugin = definePlugin({
    name: "hello",
    events: [Bumped],
    systems: {
      squash: defineSystem({
        phase: "postTick",
        labels: ["animation"],
        reads: ["regBumped" as never],
        queries: { props: { with: ["transform"] }, toys: { with: ["transform", "name"] } },
        run: noop,
      }),
    },
  });
  const [system] = registryWith(plugin).systems();
  assertEquals(system.labels, ["animation"]);
  assertEquals(system.reads, ["regBumped"]);
  assertEquals(system.queries, ["props", "toys"]);
});

Deno.test("Plugins register depth-first and the same Plugin object only once", () => {
  const shared = definePlugin({ name: "shared", systems: { s: noop } });
  const a = definePlugin({ name: "a", plugins: [shared], systems: { a: noop } });
  const b = definePlugin({ name: "b", plugins: [shared, a], systems: { b: noop } });
  const registry = registryWith(b, a, shared);
  assertEquals(registry.plugins().map((plugin) => plugin.name), ["shared", "a", "b"]);
  assertEquals(registry.systems().map((system) => system.name), ["shared.s", "a.a", "b.b"]);
});

Deno.test("two different Plugin objects with one name throw TAE1201", () => {
  const first = definePlugin({ name: "hello" });
  const second = definePlugin({ name: "hello" });
  const error = throwsCode(() => registryWith(first, second), "TAE1201");
  assertEquals(error.details.kind, "Plugin");
  assertEquals(error.details.name, "hello");

  // Also when the duplicate arrives through a nested `plugins` list.
  const wrapper = definePlugin({ name: "wrapper", plugins: [second] });
  throwsCode(() => registryWith(first, wrapper), "TAE1201");
});

Deno.test("duplicates within each kind throw TAE1201 naming both Plugins", () => {
  const cases: [string, Plugin, Plugin][] = [
    [
      "Component",
      definePlugin({ name: "one", components: [Mover] }),
      definePlugin({
        name: "two",
        components: [defineComponent("regMover", { doc: "Another.", fields: {} })],
      }),
    ],
    [
      "Resource",
      definePlugin({ name: "one", resources: [Board] }),
      definePlugin({ name: "two", resources: [Board] }),
    ],
    [
      "Event",
      definePlugin({ name: "one", events: [Bumped] }),
      definePlugin({ name: "two", events: [Bumped] }),
    ],
  ];
  for (const [kind, one, two] of cases) {
    const error = throwsCode(() => registryWith(one, two), "TAE1201");
    assertEquals(error.details, {
      kind,
      name: error.details.name,
      firstPlugin: "one",
      secondPlugin: "two",
    });
    assert(error.what.includes('Plugin "one"') && error.what.includes('Plugin "two"'), error.what);
  }
});

Deno.test("each kind is its own namespace", () => {
  const sameName = definePlugin({
    name: "regMover",
    components: [Mover],
    resources: [defineResource("regMover", { doc: "R.", create: () => 1 })],
    events: [defineEvent("regMover", { doc: "E.", fields: {} })],
    systems: { regMover: noop },
  });
  const registry = registryWith(sameName);
  assertEquals(registry.systems()[0].name, "regMover.regMover");
});

Deno.test("a Behavior System colliding with a Plugin System throws TAE1201", () => {
  const spin = defineBehavior({ component: Spinner, systems: { move: noop } });
  const plugin = definePlugin({ name: "hello", behaviors: [spin], systems: { move: noop } });
  const error = throwsCode(() => registryWith(plugin), "TAE1201");
  assertEquals(error.details.kind, "System");
  assertEquals(error.details.name, "hello.move");
});

Deno.test("a label equal to a System short name throws TAE1201, in either order", () => {
  const withSystem = definePlugin({ name: "physics", systems: { step: noop } });
  const withLabel = definePlugin({
    name: "game",
    systems: { react: defineSystem({ labels: ["step"], run: noop }) },
  });
  let error = throwsCode(() => registryWith(withSystem, withLabel), "TAE1201");
  assertEquals(error.details, {
    kind: "Label",
    name: "step",
    firstPlugin: "physics",
    secondPlugin: "game",
  });
  error = throwsCode(() => registryWith(withLabel, withSystem), "TAE1201");
  assertEquals(error.details, {
    kind: "Label",
    name: "step",
    firstPlugin: "game",
    secondPlugin: "physics",
  });
  // A System labelled with its own key collides too.
  const selfLabel = definePlugin({
    name: "self",
    systems: { physics: defineSystem({ labels: ["physics"], run: noop }) },
  });
  throwsCode(() => registryWith(selfLabel), "TAE1201");
});

Deno.test("many Systems may share one label", () => {
  const plugin = definePlugin({
    name: "physics",
    systems: {
      step: defineSystem({ labels: ["physics"], run: noop }),
      contacts: defineSystem({ labels: ["physics"], run: noop }),
    },
  });
  assertEquals(registryWith(plugin).systems().length, 2);
});

Deno.test("invalid names throw TAE1004", () => {
  /** A definition built by hand, bypassing defineComponent's own check. */
  const rawComponent = (name: string): ComponentDefinition => ({
    kind: "component",
    name,
    doc: "Raw.",
    fields: {},
    visual: false,
    version: 1,
    migrations: [],
    authored: true,
    persist: true,
    formerNames: [],
  });
  const badPlugins: (() => Plugin)[] = [
    () => definePlugin({ name: "Hello" }),
    () => definePlugin({ name: "hello.world" }),
    () => definePlugin({ name: "hello", systems: { "bad.key": noop } }),
    () => definePlugin({ name: "hello", systems: { BadKey: noop } }),
  ];
  for (const make of badPlugins) throwsCode(make, "TAE1004");

  const badRegistrations: Plugin[] = [
    definePlugin({ name: "hello", components: [rawComponent("id")] }),
    definePlugin({ name: "hello", components: [rawComponent("Mover")] }),
    definePlugin({
      name: "hello",
      resources: [{ kind: "resource", name: "my-board", doc: "", create: () => 0 }],
    }),
    definePlugin({
      name: "hello",
      events: [{ kind: "event", name: "on.bump", doc: "", fields: {} }],
    }),
    definePlugin({
      name: "hello",
      systems: { move: defineSystem({ labels: ["has.dot"], run: noop }) },
    }),
    // A hand-built Plugin object skips definePlugin's checks; the registry still catches them.
    { ...definePlugin({ name: "hello" }), name: "Hello" },
  ];
  for (const plugin of badRegistrations) {
    throwsCode(() => registryWith(plugin), "TAE1004");
  }

  throwsCode(() => defineEvent("Bumped", { doc: "", fields: {} }), "TAE1004");
  throwsCode(() => defineBehavior({ component: Spinner, systems: { "x.y": noop } }), "TAE1004");
});

Deno.test("registration after freeze throws TAE1203", () => {
  const registry = registryWith(definePlugin({ name: "hello" }));
  registry.freeze();
  assert(registry.frozen);
  const error = throwsCode(() => registry.register(definePlugin({ name: "late" })), "TAE1203");
  assertEquals(error.details, { kind: "Plugin", name: "late" });
});

Deno.test("freeze rejects a read of an unregistered event with TAE1204", () => {
  const plugin = definePlugin({
    name: "hello",
    events: [Bumped],
    systems: { squash: defineSystem({ reads: ["regBumpd" as never], run: noop }) },
  });
  const registry = registryWith(plugin);
  const error = throwsCode(() => registry.freeze(), "TAE1204");
  assert(error.why.includes('Did you mean "regBumped"?'), error.why);
  assert(error.what.includes("hello.squash"), error.what);
});

Deno.test("a Behavior registers its Component as attachable and its Systems with the Plugin prefix", () => {
  const spin = defineBehavior({
    component: Spinner,
    systems: { spin: noop, wobble: defineSystem({ phase: "postTick", run: noop }) },
  });
  assertEquals(spin.doc, "Spins.");
  const plugin = definePlugin({ name: "toys", behaviors: [spin], systems: { first: noop } });
  const registry = registryWith(plugin);
  assertEquals(registry.component("regSpinner")?.behavior, true);
  assertEquals(registry.behaviors(), [
    { name: "regSpinner", plugin: "toys", systems: ["toys.spin", "toys.wobble"] },
  ]);
  assertEquals(registry.systems().map((system) => system.name), [
    "toys.first",
    "toys.spin",
    "toys.wobble",
  ]);
});

Deno.test("similarNames suggests close names per kind", () => {
  const plugin = definePlugin({
    name: "hello",
    components: [Mover],
    resources: [Board],
    events: [Bumped],
    systems: { move: noop },
  });
  const registry = registryWith(plugin);
  assertEquals(registry.similarNames("component", "regMovr"), ["regMover"]);
  assertEquals(registry.similarNames("resource", "regBord"), ["regBoard"]);
  assertEquals(registry.similarNames("event", "regBumpd"), ["regBumped"]);
  assertEquals(registry.similarNames("system", "hello.mov"), ["hello.move"]);
  assertEquals(registry.similarNames("component", "somethingElse"), []);
});
