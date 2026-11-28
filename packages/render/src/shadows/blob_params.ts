/**
 * Blob shadow math (REN-11, M03 contract §7.4): which Entities get one, its radius and opacity from
 * the object's footprint and its height above the ground, and the `low` alpha clamp. Pure.
 *
 * @module
 */

import type { ReadabilityRole } from "../components/readability.ts";

/** Most `CameraPhysics.groundBelow` casts the blob shadows make per Frame (round-robin). */
export const MAX_GROUND_CASTS_PER_FRAME = 8;
/** How far below an object's base the ground is searched, meters. */
export const GROUND_SEARCH_DISTANCE_M = 50;
/** Height above the ground at which a blob has faded out completely, meters (TUNED). */
export const BLOB_FADE_HEIGHT_M = 3;
/** The blob disc sits this far above the ground so it never z-fights it, meters. */
export const BLOB_LIFT_M = 0.01;

/** True when an Entity's blob shadow is on: `auto` = every role except environment. */
export function blobShadowEnabled(
  role: ReadabilityRole,
  blobShadow: "auto" | "on" | "off",
): boolean {
  if (blobShadow === "auto") return role !== "environment";
  return blobShadow === "on";
}

/**
 * Blob radius: `radiusScale × max(size.x · scale.x, size.z · scale.z) × (1 + 0.1 · h)` (footprint
 * width, so 0.6 puts the contact ring just outside the feet). `heightAboveGround` is clamped at 0.
 */
export function blobRadius(
  radiusScale: number,
  footprintX: number,
  footprintZ: number,
  heightAboveGround: number,
): number {
  return radiusScale * Math.max(footprintX, footprintZ) *
    (1 + 0.1 * Math.max(heightAboveGround, 0));
}

function smoothstep(low: number, high: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

/** Blob opacity before the radial falloff: `opacity × (1 − smoothstep(0, 3, h))`. */
export function blobOpacity(opacity: number, heightAboveGround: number): number {
  return opacity * (1 - smoothstep(0, BLOB_FADE_HEIGHT_M, Math.max(heightAboveGround, 0)));
}

/** The radial falloff inside the unit disc: `smoothstep(0.5, 0.1, distance from the center)` (uv units). */
export function blobFalloff(distanceFromCenter: number): number {
  // smoothstep with reversed edges: 1 at the center, 0 at the rim.
  return 1 - smoothstep(0.1, 0.5, distanceFromCenter);
}

/**
 * The largest blob alpha a Quality Preset allows: on `low` (no `floor` MRT, so nothing bounds blob
 * plus shadow later) `1 − minBrightness`, which keeps the result at or above `minBrightness` × the
 * lit color for any ink; otherwise 1 (the AO stage's floor bounds it).
 */
export function blobAlphaCap(hasFloorChannel: boolean, minBrightness: number): number {
  return hasFloorChannel ? 1 : Math.max(0, 1 - minBrightness);
}
