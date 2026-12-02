/**
 * Roofs and chimneys for grammar attachments (internal; M11 contract §10.2, §10.3): gable roofs
 * of two rows of `roof` Kit Pieces rotated toward each other with gable ends, flat roofs, cone
 * roofs, and a chimney through the roof.
 *
 * @module
 */

import { EXTRUDE_TO_SIDE } from "../kit/kit_piece_meshes.ts";
import { transformMesh } from "../mesh/mesh_ops.ts";
import { bevelledCylinder } from "../mesh/primitives/bevelled_cylinder.ts";
import { extrusion } from "../mesh/primitives/extrusion.ts";
import { roundedBox } from "../mesh/primitives/rounded_box.ts";
import { applyToyShading } from "../mesh/shading.ts";
import type { GrammarShape } from "./grammar_rules.ts";
import { type BuildingContext, ROOF_OVERHANG, scopeCenter, scopeTop } from "./building_context.ts";

/** Where a roof sits, for the chimney. */
export interface RoofInfo {
  readonly kind: "gable" | "flat" | "cone";
  /** Wall top (eaves level). */
  readonly top: number;
  /** Height from the wall top to the ridge or apex. */
  readonly rise: number;
}

/** Places the building's roof kind over the scope's top; returns where it sits. */
export function placeRoof(ctx: BuildingContext, scope: GrammarShape): RoofInfo {
  const kind = ctx.params.roof;
  const top = scopeTop(scope);
  const center = scopeCenter(scope);
  const tan = Math.tan((ctx.params.roofPitch * Math.PI) / 180);
  const o = ROOF_OVERHANG;
  const { x: width, z: depth } = scope.size;
  if (kind === "flat") {
    ctx.place({
      piece: "floor",
      sides: 0,
      opening: "none",
      height: 0.18,
      mainSlot: ctx.params.roofSlot,
      variant: 0,
    }, {
      position: { x: center.x, y: top, z: center.z },
      scale: { x: (width + 2 * o) / ctx.cell, y: 1, z: (depth + 2 * o) / ctx.cell },
    });
    return { kind, top, rise: 0.18 };
  }
  if (kind === "cone") {
    const radius = Math.hypot(width, depth) / 2 + o;
    const rise = radius * tan;
    const cone = bevelledCylinder({
      slot: ctx.params.roofSlot,
      family: ctx.kit.family,
      radius,
      height: rise,
      taper: 0.04,
      bevel: Math.min(0.06, radius * 0.1),
      radialSegments: 16,
      bevelSegments: 2,
    });
    ctx.add(
      applyToyShading(
        transformMesh(cone, { position: { x: center.x, y: top - o * tan * 0.5, z: center.z } }),
      ),
    );
    return { kind, top, rise };
  }
  const half = depth / 2 + o;
  const scale = half / ctx.cell;
  const sideRise = ctx.cell * tan;
  for (const [sign, rotationY] of [[1, 0], [-1, Math.PI]] as const) {
    ctx.place({
      piece: "roof",
      opening: "none",
      height: sideRise,
      mainSlot: ctx.params.roofSlot,
      variant: 0,
    }, {
      position: { x: center.x, y: top - o * tan, z: center.z + (sign * half) / 2 },
      rotationY,
      scale: { x: (width + 2 * o) / ctx.cell, y: scale, z: scale },
    });
  }
  const rise = (depth / 2) * tan;
  const t = ctx.thickness;
  const gable = extrusion({
    slot: ctx.params.wallSlot,
    family: ctx.kit.family,
    outline: [{ x: depth / 2 - t / 2, y: 0 }, { x: 0, y: rise - t / 2 }, {
      x: -depth / 2 + t / 2,
      y: 0,
    }],
    height: t,
    bevel: Math.min(0.03, t / 4),
    segments: 2,
  });
  for (const x of [scope.min.x, scope.min.x + width - t]) {
    ctx.add(applyToyShading(transformMesh(gable, {
      rotation: EXTRUDE_TO_SIDE,
      position: { x, y: top, z: center.z },
    })));
  }
  return { kind, top, rise };
}

/** A chimney with a trim cap, standing on the back half of a gable or flat roof. */
export function placeChimney(ctx: BuildingContext, scope: GrammarShape, roof: RoofInfo): void {
  if (!ctx.params.chimney || roof.kind === "cone") return;
  const center = scopeCenter(scope);
  const x = center.x + scope.size.x / 4;
  const z = center.z - scope.size.z / 4;
  const base = roof.kind === "gable" ? roof.top + roof.rise / 2 - 0.15 : roof.top + roof.rise;
  const height = (roof.kind === "gable" ? roof.rise / 2 + 0.15 : 0) + 0.5;
  const body = roundedBox({
    slot: ctx.params.wallSlot,
    family: ctx.kit.family,
    size: { x: 0.32, y: height, z: 0.32 },
    radius: 0.04,
    segments: 2,
  });
  const cap = roundedBox({
    slot: ctx.params.trimSlot,
    family: ctx.kit.family,
    size: { x: 0.42, y: 0.1, z: 0.42 },
    radius: 0.03,
    segments: 2,
  });
  ctx.add(applyToyShading(transformMesh(body, { position: { x, y: base, z } })));
  ctx.add(applyToyShading(transformMesh(cap, { position: { x, y: base + height, z } })));
}
