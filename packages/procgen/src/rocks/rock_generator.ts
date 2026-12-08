/**
 * Generator `rock@2` (PROC-09; M11 contract §8; version 2 adds Mesh Detail, M21 §10): boulders,
 * pebble clusters and flat stones made of squashed noisy blobs.
 *
 * @module
 */

import { deriveSeed, field, SeededRandom } from "@toyart/core";
import { defineGenerator } from "../generator.ts";
import type { GeneratedMesh, MeshData } from "../mesh/mesh_data.ts";
import { finishMesh } from "../mesh/finish_mesh.ts";
import { mergeMeshes, transformMesh } from "../mesh/mesh_ops.ts";
import { blob } from "../mesh/primitives/blob.ts";
import { applyToyShading } from "../mesh/shading.ts";

/** How far each rock sinks into the ground, as a share of its height (TUNED). */
const SINK = 0.06;

/**
 * `rock@2`. Params (default, range): `size` m 0.05..4 (0.8; the largest rock's diameter),
 * `count` 1..12 (1), `spread` m 0..3 (0.6; cluster radius), `noise` 0..0.4 (0.15),
 * `chunkiness` 0..1 (0.5; coarser facets: fewer subdivisions above 0.33 and 0.66, and up to
 * 60 % stronger displacement),`squash` 0.3..1 (0.75; Y scale), `flatShaded` (false; one normal per face),
 * `slot` (pebble-blue-gray), `family` (clay). Rigid (sway 0), one part.
 *
 * Mesh LOD (M13 §10.2, `input.lod`): each level drops one blob subdivision (never below 1); lod 0
 * is the M11 output unchanged.
 */
export const rock = defineGenerator({
  name: "rock",
  version: 2,
  doc: "Boulders, pebble clusters and flat stones from squashed noisy blobs.",
  output: "mesh",
  params: {
    size: field.number({
      default: 0.8,
      min: 0.05,
      max: 4,
      unit: "m",
      doc: "Largest rock diameter.",
    }),
    count: field.integer({ default: 1, min: 1, max: 12, doc: "Rocks in the cluster." }),
    spread: field.number({ default: 0.6, min: 0, max: 3, unit: "m", doc: "Cluster radius." }),
    noise: field.number({ default: 0.15, min: 0, max: 0.4, doc: "Surface displacement." }),
    chunkiness: field.number({ default: 0.5, min: 0, max: 1, doc: "Coarser facets." }),
    squash: field.number({ default: 0.75, min: 0.3, max: 1, doc: "Vertical scale." }),
    flatShaded: field.boolean({ default: false, doc: "One normal per face." }),
    slot: field.string({ default: "pebble-blue-gray", doc: "Palette Slot." }),
    family: field.string({ default: "clay", doc: "Material Family." }),
  },
  run(seed, params, input?: { readonly lod?: 0 | 1 | 2 }): GeneratedMesh {
    const random = new SeededRandom(seed);
    const baseDetail = params.chunkiness > 0.66 ? 1 : params.chunkiness > 0.33 ? 2 : 3;
    const lod = input?.lod ?? 0;
    const detail = Math.max(1, baseDetail - (params.count > 4 ? 1 : 0) - lod) as 1 | 2 | 3;
    const noise = params.noise * (1 + params.chunkiness * 0.6);
    const rocks: MeshData[] = [];
    for (let i = 0; i < params.count; i++) {
      const scale = i === 0 ? 1 : random.range(0.35, 0.7);
      const radius = (params.size / 2) * scale;
      const angle = random.range(0, Math.PI * 2);
      const distance = i === 0 ? 0 : params.spread * random.range(0.35, 1);
      const stone = blob({
        slot: params.slot,
        family: params.family,
        radius,
        noise,
        seed: deriveSeed(seed, "rock", i),
        detail,
        stretch: { x: random.range(0.9, 1.2), y: params.squash, z: random.range(0.85, 1.1) },
        flatShaded: params.flatShaded,
      });
      const height = 2 * radius * params.squash;
      rocks.push(transformMesh(stone, {
        rotationY: random.range(0, Math.PI * 2),
        position: {
          x: Math.cos(angle) * distance,
          y: -SINK * height,
          z: Math.sin(angle) * distance,
        },
      }));
    }
    const merged = rocks.length === 1 ? rocks[0] : mergeMeshes(rocks);
    return finishMesh([applyToyShading(merged)], [], { seed });
  },
});
