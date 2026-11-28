import { assertEquals } from "@std/assert";
import { definePlugin, defineSystem } from "@toyart/core";
import { ZONE_DEBUG_COLOR } from "./style_systems.ts";
import { styleTestSimulation } from "./style_test_simulation.ts";

/** Records how many Frame segments style.debugDraw left in the buffer, from the render phase. */
function segmentCounter() {
  const counts: number[] = [];
  const colors: unknown[] = [];
  const plugin = definePlugin({
    name: "probe",
    systems: {
      count: defineSystem({
        phase: "render",
        run(world) {
          const buffer = world.resource("debugDraw").buffers.frame;
          counts.push(buffer.segmentCount);
          colors.push(buffer.segmentColors[0]);
        },
      }),
    },
  });
  return { plugin, counts, colors };
}

Deno.test("style.debugDraw draws nothing until style.debugZones is set", () => {
  const probe = segmentCounter();
  const { simulation, style } = styleTestSimulation({}, {
    debugDraw: true,
    plugins: [probe.plugin],
  });
  simulation.world.spawn({ transform: {}, styleAnchor: {} });
  simulation.world.spawn({ transform: {}, styleZone: { style: "storybook" } });
  simulation.step(1);
  style.debugZones = true;
  simulation.step(1);
  assertEquals(probe.counts[0], 0);
  // A box (12 edges) plus its dashed inner falloff shell: size 8, falloff 8 leaves no inner box.
  assertEquals(probe.counts[1], 12);
  assertEquals(probe.colors[1], ZONE_DEBUG_COLOR);
});

Deno.test("the inner falloff shell is dashed: box edges and sphere circles", () => {
  const probe = segmentCounter();
  const { simulation, style } = styleTestSimulation({}, {
    debugDraw: true,
    plugins: [probe.plugin],
  });
  simulation.world.spawn({ transform: {}, styleAnchor: {} });
  style.debugZones = true;
  const world = simulation.world;
  const zone = world.spawn({
    transform: {},
    styleZone: { shape: "box", size: { x: 20, y: 20, z: 20 }, falloff: 2, style: "storybook" },
  });
  simulation.step(1);
  assertEquals(probe.counts[0], 12 + 12 * 6, "outer box + 12 edges of 6 dashes");
  world.despawn(zone);
  world.spawn({
    transform: {},
    styleZone: { shape: "sphere", size: { x: 10, y: 0, z: 0 }, falloff: 2, style: "storybook" },
  });
  simulation.step(1);
  assertEquals(probe.counts[1], 3 * 16 + 3 * 24, "outer sphere (3 x 16) + 3 dashed circles");
});
