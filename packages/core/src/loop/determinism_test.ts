import { assertEquals, assertNotEquals } from "@std/assert";
import { type ComponentData, defineComponent } from "../ecs/component.ts";
import { field } from "../ecs/schema.ts";
import { definePlugin } from "../schedule/plugin.ts";
import { defineSystem } from "../schedule/system.ts";
import { createSimulation } from "./simulation.ts";

const Wanderer = defineComponent("loopTestWanderer", {
  doc: "Test-only: walks in random directions.",
  fields: { speed: field.number({ default: 1 }), turns: field.integer() },
});
declare module "../../mod.ts" {
  interface ComponentTypes {
    loopTestWanderer: ComponentData<typeof Wanderer>;
  }
}

/** A Plugin that spawns, moves and despawns Entities using only ctx.random, ctx.dt and data. */
const wandering = definePlugin({
  name: "wandering",
  components: [Wanderer],
  systems: {
    walk: defineSystem({
      queries: { walkers: { with: ["transform", "loopTestWanderer"] } },
      run: (_world, { queries, dt, random }) => {
        for (const entity of queries.walkers) {
          const angle = random.range(0, Math.PI * 2);
          entity.transform.position.x += Math.cos(angle) * entity.loopTestWanderer.speed * dt;
          entity.transform.position.z += Math.sin(angle) * entity.loopTestWanderer.speed * dt;
          entity.loopTestWanderer.turns++;
        }
      },
    }),
    populate: defineSystem({
      phase: "postTick",
      queries: { walkers: { with: ["loopTestWanderer"] } },
      run: (world, { queries, random }) => {
        if (random.chance(0.1)) {
          world.spawn({ transform: {}, loopTestWanderer: { speed: random.range(0.5, 2) } });
        }
        const walkers = queries.walkers.entities;
        if (walkers.length > 3 && random.chance(0.05)) {
          world.despawn(walkers[random.int(0, walkers.length - 1)]);
        }
      },
    }),
  },
  setup: (world, { random }) => {
    for (let i = 0; i < 5; i++) {
      world.spawn({
        transform: { position: { x: random.range(-5, 5) } },
        loopTestWanderer: { speed: random.range(0.5, 2) },
      });
    }
  },
});

/** Run a fixed mix of Frames and steps; return every Entity's data, ordered by id. */
function run(seed: number): string {
  const simulation = createSimulation({ seed, plugins: [wandering] });
  for (let i = 0; i < 90; i++) simulation.advance(1 / 60 + (i % 3) * 0.004);
  simulation.step(120);
  const entities = [...simulation.world.entities].sort((a, b) => a.id - b.id);
  return JSON.stringify(entities);
}

Deno.test("same Seed, same Plugins and same input give bit-identical Component data", () => {
  assertEquals(run(99), run(99));
});

Deno.test("a different Seed gives different Component data", () => {
  assertNotEquals(run(99), run(100));
});
