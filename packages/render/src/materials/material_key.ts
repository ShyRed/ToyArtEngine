/**
 * Toy material cache keys (M03 contract §6.5, invariant U7): materials are keyed by references,
 * never by resolved values, so palette changes and blends are uniform writes. Pure.
 *
 * @module
 */

import type { ColorRef } from "@toyart/core";
import type { MaterialFamilyId } from "@toyart/style";

/** gameplay = character, player, interactive, collectible, hazard. */
export type RoleClass = "gameplay" | "environment";

/** The graph kind of a toy material (§6.1). */
export type ToyMaterialKind =
  | "solid"
  | "cutoutFront"
  | "cutoutEdge"
  | "particleSolid"
  | "particlePaper"
  | "particleEmissive";

/** Everything a toy material is keyed by. */
export interface MaterialKeyParts {
  /** The Material Family. */
  readonly family: MaterialFamilyId;
  /** The color as authored: a Palette Slot name or a hex color. */
  readonly colorRef: ColorRef;
  /** "gameplay" for character, player, interactive, collectible and hazard; else "environment". */
  readonly roleClass: RoleClass;
  /** The Parallax Layer 0..5, or -1 for none. */
  readonly parallaxLayer: number;
  /** `styleOverride.rimScale`, quantized to 0.05. */
  readonly rimScale: number;
  /** Which toy graph the material uses. */
  readonly kind: ToyMaterialKind;
}

/** The rim scale step of the material key. */
const RIM_SCALE_STEP = 0.05;

/** `family|colorRef|roleClass|parallaxLayer|rimScale|kind`, with rimScale quantized to 0.05. */
export function materialKey(parts: MaterialKeyParts): string {
  const rim = (Math.round(parts.rimScale / RIM_SCALE_STEP) * RIM_SCALE_STEP).toFixed(2);
  return `${parts.family}|${parts.colorRef}|${parts.roleClass}|${parts.parallaxLayer}|${rim}|${parts.kind}`;
}

/** The role class of a Readability Role: `environment` stays environment, every other role is gameplay. */
export function roleClassOf(role: string): RoleClass {
  return role === "environment" ? "environment" : "gameplay";
}
