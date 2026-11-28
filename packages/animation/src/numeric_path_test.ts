import { assertEquals, assertThrows } from "@std/assert";
import {
  type ComponentDefinition,
  defineComponent,
  didYouMean,
  type Entity,
  field,
  isToyArtError,
  type RegistryView,
  type ToyArtError,
  Transform,
} from "@toyart/core";
import { compilePath, hasPathTarget, readPath, writePath } from "./numeric_path.ts";

/** Every field kind a path may meet (not registered in any Game; only this fake registry sees it). */
const Probe = defineComponent("probe", {
  doc: "Test probe with every field kind.",
  fields: {
    speed: field.number(),
    count: field.integer(),
    at: field.tick(),
    flag: field.boolean(),
    label: field.string(),
    turn: field.quat(),
    span: field.range(),
    items: field.list(field.number(), { maxLength: 4 }),
    maybe: field.optional(field.number()),
    flat: field.vec2(),
    offset: field.object({ scale: field.vec3(), depth: field.number(), steps: field.integer() }),
    weights: field.record(field.number(), { keys: ["left", "right"] }),
    loose: field.record(field.number()),
    shape: field.variant("kind", { ball: { radius: field.number() } }, { default: "ball" }),
  },
});

/** The two methods compilePath uses, over a fixed set of definitions. */
function fakeRegistry(definitions: readonly ComponentDefinition[]): RegistryView {
  const byName = new Map(definitions.map((d) => [d.name, d]));
  const view: Pick<RegistryView, "component" | "similarNames"> = {
    component: (name) => {
      const d = byName.get(name);
      return d &&
        {
          name: d.name as never,
          plugin: "test",
          doc: d.doc,
          fields: d.fields,
          behavior: false,
          visual: d.visual,
          version: d.version,
          migrations: d.migrations,
          authored: d.authored,
          persist: d.persist,
          formerNames: d.formerNames,
        };
    },
    similarNames: (_kind, name) => didYouMean(name, [...byName.keys()]),
  };
  return view as RegistryView;
}

const registry = fakeRegistry([Transform, Probe]);

function compileError(path: string): ToyArtError {
  const error = assertThrows(() => compilePath(registry, path));
  if (!isToyArtError(error, "TAE5001")) throw error;
  return error;
}

Deno.test("valid paths compile to the component name and the keys below it", () => {
  const cases: [string, string, string[]][] = [
    ["transform.position.y", "transform", ["position", "y"]],
    ["transform.scale.x", "transform", ["scale", "x"]],
    ["probe.speed", "probe", ["speed"]],
    ["probe.flat.y", "probe", ["flat", "y"]],
    ["probe.offset.scale.z", "probe", ["offset", "scale", "z"]],
    ["probe.offset.depth", "probe", ["offset", "depth"]],
    ["probe.weights.left", "probe", ["weights", "left"]],
  ];
  for (const [path, component, keys] of cases) {
    assertEquals(compilePath(registry, path), { path, component, keys }, path);
  }
});

Deno.test("TAE5001: non-numeric and rejected field kinds", () => {
  const rejected = [
    ["probe.count", "integer"],
    ["probe.offset.steps", "integer"],
    ["probe.at", "tick"],
    ["transform.rotation.x", "quat"],
    ["transform.rotation", "quat"],
    ["probe.items", "list"],
    ["probe.span", "range"],
    ["probe.maybe", "optional"],
    ["probe.shape.radius", "variant"],
    ["probe.loose.any", "record"],
    ["probe.flag", "boolean"],
    ["probe.label", "string"],
  ];
  for (const [path, kind] of rejected) {
    const error = compileError(path);
    assertEquals(error.details.path, path);
    assertEquals(
      String(error.details.reason).includes(`is a ${kind} field`),
      true,
      `${path}: ${error.details.reason}`,
    );
  }
});

Deno.test("TAE5001: unknown names carry did-you-mean candidates", () => {
  const component = compileError("transfrom.position.y");
  assertEquals(component.details.candidates, ["transform"]);
  assertEquals(component.message.includes('Did you mean "transform"?'), true);

  assertEquals(compileError("transform.positon.y").details.candidates, ["position"]);
  assertEquals(compileError("transform.position.w").details.candidates, ["x", "y", "z"]);
  assertEquals(compileError("probe.weights.lef").details.candidates, ["left"]);
});

Deno.test("TAE5001: incomplete, overlong and malformed paths", () => {
  for (
    const path of [
      "transform",
      "transform.position",
      "transform.position.y.z",
      "probe.speed.x",
      "probe.offset",
      "probe.flat.z",
      "",
      "transform..y",
      ".transform.position.y",
    ]
  ) {
    compileError(path);
  }
});

Deno.test("read and write walk the compiled keys; the target check sees missing Components", () => {
  const compiled = compilePath(registry, "probe.offset.scale.y");
  const entity = { id: 1, probe: { offset: { scale: { x: 1, y: 2, z: 3 } } } } as unknown as Entity;
  assertEquals(hasPathTarget(compiled, entity), true);
  assertEquals(readPath(compiled, entity), 2);
  writePath(compiled, entity, 7.5);
  assertEquals(readPath(compiled, entity), 7.5);
  assertEquals(hasPathTarget(compiled, { id: 2 } as unknown as Entity), false);
});
