/**
 * `renderer.environment` (M21 contract §5.2) against a recording three.js: the probe and weights
 * every Frame, regenerations on start / `invalidate()` / a Quality switch / a moved light (at most
 * every 0.5 s), probe-only light and one TAE2021 warning when a regeneration fails.
 *
 * @module
 */

import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { styleChannel } from "@toyart/style";
import { qualitySettings } from "../../quality.ts";
import { styleVectorOf } from "../../materials/style_state_fixture.ts";
import { createSkyParams, skyParamsFromVector } from "../../sky/sky_params.ts";
import { recordingThree } from "../post/recording_tsl.ts";
import { RenderClock } from "../render_time.ts";
import { SkyNode } from "../sky_node.ts";
import type { Scene, ThreeModule, WebGPURenderer } from "../three_types.ts";
import { EnvironmentLight } from "./environment_light.ts";
import { environmentUniformsOf } from "./environment_uniforms.ts";

const INTENSITY = styleChannel("lighting.environment.intensity");
const REFLECTION = styleChannel("lighting.environment.reflection");

class Vector3 {
  constructor(public x = 0, public y = 0, public z = 0) {}
  set(x: number, y: number, z: number) {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
}

class Target {
  readonly texture = { name: "", isPMREMTexture: false, mipmaps: [] as unknown[] };
  constructor(readonly width: number) {}
  dispose() {}
}

/** A recording three.js with the members the environment light constructs. */
function environmentThree(options: { failing?: boolean } = {}) {
  const { three } = recordingThree();
  const counts = { cubeRenders: 0, filters: 0 };
  const module = {
    ...(three as unknown as Record<string, unknown>),
    Vector3,
    HalfFloatType: 1016,
    LinearMipmapLinearFilter: 1008,
    Scene: class {
      name = "";
      backgroundNode: unknown = null;
    },
    CubeRenderTarget: Target,
    CubeCamera: class {
      update() {
        counts.cubeRenders++;
        if (options.failing) throw new Error("device busy");
      }
    },
    PMREMGenerator: class {
      fromCubemap(_cube: unknown, target: unknown) {
        counts.filters++;
        return target;
      }
      dispose() {}
    },
  } as unknown as ThreeModule;
  return { three: module, counts };
}

function setup(options: { failing?: boolean } = {}) {
  const { three, counts } = environmentThree(options);
  const sky = new SkyNode(three, { backgroundNode: null } as unknown as Scene);
  const skyParams = createSkyParams();
  const vector = styleVectorOf("diorama");
  skyParamsFromVector(vector, 0, skyParams);
  const clock = new RenderClock();
  const light = new EnvironmentLight({
    three,
    renderer: {} as WebGPURenderer,
    clock,
    sky: sky.uniforms,
    skyParams,
  }, qualitySettings("high"));
  return { three, counts, light, vector, skyParams, clock };
}

Deno.test("environment: probe and weights every Frame; the first Frame regenerates", () => {
  const { three, counts, light, vector } = setup();
  light.beforeDraw(vector);
  assertEquals(counts.cubeRenders, 1);
  assertEquals(counts.filters, 1);
  assertEquals(light.stats.version, 1);
  assert(light.probe[0] > 0, "the sky has radiance");
  const uniforms = environmentUniformsOf(three);
  assertEquals(uniforms.diffuseWeight.value, vector[INTENSITY]);
  assertEquals(uniforms.reflectionWeight.value, vector[REFLECTION]);
  assertNotEquals(uniforms.reflectionWeight.value, 0);
  light.weight = 0; // Negative Control negctl-environment-off
  light.beforeDraw(vector);
  assertEquals(uniforms.diffuseWeight.value, 0);
  assertEquals(uniforms.reflectionWeight.value, 0);
  assertEquals(counts.cubeRenders, 1, "the weight never regenerates");
});

Deno.test("environment: a NaN or infinite weight draws as weight 0, never NaN", () => {
  const { three, light, vector } = setup();
  const uniforms = environmentUniformsOf(three);
  for (const weight of [Number.NaN, Number.POSITIVE_INFINITY, -1]) {
    light.weight = weight;
    light.beforeDraw(vector);
    assertEquals(uniforms.diffuseWeight.value, 0, `weight ${weight}`);
    assertEquals(uniforms.reflectionWeight.value, 0, `weight ${weight}`);
  }
});

Deno.test("environment: invalidate and Quality switches regenerate; an unchanged style does not", () => {
  const { counts, light, vector } = setup();
  light.beforeDraw(vector);
  light.beforeDraw(vector);
  assertEquals(counts.cubeRenders, 1);
  light.invalidate();
  light.beforeDraw(vector);
  assertEquals(counts.cubeRenders, 2);
  light.applyQuality(qualitySettings("low"));
  assertEquals(light.mapSize, qualitySettings("low").environmentMapSize);
  light.beforeDraw(vector);
  assertEquals(counts.cubeRenders, 3);
  assertEquals(light.stats.regenerations, 3);
});

Deno.test("environment: a moved light regenerates at most every 0.5 s of render time", () => {
  const { counts, light, vector, skyParams, clock } = setup();
  light.beforeDraw(vector);
  const storybook = styleVectorOf("storybook");
  skyParamsFromVector(storybook, 0, skyParams);
  clock.advance(0.1);
  light.beforeDraw(storybook);
  assertEquals(counts.cubeRenders, 1, "too soon");
  clock.advance(0.7);
  light.beforeDraw(storybook);
  assertEquals(counts.cubeRenders, 2);
});

Deno.test("environment: a Frame that never drew renders the map from its own sky (M24 §4.3)", () => {
  // A Level warm-up Frame: no drawn Frame has filled the sky yet, so the parameters are the
  // defaults (sun straight up). `refreshSky` fills them from the Frame's style first, so the map
  // and the trigger's reference are this sky, and the first drawn Frame regenerates nothing.
  const { three } = environmentThree();
  const counts = { cubeRenders: 0 };
  const sky = new SkyNode(three, { backgroundNode: null } as unknown as Scene);
  const skyParams = createSkyParams();
  const vector = styleVectorOf("storybook");
  const clock = new RenderClock();
  let refreshed = 0;
  const light = new EnvironmentLight({
    three: {
      ...(three as unknown as Record<string, unknown>),
      CubeCamera: class {
        update() {
          counts.cubeRenders++;
        }
      },
    } as unknown as ThreeModule,
    renderer: {} as WebGPURenderer,
    clock,
    sky: sky.uniforms,
    skyParams,
    refreshSky() {
      refreshed++;
      skyParamsFromVector(vector, 0, skyParams);
    },
  }, qualitySettings("low"));
  light.beforeDraw(vector);
  assertEquals(refreshed, 1);
  assertEquals(counts.cubeRenders, 1);
  assertEquals(
    skyParams.sunDirection,
    skyParamsFromVector(vector, 0, createSkyParams()).sunDirection,
  );
  clock.advance(5); // well past the 0.5 s interval: only a moved light could regenerate now
  skyParamsFromVector(vector, 0, skyParams); // the first drawn Frame's `FrameStyle.apply`
  light.beforeDraw(vector);
  assertEquals(counts.cubeRenders, 1, "the first drawn Frame's sky is the map's sky");
});

Deno.test("environment: a capture's view sets the probe and weights but never regenerates (§16)", () => {
  const { three, counts, light, vector, skyParams } = setup();
  light.beforeDraw(vector);
  const probe = [...light.probe];
  const storybook = styleVectorOf("storybook");
  skyParamsFromVector(storybook, 0, skyParams); // the capture's own sky and style
  light.applyView(storybook);
  assertNotEquals([...light.probe], probe, "the probe follows the capture's sky");
  const uniforms = environmentUniformsOf(three);
  assertEquals(uniforms.diffuseWeight.value, storybook[INTENSITY]);
  assertEquals(uniforms.reflectionWeight.value, storybook[REFLECTION]);
  light.invalidate();
  light.applyView(storybook);
  assertEquals(counts.cubeRenders, 1, "the map stays with the regular Frames");
});

Deno.test("environment: a failed regeneration warns TAE2021 once and keeps the probe only", () => {
  const { three, light, vector } = setup({ failing: true });
  const logs = captureLogs();
  try {
    light.beforeDraw(vector);
    light.invalidate();
    light.beforeDraw(vector);
  } finally {
    logs.dispose();
  }
  assertEquals(logs.records.filter((entry) => entry.code === "TAE2021").length, 1);
  assertEquals(environmentUniformsOf(three).reflectionWeight.value, 0);
  assert(environmentUniformsOf(three).diffuseWeight.value > 0);
  assertEquals(light.stats.regenerations, 0);
});
