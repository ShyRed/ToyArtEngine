/**
 * Finishing helpers of the nature Generators (PROC-36; M21 contract §14.1): every output part
 * names its Texture Bake, and sway follows the distance from a root for fronds. Internal.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { TextureBakeSpec } from "../bakes/texture_bake_spec.ts";
import type { GeneratedMesh, MeshData, MeshSocket } from "../mesh/mesh_data.ts";
import { computeMeshDetail, type MeshDetailOptions } from "../mesh/mesh_detail.ts";
import { generatedMesh } from "../mesh/mesh_ops.ts";
import { applyToyShading } from "../mesh/shading.ts";

/** The Texture Bakes the nature Generators name (fixed seeds, so every variant shares one bake). */
export const NATURE_BAKES = {
  leaves: { recipe: "paintedStrokes", seed: 1 },
  bark: { recipe: "grain", seed: 1 },
  stone: { recipe: "layerLines", seed: 1 },
  lumps: { recipe: "lumps", seed: 1 },
  vinyl: { recipe: "speckle", seed: 1 },
} as const satisfies Record<string, TextureBakeSpec>;

/** The bake a nature part of `family` names when its Generator has no better one. */
export function natureBakeOf(family: string): TextureBakeSpec | null {
  switch (family) {
    case "felt":
    case "fabric":
      return NATURE_BAKES.leaves;
    case "wood":
      return NATURE_BAKES.bark;
    case "clay":
      return NATURE_BAKES.lumps;
    case "vinyl":
    case "glossyPlastic":
    case "paintedMetal":
      return NATURE_BAKES.vinyl;
    case "ceramic":
      return { recipe: "glaze", seed: 1 };
    default:
      return null;
  }
}

/**
 * The GeneratedMesh of `parts`: grouped by Material Family, shaded, each part given the bake
 * `bakeOf(family)` names (null keeps the family's default bake from style), and the Mesh Detail of
 * all parts computed at once (M21 §10; pass the Generator's seed in `detail` so edge wear varies).
 */
export function natureMesh(
  parts: readonly MeshData[],
  bakeOf: (family: string) => TextureBakeSpec | null,
  sockets: readonly MeshSocket[] = [],
  detail: MeshDetailOptions = {},
): GeneratedMesh {
  const grouped = generatedMesh(parts, sockets);
  const finished = grouped.parts.map((part) => {
    const bake = bakeOf(part.family);
    return {
      ...applyToyShading(part),
      detail: new Float32Array(part.detail.length),
      bake: bake === null ? null : { ...bake },
    };
  });
  const mesh: GeneratedMesh = { ...grouped, parts: finished };
  computeMeshDetail(mesh, detail);
  return mesh;
}

/** Sway that grows with the distance from `root` (0 at the root, 1 at `reach`). */
export function swayByDistance(mesh: MeshData, root: Vec3, reach: number): MeshData {
  const sway = new Float32Array(mesh.sway.length);
  for (let v = 0; v < sway.length; v++) {
    const d = Math.hypot(
      mesh.positions[v * 3] - root.x,
      mesh.positions[v * 3 + 1] - root.y,
      mesh.positions[v * 3 + 2] - root.z,
    );
    sway[v] = Math.min(1, d / Math.max(1e-6, reach));
  }
  return { ...mesh, sway };
}
