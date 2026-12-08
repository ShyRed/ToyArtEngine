/**
 * The sky (REN-21; M03 contract §7.5): one `scene.backgroundNode`, set once per renderer and
 * rebuilt only on Quality switches (which change the cloud octave count). Every style value is a
 * uniform written from `sky/sky_params.ts`; `scene.background` stays the horizon color for clears.
 *
 * ```text
 * world  = mix(mix(horizon, ground, smoothstep(0, 0.3, −dirY)), zenith, smoothstep(0, 0.6, dirY))
 * screen = mix(horizon, zenith, smoothstep(0.15, 0.95, 1 − screenUV.y))      y = 0 at the top
 * sky    = mix(world, screen, w(sky.screenSpace)) + sunColor · smoothstep(cos(size), cos(0.8 size), dir·sun)
 * clouds = smoothstep(1 − cov, 1 − cov + 0.15, fbm(dir.xz / max(dirY, 0.05) / scale + cloudOffset))
 * sky    = mix(sky, cloudColor, clouds · step(0.0001, cov))
 * haze   = mix(1 − smoothstep(0, 0.5, |dirY|), 1 − smoothstep(0.15, 0.95, 1 − screenUV.y), w(screen))
 * sky    = mix(sky, fogColor, skyAmount · haze)                   M21 §6.1 (`sky/sky_haze.ts`)
 * ```
 *
 * `cloudOffset` is the cloud scroll integrated per Tick from `sky.clouds.speed` (`tick_phases.ts`), so
 * a speed transition never jumps the clouds; it equals `tickTime · speed` while the speed is
 * constant (U6). The sky does not use the fog node; since M21 it hazes toward the fog colour by
 * `fog.skyAmount` (uniforms).
 *
 * @module
 */

import { SKY_HAZE_BAND } from "../sky/sky_haze.ts";
import type { SkyParams } from "../sky/sky_params.ts";
import { CLOUD_PHASE_SLOT } from "./tick_phases.ts";
import type { Color, Scene, ThreeModule, Vector3 } from "./three_types.ts";
import type { PostNode, PostTsl, PostUniform } from "./three_types_post.ts";

/** The sky's uniforms (one set per backend). */
export interface SkyUniforms {
  readonly zenith: PostUniform<Color>;
  readonly horizon: PostUniform<Color>;
  readonly ground: PostUniform<Color>;
  readonly screenSpace: PostUniform<number>;
  readonly sunColor: PostUniform<Color>;
  readonly sunCosOuter: PostUniform<number>;
  readonly sunCosInner: PostUniform<number>;
  readonly sunDirection: PostUniform<Vector3>;
  readonly cloudCoverage: PostUniform<number>;
  readonly cloudScale: PostUniform<number>;
  /** The integrated cloud scroll (noise units), written every Frame from the Tick phases. */
  readonly cloudOffset: PostUniform<number>;
  readonly cloudColor: PostUniform<Color>;
  /** Since M21 (§6.1): the fog colour the sky hazes toward at the horizon. */
  readonly fogColor: PostUniform<Color>;
  /** Since M21 (§6.1): `fog.skyAmount` (0 = the sky ignores fog). */
  readonly skyAmount: PostUniform<number>;
}

/** Builds the sky graph for a cloud octave count (build-time; Quality Preset only). */
export function buildSkyNode(
  tsl: PostTsl,
  u: SkyUniforms,
  octaves: number,
): PostNode {
  const dir = tsl.positionWorldDirection;
  const dirY = dir.y;
  const towardGround = tsl.mix(u.horizon, u.ground, tsl.smoothstep(0, 0.3, dirY.negate()));
  const world = tsl.mix(towardGround, u.zenith, tsl.smoothstep(0, 0.6, dirY));
  const screen = tsl.mix(
    u.horizon,
    u.zenith,
    tsl.smoothstep(0.15, 0.95, tsl.screenUV.y.oneMinus()),
  );
  const base = tsl.mix(world, screen, u.screenSpace);
  const sun = tsl.smoothstep(u.sunCosOuter, u.sunCosInner, tsl.dot(dir, u.sunDirection));
  const lit = base.add(u.sunColor.mul(sun));
  const cloudUv = dir.xz.div(tsl.max(dirY, 0.05)).div(u.cloudScale).add(u.cloudOffset);
  const noise = tsl.mx_fractal_noise_float(tsl.vec3(cloudUv, 0), octaves, 2, 0.5).mul(0.5).add(0.5);
  const edge = u.cloudCoverage.oneMinus();
  const clouds = tsl.smoothstep(edge, edge.add(0.15), noise).mul(tsl.step(0.0001, u.cloudCoverage));
  const clouded = tsl.mix(lit, u.cloudColor, clouds);
  // M21 §6.1 (sky_haze.ts): the fog's haze reaches into the sky toward the horizon.
  const worldHaze = tsl.smoothstep(0, SKY_HAZE_BAND, tsl.abs(dirY)).oneMinus();
  const screenHaze = tsl.smoothstep(0.15, 0.95, tsl.screenUV.y.oneMinus()).oneMinus();
  const haze = tsl.mix(worldHaze, screenHaze, u.screenSpace).mul(u.skyAmount);
  return tsl.vec4(tsl.mix(clouded, u.fogColor, haze), 1);
}

/** The sky of one backend: its uniforms and the one background node. */
export class SkyNode {
  readonly uniforms: SkyUniforms;
  readonly #tsl: PostTsl;
  readonly #scene: Scene;
  #octaves = -1;

  constructor(three: ThreeModule, scene: Scene) {
    const tsl = three.TSL as unknown as PostTsl;
    this.#tsl = tsl;
    this.#scene = scene;
    const color = (name: string) =>
      tsl.uniform(new three.Color("#ffffff")).setName(`toyart_sky_${name}`);
    const number = (name: string, value: number) =>
      tsl.uniform(value).setName(`toyart_sky_${name}`);
    this.uniforms = {
      zenith: color("zenith"),
      horizon: color("horizon"),
      ground: color("ground"),
      screenSpace: number("screenSpace", 0),
      sunColor: color("sunColor"),
      sunCosOuter: number("sunCosOuter", 1),
      sunCosInner: number("sunCosInner", 1),
      sunDirection: tsl.uniform(new three.Vector3(0, 1, 0)).setName("toyart_sky_sunDirection"),
      cloudCoverage: number("cloudCoverage", 0),
      cloudScale: number("cloudScale", 25),
      cloudOffset: number("cloudOffset", 0),
      cloudColor: color("cloudColor"),
      fogColor: color("fogColor"),
      skyAmount: number("skyAmount", 0),
    };
  }

  /**
   * Sets `scene.backgroundNode` for this cloud octave count. A no-op when the count is unchanged,
   * so only the first call and Quality switches (which change octaves) build a new node.
   */
  setOctaves(octaves: number): void {
    if (octaves === this.#octaves) return;
    this.#octaves = octaves;
    this.#scene.backgroundNode = buildSkyNode(this.#tsl, this.uniforms, octaves);
  }

  /** Writes this Frame's sky parameters (`.value` only) and the horizon clear color. */
  apply(params: Readonly<SkyParams>): void {
    const u = this.uniforms;
    setColor(u.zenith.value, params.zenith);
    setColor(u.horizon.value, params.horizon);
    setColor(u.ground.value, params.ground);
    u.screenSpace.value = params.screenSpace;
    setColor(u.sunColor.value, params.sunColor);
    u.sunCosOuter.value = params.sunCosOuter;
    u.sunCosInner.value = params.sunCosInner;
    u.sunDirection.value.x = params.sunDirection.x;
    u.sunDirection.value.y = params.sunDirection.y;
    u.sunDirection.value.z = params.sunDirection.z;
    u.cloudCoverage.value = params.cloudCoverage;
    u.cloudScale.value = params.cloudScale;
    setColor(u.cloudColor.value, params.cloudColor);
    setColor(u.fogColor.value, params.fogColor);
    u.skyAmount.value = params.skyAmount;
    const background = this.#scene.background;
    if (background !== null) setColor(background, params.horizon);
  }

  /** Every Frame: the cloud scroll of the Frame's integrated phases (`TickPhases.frame`). */
  applyPhases(frame: Readonly<Float64Array>): void {
    this.uniforms.cloudOffset.value = frame[CLOUD_PHASE_SLOT];
  }
}

function setColor(
  target: Color,
  source: { readonly r: number; readonly g: number; readonly b: number },
) {
  target.r = source.r;
  target.g = source.g;
  target.b = source.b;
}
