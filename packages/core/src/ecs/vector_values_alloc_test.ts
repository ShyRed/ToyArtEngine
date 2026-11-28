/**
 * PERF-05 gate for vector Component values (`deno task test:alloc`, §14.3): after something stored
 * non-numbers in `{ x, y, z }` literals and in objects built key by key from `{}` (axis-flag sets,
 * `field.object({ x: field.boolean(), ... })` schemas and their data), fractional writes into a
 * `transform.position` and a `vec3` field still allocate nothing. Runs only with
 * `--v8-flags=--expose-gc,--min-semi-space-size=64`; ignored under plain `deno test`.
 *
 * @module
 */

import { createSimulation } from "../loop/simulation.ts";
import { definePlugin } from "../schedule/plugin.ts";
import { defineSystem } from "../schedule/system.ts";
import { assertNoAllocation, canMeasureAllocation } from "../testing/allocation_gate.ts";
import { type ComponentData, defineComponent } from "./component.ts";
import { createData } from "./field_values.ts";
import { field } from "./schema.ts";

const AllocDrift = defineComponent("allocTestDrift", {
  doc: "Test-only: a velocity and a lock flag set with vector keys.",
  fields: {
    velocity: field.vec3(),
    locks: field.object({ x: field.boolean(), y: field.boolean(), z: field.boolean() }),
  },
});

declare module "../../mod.ts" {
  interface ComponentTypes {
    allocTestDrift: ComponentData<typeof AllocDrift>;
  }
}

/** Keeps the poisoning objects reachable, so V8 cannot drop their hidden classes. */
const poison: unknown[] = [];

/** Store non-numbers in both shared `{ x, y, z }` hidden-class trees (literal and key by key). */
function poisonSharedVectorShapes(): void {
  poison.push({ x: false, y: false, z: false }, { x: "a", y: "b", z: "c" });
  const keyByKey: Record<string, unknown> = {};
  for (const key of ["x", "y", "z"]) keyByKey[key] = true;
  poison.push(keyByKey, createData(AllocDrift.fields, { locks: { x: true } }));
}

const drift = defineSystem({
  queries: { drifting: { with: ["transform", "allocTestDrift"] } },
  run(_world, ctx) {
    const entities = ctx.queries.drifting.entities;
    for (let i = 0; i < entities.length; i++) {
      const entity = entities[i];
      const velocity = entity.allocTestDrift.velocity;
      velocity.x = Math.sin(ctx.time.tick * 0.01) * 0.5;
      velocity.z = Math.cos(ctx.time.tick * 0.01) * 0.5;
      const position = entity.transform.position;
      position.x += velocity.x * ctx.dt;
      position.y += 0.001;
      position.z += velocity.z * ctx.dt;
      entity.transform.rotation.y = Math.sin(ctx.time.tick * 0.001) * 0.1;
    }
  },
});

Deno.test({
  name:
    "fractional writes into vector Component values allocate nothing, whatever shares their keys",
  ignore: !canMeasureAllocation,
  async fn() {
    poisonSharedVectorShapes();
    const simulation = createSimulation({
      plugins: [definePlugin({ name: "allocDrift", components: [AllocDrift], systems: { drift } })],
    });
    try {
      for (let i = 0; i < 100; i++) {
        simulation.world.spawn({
          transform: { position: { x: i, y: 0, z: -i } },
          allocTestDrift: {},
        });
        simulation.world.spawn({ transform: {}, allocTestDrift: { velocity: { x: 1 } } });
      }
      await assertNoAllocation({
        label: "step(1) writing fractions into 200 transforms and vec3 fields",
        warmUp: 2_000,
        iteration: () => simulation.step(1),
      });
    } finally {
      simulation.dispose();
    }
  },
});
