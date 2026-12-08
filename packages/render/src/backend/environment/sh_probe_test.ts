import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createLinearRgb } from "../../post/style_vector_reads.ts";
import { createSkyParams, type SkyParams } from "../../sky/sky_params.ts";
import {
  SH_PROBE_FLOATS,
  SH_SHADER_SCALE,
  shIrradiance,
  shProbe,
  type ShProbeParams,
  shShaderCoefficients,
} from "./sh_probe.ts";

function uniformSky(value: number): SkyParams {
  const sky = createSkyParams();
  for (const color of [sky.zenith, sky.horizon, sky.ground]) {
    color.r = value;
    color.g = value;
    color.b = value;
  }
  return sky;
}

function params(sky: SkyParams, skyAmount = 0, fog = 0): ShProbeParams {
  return { sky, fogColor: createLinearRgb(fog, fog, fog), skyAmount };
}

const UP = { x: 0, y: 1, z: 0 };
const DOWN = { x: 0, y: -1, z: 0 };
const SIDE = { x: 1, y: 0, z: 0 };

Deno.test("a uniform sky of radiance L gives irradiance π·L in every direction", () => {
  const probe = shProbe(params(uniformSky(0.5)), new Float32Array(SH_PROBE_FLOATS));
  assertAlmostEquals(probe[0], 0.5 * 0.282095 * 4 * Math.PI, 1e-4);
  for (const n of [UP, DOWN, SIDE]) {
    const e = shIrradiance(probe, n, createLinearRgb());
    assertAlmostEquals(e.r, Math.PI * 0.5, 0.02, JSON.stringify(n));
    assertAlmostEquals(e.g, e.r, 1e-6);
  }
});

Deno.test("a bright zenith over a dark ground lights upward normals more", () => {
  const sky = uniformSky(0);
  sky.zenith.r = sky.zenith.g = sky.zenith.b = 1;
  sky.ground.b = 0.4; // a blue-ish ground bounce only
  const probe = shProbe(params(sky), new Float32Array(SH_PROBE_FLOATS));
  const up = shIrradiance(probe, UP, createLinearRgb());
  const down = shIrradiance(probe, DOWN, createLinearRgb());
  assert(up.r > 2 * down.r, `${up.r} vs ${down.r}`);
  assert(down.b > down.r, "the ground's colour reaches downward normals");
});

Deno.test("the sky haze mixes the fog colour in toward the horizon", () => {
  const sky = uniformSky(0.2);
  const clear = shProbe(params(sky, 0, 1), new Float32Array(SH_PROBE_FLOATS));
  const hazy = shProbe(params(sky, 1, 1), new Float32Array(SH_PROBE_FLOATS));
  const side = (probe: Float32Array) => shIrradiance(probe, SIDE, createLinearRgb()).r;
  assert(side(hazy) > side(clear) + 0.1, `${side(hazy)} vs ${side(clear)}`);
});

Deno.test("the sun adds its colour × solid angle along its direction", () => {
  const sky = uniformSky(0);
  sky.sunColor.r = 100;
  sky.sunCosOuter = Math.cos((3 * Math.PI) / 180);
  sky.sunCosInner = Math.cos((2.4 * Math.PI) / 180);
  sky.sunDirection.x = 0;
  sky.sunDirection.y = 1;
  sky.sunDirection.z = 0;
  const probe = shProbe(params(sky), new Float32Array(SH_PROBE_FLOATS));
  const up = shIrradiance(probe, UP, createLinearRgb());
  const cosSize = (sky.sunCosOuter + sky.sunCosInner) / 2;
  const expected = 100 * 2 * Math.PI * (1 - cosSize); // E = L·Ω·cos 0 for a small source
  // L2 truncation smears a point light: within 20 % straight under it, ~0 opposite.
  assertAlmostEquals(up.r, expected, expected * 0.2);
  assertEquals(up.g, 0);
  assert(shIrradiance(probe, DOWN, createLinearRgb()).r < expected * 0.15);
});

Deno.test("shader coefficients evaluate the same irradiance as the CPU mirror", () => {
  const sky = uniformSky(0.3);
  sky.zenith.r = 0.9;
  const probe = shProbe(params(sky), new Float32Array(SH_PROBE_FLOATS));
  const shader = shShaderCoefficients(probe, new Float32Array(SH_PROBE_FLOATS));
  const n = { x: 0.6, y: 0.64, z: 0.48 };
  const poly = (c: number) =>
    shader[c] + shader[3 + c] * n.y + shader[6 + c] * n.z + shader[9 + c] * n.x +
    shader[12 + c] * n.x * n.y + shader[15 + c] * n.y * n.z +
    shader[18 + c] * (3 * n.z * n.z - 1) + shader[21 + c] * n.x * n.z +
    shader[24 + c] * (n.x * n.x - n.y * n.y);
  const e = shIrradiance(probe, n, createLinearRgb());
  // The shader polynomial gives E(n)/π (SH_SHADER_SCALE).
  assertAlmostEquals(poly(0), e.r * SH_SHADER_SCALE, 1e-5);
  assertAlmostEquals(poly(1), e.g * SH_SHADER_SCALE, 1e-5);
});

Deno.test("the probe is deterministic", () => {
  const sky = uniformSky(0.4);
  const a = shProbe(params(sky, 0.3, 0.8), new Float32Array(SH_PROBE_FLOATS));
  const b = shProbe(params(sky, 0.3, 0.8), new Float32Array(SH_PROBE_FLOATS).fill(7));
  assertEquals([...a], [...b]);
});
