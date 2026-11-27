/**
 * Debug lines upload only the segments written this Frame (REN-26 performance).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createSimulation } from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { ColorResolver } from "./color_resolver.ts";
import { DebugDrawLayer } from "./debug_draw_three.ts";
import { standIn, standInThree } from "./three_stand_in.ts";
import type { Object3D } from "./three_types.ts";

Deno.test("debug lines upload only the written segments, and nothing when there are none", () => {
  const { three, members } = standInThree();
  const uploads: string[] = [];
  members.Float32BufferAttribute = function (array: Float32Array) {
    let ranges: string[] = [];
    const attribute = {
      array,
      setUsage: () => attribute,
      clearUpdateRanges: () => void (ranges = []),
      addUpdateRange: (start: number, count: number) => void ranges.push(`${start}+${count}`),
      set needsUpdate(_value: boolean) {
        uploads.push(ranges.join(",") || "all");
      },
    };
    return attribute;
  };
  const simulation = createSimulation({
    debugDraw: true,
    plugins: [createStylePlugin({ style: "diorama" })],
  });
  const draw = simulation.world.resource("debugDraw");
  const style = simulation.world.resource("style");
  const layer = new DebugDrawLayer(three, standIn() as unknown as Object3D, new ColorResolver());
  const origin = { x: 0, y: 0, z: 0 };

  draw.line({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
  draw.line({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
  layer.update(draw, style.preset, style.version, origin);
  assertEquals(uploads, ["0+12", "0+12"], "2 segments × 6 floats, positions and colors");

  uploads.length = 0;
  simulation.step(1); // clears the Frame-lifetime buffer
  layer.update(draw, style.preset, style.version, origin);
  assertEquals(uploads, [], "no segments: no upload");
  layer.dispose();
  simulation.dispose();
});
