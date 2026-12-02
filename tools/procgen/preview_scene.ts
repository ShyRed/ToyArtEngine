/**
 * What one preview cell shows (DEV-24, M11 §14.1): a Recipe run with one seed, turned into scene
 * items for the rasterizer. A mesh Recipe is one mesh in the 3/4 view; a step Recipe is a top view
 * of its placed instances; a points Recipe (`decorScatter`) is a top view of small markers. A
 * Generator name previews through a synthetic seed-less Recipe with default params.
 *
 * @module
 */

import type { Seed } from "@toyart/core";
import {
  type GeneratorRegistry,
  type RecipeDocument,
  type RecipeLibrary,
  type RecipeOutput,
  type ScatterPoints,
} from "@toyart/procgen";
import {
  generatedMesh,
  generatedMeshBytes,
  hashGeneratedMesh,
  INSTANCE_TRANSFORM_FLOATS,
  meshTriangleCount,
  procgenErrors,
  roundedBox,
  runRecipe,
} from "@toyart/procgen/generators";
import { hashBytes } from "../../packages/procgen/src/mesh/mesh_hash.ts";
import type { SceneItem } from "./rasterize.ts";
import { ORIGIN_PLACEMENT, type Placement, type PreviewViewKind } from "./preview_view.ts";

/** Area a points Recipe scatters over in a preview, meters (smaller than a Level's 64 m). TUNED. */
export const POINTS_PREVIEW_AREA = 16;
/** Edge length of a scatter point's marker, meters. TUNED. */
export const POINT_MARKER_SIZE = 0.24;

/** One preview cell: what to draw and how to describe it. */
export interface PreviewScene {
  readonly view: PreviewViewKind;
  readonly items: readonly SceneItem[];
  /** Triangles of the generated meshes as drawn (instances counted; markers not). */
  readonly triangles: number;
  /** Mesh hash (mesh Recipes) or a hash over the output's bytes (step and points Recipes). */
  readonly hash: string;
}

/** Generators and Recipes a preview reads. */
export interface PreviewContext {
  readonly library: RecipeLibrary;
  readonly generators: GeneratorRegistry;
}

/** The name of the synthetic Recipe that previews a Generator with default params. */
export function generatorRecipeName(generator: string): string {
  return `generator.${generator.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

/**
 * The Recipe to preview for `target`: a registered Recipe name, else a Generator name, for which a
 * synthetic Recipe is registered (origin "engine"). Neither: TAE7905 with did-you-mean.
 */
export function previewRecipeName(context: PreviewContext, target: string): string {
  if (context.library.has(target) || !context.generators.has(target)) {
    context.library.get(target); // throws TAE7905 when unknown
    return target;
  }
  const generator = context.generators.get(target);
  const name = generatorRecipeName(target);
  const document: RecipeDocument = {
    type: "recipe",
    formatVersion: 1,
    name,
    doc: `Generator ${generator.id} with default params (preview).`,
    tags: [],
    generator: generator.name,
    generatorVersion: generator.version,
    extends: null,
    seed: null,
    params: {},
    steps: [],
  };
  if (!context.library.has(name)) context.library.register(document, "engine");
  return name;
}

/**
 * Sides masks the cells of a Kit Set show, in order (isolated, straight runs, corners, T, cross,
 * ends), so a sheet shows the auto-tiled shapes instead of nine isolated pieces.
 */
export const KIT_PREVIEW_SIDES: readonly number[] = [0, 10, 5, 6, 12, 14, 15, 2, 3];

/**
 * The overrides of cell `cell` of `recipe`: a `kitPiece` Recipe gets the cell's sides mask from
 * {@link KIT_PREVIEW_SIDES}; every other Recipe none.
 */
export function previewOverrides(
  context: PreviewContext,
  recipe: string,
  cell: number,
): Readonly<Record<string, unknown>> {
  const document = context.library.get(recipe);
  if (document.generator !== "kitPiece") return {};
  return { sides: KIT_PREVIEW_SIDES[cell % KIT_PREVIEW_SIDES.length] };
}

/**
 * Runs `recipe` with `seed` (and the overrides of cell `cell`, see {@link previewOverrides}) and
 * describes the cell. Data-only output: TAE7904.
 */
export function previewScene(
  context: PreviewContext,
  recipe: string,
  seed: Seed,
  cell = 0,
): PreviewScene {
  const document = context.library.get(recipe);
  if (document.generator === null) {
    return stepScene(runRecipe(context, recipe, { seed }));
  }
  const output = runRecipe(context, recipe, {
    seed,
    overrides: previewOverrides(context, recipe, cell),
    input: pointsInput(context, document),
  });
  if (output.meshes.length > 0) {
    const mesh = output.meshes[0].mesh;
    return {
      view: "three-quarter",
      items: [{ mesh, placements: [ORIGIN_PLACEMENT] }],
      triangles: meshTriangleCount(mesh),
      hash: hashGeneratedMesh(mesh),
    };
  }
  const points = output.data[recipe];
  if (!isScatterPoints(points)) {
    throw procgenErrors.invalidRecipe({
      name: recipe,
      reason: `${document.generator} outputs neither a mesh nor points; nothing to preview`,
    });
  }
  return pointsScene(points);
}

function pointsInput(context: PreviewContext, document: RecipeDocument) {
  const generator = context.generators.get(document.generator!);
  if (generator.output !== "points") return undefined;
  return { size: { x: POINTS_PREVIEW_AREA, y: POINTS_PREVIEW_AREA } };
}

/** Top view of every placed instance of a step Recipe's output. */
function stepScene(output: RecipeOutput): PreviewScene {
  const meshes = new Map(output.meshes.map(({ key, mesh }) => [key, mesh]));
  const items: SceneItem[] = [];
  let triangles = 0;
  for (const batch of output.batches) {
    const mesh = meshes.get(batch.meshKey)!;
    const placements: Placement[] = [];
    for (let i = 0; i < batch.transforms.length; i += INSTANCE_TRANSFORM_FLOATS) {
      const [x, y, z, yaw, scale] = batch.transforms.subarray(i, i + INSTANCE_TRANSFORM_FLOATS);
      placements.push({ x, y, z, yaw, scale });
    }
    items.push({ mesh, placements });
    triangles += meshTriangleCount(mesh) * placements.length;
  }
  return { view: "top", items, triangles, hash: outputHash(output) };
}

/** A hash over every mesh's canonical bytes and every batch's transforms, in output order. */
function outputHash(output: RecipeOutput): string {
  const chunks: Uint8Array[] = [];
  for (const { mesh } of output.meshes) chunks.push(generatedMeshBytes(mesh));
  for (const batch of output.batches) {
    chunks.push(
      new Uint8Array(
        batch.transforms.buffer,
        batch.transforms.byteOffset,
        batch.transforms.byteLength,
      ),
    );
  }
  return hashBytes(concat(chunks));
}

function concat(chunks: readonly Uint8Array[]): Uint8Array {
  const bytes = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

function isScatterPoints(value: unknown): value is ScatterPoints {
  return typeof value === "object" && value !== null &&
    (value as ScatterPoints).positions instanceof Float32Array &&
    (value as ScatterPoints).ranks instanceof Float32Array;
}

/** Top view of scatter points as small markers on the preview area. */
function pointsScene(points: ScatterPoints): PreviewScene {
  const marker = generatedMesh([
    roundedBox({
      size: { x: POINT_MARKER_SIZE, y: POINT_MARKER_SIZE / 2, z: POINT_MARKER_SIZE },
      slot: "felt-grass",
      family: "felt",
    }),
  ]);
  // Two flat corner markers pin the framing to the whole preview area.
  const area = generatedMesh([
    roundedBox({ size: { x: 0.05, y: 0.01, z: 0.05 }, slot: "warm-gray", family: "felt" }),
  ]);
  const half = POINTS_PREVIEW_AREA / 2;
  const placements: Placement[] = [];
  for (let i = 0; i < points.positions.length; i += 2) {
    placements.push({ x: points.positions[i], y: 0, z: points.positions[i + 1], yaw: 0, scale: 1 });
  }
  const corners: Placement[] = [
    { x: -half, y: 0, z: -half, yaw: 0, scale: 1 },
    { x: half, y: 0, z: half, yaw: 0, scale: 1 },
  ];
  const bytes = new Uint8Array(points.positions.byteLength + points.ranks.byteLength);
  bytes.set(
    new Uint8Array(
      points.positions.buffer,
      points.positions.byteOffset,
      points.positions.byteLength,
    ),
  );
  bytes.set(
    new Uint8Array(points.ranks.buffer, points.ranks.byteOffset, points.ranks.byteLength),
    points.positions.byteLength,
  );
  return {
    view: "top",
    items: [{ mesh: area, placements: corners }, { mesh: marker, placements }],
    triangles: 0,
    hash: hashBytes(bytes),
  };
}
