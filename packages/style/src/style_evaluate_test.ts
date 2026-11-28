/**
 * `style.evaluate` in a real Simulation (U4, STY-07): Style Zones driven by the anchor, the
 * TAE4007/TAE4008/TAE4012 warnings, events, determinism and `step(n)` chunking.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { captureLogs, definePlugin, defineSystem, type LogRecord } from "@toyart/core";
import { dioramaPreset } from "./presets/diorama.ts";
import type { StylePreset } from "./style_preset.ts";
import { styleTestSimulation } from "./style_test_simulation.ts";
import { styleChannel } from "./vector/style_layout.ts";

const key = styleChannel("lighting.key.intensity");
const D_KEY = dioramaPreset.lighting.key.intensity;
const layers = { meadowWarm: { lighting: { key: { intensity: 4.2 } } } };

function withLogs(run: (records: readonly LogRecord[]) => void): void {
  const logs = captureLogs();
  try {
    run(logs.records);
  } finally {
    logs.dispose();
  }
}

Deno.test("an anchor walking through a zone ramps its weight with the falloff", () => {
  const { simulation, style } = styleTestSimulation({ layers });
  const world = simulation.world;
  world.spawn({
    transform: { position: { x: 20, y: 0, z: 0 } },
    styleZone: { shape: "box", size: { x: 16, y: 10, z: 16 }, falloff: 4, style: "meadowWarm" },
  });
  const player = world.spawn({ transform: { position: { x: 0, y: 0, z: 0 } }, styleAnchor: {} });
  const weights: number[] = [];
  for (const x of [0, 12, 13, 14, 16, 20, 30]) {
    player.transform.position.x = x;
    simulation.step(1);
    const zone = style.layers().find((layer) => layer.kind === "zone")!;
    weights.push(zone.weight);
    assertAlmostEquals(style.vector[key], D_KEY + (4.2 - D_KEY) * zone.weight, 1e-12);
  }
  assertEquals(weights[0], 0);
  assertEquals(weights[1], 0, "on the border");
  assert(weights[2] > 0 && weights[2] < weights[3] && weights[3] < 1, String(weights));
  assertEquals([weights[4], weights[5], weights[6]], [1, 1, 0]);
  assertEquals(style.layers()[0].priority, 100);
});

Deno.test("zones accept a Style Preset id; zone priority orders zones; despawn removes the layer", () => {
  const { simulation, style } = styleTestSimulation({ layers });
  const world = simulation.world;
  const big = { shape: "box", size: { x: 100, y: 100, z: 100 }, falloff: 0 } as const;
  world.spawn({ transform: {}, styleZone: { ...big, style: "storybook", priority: 5 } });
  const warm = world.spawn({ transform: {}, styleZone: { ...big, style: "meadowWarm" } });
  world.spawn({ transform: {}, styleAnchor: {} });
  simulation.step(1);
  assertEquals(style.vector[styleChannel("shading.mode=toon")], 1, "the preset zone draws on top");
  assertEquals(style.layers().map((layer) => layer.priority), [100, 105]);
  world.despawn(warm);
  simulation.step(1);
  assertEquals(style.layers().length, 1);
});

Deno.test("TAE4008: zones without an anchor, several anchors, a non-root anchor (once per cause)", () => {
  withLogs((records) => {
    const { simulation, style } = styleTestSimulation({ layers });
    const world = simulation.world;
    world.spawn({ transform: {}, styleZone: { style: "meadowWarm", falloff: 0 } });
    simulation.step(3);
    assertEquals(style.vector[key], D_KEY, "no anchor: weight 0");
    const first = world.spawn({ transform: {}, styleAnchor: {} });
    const second = world.spawn({ transform: {}, styleAnchor: {} });
    simulation.step(3);
    assertEquals(style.vector[key], 4.2, "several: the first in query order drives zones");
    world.despawn(first);
    world.despawn(second);
    const parent = world.spawn({ transform: {} });
    world.spawn({ transform: {}, parent: { entity: parent.id }, styleAnchor: {} });
    simulation.step(3);
    assertEquals(style.vector[key], D_KEY, "a non-root anchor counts as none");
    const causes = records.filter((r) => r.code === "TAE4008").map((r) => r.message);
    assertEquals(causes.length, 3, causes.join("\n"));
    assert(causes[0].includes("no Entity has styleAnchor"));
    assert(causes[1].includes("Several"));
    assert(causes[2].includes("not a root"));
  });
});

Deno.test("TAE4007 for an unknown zone style, TAE4012 for a zone with another projection (warn once per Entity)", () => {
  withLogs((records) => {
    const ortho = { ...structuredClone(dioramaPreset), id: "ortho" } as StylePreset;
    ortho.camera.projection = "nearOrtho";
    const { simulation, style } = styleTestSimulation({ layers, presets: [ortho] });
    const world = simulation.world;
    world.spawn({ transform: {}, styleZone: { style: "meadowWarn", falloff: 0 } });
    world.spawn({ transform: {}, styleZone: { style: "ortho", falloff: 0 } });
    world.spawn({ transform: {}, styleAnchor: {} });
    simulation.step(5);
    assertEquals(records.filter((r) => r.code === "TAE4007").length, 1);
    assertEquals(records.filter((r) => r.code === "TAE4012").length, 1);
    assertEquals(style.preset.camera.projection, "perspective");
    assertEquals(style.vector[key], D_KEY, "neither zone contributes");
  });
});

Deno.test("a zone is checked against the projection every Tick: set() to another projection stops it", () => {
  withLogs((records) => {
    const ortho = { ...structuredClone(dioramaPreset), id: "ortho" } as StylePreset;
    ortho.camera.projection = "nearOrtho";
    const { simulation, style } = styleTestSimulation({ presets: [ortho] });
    const world = simulation.world;
    const zone = { transform: {}, styleZone: { style: "storybook", falloff: 0 } };
    world.spawn(zone);
    world.spawn({ transform: {}, styleAnchor: {} });
    simulation.step(1);
    const toon = styleChannel("shading.mode=toon");
    assertEquals(style.vector[toon], 1, "the zone applies on the perspective base");
    style.set({ blend: { ortho: 1 } });
    simulation.step(1);
    assertEquals(style.vector[toon], 0, "the existing zone stops contributing");
    world.spawn(structuredClone(zone));
    simulation.step(1);
    assertEquals(style.vector[toon], 0, "a new identical zone behaves the same");
    assertEquals(records.filter((r) => r.code === "TAE4012").length, 2, "once per Entity");
    style.set("diorama");
    simulation.step(1);
    assertEquals(style.vector[toon], 1, "back on perspective, both zones apply again");
  });
});

Deno.test("finished transitions are emitted as styleTransitionFinished in their Tick", () => {
  const seen: unknown[] = [];
  const reader = definePlugin({
    name: "reader",
    systems: {
      read: defineSystem({
        phase: "postTick",
        after: ["styleEvaluate"],
        reads: ["styleTransitionFinished"],
        run(_world, ctx) {
          for (const event of ctx.events.read("styleTransitionFinished")) seen.push({ ...event });
        },
      }),
    },
  });
  const { simulation, style } = styleTestSimulation({}, { plugins: [reader] });
  const transition = style.transition("storybook", { durationS: 0.5 });
  simulation.step(29);
  assertEquals(seen, []);
  simulation.step(1);
  assertEquals(seen, [{ id: transition.id, kind: "transition", layer: "" }]);
});

Deno.test("determinism: same calls give identical vectors per Tick, whatever the step(n) chunking", () => {
  function run(chunks: readonly number[]): number[][] {
    const { simulation, style } = styleTestSimulation({ layers });
    const world = simulation.world;
    world.spawn({
      transform: { position: { x: 5, y: 0, z: 0 } },
      styleZone: { style: "meadowWarm" },
    });
    const player = world.spawn({ transform: {}, styleAnchor: {} });
    style.transition("storybook", { durationS: 1, ease: "easeOutBack" });
    style.push({ post: { grain: 0 } }, { blendIn: { durationS: 0.4 } });
    const vectors: number[][] = [];
    let tick = 0;
    for (const chunk of chunks) {
      for (let i = 0; i < chunk; i++) {
        player.transform.position.x = tick * 0.2;
        simulation.step(1);
        tick++;
        vectors.push(Array.from(style.vector));
      }
    }
    return vectors;
  }
  const a = run([90]);
  const b = run([1, 7, 30, 2, 50]);
  assertEquals(a.length, 90);
  assertEquals(a, b);
});
