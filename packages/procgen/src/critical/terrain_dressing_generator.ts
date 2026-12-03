/**
 * Generator `terrainDressing@1` (PROC-10; M12 contract §12.1): the cosmetic mesh of a Chunk's
 * critical terrain. It only dresses heights the server generated (ADR 0017, 0085): a grid mesh
 * centred on the Chunk centre (the Level Recipe Entity's origin), smooth normals from central
 * differences, one Palette Slot per vertex from its material, a bevelled splat where a cell's
 * corners differ, and skirts on all four edges.
 *
 * Params (default, range): `source` ("": the first terrain output), `materials` (material name →
 * Palette Slot; the built-in table fills names it does not list; unknown names use `felt-grass`),
 * `skirt` m 0..20 (1.5), `bevel` 0..1 (0.35), `step` 1..4 (1).
 *
 * Mesh LOD (M13 §10.2, `input.lod`): lod 1 uses at least every 2nd sample, lod 2 at least every
 * 4th sample of a full terrain; a 17-sample Chunk Summary is already that coarse and keeps every
 * sample ({@link dressingStep}). Lod 0 is the M12 output unchanged.
 *
 * @module
 */

import {
  CRITICAL_CHUNK_SIZE_M,
  type CriticalOutputData,
  field,
  type TerrainField,
} from "@toyart/core";
import { defineGenerator } from "../generator.ts";
import { MeshBuilder } from "../mesh/mesh_builder.ts";
import type { GeneratedMesh } from "../mesh/mesh_data.ts";
import { generatedMesh } from "../mesh/mesh_ops.ts";
import { procgenErrors } from "../procgen_errors.ts";
import { addTerrainSkirts } from "./terrain_skirts.ts";
import { addTerrainSurface, type TerrainSlots } from "./terrain_surface.ts";

/** Palette Slots of the built-in terrain materials (`terrain@1`), used where `materials` is silent. */
export const DEFAULT_TERRAIN_MATERIALS: Readonly<Record<string, string>> = Object.freeze({
  grass: "felt-grass",
  soil: "soil",
  sand: "warm-paper",
  rock: "warm-gray",
});

/** The slot of a material name `materials` and the built-in table do not know. */
export const FALLBACK_TERRAIN_SLOT = "felt-grass";

/** What `terrainDressing` reads from its input. */
export interface TerrainDressingInput {
  /** Critical outputs by step id (the Level's Critical Data). */
  readonly critical?: Readonly<Record<string, CriticalOutputData>>;
  /** Mesh level of detail (M13 §10.2); default 0. */
  readonly lod?: 0 | 1 | 2;
}

/** Samples per side the lod-2 dressing keeps (a Chunk Summary's resolution, M13 §7.2). */
export const LOW_DETAIL_SAMPLES = 17;

/**
 * The sample stride of the dressing: `step`, raised to 2 for lod 1 and to the stride that leaves
 * {@link LOW_DETAIL_SAMPLES} samples per side for lod 2 (4 for 65 samples, 1 for a 17-sample
 * summary), when that divides the terrain evenly.
 */
export function dressingStep(samples: number, step: number, lod: 0 | 1 | 2 = 0): number {
  if (lod === 0) return step;
  const cells = samples - 1;
  const wanted = lod === 1 ? 2 : Math.max(1, Math.floor(cells / (LOW_DETAIL_SAMPLES - 1)));
  return Math.max(step, cells % wanted === 0 ? wanted : 1);
}

/** `terrainDressing@1`: see the module doc. TAE7917 without a terrain output. */
export const terrainDressing = defineGenerator({
  name: "terrainDressing",
  version: 1,
  doc: "Dresses a Chunk's critical terrain: a felt grid mesh with material splat and edge skirts.",
  output: "mesh",
  params: {
    source: field.string({
      default: "",
      maxLength: 32,
      doc: 'Critical step id of a terrain output ("": the first terrain output).',
    }),
    materials: field.record(field.string({ maxLength: 64 }), {
      doc: "Palette Slot per terrain material name (grass, soil, sand, rock by default).",
    }),
    skirt: field.number({
      default: 1.5,
      min: 0,
      max: 20,
      unit: "m",
      doc: "Depth of the edge skirts below the lowest edge sample.",
    }),
    bevel: field.number({
      default: 0.35,
      min: 0,
      max: 1,
      doc: "Blend width between materials, as a fraction of a cell.",
    }),
    step: field.integer({
      default: 1,
      min: 1,
      max: 4,
      doc: "Sample stride (2 = a quarter of the triangles, for low Quality).",
    }),
  },
  run(_seed, params, input: TerrainDressingInput | undefined): GeneratedMesh {
    const terrain = terrainOf(input?.critical, params.source);
    if (terrain === undefined) {
      throw procgenErrors.terrainInputMissing({ step: "terrainDressing", source: params.source });
    }
    const builder = new MeshBuilder({ family: "felt" });
    const slots = materialSlots(terrain, { ...DEFAULT_TERRAIN_MATERIALS, ...params.materials });
    const step = dressingStep(terrain.samples, params.step, input?.lod ?? 0);
    const indices = sampleIndices(terrain.samples, step);
    const soil = builder.slot(params.materials.soil ?? DEFAULT_TERRAIN_MATERIALS.soil);
    addTerrainSurface(builder, terrain, indices, slots, params.bevel);
    addTerrainSkirts(builder, terrain, indices, soil, params.skirt);
    return generatedMesh([builder.build()]);
  },
});

/** The terrain output named `source`, or the first one ("" source); undefined when none fits. */
export function terrainOf(
  critical: Readonly<Record<string, CriticalOutputData>> | undefined,
  source: string,
): TerrainField | undefined {
  if (critical === undefined) return undefined;
  if (source !== "") {
    const output = critical[source];
    return output?.kind === "terrain" ? output.data : undefined;
  }
  for (const output of Object.values(critical)) {
    if (output.kind === "terrain") return output.data;
  }
  return undefined;
}

/** Sample indices along one side with stride `step`; the last sample is always included. */
export function sampleIndices(samples: number, step: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < samples - 1; i += step) out.push(i);
  out.push(samples - 1);
  return out;
}

/** Palette Slot names by material index. */
function materialSlots(
  terrain: TerrainField,
  materials: Readonly<Record<string, string>>,
): TerrainSlots {
  return terrain.materialNames.map((name) => materials[name] ?? FALLBACK_TERRAIN_SLOT);
}

/** Metres between two samples of a Chunk's terrain. */
export function sampleSpacing(terrain: TerrainField): number {
  return CRITICAL_CHUNK_SIZE_M / (terrain.samples - 1);
}
