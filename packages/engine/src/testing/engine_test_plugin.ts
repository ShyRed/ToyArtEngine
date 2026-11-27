/**
 * A tiny Game Plugin for the engine's own tests (not exported). Names carry an `engineTest` prefix:
 * every file of a `deno check` run shares one program, so this augmentation is visible to the
 * sandbox and the fixtures too and must not collide with theirs.
 *
 * @module
 */

import {
  type ComponentData,
  defineComponent,
  definePlugin,
  defineResource,
  defineSystem,
  field,
  type ResourceData,
} from "../../mod.ts";

/** Moves the Entity along +X at `speed`. */
export const EngineTestMover = defineComponent("engineTestMover", {
  doc: "Moves the Entity along +X (engine tests).",
  fields: {
    speed: field.number({ default: 1, min: 0, unit: "m/s" }),
    label: field.string({ maxLength: 16 }),
  },
});

/** Counts Plugin setups (engine tests). */
export const EngineTestCounter = defineResource("engineTestCounter", {
  doc: "Counts Plugin setups (engine tests).",
  create: () => ({ setups: 0, moved: 0 }),
});

declare module "../../mod.ts" {
  interface ComponentTypes {
    engineTestMover: ComponentData<typeof EngineTestMover>;
  }
  interface ResourceTypes {
    engineTestCounter: ResourceData<typeof EngineTestCounter>;
  }
}

/** Plugin "engineTest": one Component, one Resource, one System; its setup spawns one Entity. */
export const engineTestPlugin = definePlugin({
  name: "engineTest",
  doc: "Engine test Plugin.",
  components: [EngineTestMover],
  resources: [EngineTestCounter],
  systems: {
    move: defineSystem({
      doc: "Moves every engineTestMover along +X.",
      queries: { movers: { with: ["transform", "engineTestMover"] } },
      run(world, { queries, dt }) {
        for (const e of queries.movers) {
          e.transform.position.x += e.engineTestMover.speed * dt;
          world.resource("engineTestCounter").moved++;
        }
      },
    }),
  },
  setup(world) {
    world.resource("engineTestCounter").setups++;
    world.spawn({ name: { value: "fromSetup" }, transform: {} });
  },
});
