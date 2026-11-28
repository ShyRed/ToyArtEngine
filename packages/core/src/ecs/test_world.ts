/**
 * Test helpers for the ECS tests in this folder (not exported by `mod.ts`): a World over a minimal
 * registry, so World, query and hierarchy tests do not depend on the loop.
 *
 * The test Components carry an `ecsTest` prefix: every file of one `deno check` run shares one
 * program, so their augmentation must not collide with Game or fixture names. Test-only files are
 * not reachable from `mod.ts`, so they augment `../../mod.ts` (like engine packages augment
 * `@toyart/core`): with TS 6.0.3 an augmentation of `./type_maps.ts` from such a file is lost in
 * a whole-workspace `deno check`.
 *
 * @module
 */

import { didYouMean } from "../errors/did_you_mean.ts";
import type { Phase } from "../schedule/phase.ts";
import type { RegisteredComponent, RegistryView } from "../schedule/registry.ts";
import { Hidden, Name, Parent, Transform } from "./builtin_components.ts";
import { type ComponentData, type ComponentDefinition, defineComponent } from "./component.ts";
import type { ResourceDefinition } from "./resource.ts";
import { field } from "./schema.ts";
import { createWorld, type WorldInternals } from "./world.ts";
import type { ComponentName } from "../../mod.ts";

/** A mover with a speed limit, a direction and a mode: covers number bounds, vec2 and enum. */
export const TestMover = defineComponent("ecsTestMover", {
  doc: "Test-only mover.",
  fields: {
    speed: field.number({ default: 3, min: 0, max: 10, unit: "m/s" }),
    direction: field.vec2(),
    mode: field.enum(["walk", "run"]),
  },
});

/** A list-like Component, for `ensure` appends. */
export const TestLog = defineComponent("ecsTestLog", {
  doc: "Test-only list of entries.",
  fields: {
    entries: field.list(field.string(), { maxLength: 8 }),
  },
});

/** A tag Component. */
export const TestFrozen = defineComponent("ecsTestFrozen", {
  doc: "Test-only tag.",
  fields: {},
});

declare module "../../mod.ts" {
  interface ComponentTypes {
    ecsTestMover: ComponentData<typeof TestMover>;
    ecsTestLog: ComponentData<typeof TestLog>;
    ecsTestFrozen: ComponentData<typeof TestFrozen>;
  }
}

/** Every Component the test registry knows. */
const TEST_COMPONENTS: readonly ComponentDefinition[] = [
  Transform,
  Parent,
  Name,
  Hidden,
  TestMover,
  TestLog,
  TestFrozen,
];

/** A RegistryView with the built-in and test Components and the given Resources. */
export function createTestRegistry(resources: readonly ResourceDefinition[] = []): RegistryView {
  const components: RegisteredComponent[] = TEST_COMPONENTS.map((definition) => ({
    name: definition.name as ComponentName,
    plugin: definition.name.startsWith("ecsTest") ? "test" : "core",
    doc: definition.doc,
    fields: definition.fields,
    behavior: false,
    visual: definition.visual,
    version: definition.version,
    migrations: definition.migrations,
    authored: definition.authored,
    persist: definition.persist,
    formerNames: definition.formerNames,
  }));
  const resourceRows = resources.map((r) => ({ name: r.name, plugin: "test", doc: r.doc }));
  return {
    plugins: () => [{ name: "core", doc: "" }, { name: "test", doc: "" }],
    components: () => components,
    component: (name) => components.find((c) => c.name === name),
    resources: () => resourceRows,
    events: () => [],
    behaviors: () => [],
    systems: () => [],
    similarNames: (kind, name) => {
      if (kind === "component") return didYouMean(name, components.map((c) => c.name));
      if (kind === "resource") return didYouMean(name, resourceRows.map((r) => r.name));
      return [];
    },
  };
}

/** Options of {@link createTestWorld}. */
export interface TestWorldOptions {
  readonly validate?: boolean;
  readonly resources?: readonly ResourceDefinition[];
}

/** A World over {@link createTestRegistry}, Seed 1, with no event bus. */
export function createTestWorld(options: TestWorldOptions = {}): WorldInternals {
  return createWorld({
    seed: 1,
    registry: createTestRegistry(options.resources),
    validate: options.validate ?? true,
    resources: options.resources ?? [],
  });
}

/** Run `body` as if it were a System in `phase`, then flush like the scheduler does. */
export function inPhase(world: WorldInternals, phase: Phase, body: () => void): void {
  world.beginPhase(phase);
  try {
    body();
  } finally {
    world.endPhase();
  }
}
