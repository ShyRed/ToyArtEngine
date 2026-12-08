/**
 * Sky uniforms from the Frame's Style Vector (M03 contract §7.5), plus CPU mirrors of the gradient
 * math for tests. Pure and allocation-free per call.
 *
 * ```text
 * world  = mix(mix(horizon, ground, smoothstep(0, −0.3, dirY)), zenith, smoothstep(0, 0.6, dirY))
 * screen = mix(horizon, zenith, smoothstep(0.15, 0.95, 1 − screenUV.y))     screenUV.y = 0 at the TOP
 * sky    = mix(world, screen, w(sky.screenSpace)) + sun disc; clouds mixed on top
 * sky    = mix(sky, fogColor, fog.skyAmount · horizonFactor)       M21 §6.1, `sky_haze.ts`
 * ```
 *
 * The sun direction is relative to the Used Camera's yaw, like `lighting.key.space` "camera".
 *
 * @module
 */

import { degToRad, type Vec3 } from "@toyart/core";
import {
  channelOffsets,
  createLinearRgb,
  type LinearRgb,
  readLinearRgb,
  readWeight,
  smoothstep,
} from "../post/style_vector_reads.ts";

/** Everything the sky node reads per Frame. */
export interface SkyParams {
  readonly zenith: LinearRgb;
  readonly horizon: LinearRgb;
  readonly ground: LinearRgb;
  /** w(sky.screenSpace): 0 = world-direction gradient, 1 = screen-space gradient. */
  screenSpace: number;
  /** Linear sun color × intensity × w(sky.sun.enabled). */
  readonly sunColor: LinearRgb;
  /** cos(sizeDeg): the disc's outer edge. */
  sunCosOuter: number;
  /** cos(0.8 · sizeDeg): the disc's full-intensity core. */
  sunCosInner: number;
  /** Unit world direction toward the sun. */
  readonly sunDirection: Vec3;
  cloudCoverage: number;
  cloudScale: number;
  cloudSpeed: number;
  readonly cloudColor: LinearRgb;
  /** Since M21 (§6.1): the fog colour the sky hazes toward at the horizon (`sky_haze.ts`). */
  readonly fogColor: LinearRgb;
  /** Since M21 (§6.1): `fog.skyAmount` clamped to 0..1. */
  skyAmount: number;
}

const OFFSETS = channelOffsets({
  zenith: "sky.zenith",
  horizon: "sky.horizon",
  ground: "sky.ground",
  screenSpace: "sky.screenSpace",
  sunEnabled: "sky.sun.enabled",
  sunColor: "sky.sun.color",
  sunSize: "sky.sun.sizeDeg",
  sunIntensity: "sky.sun.intensity",
  sunAzimuth: "sky.sun.azimuthDeg",
  sunElevation: "sky.sun.elevationDeg",
  coverage: "sky.clouds.coverage",
  scale: "sky.clouds.scale",
  speed: "sky.clouds.speed",
  cloudColor: "sky.clouds.color",
  fogColor: "fog.color",
  skyAmount: "fog.skyAmount",
});

/** Fresh parameters (setup only). */
export function createSkyParams(): SkyParams {
  return {
    zenith: createLinearRgb(0.5, 0.7, 1),
    horizon: createLinearRgb(0.8, 0.9, 1),
    ground: createLinearRgb(0.5, 0.5, 0.5),
    screenSpace: 0,
    sunColor: createLinearRgb(),
    sunCosOuter: 1,
    sunCosInner: 1,
    sunDirection: { x: 0, y: 1, z: 0 },
    cloudCoverage: 0,
    cloudScale: 25,
    cloudSpeed: 0,
    cloudColor: createLinearRgb(1, 1, 1),
    fogColor: createLinearRgb(1, 1, 1),
    skyAmount: 0,
  };
}

/** Fills `out` from the Frame's Style Vector and the Used Camera's yaw. Allocation-free. */
export function skyParamsFromVector(
  vector: Readonly<Float64Array>,
  cameraYawDeg: number,
  out: SkyParams,
): SkyParams {
  readLinearRgb(vector, OFFSETS.zenith, out.zenith);
  readLinearRgb(vector, OFFSETS.horizon, out.horizon);
  readLinearRgb(vector, OFFSETS.ground, out.ground);
  out.screenSpace = readWeight(vector, OFFSETS.screenSpace);
  const sun = readWeight(vector, OFFSETS.sunEnabled) * Math.max(vector[OFFSETS.sunIntensity], 0);
  readLinearRgb(vector, OFFSETS.sunColor, out.sunColor);
  out.sunColor.r *= sun;
  out.sunColor.g *= sun;
  out.sunColor.b *= sun;
  const size = Math.max(vector[OFFSETS.sunSize], 1e-3);
  out.sunCosOuter = Math.cos(degToRad(size));
  out.sunCosInner = Math.cos(degToRad(0.8 * size));
  sunDirection(
    out.sunDirection,
    vector[OFFSETS.sunAzimuth],
    vector[OFFSETS.sunElevation],
    cameraYawDeg,
  );
  out.cloudCoverage = Math.max(vector[OFFSETS.coverage], 0);
  out.cloudScale = Math.max(vector[OFFSETS.scale], 1e-3);
  out.cloudSpeed = vector[OFFSETS.speed];
  readLinearRgb(vector, OFFSETS.cloudColor, out.cloudColor);
  readLinearRgb(vector, OFFSETS.fogColor, out.fogColor);
  out.skyAmount = readWeight(vector, OFFSETS.skyAmount);
  return out;
}

/**
 * Unit vector toward the sun: elevation above the horizon, azimuth from the camera's backward
 * direction toward its left (the key light's convention, principles.md §4), relative to
 * `cameraYawDeg`. Azimuth 180° puts the sun straight ahead of the camera.
 */
export function sunDirection(
  out: Vec3,
  azimuthDeg: number,
  elevationDeg: number,
  cameraYawDeg: number,
): Vec3 {
  const yaw = degToRad(cameraYawDeg);
  const azimuth = degToRad(azimuthDeg);
  const elevation = degToRad(elevationDeg);
  const backward = Math.cos(azimuth);
  const left = Math.sin(azimuth);
  const horizontal = Math.cos(elevation);
  out.x = (backward * Math.sin(yaw) - left * Math.cos(yaw)) * horizontal;
  out.y = Math.sin(elevation);
  out.z = (backward * Math.cos(yaw) + left * Math.sin(yaw)) * horizontal;
  return out;
}

/** Zenith weight of the screen-space gradient at screen y (0 = top): 1 at the top. */
export function screenGradientZenithWeight(screenY: number): number {
  return smoothstep(0.15, 0.95, 1 - screenY);
}

/** The world-direction gradient for a view direction's y (CPU mirror), into `out`. */
export function worldGradient(
  params: Readonly<SkyParams>,
  dirY: number,
  out: LinearRgb,
): LinearRgb {
  const toGround = smoothstep(0, -0.3, dirY);
  const toZenith = smoothstep(0, 0.6, dirY);
  const { horizon, ground, zenith } = params;
  const r = horizon.r + (ground.r - horizon.r) * toGround;
  const g = horizon.g + (ground.g - horizon.g) * toGround;
  const b = horizon.b + (ground.b - horizon.b) * toGround;
  out.r = r + (zenith.r - r) * toZenith;
  out.g = g + (zenith.g - g) * toZenith;
  out.b = b + (zenith.b - b) * toZenith;
  return out;
}

/** The screen-space gradient at screen y (0 = top; CPU mirror), into `out`. */
export function screenGradient(
  params: Readonly<SkyParams>,
  screenY: number,
  out: LinearRgb,
): LinearRgb {
  const t = screenGradientZenithWeight(screenY);
  out.r = params.horizon.r + (params.zenith.r - params.horizon.r) * t;
  out.g = params.horizon.g + (params.zenith.g - params.horizon.g) * t;
  out.b = params.horizon.b + (params.zenith.b - params.horizon.b) * t;
  return out;
}

/** Sun disc intensity (0..1) for a view direction (CPU mirror). */
export function sunDisc(params: Readonly<SkyParams>, direction: Readonly<Vec3>): number {
  const sun = params.sunDirection;
  const cosAngle = direction.x * sun.x + direction.y * sun.y + direction.z * sun.z;
  return smoothstep(params.sunCosOuter, params.sunCosInner, cosAngle);
}
