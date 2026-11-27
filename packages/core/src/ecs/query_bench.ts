/**
 * PERF-05 benches (report only, `deno task bench`): iterating a declared 10,000-Entity, 2-Component
 * query with a small write (index loop and `for...of`), `simulation.step(1)` with that System, and
 * `events.read` on an empty channel (§14.3).
 *
 * @module
 */

import { defineEvent } from "../events/event.ts";
import { createSimulation, type Simulation } from "../loop/simulation.ts";
import { definePlugin } from "../schedule/plugin.ts";
import { defineSystem } from "../schedule/system.ts";
import type { Query } from "./query.ts";
import { TestMover } from "./test_world.ts";

const ENTITY_COUNT = 10_000;
const DT = 1 / 60;

let movers: Query<"transform" | "ecsTestMover"> | undefined;

/** An event nobody emits: its channel stays empty. Not augmented (bench-only), hence the cast below. */
const Ping = defineEvent("ecsBenchPing", { doc: "Bench-only event.", fields: {} });

const plugin = definePlugin({
  name: "queryBench",
  components: [TestMover],
  events: [Ping],
  systems: {
    move: defineSystem({
      queries: { movers: { with: ["transform", "ecsTestMover"] } },
      run(_world, ctx) {
        movers = ctx.queries.movers;
        const entities = ctx.queries.movers.entities;
        for (let i = 0; i < entities.length; i++) {
          entities[i].transform.position.x += entities[i].ecsTestMover.speed * ctx.dt;
        }
      },
    }),
  },
});

function createScenario(): Simulation {
  const simulation = createSimulation({ plugins: [plugin] });
  for (let i = 0; i < ENTITY_COUNT; i++) {
    simulation.world.spawn({ transform: { position: { x: i } }, ecsTestMover: { speed: 1 } });
  }
  simulation.step(1); // resolves `movers`
  return simulation;
}

const simulation = createScenario();
const query = movers as Query<"transform" | "ecsTestMover">;

Deno.bench({ name: "query: index loop over 10,000 Entities (small write)", group: "query" }, () => {
  const entities = query.entities;
  for (let i = 0; i < entities.length; i++) {
    entities[i].transform.position.x += entities[i].ecsTestMover.speed * DT;
  }
});

Deno.bench({ name: "query: for...of over 10,000 Entities (small write)", group: "query" }, () => {
  for (const entity of query) {
    entity.transform.position.x += entity.ecsTestMover.speed * DT;
  }
});

Deno.bench("simulation.step(1) with the 10,000-Entity System", () => {
  simulation.step(1);
});

/** One reader for the whole run: a read is a few nanoseconds, too short for `b.start()`/`b.end()`. */
const pingReader = simulation.world.events.reader(Ping.name as never);

Deno.bench("events.read on an empty channel", () => {
  pingReader.read();
});
