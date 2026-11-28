import { assert, assertEquals } from "@std/assert";
import { styleVectorOf } from "../post/style_vector_fixture.ts";
import { createSkyParams, skyParamsFromVector } from "../sky/sky_params.ts";
import { depthOf, opsOf, recordingThree, recordOf } from "./post/recording_tsl.ts";
import { SkyNode } from "./sky_node.ts";
import { CLOUD_PHASE_SLOT } from "./tick_phases.ts";
import type { Color, Scene } from "./three_types.ts";

/** A scene that counts every backgroundNode assignment. */
function countingScene() {
  let node: unknown = null;
  const scene = {
    background: { r: 0, g: 0, b: 0 } as Color,
    assignments: 0,
    get backgroundNode() {
      return node;
    },
    set backgroundNode(value: unknown) {
      scene.assignments++;
      node = value;
    },
  };
  return scene;
}

Deno.test("sky node: set once; style changes only write uniforms; rebuilt only for a new octave count", () => {
  const { three } = recordingThree();
  const scene = countingScene();
  const sky = new SkyNode(three, scene as unknown as Scene);
  sky.setOctaves(3);
  assertEquals(scene.assignments, 1);
  // A Diorama → Storybook sweep of style values writes uniforms only.
  for (const id of ["diorama", "storybook", "diorama"] as const) {
    sky.apply(skyParamsFromVector(styleVectorOf(id), 0, createSkyParams()));
    sky.setOctaves(3);
  }
  assertEquals(scene.assignments, 1);
  sky.setOctaves(1); // a Quality switch to low
  assertEquals(scene.assignments, 2);
});

Deno.test("sky node: the horizon is the clear color; clouds and time come from uniforms", () => {
  const { three } = recordingThree();
  const scene = countingScene();
  const sky = new SkyNode(three, scene as unknown as Scene);
  sky.setOctaves(2);
  const params = skyParamsFromVector(styleVectorOf("storybook"), 0, createSkyParams());
  sky.apply(params);
  assertEquals(scene.background.r, params.horizon.r);
  assertEquals(sky.uniforms.screenSpace.value, 1);
  const ops = opsOf(scene.backgroundNode);
  assert(ops.has("mx_fractal_noise_float"));
  assert(ops.has("screenUV") && ops.has("positionWorldDirection"));
  assert(!ops.has("time"), "no wall clock (U6)");
  assert(depthOf(scene.backgroundNode, "uniform") > 0);
  // The octave count is a build-time constant of the noise call.
  let octaves: unknown;
  const visit = (value: unknown) => {
    const record = recordOf(value);
    if (record === undefined || octaves !== undefined) return;
    if (record.op === "mx_fractal_noise_float") octaves = record.args[1];
    record.args.forEach(visit);
  };
  visit(scene.backgroundNode);
  assertEquals(octaves, 2);
});

Deno.test("sky node: the clouds scroll by the integrated offset uniform, not tickTime · speed", () => {
  const { three } = recordingThree();
  const scene = countingScene();
  const sky = new SkyNode(three, scene as unknown as Scene);
  sky.setOctaves(2);
  const ops = opsOf(scene.backgroundNode);
  assert(!ops.has("tickTime"), "no product of Tick time and a transitioned speed");
  const reachable = new Set<unknown>();
  const stack: unknown[] = [scene.backgroundNode];
  while (stack.length > 0) {
    const value = stack.pop();
    const record = recordOf(value);
    if (record === undefined || reachable.has(value)) continue;
    reachable.add(value);
    stack.push(...record.args);
  }
  assert(reachable.has(sky.uniforms.cloudOffset), "the graph reads the cloud offset uniform");
  const frame = new Float64Array(16);
  frame[CLOUD_PHASE_SLOT] = 12.5;
  sky.applyPhases(frame);
  assertEquals(sky.uniforms.cloudOffset.value, 12.5);
});
