/**
 * Render Component `readability` (M03 contract §7.1, §7.4): a mesh Entity's Readability Role, which
 * decides outline hulls, blob shadows and environment rim. A separate visual Component, so `mesh`
 * keeps its M02 schema and hash.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Readability Role of a mesh Entity (absent `readability` = "environment"). */
export type ReadabilityRole =
  | "environment"
  | "character"
  | "player"
  | "interactive"
  | "collectible"
  | "hazard";

/** Every Readability Role, in documentation order. */
export const READABILITY_ROLES: readonly [ReadabilityRole, ...ReadabilityRole[]] = [
  "environment",
  "character",
  "player",
  "interactive",
  "collectible",
  "hazard",
];

/** Outline target, blob shadow, rim on environment and low-quality outline limits of a mesh Entity. */
export const Readability = defineComponent("readability", {
  doc:
    "Readability role of a mesh Entity: outline target, blob shadow, rim on environment, low-quality outline limits.",
  visual: true,
  fields: {
    role: field.enum(
      ["environment", "character", "player", "interactive", "collectible", "hazard"],
      { default: "environment" },
    ),
    blobShadow: field.enum(["auto", "on", "off"], {
      default: "auto",
      doc: "auto = on for every role except environment.",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    readability: ComponentData<typeof Readability>;
  }
}
