/**
 * PERF-05 allocation gate for the environment probe (M21 contract §5.2): `shProbe`,
 * `shShaderCoefficients`, `shIrradiance` and the regeneration trigger's input read allocate
 * nothing per Frame. Runs only under `deno task test:alloc` (`--expose-gc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { styleVectorOf } from "../../materials/style_state_fixture.ts";
import { createSkyParams, skyParamsFromVector } from "../../sky/sky_params.ts";
import {
  ENVIRONMENT_INPUT_FLOATS,
  environmentInputs,
  environmentInputsMoved,
} from "./env_trigger.ts";
import { SH_PROBE_FLOATS, shIrradiance, shProbe, shShaderCoefficients } from "./sh_probe.ts";

Deno.test({
  name: "the SH probe and the environment trigger inputs do not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const diorama = styleVectorOf("diorama");
    const storybook = styleVectorOf("storybook");
    const sky = createSkyParams();
    const params = { sky, fogColor: sky.fogColor, skyAmount: 0 };
    const probe = new Float32Array(SH_PROBE_FLOATS);
    const shader = new Float32Array(SH_PROBE_FLOATS);
    const inputs = new Float64Array(ENVIRONMENT_INPUT_FLOATS);
    const previous = new Float64Array(ENVIRONMENT_INPUT_FLOATS);
    const up = { x: 0, y: 1, z: 0 };
    const irradiance = { r: 0, g: 0, b: 0 };
    let flip = false;
    await assertNoAllocation({
      label: "probe, shader coefficients, irradiance and trigger inputs",
      warmUp: 2_000,
      iteration: () => {
        flip = !flip;
        skyParamsFromVector(flip ? diorama : storybook, 0, sky);
        params.skyAmount = sky.skyAmount;
        shProbe(params, probe);
        shShaderCoefficients(probe, shader);
        shIrradiance(probe, up, irradiance);
        environmentInputs(flip ? diorama : storybook, sky.sunDirection, inputs);
        environmentInputsMoved(inputs, previous);
        previous.set(inputs);
      },
    });
  },
});
