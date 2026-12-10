/**
 * `renderer.environment` (REN-33; M21 contract §5.2, ADR 0124): the image-based light of one
 * backend, driven once per drawn Frame before the main render.
 *
 * 1. **Probe.** `shProbe` integrates the Frame's resolved sky, sun, ground and haze
 *    (`FrameStyle.sky`) into {@link EnvironmentLight.probe}; its premultiplied form goes into the
 *    shared probe uniforms (`SH_SHADER_SCALE` = `1/π`, so `environment.intensity` 1 matches a hemisphere light of
 *    intensity 1 under the same sky).
 * 2. **Weights.** `diffuseWeight = lighting.environment.intensity × weight` and
 *    `reflectionWeight = lighting.environment.reflection × weight` (0 until a map exists, or after
 *    a failed regeneration).
 * 3. **Map.** `EnvironmentTrigger` decides; a regeneration renders the sky-only cube
 *    (`env_cube.ts`) and PMREMs it into the one persistent target (`env_pmrem.ts`). A failure
 *    warns TAE2021 once and leaves the probe-only light.
 *
 * Allocation-free per Frame (a regeneration allocates inside three.js only).
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { ENVIRONMENT_PROBE_FLOATS } from "../../environment.ts";
import { channelOffsets } from "../../post/style_vector_reads.ts";
import type { QualitySettings } from "../../quality.ts";
import type { SkyParams } from "../../sky/sky_params.ts";
import { visualFidelityErrors } from "../../visual_fidelity_errors.ts";
import type { RenderClock } from "../render_time.ts";
import type { SkyUniforms } from "../sky_node.ts";
import type { ThreeModule, WebGPURenderer } from "../three_types.ts";
import { enterRenderKind, leaveRenderKind } from "../passes/render_pass_counter.ts";
import { EnvironmentCube } from "./env_cube.ts";
import { EnvironmentPmrem } from "./env_pmrem.ts";
import { ENVIRONMENT_INPUT_FLOATS, environmentInputs, EnvironmentTrigger } from "./env_trigger.ts";
import { type EnvironmentUniforms, environmentUniformsOf } from "./environment_uniforms.ts";
import { SH_PROBE_FLOATS, shProbe, type ShProbeParams, shShaderCoefficients } from "./sh_probe.ts";

const OFFSETS = channelOffsets({
  intensity: "lighting.environment.intensity",
  reflection: "lighting.environment.reflection",
});

const log = getLogger("render");

/** What the environment light reads from the backend. */
export interface EnvironmentLightContext {
  readonly three: ThreeModule;
  readonly renderer: WebGPURenderer;
  readonly clock: RenderClock;
  readonly sky: SkyUniforms;
  /** The Frame's sky parameters (`FrameStyle.sky`, filled by `refreshSky`). */
  readonly skyParams: Readonly<SkyParams>;
  /**
   * Fills `skyParams` and the `sky` uniforms from the uploaded style and the camera
   * (`FrameStyle.applySky`), first thing in every {@link EnvironmentLight.beforeDraw}. Only a
   * drawn Frame reaches `FrameStyle.apply`; without this a held or Level warm-up Frame rendered
   * the map from the last drawn Frame's sky (before the first one, the default sky) and kept that
   * sky as the trigger's reference. Absent: `skyParams` are filled by the caller.
   */
  readonly refreshSky?: () => void;
}

/** The environment light of one backend (see the module doc). */
export class EnvironmentLight {
  weight = 1;
  readonly probe = new Float32Array(ENVIRONMENT_PROBE_FLOATS);
  readonly stats: { regenerations: number; lastRegenerationMs: number; version: number } = {
    regenerations: 0,
    lastRegenerationMs: 0,
    version: 0,
  };
  readonly #renderer: WebGPURenderer;
  readonly #clock: RenderClock;
  readonly #refreshSky: (() => void) | undefined;
  readonly #uniforms: EnvironmentUniforms;
  readonly #cube: EnvironmentCube;
  readonly #pmrem: EnvironmentPmrem;
  readonly #trigger = new EnvironmentTrigger();
  readonly #inputs = new Float64Array(ENVIRONMENT_INPUT_FLOATS);
  readonly #shader = new Float32Array(SH_PROBE_FLOATS);
  readonly #probeParams: { -readonly [K in keyof ShProbeParams]: ShProbeParams[K] };
  #mapSize = 0;
  #hasMap = false;
  #warned = false;

  constructor(context: EnvironmentLightContext, settings: QualitySettings) {
    this.#renderer = context.renderer;
    this.#clock = context.clock;
    this.#refreshSky = context.refreshSky;
    this.#uniforms = environmentUniformsOf(context.three);
    this.#cube = new EnvironmentCube(context.three, context.sky);
    this.#pmrem = new EnvironmentPmrem(context.three, context.renderer, this.#uniforms.pmrem);
    this.#probeParams = {
      sky: context.skyParams,
      fogColor: context.skyParams.fogColor,
      skyAmount: 0,
    };
    this.applyQuality(settings);
  }

  /** Face size of the environment cube, px. */
  get mapSize(): number {
    return this.#mapSize;
  }

  /** Forces a regeneration at the next Frame. */
  invalidate(): void {
    this.#trigger.invalidate();
  }

  /** A Quality switch: the cube's size and clouds; regenerates at the next Frame. */
  applyQuality(settings: QualitySettings): void {
    this.#mapSize = settings.environmentMapSize;
    this.#cube.applyQuality({
      mapSize: settings.environmentMapSize,
      octaves: settings.skyCloudOctaves,
      clouds: settings.environmentReflections === "full",
    });
    this.#trigger.invalidate();
  }

  /**
   * Once per Frame before the main render, and in held and Level warm-up Frames: the sky of this
   * Frame first, then the probe, the map trigger and the weights.
   */
  beforeDraw(vector: Readonly<Float64Array>): void {
    this.#refreshSky?.();
    this.#applyProbe(vector);
    environmentInputs(vector, this.#probeParams.sky.sunDirection, this.#inputs);
    if (this.#trigger.check(this.#inputs, this.#clock.nowS, this.#clock.frozen)) this.#regenerate();
    this.#applyReflection(vector);
  }

  /**
   * A deterministic capture's view (§16): the probe and both weights from the capture's own sky
   * and style (alpha 1, snapped camera), without the map trigger, which regular Frames run.
   */
  applyView(vector: Readonly<Float64Array>): void {
    this.#applyProbe(vector);
    this.#applyReflection(vector);
  }

  dispose(): void {
    this.#cube.dispose();
    this.#pmrem.dispose();
    this.#uniforms.reflectionWeight.value = 0;
    this.#uniforms.diffuseWeight.value = 0;
  }

  /** Step 1 and the diffuse weight of step 2. */
  #applyProbe(vector: Readonly<Float64Array>): void {
    const uniforms = this.#uniforms;
    const params = this.#probeParams;
    params.skyAmount = params.sky.skyAmount;
    shProbe(params, this.probe);
    shShaderCoefficients(this.probe, this.#shader);
    const shader = this.#shader;
    for (let i = 0; i < uniforms.sh.length; i++) {
      uniforms.sh[i].value.set(shader[i * 3], shader[i * 3 + 1], shader[i * 3 + 2]);
    }
    const weight = Number.isFinite(this.weight) && this.weight > 0 ? this.weight : 0;
    uniforms.diffuseWeight.value = Math.max(vector[OFFSETS.intensity], 0) * weight;
  }

  /** The reflection weight of step 2 (0 without a map). */
  #applyReflection(vector: Readonly<Float64Array>): void {
    const weight = Number.isFinite(this.weight) && this.weight > 0 ? this.weight : 0;
    this.#uniforms.reflectionWeight.value = this.#hasMap
      ? Math.max(vector[OFFSETS.reflection], 0) * weight
      : 0;
  }

  #regenerate(): void {
    const start = performance.now();
    // M24 §4.2: the PMREM filter renders three's own box mesh; its draws are environment draws.
    enterRenderKind(this.#renderer, "environment");
    try {
      this.#cube.render(this.#renderer);
      const cube = this.#cube.texture;
      if (cube === null) return;
      this.#pmrem.filter(cube);
      this.#hasMap = true;
    } catch (error) {
      this.#hasMap = false;
      if (!this.#warned) {
        this.#warned = true;
        log.warn(visualFidelityErrors.environmentRegenerationFailed({ reason: String(error) }));
      }
      return;
    } finally {
      leaveRenderKind(this.#renderer);
    }
    this.stats.lastRegenerationMs = performance.now() - start;
    this.stats.regenerations++;
    this.stats.version++;
  }
}
