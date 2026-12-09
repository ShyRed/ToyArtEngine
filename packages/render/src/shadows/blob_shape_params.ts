/**
 * Shaped blob shadows and contact-AO decals (REN-37; M21 contract §8.2): the pure math the
 * instanced blob mesh uses on the CPU (shape, size, squash, AO alpha) and the CPU mirror of its
 * shader falloff. Allocation-free.
 *
 * Every blob and contact-AO decal is one instance of a unit quad. Its per-instance `shape`
 * attribute is `(kind, aspect, softness)`:
 *
 * - `kind`: {@link BLOB_KIND_ROUND} (a disc or an oval: the quad is scaled per axis) or
 *   {@link BLOB_KIND_CAPSULE} (a stadium along the quad's local X).
 * - `aspect`: width over depth of the quad (≥ 1, the long side is local X).
 * - `softness`: 0 keeps the M03 blob falloff (full inside 20 % of the radius), 1 fades from the
 *   centre (contact-AO decals).
 *
 * @module
 */

/** Round blobs: discs and ovals (the quad is scaled per axis). */
export const BLOB_KIND_ROUND = 0;
/** Capsule blobs: a stadium along the quad's local X. */
export const BLOB_KIND_CAPSULE = 1;
/** `shape: "auto"` draws an oval above this footprint aspect, else a disc (§8.2). */
export const OVAL_ASPECT = 1.3;
/** A contact-AO decal's radius over the prop's rest-pose footprint radius (§8.2). */
export const CONTACT_AO_RADIUS_SCALE = 1.2;
/** Inner edge of the M03 blob falloff, as a fraction of the radius (full shadow inside it). */
export const BLOB_INNER_EDGE = 0.2;
/** Squash spread: a body squashed to height 0 widens its blob by this fraction (TUNED). */
export const SQUASH_SPREAD = 0.5;

/** The `contactShadow.shape` values. */
export type ContactShadowShape = "auto" | "disc" | "capsule" | "oval";

/** One instance's shape and size (refilled, never allocated per Frame). */
export interface BlobShape {
  /** {@link BLOB_KIND_ROUND} or {@link BLOB_KIND_CAPSULE}. */
  kind: number;
  /** Half size along the quad's local X (the long side), metres. */
  radiusX: number;
  /** Half size along the quad's local Z, metres. */
  radiusZ: number;
  /** radiusX / radiusZ (≥ 1). */
  aspect: number;
  /** True when the long side is the footprint's Z (the quad turns by 90°). */
  alongZ: boolean;
}

/**
 * What {@link blobShape} sizes a blob from (a reusable record: a call that is not inlined would box
 * these doubles as arguments, an allocation per blob per Frame; M21 I7).
 */
export interface BlobShapeInput {
  /** `lighting.blobShadow.radiusScale`. */
  radiusScale: number;
  /** Footprint × `contactShadow.scale`, metres. */
  footprintX: number;
  footprintZ: number;
  /** Height of the body's base above the ground, metres. */
  heightAboveGround: number;
  /** The feel pose's scale. */
  feelX: number;
  feelY: number;
  feelZ: number;
}

/** A fresh shape input (setup only). */
export function createBlobShapeInput(): BlobShapeInput {
  return {
    radiusScale: 0,
    footprintX: 0,
    footprintZ: 0,
    heightAboveGround: 0,
    feelX: 1,
    feelY: 1,
    feelZ: 1,
  };
}

/** A fresh shape (setup only). */
export function createBlobShape(): BlobShape {
  return { kind: BLOB_KIND_ROUND, radiusX: 0, radiusZ: 0, aspect: 1, alongZ: false };
}

/** The footprint aspect (long side over short side, ≥ 1; 1 for an empty footprint). */
export function footprintAspect(footprintX: number, footprintZ: number): number {
  const long = Math.max(footprintX, footprintZ);
  const short = Math.min(footprintX, footprintZ);
  return short > 0 ? long / short : 1;
}

/** What a `shape` draws for a footprint: `auto` is an oval above {@link OVAL_ASPECT}, else a disc. */
export function resolveBlobShape(
  shape: ContactShadowShape,
  footprintX: number,
  footprintZ: number,
): "disc" | "capsule" | "oval" {
  if (shape !== "auto") return shape;
  return footprintAspect(footprintX, footprintZ) > OVAL_ASPECT ? "oval" : "disc";
}

/**
 * The squash of a feel pose: `max(0, 1 − scaleY)` (0 at rest or stretched, up to 1 when flat).
 * The blob's horizontal size is multiplied by `1 + SQUASH_SPREAD · squash` (§8.2).
 */
export function blobSquash(feelScaleY: number): number {
  return Math.min(1, Math.max(0, 1 - feelScaleY));
}

/**
 * A blob's shape (§8.2): the footprint (`× contactShadow.scale`) times the feel pose's horizontal
 * scale and `1 + squash`, grown with the height like the M03 blob. A `disc` uses the larger side
 * on both axes (M03 behaviour); `oval` and `capsule` keep the footprint's proportions.
 */
export function blobShape(
  shape: "disc" | "capsule" | "oval",
  input: Readonly<BlobShapeInput>,
  out: BlobShape,
): BlobShape {
  // `blobRadius(radiusScale, side, 0, height) × (1 + SQUASH_SPREAD × blobSquash(feelY))` per side,
  // written out: this runs per blob per Frame, and V8 boxes the double arguments of calls it does
  // not inline (M21 I7). The tests check it against blobRadius and blobSquash.
  const squash = Math.min(1, Math.max(0, 1 - input.feelY));
  const scale = input.radiusScale * (1 + 0.1 * Math.max(input.heightAboveGround, 0)) *
    (1 + SQUASH_SPREAD * squash);
  const x = Math.abs(input.footprintX * input.feelX) * scale;
  const z = Math.abs(input.footprintZ * input.feelZ) * scale;
  if (shape === "disc") {
    const radius = Math.max(x, z);
    out.kind = BLOB_KIND_ROUND;
    out.radiusX = radius;
    out.radiusZ = radius;
    out.aspect = 1;
    out.alongZ = false;
    return out;
  }
  out.kind = shape === "capsule" ? BLOB_KIND_CAPSULE : BLOB_KIND_ROUND;
  out.alongZ = z > x;
  out.radiusX = out.alongZ ? z : x;
  out.radiusZ = out.alongZ ? x : z;
  out.aspect = out.radiusZ > 0 ? out.radiusX / out.radiusZ : 1;
  return out;
}

/**
 * A contact-AO decal's shape (§8.2): the rest-pose footprint × `contactShadow.scale` ×
 * {@link CONTACT_AO_RADIUS_SCALE}, as an oval (or a disc for a square footprint).
 */
export function contactAoShape(footprintX: number, footprintZ: number, out: BlobShape): BlobShape {
  const x = (Math.abs(footprintX) / 2) * CONTACT_AO_RADIUS_SCALE;
  const z = (Math.abs(footprintZ) / 2) * CONTACT_AO_RADIUS_SCALE;
  out.kind = BLOB_KIND_ROUND;
  out.alongZ = z > x;
  out.radiusX = Math.max(x, z);
  out.radiusZ = Math.min(x, z);
  out.aspect = out.radiusZ > 0 ? out.radiusX / out.radiusZ : 1;
  return out;
}

/** A contact-AO decal's alpha: `contactShadow.aoStrength × lighting.shadows.aoStrength`, 0–1. */
export function contactAoAlpha(aoStrength: number, styleAoStrength: number): number {
  return Math.min(1, Math.max(0, aoStrength * styleAoStrength));
}

/** True when an Entity draws a contact-AO decal: `ao` on, and no dynamic body (§8.2 note). */
export function drawsContactAo(ao: boolean, rigidBodyKind: string | undefined): boolean {
  return ao && rigidBodyKind !== "dynamic";
}

function smoothstep(low: number, high: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - low) / (high - low)));
  return t * t * (3 - 2 * t);
}

/**
 * CPU mirror of the shader falloff at quad point `(px, pz)` in `[-1, 1]²` (local X is the long
 * side): the distance to the shape in radius units, then `1 − smoothstep(inner, 1, d)` with
 * `inner = 0.2 · (1 − softness)`. A round shape with softness 0 equals the M03 disc falloff.
 */
export function blobShapeFalloff(
  kind: number,
  aspect: number,
  softness: number,
  px: number,
  pz: number,
): number {
  let distance: number;
  if (kind === BLOB_KIND_CAPSULE) {
    // In units of the short radius: the segment runs ±(aspect − 1) along X.
    const qx = Math.max(Math.abs(px * aspect) - (aspect - 1), 0);
    distance = Math.hypot(qx, pz);
  } else {
    distance = Math.hypot(px, pz);
  }
  const inner = BLOB_INNER_EDGE * (1 - Math.min(1, Math.max(0, softness)));
  return 1 - smoothstep(inner, 1, distance);
}
