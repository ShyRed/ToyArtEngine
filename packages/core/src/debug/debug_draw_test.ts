import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "../log/logger.ts";
import { createSimulation } from "../loop/simulation.ts";
import { definePlugin } from "../schedule/plugin.ts";
import { defineSystem } from "../schedule/system.ts";
import {
  createDebugDraw,
  DEBUG_DRAW_LABEL_CAPACITY,
  DEBUG_DRAW_SEGMENT_CAPACITY,
  SPHERE_CIRCLE_SEGMENTS,
} from "./debug_draw.ts";

const origin = { x: 0, y: 0, z: 0 };
const one = { x: 1, y: 1, z: 1 };

Deno.test("a disabled debug draw records nothing", () => {
  const draw = createDebugDraw({ enabled: false });
  draw.line(origin, one);
  draw.arrow(origin, one);
  draw.box(origin, one);
  draw.sphere(origin, 1);
  draw.text(origin, "hi");
  assertEquals(draw.enabled, false);
  assertEquals(draw.buffers.frame.segmentCount, 0);
  assertEquals(draw.buffers.frame.labelCount, 0);
  assertEquals(draw.buffers.tick.segmentCount, 0);
});

Deno.test("shapes become segments with their positions and colors", () => {
  const draw = createDebugDraw({ enabled: true });
  draw.line({ x: 1, y: 2, z: 3 }, { x: 4, y: 5, z: 6 }, "accent");
  const frame = draw.buffers.frame;
  assertEquals(frame.segmentCount, 1);
  assertEquals([...frame.segmentPositions.subarray(0, 6)], [1, 2, 3, 4, 5, 6]);
  assertEquals(frame.segmentColors[0], "accent");

  draw.arrow(origin, { x: 0, y: 0, z: -2 });
  assertEquals(frame.segmentCount, 1 + 5);
  assertEquals(frame.segmentColors[1], undefined);
  draw.box(origin, { x: 2, y: 2, z: 2 }, "#ff0000");
  assertEquals(frame.segmentCount, 1 + 5 + 12);
  draw.sphere(origin, 1);
  assertEquals(frame.segmentCount, 1 + 5 + 12 + 3 * SPHERE_CIRCLE_SEGMENTS);
  draw.text({ x: 7, y: 8, z: 9 }, "toy", "cream");
  assertEquals(frame.labelCount, 1);
  assertEquals([...frame.labelPositions.subarray(0, 3)], [7, 8, 9]);
  assertEquals(frame.labelTexts[0], "toy");
  assertEquals(frame.labelColors[0], "cream");
});

Deno.test("box corners span the given size around the center", () => {
  const draw = createDebugDraw({ enabled: true });
  draw.box({ x: 10, y: 0, z: 0 }, { x: 2, y: 4, z: 6 });
  const positions = draw.buffers.frame.segmentPositions.subarray(0, 12 * 6);
  const xs = [...positions].filter((_, i) => i % 3 === 0);
  const ys = [...positions].filter((_, i) => i % 3 === 1);
  const zs = [...positions].filter((_, i) => i % 3 === 2);
  assertEquals([Math.min(...xs), Math.max(...xs)], [9, 11]);
  assertEquals([Math.min(...ys), Math.max(...ys)], [-2, 2]);
  assertEquals([Math.min(...zs), Math.max(...zs)], [-3, 3]);
});

Deno.test("arrow heads point back from the tip, also for vertical and zero-length arrows", () => {
  const draw = createDebugDraw({ enabled: true });
  draw.arrow(origin, { x: 0, y: 5, z: 0 });
  draw.arrow(one, one);
  const positions = draw.buffers.frame.segmentPositions;
  for (let i = 0; i < 10 * 6; i++) assert(Number.isFinite(positions[i]), `index ${i}`);
  // Head segments of the vertical arrow start at the tip and end below it.
  for (let segment = 1; segment < 5; segment++) {
    assertEquals(positions[segment * 6 + 1], 5);
    assert(positions[segment * 6 + 4] < 5);
  }
});

Deno.test("Tick and frame lifetimes record into separate buffers and clear separately", () => {
  const draw = createDebugDraw({ enabled: true });
  draw.lifetime = "tick";
  draw.line(origin, one);
  draw.lifetime = "frame";
  draw.line(origin, one);
  draw.line(origin, one);
  assertEquals(draw.buffers.tick.segmentCount, 1);
  assertEquals(draw.buffers.frame.segmentCount, 2);
  draw.clear("frame");
  assertEquals(draw.buffers.frame.segmentCount, 0);
  assertEquals(draw.buffers.tick.segmentCount, 1);
  draw.clear("tick");
  assertEquals(draw.buffers.tick.segmentCount, 0);
});

Deno.test("overflow drops whole shapes and logs TAE1304 once per Frame", () => {
  const logs = captureLogs();
  try {
    const draw = createDebugDraw({ enabled: true });
    for (let i = 0; i < DEBUG_DRAW_SEGMENT_CAPACITY - 4; i++) draw.line(origin, one);
    draw.box(origin, one); // needs 12, only 4 left: dropped whole
    assertEquals(draw.buffers.frame.segmentCount, DEBUG_DRAW_SEGMENT_CAPACITY - 4);
    draw.line(origin, one);
    for (let i = 0; i < 10; i++) draw.box(origin, one);
    for (let i = 0; i < DEBUG_DRAW_LABEL_CAPACITY + 3; i++) draw.text(origin, "x");
    assertEquals(draw.buffers.frame.segmentCount, DEBUG_DRAW_SEGMENT_CAPACITY - 3);
    assertEquals(draw.buffers.frame.labelCount, DEBUG_DRAW_LABEL_CAPACITY);
    const overflowCount = () => logs.records.filter((record) => record.code === "TAE1304").length;
    assertEquals(overflowCount(), 1);

    draw.clear("frame");
    draw.endFrame();
    for (let i = 0; i < DEBUG_DRAW_LABEL_CAPACITY + 1; i++) draw.text(origin, "x");
    assertEquals(overflowCount(), 2);
    assertEquals(logs.records.find((record) => record.code === "TAE1304")?.level, "warn");
  } finally {
    logs.dispose();
  }
});

Deno.test("in a Simulation, Tick shapes last until the next Tick starts and frame shapes one Frame", () => {
  const seenInRender: { tick: number; frame: number }[] = [];
  const plugin = definePlugin({
    name: "drawing",
    systems: {
      tickLine: defineSystem({ run: (_world, { debug }) => debug.line(origin, one) }),
      frameBox: defineSystem({
        phase: "preRender",
        run: (_world, { debug }) => debug.box(origin, one),
      }),
      look: defineSystem({
        phase: "render",
        run: (world) => {
          const { tick, frame } = world.resource("debugDraw").buffers;
          seenInRender.push({ tick: tick.segmentCount, frame: frame.segmentCount });
        },
      }),
    },
  });
  const simulation = createSimulation({ debugDraw: true, plugins: [plugin] });
  simulation.advance(3 / 60); // three Ticks: only the latest Tick's line is kept
  simulation.advance(1 / 240); // no Tick: the latest Tick's line is still shown
  assertEquals(seenInRender, [{ tick: 1, frame: 12 }, { tick: 1, frame: 12 }]);
  const { tick, frame } = simulation.world.resource("debugDraw").buffers;
  assertEquals(frame.segmentCount, 0); // cleared when the Frame ended
  assertEquals(tick.segmentCount, 1);
});

Deno.test("in a headless default Simulation debug drawing is off and records nothing", () => {
  const plugin = definePlugin({
    name: "drawingOff",
    systems: { tickLine: (_world, { debug }) => debug.line(origin, one) },
  });
  const simulation = createSimulation({ plugins: [plugin] });
  simulation.step(1);
  const debug = simulation.world.resource("debugDraw");
  assertEquals(debug.enabled, false);
  assertEquals(debug.buffers.tick.segmentCount, 0);
});

const identity = { x: 0, y: 0, z: 0, w: 1 };
const up = { x: 0, y: 1, z: 0 };

Deno.test("M02 primitives record 12 (oriented box), 16 (circle) and 68 (capsule) segments", () => {
  const draw = createDebugDraw({ enabled: true });
  const frame = draw.buffers.frame;
  draw.orientedBox(origin, one, identity, "accent");
  assertEquals(frame.segmentCount, 12);
  draw.circle(origin, up, 1);
  assertEquals(frame.segmentCount, 12 + 16);
  draw.capsule(origin, identity, 0.3, 1.8, "#00ff00");
  assertEquals(frame.segmentCount, 12 + 16 + 68);
  assertEquals(frame.segmentColors[0], "accent");
  assertEquals(frame.segmentColors[12], undefined);
  assertEquals(frame.segmentColors[12 + 16 + 67], "#00ff00");
});

Deno.test("a disabled debug draw records none of the M02 primitives", () => {
  const draw = createDebugDraw({ enabled: false });
  draw.orientedBox(origin, one, identity);
  draw.circle(origin, up, 1);
  draw.capsule(origin, identity, 0.3, 1.8);
  assertEquals(draw.buffers.frame.segmentCount, 0);
  assertEquals(draw.buffers.tick.segmentCount, 0);
});

Deno.test("M02 primitives that do not fit are dropped whole and log TAE1304", () => {
  const logs = captureLogs();
  try {
    const draw = createDebugDraw({ enabled: true });
    const frame = draw.buffers.frame;
    const fill = (left: number) => {
      draw.clear("frame");
      for (let i = 0; i < DEBUG_DRAW_SEGMENT_CAPACITY - left; i++) draw.line(origin, one);
    };
    fill(11);
    draw.orientedBox(origin, one, identity); // needs 12
    assertEquals(frame.segmentCount, DEBUG_DRAW_SEGMENT_CAPACITY - 11);
    fill(15);
    draw.circle(origin, up, 1); // needs 16
    assertEquals(frame.segmentCount, DEBUG_DRAW_SEGMENT_CAPACITY - 15);
    fill(67);
    draw.capsule(origin, identity, 0.3, 1.8); // needs 68
    assertEquals(frame.segmentCount, DEBUG_DRAW_SEGMENT_CAPACITY - 67);
    fill(68);
    draw.capsule(origin, identity, 0.3, 1.8); // fits exactly
    assertEquals(frame.segmentCount, DEBUG_DRAW_SEGMENT_CAPACITY);
    assertEquals(logs.records.filter((record) => record.code === "TAE1304").length, 1);
  } finally {
    logs.dispose();
  }
});
