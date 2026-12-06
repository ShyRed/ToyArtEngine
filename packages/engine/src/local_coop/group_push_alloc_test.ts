/**
 * PERF-05 allocation gate for the `push` clamp (M20 contract §8.5, invariant 7): four Local Player
 * Characters at the limit frame's edge, each holding its stick outward, are clamped every Tick
 * without allocating. Runs only with `--v8-flags=--expose-gc,--min-semi-space-size=64`
 * (`deno task test:alloc`).
 *
 * The physics Plugin is registered for its Component types but never loaded, and the Tick framing
 * is a stand-in object with the fields the clamp reads.
 *
 * @module
 */

import { assert } from "@std/assert";
import { createSimulation, type EntityId, setLogLevel, vec3 } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import type {} from "@toyart/input"; // the localPlayers Resource type tick_framing.ts reads
import { createPhysicsPlugin } from "@toyart/physics";
import { clampGroupPush } from "./group_push.ts";
import type { TickFraming } from "./tick_framing.ts";

Deno.test({
  name: "the push clamp of four Characters at the limit does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    setLogLevel("physics", "off"); // the physics Plugin is never loaded on purpose
    const simulation = createSimulation({
      validate: false,
      onSystemError: "throw",
      plugins: [createPhysicsPlugin()],
    });
    const world = simulation.world;
    const xs = [-9, 9, -9, 9];
    const zs = [-6, -6, 6, 6];
    const ids: EntityId[] = [];
    const targets = xs.map((x, slot) => {
      const entity = world.spawn({
        transform: { position: { x, y: 0.5, z: zs[slot] } },
        characterController: { movement: { mode: "topDown" } },
        characterIntent: {},
        characterState: { velocity: { x: Math.sign(x) * 3, y: 0, z: 0 }, grounded: true },
      });
      ids.push(entity.id);
      return { position: vec3.create(x, 0.5, zs[slot]), weight: 1, slot };
    });
    const framing = {
      targets,
      entityAt: (index: number) => ids[index],
      view: { yawDeg: 0, pitchDeg: 45, verticalFovDeg: 50, aspect: 16 / 9, baseDistance: 10 },
      settings: { minDistance: 0, maxDistance: 10, margin: 0, progress: vec3.create() },
    } as unknown as TickFraming;
    const intents = ids.map((id) => world.get(id)!.characterIntent!);
    const holdOutward = () => {
      for (let index = 0; index < intents.length; index++) {
        intents[index].move.x = xs[index] > 0 ? 1 : -1;
        intents[index].move.y = 0;
      }
    };

    holdOutward();
    clampGroupPush(world, framing);
    assert(intents.every((intent) => Math.abs(intent.move.x) < 1), "the edge is active");
    await assertNoAllocation({
      label: "clampGroupPush with four Characters at the edge",
      warmUp: 5_000,
      iteration: () => {
        holdOutward();
        clampGroupPush(world, framing);
      },
    });
  },
});
