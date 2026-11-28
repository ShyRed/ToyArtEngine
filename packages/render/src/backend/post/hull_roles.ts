/**
 * The readability roles that get outline hulls per `QualitySettings.outlineRoles` (M03 contract
 * §7.1, §8.4): `limited` (low) keeps player, collectible and hazard; `all` every gameplay role.
 *
 * @module
 */

import type { ReadabilityRole } from "../../components/readability.ts";
import type { QualitySettings } from "../../quality.ts";

/** Roles with hulls for each `outlineRoles` value (frozen). */
export const HULL_ROLE_SETS: Readonly<
  Record<QualitySettings["outlineRoles"], readonly ReadabilityRole[]>
> = Object.freeze({
  limited: Object.freeze(["player", "collectible", "hazard"] as const),
  all: Object.freeze(["character", "player", "interactive", "collectible", "hazard"] as const),
});
