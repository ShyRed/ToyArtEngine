/**
 * The shipped wind-up toy graph (M04 §13.2): a grounded toy stays in `locomotion` for 120 Ticks
 * (landing is reachable only from `air` and `fall`), and jump → air → land → locomotion runs once.
 *
 * It loads `apps/sandbox/content/anim/windup-toy.animgraph.json` when that file exists (and checks
 * it equals the contract's graph); until the sandbox content lands it uses the same graph from
 * `animator_test_support.ts`. A `characterState` stand-in provides the sourced values (animation
 * never imports physics).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { definePlugin, defineSystem } from "@toyart/core";
import type { AnimationGraphDocument } from "./animation_graph_document.ts";
import { animatorSimulation, windupGraph } from "./animator_test_support.ts";

const FILE = new URL(
  "../../../../apps/sandbox/content/anim/windup-toy.animgraph.json",
  import.meta.url,
);

/** The committed graph file (without `$schema`), or null while it does not exist yet. */
async function committedGraph(): Promise<AnimationGraphDocument | null> {
  try {
    const { $schema: _schema, ...doc } = JSON.parse(await Deno.readTextFile(FILE));
    return doc as AnimationGraphDocument;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return null;
    throw error;
  }
}

/** The stand-in characterState fields the graph reads. */
interface StandIn {
  grounded: boolean;
  velocity: { x: number };
}

/** Runs `ticks` Ticks with `grounded(tick)` and returns the state per Tick. */
function states(
  graph: AnimationGraphDocument,
  ticks: number,
  grounded: (tick: number) => boolean,
): string[] {
  const drive = definePlugin({
    name: "windupDrive",
    systems: {
      drive: defineSystem({
        phase: "tick",
        queries: { toys: { with: ["animator"] } },
        run(_world, ctx) {
          for (const toy of ctx.queries.toys.entities) {
            // The stand-in is registered by name only (its type lives in physics).
            const state = (toy as unknown as Record<string, StandIn>).characterState;
            state.grounded = grounded(ctx.time.tick);
            state.velocity.x = 1.5;
          }
        },
      }),
    },
  });
  const { sim } = animatorSimulation({ graphs: [graph], plugins: [drive] });
  const toy = sim.world.spawn(
    { animator: { graph: "anim.windup-toy" }, characterState: {} } as never,
  );
  const out: string[] = [];
  for (let tick = 0; tick < ticks; tick++) {
    sim.step(1);
    out.push(sim.world.get(toy.id)!.animatorPose!.layers[0].state);
  }
  return out;
}

/** Consecutive distinct values. */
function runs(values: readonly string[]): string[] {
  return values.filter((value, i) => i === 0 || value !== values[i - 1]);
}

Deno.test("the committed wind-up graph equals the contract's graph (when the file exists)", async () => {
  const committed = await committedGraph();
  if (committed !== null) assertEquals(committed, windupGraph("characterState"));
});

Deno.test("a grounded toy stays in locomotion for 120 Ticks", async () => {
  const graph = await committedGraph() ?? windupGraph("characterState");
  assertEquals(runs(states(graph, 120, () => true)), ["locomotion"]);
});

Deno.test("jump -> air -> land -> locomotion runs once", async () => {
  const graph = await committedGraph() ?? windupGraph("characterState");
  const airborne = (tick: number) => !(tick >= 10 && tick < 30);
  assertEquals(runs(states(graph, 150, airborne)), ["locomotion", "air", "land", "locomotion"]);
  const longFall = (tick: number) => !(tick >= 10 && tick < 70);
  assertEquals(runs(states(graph, 150, longFall)), [
    "locomotion",
    "air",
    "fall",
    "land",
    "locomotion",
  ]);
});
