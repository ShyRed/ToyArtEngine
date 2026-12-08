/**
 * The toon water material (REN-17, M13 contract §10.1): an unlit, transparent node material drawn
 * after opaque geometry, depth write off, no shadows.
 *
 * ```text
 * vertex   y += waveHeight · ½ (sin 2π(φx + s) + sin 2π(φz − 0.7 s))       φ periodic on 1024 m
 * depth    = viewZ(surface) − viewZ(scene depth behind it)                   (m along the view ray)
 * band     = clamp(floor(depth / bandDepth), 0, bands − 1); base = mix(shallow, deep, band / (bands − 1))
 * foam     = depth < foamWidth · (lines drifting toward the shore, broken by periodic noise)
 * rim      = step(0.7, fresnel) · rimStrength (foam colour);  sky = fresnel · reflection (high only)
 * opacity  = mix(shallow, deep opacity, band / (bands − 1)), 1 under foam
 * ```
 *
 * Every Component value is a uniform (no rebuild on a change). Time is the shared
 * `toyart_tickTime` uniform (U6). The CPU references are in `water_params.ts`.
 *
 * @module
 */

import { periodicNoise, periodicPhaseOfCycles } from "../backend/materials/periodic.ts";
import type {
  Color,
  MeshBasicNodeMaterial,
  Tsl,
  TslInput,
  TslNode,
  TslUniform,
} from "../backend/three_types.ts";
import {
  FOAM_LINE_SPEED,
  WATER_OPACITY,
  WATER_RIM_STRENGTH,
  waveCyclesPerTile,
} from "./water_params.ts";

/** The TSL members the water graph uses beyond the shared `Tsl` (three 0.187 `TSL`). */
export interface WaterTsl extends Tsl {
  viewportDepthTexture(): TslNode;
  perspectiveDepthToViewZ(depth: TslInput, near: TslInput, far: TslInput): TslNode;
  readonly cameraNear: TslNode;
  readonly cameraFar: TslNode;
  readonly modelWorldMatrix: TslNode;
}

/** The uniforms of one water surface (written from its `water` Component). */
export interface WaterUniforms {
  readonly shallowColor: TslUniform<Color>;
  readonly deepColor: TslUniform<Color>;
  readonly foamColor: TslUniform<Color>;
  /** The sky colour the Fresnel reflection mixes in (the backend's horizon). */
  readonly skyColor: TslUniform<Color>;
  readonly depthBands: TslUniform<number>;
  readonly bandDepth: TslUniform<number>;
  readonly foamWidth: TslUniform<number>;
  readonly waveHeight: TslUniform<number>;
  /** Whole waves per 1024 m tile ({@link waveCyclesPerTile}). */
  readonly waveCycles: TslUniform<number>;
  /** `waveSpeed / waveLength`: cycles per second. */
  readonly waveDrift: TslUniform<number>;
  /** 0, or the reflection strength on `high`. */
  readonly reflection: TslUniform<number>;
}

/** The `water` fields the uniforms follow. */
export interface WaterFields {
  readonly shallowColor: string;
  readonly deepColor: string;
  readonly foamColor: string;
  readonly depthBands: number;
  readonly bandDepth: number;
  readonly foamWidth: number;
  readonly waveHeight: number;
  readonly waveLength: number;
  readonly waveSpeed: number;
}

/** Creates the uniforms (white colours, the Component defaults are written by {@link writeWaterUniforms}). */
export function createWaterUniforms(
  tsl: Tsl,
  newColor: () => Color,
): WaterUniforms {
  const color = () => tsl.uniform(newColor());
  return {
    shallowColor: color(),
    deepColor: color(),
    foamColor: color(),
    skyColor: color(),
    depthBands: tsl.uniform(3),
    bandDepth: tsl.uniform(1.5),
    foamWidth: tsl.uniform(0.5),
    waveHeight: tsl.uniform(0),
    waveCycles: tsl.uniform(waveCyclesPerTile(6)),
    waveDrift: tsl.uniform(0),
    reflection: tsl.uniform(0),
  };
}

/** Writes a `water` Component into the uniforms (`.value` only). */
export function writeWaterUniforms(u: WaterUniforms, water: WaterFields): void {
  u.shallowColor.value.setStyle(water.shallowColor);
  u.deepColor.value.setStyle(water.deepColor);
  u.foamColor.value.setStyle(water.foamColor);
  u.depthBands.value = water.depthBands;
  u.bandDepth.value = water.bandDepth;
  u.foamWidth.value = water.foamWidth;
  u.waveHeight.value = water.waveHeight;
  u.waveCycles.value = waveCyclesPerTile(water.waveLength);
  u.waveDrift.value = water.waveSpeed / water.waveLength;
}

/**
 * Assigns the water graph to a basic node material and sets its draw state. `ambient` (since M21,
 * §5.2) multiplies the colour: the environment probe's hue (`probeTintNode`), null = none.
 */
export function buildWaterMaterial(
  tsl: WaterTsl,
  material: MeshBasicNodeMaterial,
  u: WaterUniforms,
  tickTime: TslNode,
  ambient: TslNode | null = null,
): void {
  const { dot, floor, fract, max, mix, normalize, pow, smoothstep, step, vec3, vec4 } = tsl;
  const twoPi = 2 * Math.PI;

  // Vertex: two crossing waves, periodic on the tile (render-space x, z of the undisplaced vertex).
  const world = tsl.modelWorldMatrix.mul(vec4(tsl.positionGeometry, 1)).xyz;
  const phase = periodicPhaseOfCycles(tsl, world, u.waveCycles);
  const drift = tickTime.mul(u.waveDrift);
  const wave = tsl.sin(phase.x.add(drift).mul(twoPi))
    .add(tsl.sin(phase.y.sub(drift.mul(0.7)).mul(twoPi)))
    .mul(u.waveHeight).mul(0.5);
  material.positionNode = tsl.positionLocal.add(vec3(0, wave, 0));

  // Fragment: water depth along the view ray from the scene depth behind the surface.
  const sceneZ = tsl.perspectiveDepthToViewZ(
    tsl.viewportDepthTexture().x,
    tsl.cameraNear,
    tsl.cameraFar,
  );
  const depth = max(tsl.positionView.z.sub(sceneZ), 0);
  const lastBand = max(u.depthBands.sub(1), 1);
  const band = floor(depth.div(u.bandDepth)).clamp(0, u.depthBands.sub(1));
  const t = band.div(lastBand);
  let color = mix(u.shallowColor, u.deepColor, t);

  const width = max(u.foamWidth, 1e-3);
  const breakup = periodicNoise(tsl, tsl.positionWorld, 0.5).mul(0.25);
  const lines = step(
    0.55,
    fract(depth.div(width).mul(2).sub(tickTime.mul(FOAM_LINE_SPEED)).add(breakup)),
  );
  const edge = step(depth, width.mul(0.35));
  const foam = step(depth, width).mul(max(lines, edge)).mul(step(1e-4, u.foamWidth));

  const view = normalize(tsl.positionView).negate();
  const fresnel = pow(dot(tsl.normalView, view).clamp(0, 1).oneMinus(), 3);
  color = mix(color, u.skyColor, fresnel.mul(u.reflection));
  color = mix(color, u.foamColor, step(0.7, fresnel).mul(WATER_RIM_STRENGTH));
  color = mix(color, u.foamColor, foam);
  if (ambient !== null) color = color.mul(ambient); // M21 §5.2: the probe's hue

  material.colorNode = color;
  material.opacityNode = max(
    mix(WATER_OPACITY.shallow, WATER_OPACITY.deep, smoothstep(0, 1, t)),
    foam,
  );
  material.transparent = true;
  material.depthWrite = false;
}
