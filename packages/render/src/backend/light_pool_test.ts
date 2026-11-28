/**
 * The light pool (M03 contract §7.7, invariant U8): a fixed light count per Quality Preset,
 * spawning and despawning `light` Entities never adds or removes a light, the nearest Entities of
 * each kind take the slots and unused slots go dark.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { createSimulation, type Entity, vec3 } from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { qualitySettings } from "../quality.ts";
import { createRenderPlugin } from "../render_plugin.ts";
import { ColorResolver } from "./color_resolver.ts";
import { LightPool } from "./light_pool.ts";
import type { SyncFrame } from "./render_sync_types.ts";
import { StyleUniforms } from "./style_uniforms.ts";
import { recordingThree } from "./three_stand_in.ts";

function setup(level: "low" | "medium" | "high") {
  const simulation = createSimulation({
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
  });
  const world = simulation.world;
  const { three, recorder } = recordingThree();
  const scene = new three.Scene();
  const quality = qualitySettings(level);
  const pool = new LightPool(
    three,
    world,
    scene,
    new ColorResolver(),
    quality.maxLocalLights,
    quality.maxSpotLights,
  );
  pool.start();
  const uniforms = new StyleUniforms(three);
  const style = world.resource("style");
  uniforms.upload(style, 1);
  const frame: SyncFrame = {
    style,
    uniforms,
    alpha: 1,
    tick: 0,
    origin: vec3.create(),
    aim: vec3.create(),
    cameraYawDeg: 0,
    visibleHalfExtent: 10,
  };
  const spawnLight = (x: number, kind: "point" | "spot" = "point"): Entity =>
    world.spawn({ transform: { position: { x, y: 2, z: 0 } }, light: { kind, intensity: 5 } });
  return { world, pool, frame, recorder, spawnLight };
}

Deno.test("the pool holds exactly the Quality Preset's point and spot lights", () => {
  for (const [level, points, spots] of [["low", 1, 0], ["medium", 4, 1], ["high", 8, 2]] as const) {
    const { pool } = setup(level);
    assertEquals([pool.points.length, pool.spots.length], [points, spots], level);
  }
});

Deno.test("spawning and despawning 20 light Entities changes no light count and adds no light", () => {
  const { world, pool, frame, recorder, spawnLight } = setup("high");
  pool.assign(frame);
  recorder.armed = true;
  const lights = Array.from({ length: 20 }, (_, i) => spawnLight(i));
  pool.assign(frame);
  for (const light of lights) world.despawn(light);
  pool.assign(frame);
  recorder.armed = false;
  assertEquals(pool.lightCount, 10);
  assertEquals(recorder.events.filter((event) => /^new |add\(\)|remove|dispose/.test(event)), []);
});

Deno.test("the nearest light Entities take the slots; unused slots get intensity 0", () => {
  const { pool, frame, spawnLight } = setup("medium");
  for (const x of [30, 2, 9, 1, 50, 4]) spawnLight(x);
  spawnLight(3, "spot");
  pool.assign(frame);
  const xs = pool.points.map((light) => light.position.x).sort((a, b) => a - b);
  assertEquals(xs, [1, 2, 4, 9]);
  for (const light of pool.points) assertEquals(light.intensity, 5);
  assertAlmostEquals(pool.spots[0].position.x, 3, 1e-12);
  assertEquals(pool.spots[0].intensity, 5);
});

Deno.test("without Entities every slot is dark; a kind without slots on low is not drawn", () => {
  const { pool, frame, spawnLight } = setup("low");
  pool.assign(frame);
  assertEquals(pool.points[0].intensity, 0);
  spawnLight(1, "spot");
  pool.assign(frame);
  assertEquals(pool.spots.length, 0);
  assertEquals(pool.points[0].intensity, 0, "a spot never takes a point slot");
});

Deno.test("resize recreates the pool only when asked (a Quality switch)", () => {
  const { pool } = setup("high");
  pool.resize(1, 0);
  assertEquals(pool.lightCount, 1);
});
