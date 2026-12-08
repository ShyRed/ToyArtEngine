import { assertEquals } from "@std/assert";
import { createSimulation } from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { GRASS_BENDER_STRIDE } from "../../grass/grass_bend.ts";
import { GRASS_MAX_BENDERS } from "../../grass/grass_types.ts";
import { createRenderPlugin } from "../../render_plugin.ts";
import { GrassBenders } from "./grass_benders.ts";

function setup() {
  const simulation = createSimulation({
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
  });
  const world = simulation.world;
  const benders = new GrassBenders(world);
  benders.start();
  const spawn = (x: number, radius = 0.5) =>
    world.spawn({
      transform: { position: { x, y: 0, z: 0 } },
      grassBender: { radius, strength: 1 },
    });
  return { world, benders, spawn };
}

const origin = { x: 0, y: 0, z: 0 };

Deno.test("GrassBenders: the nearest benders are packed nearest first, unused slots have radius 0", () => {
  const { benders, spawn } = setup();
  for (const x of [9, 1, 5]) spawn(x, x / 10);
  assertEquals(benders.update({ x: 0, y: 0, z: 0 }, origin), 3);
  const packed = benders.packed;
  assertEquals([packed[0], packed[GRASS_BENDER_STRIDE], packed[2 * GRASS_BENDER_STRIDE]], [
    1,
    5,
    9,
  ]);
  assertEquals(packed[3], Math.fround(0.1));
  assertEquals(packed[3 * GRASS_BENDER_STRIDE + 3], 0);
});

Deno.test("GrassBenders: at most GRASS_MAX_BENDERS around the view; positions are origin-relative", () => {
  const { benders, spawn } = setup();
  for (let i = 0; i < 40; i++) spawn(i);
  assertEquals(benders.update({ x: 30, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }), GRASS_MAX_BENDERS);
  const xs: number[] = [];
  for (let slot = 0; slot < GRASS_MAX_BENDERS; slot++) {
    xs.push(benders.packed[slot * GRASS_BENDER_STRIDE] + 10);
  }
  assertEquals(xs[0], 30);
  assertEquals(
    xs.toSorted((a, b) => a - b),
    [22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37],
  );
});

Deno.test("GrassBenders: despawned and zero-radius benders are skipped", () => {
  const { world, benders, spawn } = setup();
  const first = spawn(1);
  spawn(2, 0);
  spawn(3);
  world.despawn(first);
  assertEquals(benders.update({ x: 0, y: 0, z: 0 }, origin), 1);
  assertEquals(benders.packed[0], 3);
  benders.dispose();
  assertEquals(benders.count, 0);
});
