/**
 * Change detection for Paper Cutout meshes (REN-14, §9.1): the Component values a mesh was built
 * from, compared every Frame without allocating, so an edited `paperCutout` (or `parallaxLayer`)
 * rebuilds its mesh at the next Frame.
 *
 * @module
 */

import type { EntityWith } from "@toyart/core";

/** An Entity drawn as a Paper Cutout. */
export type CutoutEntity = EntityWith<"transform" | "paperCutout">;

/** The Component values a cutout mesh was built from. */
export interface BuiltFrom {
  readonly shape: string;
  readonly points: unknown;
  readonly pointCount: number;
  readonly sizeX: number;
  readonly sizeY: number;
  readonly seed: number;
  readonly color: string;
  readonly family: string;
  readonly edgeThickness: number;
  readonly pattern: string;
  readonly layer: number;
  readonly castShadow: boolean;
  readonly receiveShadow: boolean;
}

/** Snapshot of the values a mesh is built from. */
export function builtFrom(entity: CutoutEntity): BuiltFrom {
  const cutout = entity.paperCutout;
  return {
    shape: cutout.shape,
    points: cutout.points,
    pointCount: cutout.points.length,
    sizeX: cutout.size.x,
    sizeY: cutout.size.y,
    seed: cutout.seed,
    color: cutout.color,
    family: cutout.family,
    edgeThickness: cutout.edgeThickness,
    pattern: cutout.pattern,
    layer: entity.parallaxLayer?.layer ?? -1,
    castShadow: cutout.castShadow,
    receiveShadow: cutout.receiveShadow,
  };
}

/** True when the data a mesh was built from changed (allocation-free). */
export function changed(built: BuiltFrom, entity: CutoutEntity): boolean {
  const cutout = entity.paperCutout;
  return built.shape !== cutout.shape || built.points !== cutout.points ||
    built.pointCount !== cutout.points.length || built.sizeX !== cutout.size.x ||
    built.sizeY !== cutout.size.y || built.seed !== cutout.seed || built.color !== cutout.color ||
    built.family !== cutout.family || built.edgeThickness !== cutout.edgeThickness ||
    built.pattern !== cutout.pattern || built.layer !== (entity.parallaxLayer?.layer ?? -1) ||
    built.castShadow !== cutout.castShadow || built.receiveShadow !== cutout.receiveShadow;
}
