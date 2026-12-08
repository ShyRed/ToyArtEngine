/**
 * Generator `toyFigure@1` (M21 contract §15.1, PROC-35, ADR 0128): a skinned toy character on the
 * Toy Rig from a {@link ToyFigureSpec}. Output kind `"figure"`: a {@link GeneratedFigure}.
 *
 * - Bodies are bevelled lathes and blobs (M11 mesh ops) skinned by rule (smooth 0.06 m blends at
 *   joints, `figure_skin.ts`); parts are rigid on their bone (`figure_parts.ts`).
 * - Pieces are grouped by Material Family into at most four mesh parts; the skin arrays follow the
 *   same vertex order.
 * - Triangles stay within {@link FIGURE_TRIANGLE_BUDGETS} for the spec's `detail` (the Quality's
 *   `figureTriangles`); a figure over it is a Generator bug: TAE7965.
 * - The seed only jitters small, cosmetic things (the hair tuft's lean); the same seed and spec
 *   give the same mesh hash.
 *
 * @module
 */

import { field, SeededRandom } from "@toyart/core";
import { defineGenerator } from "../generator.ts";
import { computeMeshDetail } from "../mesh/mesh_detail.ts";
import { type GeneratedMesh, MAX_MESH_PARTS, type MeshData } from "../mesh/mesh_data.ts";
import { boundsOf, mergeMeshes } from "../mesh/mesh_ops.ts";
import { applyVerticalGradient } from "../mesh/shading.ts";
import { procgenErrors } from "../procgen_errors.ts";
import { buildFigureBody } from "./figure_body.ts";
import { buildFigureParts } from "./figure_parts.ts";
import { FIGURE_TESSELLATION } from "./figure_shapes.ts";
import { type FigurePiece, SKIN_INFLUENCES, skinPiece } from "./figure_skin.ts";
import { rigBones, toyRigLayout } from "./toy_rig.ts";
import { toyFigureSpecOfParams, validateToyFigureSpec } from "./toy_figure_rules.ts";
import type { GeneratedFigure, ToyFigureSpec } from "./toy_figure_spec.ts";

/**
 * Triangle budget of one figure per detail 0–3: render's `QualitySettings.figureTriangles` of
 * `low`, `medium`, `high`, `ultra` (repeated here; `figure_lists_test.ts` keeps them equal).
 */
export const FIGURE_TRIANGLE_BUDGETS: readonly number[] = Object.freeze([
  1_500,
  2_500,
  4_000,
  6_000,
]);

function proportion(doc: string) {
  return field.number({ default: 0.5, min: 0, max: 1, doc });
}

function part(doc: string) {
  return field.optional(field.string({ maxLength: 64, doc }));
}

function slot(defaultSlot: string, doc: string) {
  return field.string({ default: defaultSlot, maxLength: 64, doc });
}

/** `toyFigure@1`. Params are a {@link ToyFigureSpec} (absent parts = none, see `toyFigureParams`). */
export const toyFigure = defineGenerator({
  name: "toyFigure",
  version: 1,
  doc: "A skinned toy character (humanoid or critter) on the shared 14-bone Toy Rig.",
  output: "figure",
  params: {
    archetype: field.enum(["humanoid", "critter"], { default: "humanoid", doc: "Body plan." }),
    height: field.number({ default: 1, min: 0.4, max: 2, unit: "m", doc: "Figure height." }),
    headScale: proportion("Head size around the archetype default 0.5."),
    limbThickness: proportion("Limb thickness around 0.5."),
    bodyRoundness: proportion("Body roundness around 0.5."),
    legLength: proportion("Leg length around 0.5."),
    parts: field.object({
      hat: part("Hat from FIGURE_PARTS.hat; absent = none."),
      hair: part("Hair from FIGURE_PARTS.hair; absent = none."),
      tool: part("Tool from FIGURE_PARTS.tool; absent = none."),
      backpack: part("Backpack from FIGURE_PARTS.backpack; absent = none."),
    }, { doc: "Swappable parts by slot." }),
    colors: field.object({
      body: slot("hero-primary", "Body Palette Slot."),
      accent: slot("hero-accent", "Accent Palette Slot."),
      skin: slot("cream", "Skin Palette Slot."),
      face: slot("ink", "Face Palette Slot."),
    }, { doc: "Palette Slot ids." }),
    face: field.object({
      eyes: field.enum(["dot", "oval", "button"], { default: "dot", doc: "Eye shape." }),
      mouth: field.enum(["smile", "line", "open"], { default: "smile", doc: "Mouth set." }),
    }, { doc: "Face style." }),
    detail: field.integer({
      default: 2,
      min: 0,
      max: 3,
      doc: "0–3 (QualitySettings.figureDetail).",
    }),
  },
  run(seed, params): GeneratedFigure {
    const spec = toyFigureSpecOfParams(params as Readonly<Record<string, unknown>>);
    validateToyFigureSpec(spec, "toyFigure@1");
    return buildToyFigure(spec, seed);
  },
});

/** Builds the figure of a valid `spec` (see the module doc). */
export function buildToyFigure(spec: ToyFigureSpec, seed: number): GeneratedFigure {
  const layout = toyRigLayout(spec);
  const tess = FIGURE_TESSELLATION[spec.detail];
  const random = new SeededRandom(seed);
  const pieces = [
    ...buildFigureBody(spec, layout, tess),
    ...buildFigureParts(spec, layout, tess, random.range(-0.08, 0.08)),
  ];
  const grouped = groupPieces(pieces, layout.height);
  const mesh: GeneratedMesh = {
    parts: grouped.map((group) => group.mesh),
    sockets: [],
    bounds: boundsOf(grouped.map((group) => group.mesh)),
  };
  computeMeshDetail(mesh);
  let triangles = 0;
  for (const part of mesh.parts) triangles += part.indices.length / 3;
  const budget = FIGURE_TRIANGLE_BUDGETS[spec.detail];
  if (triangles > budget) {
    throw procgenErrors.figureOverBudget({
      archetype: spec.archetype,
      detail: spec.detail,
      triangles,
      budget,
    });
  }
  return {
    mesh,
    skinIndices: grouped.map((group) => group.indices),
    skinWeights: grouped.map((group) => group.weights),
    bones: rigBones(layout),
    hipsHeight: layout.hipsY,
    faceQuad: {
      bone: "head",
      center: [0, layout.headCenterY - layout.headRadius * 0.08, layout.headRadius * 0.97],
      size: [layout.headRadius * 1.35, layout.headRadius * 0.95],
    },
    triangles,
  };
}

/** One mesh part with its skin, in the same vertex order. */
interface SkinnedGroup {
  readonly mesh: MeshData;
  readonly indices: Uint8Array;
  readonly weights: Float32Array;
}

/** Groups pieces by family (first appearance order), merges each group, concatenates its skin. */
function groupPieces(pieces: readonly FigurePiece[], height: number): SkinnedGroup[] {
  const groups = new Map<string, FigurePiece[]>();
  for (const piece of pieces) {
    const group = groups.get(piece.mesh.family);
    if (group === undefined) groups.set(piece.mesh.family, [piece]);
    else group.push(piece);
  }
  if (groups.size > MAX_MESH_PARTS) {
    throw procgenErrors.invalidMeshData({
      source: "toyFigure@1",
      reason: `${groups.size} Material Families, at most ${MAX_MESH_PARTS}`,
    });
  }
  return [...groups.values()].map((group) => {
    const merged = mergeMeshes(group.map((piece) => piece.mesh));
    const vertices = merged.positions.length / 3;
    const indices = new Uint8Array(vertices * SKIN_INFLUENCES);
    const weights = new Float32Array(vertices * SKIN_INFLUENCES);
    let at = 0;
    for (const piece of group) {
      const skin = skinPiece(piece.mesh, piece.skin);
      indices.set(skin.indices, at);
      weights.set(skin.weights, at);
      at += skin.indices.length;
    }
    // One vertical gradient over the whole figure (shade keeps only the gradient, M21 §10).
    const shaded = applyVerticalGradient(merged, { minY: 0, maxY: height });
    return { mesh: shaded, indices, weights };
  });
}
