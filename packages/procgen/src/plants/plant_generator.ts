/**
 * Generator `plant@2` (PROC-08, PROC-36; M11 contract §8, M21 contract §10 and §14.1): trees,
 * bushes, flowers and grass tufts with toy proportions (thick trunks, round canopies), plus the
 * M21 forms `layeredTree`, `fanPalm` and `fern` and flower clusters. Version 2 also adds Mesh
 * Detail (M21 §10).
 *
 * - Implementation note (N): the Generator registry holds one version per name, so `plant@2` is a
 *   superset of `plant@1`: the `plant@1` forms with `scallops: 0` and `clusterCount: 1` (the
 *   defaults) keep their shapes (now with Mesh Detail), and Recipes move to `generatorVersion: 2`.
 *
 * @module
 */

import { deriveSeed, field, SeededRandom } from "@toyart/core";
import { defineGenerator } from "../generator.ts";
import type { GeneratedMesh, MeshData } from "../mesh/mesh_data.ts";
import { finishMesh } from "../mesh/finish_mesh.ts";
import { transformMesh } from "../mesh/mesh_ops.ts";
import { applyToyShading } from "../mesh/shading.ts";
import { NATURE_BAKES, natureMesh } from "../nature/nature_mesh.ts";
import { flowerParts, tuftPart } from "./small_plants.ts";
import { fanPalmParts, fernParts, layeredTreeParts } from "./plant_forms.ts";
import {
  branch,
  branchTip,
  canopyBlob,
  coneLayer,
  partSeed,
  PLANT_FAMILIES,
  PLANT_FORMS,
  type PlantParams,
  trunk,
  withSway,
} from "./plant_parts.ts";

/** Smallest trunk radius of a tree as a share of its height (toy proportions). */
export const MIN_TRUNK_SHARE = 0.06;

/**
 * `plant@2`. Params (default, range): `form` tree/bush/flower/tuft/layeredTree/fanPalm/fern
 * (tree), `height` m 0.1..8 (3),
 * `trunkRadius` m 0.01..0.6 (0.2; trees use at least 6 % of the height), `branchLevels` 0..3 (1),
 * `branchAngle` deg 0..80 (35), `canopyShape` round/cone/puff (round), `canopyCount` 1..8 (3),
 * `canopyRadius` m 0.05..2.5 (1), `canopyNoise` 0..0.3 (0.06), `trunkSlot` (wood; a flower's
 * center), `canopySlot` (canopy; a flower's stem and leaves), `accentSlot` (canopy-light; petals
 * and highlight canopies), `scallops` 0..12 (0; rim lobes of layered-tree and bush clumps),
 * `clusterCount` 1..7 (1; flowers of a `flower` cluster).
 *
 * The M21 forms: `layeredTree` stacks `canopyCount` (2..5) shrinking leaf clumps on a trunk;
 * `fanPalm` puts `canopyCount + 3` drooping fronds on a ringed, leaning trunk; `fern` raises
 * `canopyCount + 4` serrated fronds from the ground. Their leaves bake `paintedStrokes`, their
 * wood `grain` (`MeshData.bake`); the `plant@1` forms keep the family bakes of the style.
 *
 * Trunks and branches are `wood` (sway 0 at the base rising to 0.3 at branch tips); canopies are
 * `felt` (sway 0.4..1 by height). A tuft is 3–7 tapered `felt` blades, sway 0 at the root and 1 at
 * the tip.
 *
 * Mesh LOD (M13 §10.2, `input.lod`): trunks, branches and cone layers get fewer radial and bevel
 * segments, canopy blobs one subdivision fewer per level; a fern keeps fewer, wider fronds (since
 * M23 §6.3: 60 % at lod 1, 40 % at lod 2); flowers and tufts are already minimal. Lod 0 is the
 * M11 output unchanged.
 */
export const plant = defineGenerator({
  name: "plant",
  version: 2,
  doc:
    "Trees, bushes, flowers, grass tufts, layered trees, fan palms and ferns with thick trunks and felt leaves.",
  output: "mesh",
  params: {
    form: field.enum(PLANT_FORMS, { default: "tree", doc: "Plant form." }),
    height: field.number({ default: 3, min: 0.1, max: 8, unit: "m", doc: "Total height." }),
    trunkRadius: field.number({
      default: 0.2,
      min: 0.01,
      max: 0.6,
      unit: "m",
      doc: "Trunk radius.",
    }),
    branchLevels: field.integer({ default: 1, min: 0, max: 3, doc: "Branch pairs up the trunk." }),
    branchAngle: field.number({ default: 35, min: 0, max: 80, unit: "deg", doc: "Branch tilt." }),
    canopyShape: field.enum(["round", "cone", "puff"], { default: "round", doc: "Canopy shape." }),
    canopyCount: field.integer({ default: 3, min: 1, max: 8, doc: "Canopy lobes or layers." }),
    canopyRadius: field.number({
      default: 1,
      min: 0.05,
      max: 2.5,
      unit: "m",
      doc: "Canopy radius.",
    }),
    canopyNoise: field.number({ default: 0.06, min: 0, max: 0.3, doc: "Canopy lumpiness." }),
    trunkSlot: field.string({ default: "wood", doc: "Palette Slot of trunks (flower centers)." }),
    canopySlot: field.string({ default: "canopy", doc: "Palette Slot of canopies (stems)." }),
    accentSlot: field.string({
      default: "canopy-light",
      doc: "Palette Slot of petals, highlights.",
    }),
    scallops: field.integer({
      default: 0,
      min: 0,
      max: 12,
      doc: "Rim lobes of leaf clumps (layeredTree, bush); 0 = smooth.",
    }),
    clusterCount: field.integer({
      default: 1,
      min: 1,
      max: 7,
      doc: "Flowers of a flower cluster.",
    }),
  },
  run(seed, params, input?: { readonly lod?: 0 | 1 | 2 }): GeneratedMesh {
    const lod = input?.lod ?? 0;
    const p: PlantParams = lod === 0 ? params as PlantParams : { ...params as PlantParams, lod };
    const random = new SeededRandom(seed);
    switch (p.form) {
      case "layeredTree":
        return natureForm(layeredTreeParts(p, seed, random), seed);
      case "fanPalm":
        return natureForm(fanPalmParts(p, seed, random), seed);
      case "fern":
        return natureForm(fernParts(p, seed, random), seed);
    }
    const parts = p.form === "tree"
      ? treeParts(p, seed, random)
      : p.form === "bush"
      ? bushParts(p, seed, random)
      : p.form === "flower"
      ? flowerCluster(p, seed, random)
      : [tuftPart(p, random)];
    const top = Math.max(...parts.map((part) => maxY(part)));
    return finishMesh(parts.map((part) => applyToyShading(finishSway(part, top))), [], { seed });
  },
});

/** The M21 forms: leaves bake painted strokes, wood bakes grain. */
function natureForm(parts: MeshData[], seed: number): GeneratedMesh {
  const top = Math.max(...parts.map((part) => maxY(part)));
  return natureMesh(
    parts.map((part) => finishSway(part, top)),
    (family) => family === PLANT_FAMILIES.trunk ? NATURE_BAKES.bark : NATURE_BAKES.leaves,
    [],
    { seed },
  );
}

/** `clusterCount` flowers: the first at the origin, the rest on a seeded ring around it. */
function flowerCluster(p: PlantParams, seed: number, random: SeededRandom): MeshData[] {
  const parts = flowerParts(p, seed, random);
  for (let i = 1; i < p.clusterCount; i++) {
    const local = new SeededRandom(deriveSeed(seed, "cluster", i));
    const angle = (i / (p.clusterCount - 1)) * Math.PI * 2 + local.range(-0.4, 0.4);
    const distance = p.height * local.range(0.35, 0.6);
    const scale = local.range(0.7, 1);
    const yaw = local.range(0, Math.PI * 2);
    const flower = flowerParts(p, deriveSeed(seed, "flower", i), local);
    for (const part of flower) {
      parts.push(transformMesh(part, {
        scale,
        rotationY: yaw,
        position: { x: Math.cos(angle) * distance, y: 0, z: Math.sin(angle) * distance },
      }));
    }
  }
  return parts;
}

/** Canopy (felt) sway 0.4..1 by height; wood and blades keep their own sway. */
function finishSway(part: MeshData, top: number): MeshData {
  if (part.family !== PLANT_FAMILIES.leaves || part.sway.some((s) => s > 0)) return part;
  return withSway(part, 0, top, 0.4, 1);
}

function treeParts(p: PlantParams, seed: number, random: SeededRandom): MeshData[] {
  const radius = Math.min(p.canopyRadius, p.height * 0.45);
  const trunkRadius = Math.max(p.trunkRadius, MIN_TRUNK_SHARE * p.height);
  if (p.canopyShape === "cone") {
    const trunkHeight = p.height * 0.25;
    const parts = [trunk(p, trunkRadius, trunkHeight + 0.1)];
    const layerHeight = ((p.height - trunkHeight) / p.canopyCount) * 1.6;
    for (let i = 0; i < p.canopyCount; i++) {
      const base = trunkHeight +
        ((p.height - trunkHeight - layerHeight) * i) / Math.max(1, p.canopyCount - 1);
      const layerRadius = radius * (1 - (0.55 * i) / Math.max(1, p.canopyCount));
      parts.push(
        coneLayer(
          layerRadius,
          base,
          Math.min(layerHeight, p.height - base),
          i % 2 === 0 ? p.canopySlot : p.accentSlot,
          p.lod,
        ),
      );
    }
    return parts;
  }
  const center = p.height - radius * 0.9;
  const parts = [trunk(p, trunkRadius, Math.max(p.height * 0.3, center))];
  for (let level = 0; level < p.branchLevels; level++) {
    for (let side = 0; side < 2; side++) {
      const yaw = level * 1.9 + side * Math.PI + random.range(-0.3, 0.3);
      const y = center * (0.5 + (0.35 * level) / Math.max(1, p.branchLevels));
      const length = radius * 0.8;
      parts.push(branch(p, trunkRadius * 0.4, length, y, yaw));
      const tip = branchTip(p, length, y, yaw);
      parts.push(
        canopyBlob(
          p,
          partSeed(seed, "branch", level * 2 + side),
          tip,
          radius * 0.42,
          p.canopySlot,
          1,
        ),
      );
    }
  }
  if (p.canopyShape === "puff") {
    const puffs = p.canopyCount + 3;
    for (let i = 0; i < puffs; i++) {
      const theta = (i / puffs) * Math.PI * 2 + random.range(-0.2, 0.2);
      const lift = random.range(-0.35, 0.6);
      const ring = Math.sqrt(1 - lift * lift) * radius * 0.6;
      const at = {
        x: Math.cos(theta) * ring,
        y: center + lift * radius * 0.6,
        z: Math.sin(theta) * ring,
      };
      parts.push(
        canopyBlob(
          p,
          partSeed(seed, "puff", i),
          at,
          radius * 0.5,
          i % 3 === 0 ? p.accentSlot : p.canopySlot,
          1,
        ),
      );
    }
    return parts;
  }
  parts.push(
    canopyBlob(
      p,
      partSeed(seed, "canopy", 0),
      { x: 0, y: center + radius * 0.1, z: 0 },
      radius,
      p.canopySlot,
      p.canopyCount <= 1 ? 3 : 2,
    ),
  );
  for (let i = 1; i < p.canopyCount; i++) {
    const theta = (i / (p.canopyCount - 1)) * Math.PI * 2 + random.range(-0.4, 0.4);
    const lobe = radius * random.range(0.55, 0.72);
    const at = {
      x: Math.cos(theta) * radius * 0.6,
      y: center - radius * random.range(0.1, 0.35),
      z: Math.sin(theta) * radius * 0.6,
    };
    parts.push(
      canopyBlob(
        p,
        partSeed(seed, "canopy", i),
        at,
        lobe,
        i % 2 === 0 ? p.accentSlot : p.canopySlot,
        2,
      ),
    );
  }
  return parts;
}

function bushParts(p: PlantParams, seed: number, random: SeededRandom): MeshData[] {
  const main = Math.min(p.canopyRadius, p.height / 2);
  const parts = [
    canopyBlob(
      p,
      partSeed(seed, "bush", 0),
      { x: 0, y: p.height / 2, z: 0 },
      p.height / 2,
      p.canopySlot,
      2,
      1,
      p.scallops,
    ),
  ];
  for (let i = 1; i < p.canopyCount; i++) {
    const theta = (i / Math.max(1, p.canopyCount - 1)) * Math.PI * 2 + random.range(-0.4, 0.4);
    const lobe = main * random.range(0.5, 0.7);
    const at = {
      x: Math.cos(theta) * main * 0.75,
      y: lobe * 1.7,
      z: Math.sin(theta) * main * 0.75,
    };
    parts.push(
      canopyBlob(
        p,
        partSeed(seed, "bush", i),
        at,
        lobe,
        i % 3 === 0 ? p.accentSlot : p.canopySlot,
        1,
        0.9,
        p.scallops,
      ),
    );
  }
  return parts.map((part) => withSway(part, 0, p.height, 0.2, 0.6));
}

function maxY(mesh: MeshData): number {
  let top = 0;
  for (let i = 1; i < mesh.positions.length; i += 3) top = Math.max(top, mesh.positions[i]);
  return top;
}
