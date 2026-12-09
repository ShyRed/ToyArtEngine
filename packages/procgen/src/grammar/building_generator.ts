/**
 * Generator `building@2` (PROC-07; M11 contract §10.2, §10.3; version 2 adds Mesh Detail, M21 §10):
 * a building from grammar rules and the Kit Pieces of a Kit Set. House types differ only in params
 * and rules.
 *
 * @module
 */

import { createData, field } from "@toyart/core";
import { defineGenerator } from "../generator.ts";
import { KIT_PIECE_PARAMS, type KitPieceParams } from "../kit/kit_piece_params.ts";
import type { GeneratedMesh, MeshSocket } from "../mesh/mesh_data.ts";
import { finishMesh } from "../mesh/finish_mesh.ts";
import { SHIPPED_RECIPES } from "../recipes/shipped_presets.ts";
import { BuildingContext, type BuildingParams } from "./building_context.ts";
import { placeFences, placeFilling, placeFloor, placeWalls } from "./building_pieces.ts";
import { placeChimney, placeRoof, type RoofInfo } from "./building_roofs.ts";
import { evaluateGrammar, type GrammarAttachment } from "./evaluate_grammar.ts";
import { COTTAGE_RULES, type GrammarRule, grammarRulesField } from "./grammar_rules.ts";

/** What building@2 reads as input: the resolved Recipes of its `recipeParams` (the Kit Set). */
export interface BuildingInput {
  readonly recipes?: Readonly<
    Record<string, { readonly params: Readonly<Record<string, unknown>> }>
  >;
}

/**
 * `building@2`: evaluates `rules` (§10.1) on a `width` × `depth` lot and merges every attached
 * Kit Piece with groupByFamily (one part per family, at most 4). Returns a `door` socket at the
 * front door when the rules placed one.
 *
 * Params (default, range): `width` m 1..12 (3), `depth` m 1..12 (3), `floors` 1..4 (1),
 * `floorHeight` m 0.8..3 (1.2), `roof` enum gable/flat/cone (gable), `roofPitch` deg 15..60 (35),
 * `kit` Recipe name (kit.cottage; a `recipeParams` entry), `windowChance` 0..1 (0.5), `chimney`
 * (true), `wallSlot` (cream), `roofSlot` (clay-red), `trimSlot` (wood), `rules` (the cottage
 * grammar). Sizes in rules may name `width`, `depth`, `floors`, `floorHeight`, `roofPitch`,
 * `windowChance`, `totalHeight` (floors × floorHeight), `cellSize` and `thickness` (the Kit Set's).
 *
 * The Kit Set comes from `input.recipes.kit.params`; without input (a direct `generators.run`)
 * a shipped Generator Preset of that name is used, else the kitPiece defaults.
 */
export const building = defineGenerator({
  name: "building",
  version: 2,
  doc: "A building from grammar rules (extrude, split, repeat, attach) and a Kit Set's pieces.",
  output: "mesh",
  recipeParams: ["kit"],
  params: {
    width: field.number({ default: 3, min: 1, max: 12, unit: "m", doc: "Lot width (X)." }),
    depth: field.number({ default: 3, min: 1, max: 12, unit: "m", doc: "Lot depth (Z)." }),
    floors: field.integer({ default: 1, min: 1, max: 4, doc: "Storeys." }),
    floorHeight: field.number({ default: 1.2, min: 0.8, max: 3, unit: "m", doc: "Storey height." }),
    roof: field.enum(["gable", "flat", "cone"], { default: "gable", doc: "Roof shape." }),
    roofPitch: field.number({ default: 35, min: 15, max: 60, unit: "deg", doc: "Roof slope." }),
    kit: field.string({ default: "kit.cottage", doc: "Kit Set (a kitPiece Recipe name)." }),
    windowChance: field.number({
      default: 0.5,
      min: 0,
      max: 1,
      doc: "Chance a wall cell is a window.",
    }),
    chimney: field.boolean({ default: true, doc: "A chimney on gable and flat roofs." }),
    wallSlot: field.string({ default: "cream", doc: "Palette Slot of the walls." }),
    roofSlot: field.string({ default: "clay-red", doc: "Palette Slot of the roof." }),
    trimSlot: field.string({ default: "wood", doc: "Palette Slot of doors, frames and caps." }),
    rules: grammarRulesField(COTTAGE_RULES),
  },
  run(seed, params, input: BuildingInput | undefined): GeneratedMesh {
    const kit = kitParams(params.kit, input);
    const ctx = new BuildingContext(seed, params as unknown as BuildingParams, kit);
    const { attachments } = evaluateGrammar(params.rules as unknown as readonly GrammarRule[], {
      seed,
      lot: { width: params.width, depth: params.depth },
      params: {
        width: params.width,
        depth: params.depth,
        floors: params.floors,
        floorHeight: params.floorHeight,
        roofPitch: params.roofPitch,
        windowChance: params.windowChance,
        totalHeight: params.floors * params.floorHeight,
        cellSize: kit.cellSize,
        thickness: kit.thickness,
      },
    });
    const sockets = placeAttachments(ctx, attachments);
    return finishMesh(ctx.parts, sockets, { seed });
  },
});

/** Places every attachment; walls of one scope are placed together (doors replace a cell). */
function placeAttachments(
  ctx: BuildingContext,
  attachments: readonly GrammarAttachment[],
): MeshSocket[] {
  const sockets: MeshSocket[] = [];
  const wallGroups = new Map<number, GrammarAttachment[]>();
  let roof: RoofInfo | undefined;
  const chimneys: GrammarAttachment[] = [];
  for (const attachment of attachments) {
    const { piece, scope } = attachment;
    if (piece === "wall" || piece === "door" || piece === "window") {
      const group = wallGroups.get(scope.id) ?? [];
      group.push(attachment);
      wallGroups.set(scope.id, group);
    } else if (piece === "roof") roof = placeRoof(ctx, scope);
    else if (piece === "chimney") chimneys.push(attachment);
    else if (piece === "floor" || piece === "path") placeFloor(ctx, scope, piece);
    else if (piece === "fence") placeFences(ctx, attachment);
    else placeFilling(ctx, attachment);
  }
  for (const group of wallGroups.values()) sockets.push(...placeWalls(ctx, group));
  for (const chimney of chimneys) {
    const top = chimney.scope.min.y + chimney.scope.size.y;
    placeChimney(ctx, chimney.scope, roof ?? { kind: "flat", top, rise: 0 });
  }
  return sockets.slice(0, 1);
}

/** The Kit Set's kitPiece params with defaults filled (unknown keys dropped, ranges → min). */
function kitParams(name: string, input: BuildingInput | undefined): KitPieceParams {
  const source = input?.recipes?.kit?.params ?? shippedParams(name);
  const known: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (!Object.hasOwn(KIT_PIECE_PARAMS, key)) continue;
    known[key] = Array.isArray(value) ? value[0] : value;
  }
  return createData(KIT_PIECE_PARAMS, known as never) as unknown as KitPieceParams;
}

/** A shipped Generator Preset's params, its `extends` chain merged root first; {} if unknown. */
function shippedParams(name: string, depth = 0): Readonly<Record<string, unknown>> {
  const recipe = SHIPPED_RECIPES.find((candidate) => candidate.name === name);
  if (recipe === undefined || depth > 8) return {};
  const base = recipe.extends === null ? {} : shippedParams(recipe.extends, depth + 1);
  return { ...base, ...recipe.params };
}
