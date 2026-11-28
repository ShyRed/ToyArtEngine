/**
 * The style inputs of a drawn Entity (M03 contract §4.6, §6.5, §7.1, §7.4): what its material key,
 * hull and blob shadow depend on, read from `mesh`, `readability`, `styleOverride` and
 * `parallaxLayer`. Pure and allocation-free when given an `out` object.
 *
 * - color: `styleOverride.tint`, else `mesh.color`; family: `styleOverride.family`, else `mesh.family`
 * - role: `readability.role`, else "environment"; blob shadow: `readability.blobShadow`, else "auto"
 *   (which is off for the environment role, so an Entity without `readability` has none)
 * - outline policy and rim scale: `styleOverride.outline` / `.rimScale`, else "auto" / 1
 * - Parallax Layer: `parallaxLayer.layer`, else -1
 *
 * @module
 */

import type { Entity } from "@toyart/core";
import type { MaterialFamilyId } from "@toyart/style";
import "../components.ts";
import type { ReadabilityRole } from "../components/readability.ts";
import { type MaterialKeyParts, roleClassOf } from "../materials/material_key.ts";

/** The style inputs of one drawn Entity. */
export interface SlotStyle {
  color: string;
  family: MaterialFamilyId;
  role: ReadabilityRole;
  outline: "auto" | "always" | "never";
  rimScale: number;
  parallaxLayer: number;
  blobShadow: "auto" | "on" | "off";
}

/** Reads an Entity's style inputs into `out` (a new object when omitted). */
export function readSlotStyle(entity: Entity | undefined, out?: SlotStyle): SlotStyle {
  const target: SlotStyle = out ?? {
    color: "cream",
    family: "vinyl",
    role: "environment",
    outline: "auto",
    rimScale: 1,
    parallaxLayer: -1,
    blobShadow: "auto",
  };
  if (entity === undefined) return target;
  const mesh = entity.mesh;
  const override = entity.styleOverride;
  const readability = entity.readability;
  target.color = override?.tint ?? mesh?.color ?? "cream";
  target.family = override?.family ?? mesh?.family ?? "vinyl";
  target.role = readability?.role ?? "environment";
  target.blobShadow = readability?.blobShadow ?? "auto";
  target.outline = override?.outline ?? "auto";
  target.rimScale = override?.rimScale ?? 1;
  target.parallaxLayer = entity.parallaxLayer?.layer ?? -1;
  return target;
}

/** True when any input of the material key or the hull differs from the slot's applied values. */
export function slotStyleChanged(applied: Readonly<SlotStyle>, next: Readonly<SlotStyle>): boolean {
  return applied.color !== next.color || applied.family !== next.family ||
    applied.role !== next.role || applied.outline !== next.outline ||
    applied.rimScale !== next.rimScale || applied.parallaxLayer !== next.parallaxLayer;
}

/** The material key parts of a drawn Entity's style inputs (the `solid` kind). */
export function materialPartsOf(style: Readonly<SlotStyle>): MaterialKeyParts {
  return {
    family: style.family,
    colorRef: style.color,
    roleClass: roleClassOf(style.role),
    parallaxLayer: style.parallaxLayer,
    rimScale: style.rimScale,
    kind: "solid",
  };
}
