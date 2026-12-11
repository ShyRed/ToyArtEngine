/**
 * The forms `plant@2` adds (PROC-36; M21 contract §14.1): `layeredTree` (2–5 stacked leaf clumps
 * with scalloped rims on a thick trunk), `fanPalm` (a ringed, leaning trunk under a crown of
 * drooping fronds) and `fern` (fronds rising from the ground). Leaves are bevelled felt blobs.
 * Internal.
 *
 * @module
 */

import type { Seed, SeededRandom } from "@toyart/core";
import type { MeshData } from "../mesh/mesh_data.ts";
import { transformMesh } from "../mesh/mesh_ops.ts";
import { bevelledCylinder } from "../mesh/primitives/bevelled_cylinder.ts";
import { blob } from "../mesh/primitives/blob.ts";
import { frond, leafClump } from "../nature/leaf_clumps.ts";
import { swayByDistance } from "../nature/nature_mesh.ts";
import { deformMesh } from "../nature/scallop.ts";
import {
  lodDetail,
  lodSegments,
  partSeed,
  PLANT_FAMILIES,
  type PlantParams,
  withSway,
} from "./plant_parts.ts";

/** Notch depth of scalloped clump rims. */
const SCALLOP_DEPTH = 0.16;
/** Height / width of a layered tree's clumps. */
const CLUMP_SQUASH = 0.5;

/** A layered tree: a tapered trunk under 2–5 stacked, shrinking leaf clumps. */
export function layeredTreeParts(p: PlantParams, seed: Seed, random: SeededRandom): MeshData[] {
  const layers = Math.max(2, Math.min(5, p.canopyCount));
  const radius = Math.min(p.canopyRadius, p.height * 0.45);
  const radii: number[] = [];
  for (let i = 0; i < layers; i++) radii.push(radius * (1 - (0.42 * i) / (layers - 1)));
  const top = radii[layers - 1] * CLUMP_SQUASH * 2;
  let spacing = radius * 0.55;
  const lastBottom = p.height - top;
  if (lastBottom - (layers - 1) * spacing < p.height * 0.3) {
    spacing = Math.max(0.01, (lastBottom - p.height * 0.3) / Math.max(1, layers - 1));
  }
  const firstBottom = lastBottom - (layers - 1) * spacing;
  const trunkRadius = Math.max(p.trunkRadius, 0.06 * p.height);
  const trunkHeight = firstBottom + radii[0] * CLUMP_SQUASH;
  const trunk = bevelledCylinder({
    slot: p.trunkSlot,
    family: PLANT_FAMILIES.trunk,
    radius: trunkRadius,
    height: trunkHeight,
    taper: 0.65,
    radialSegments: lodSegments(10, p.lod),
    bevelSegments: p.lod ? 1 : 2,
  });
  const parts = [withSway(trunk, 0, trunkHeight, 0, 0.15)];
  for (let i = 0; i < layers; i++) {
    const clump = leafClump({
      slot: i % 2 === 0 ? p.canopySlot : p.accentSlot,
      family: PLANT_FAMILIES.leaves,
      seed: partSeed(seed, "layer", i),
      radius: radii[i],
      squash: CLUMP_SQUASH,
      scallops: p.scallops,
      scallopDepth: SCALLOP_DEPTH,
      noise: p.canopyNoise,
      detail: lodDetail(2, p.lod),
    });
    const jitter = radius * 0.06;
    parts.push(transformMesh(clump, {
      rotationY: random.range(0, Math.PI * 2),
      position: {
        x: random.range(-jitter, jitter),
        y: firstBottom + i * spacing,
        z: random.range(-jitter, jitter),
      },
    }));
  }
  return parts;
}

/** A fan palm: a ringed trunk leaning by up to 20 % of its height, a crown of 4–11 fronds. */
export function fanPalmParts(p: PlantParams, seed: Seed, random: SeededRandom): MeshData[] {
  const trunkHeight = p.height * 0.86;
  const trunkRadius = Math.max(p.trunkRadius, 0.04 * p.height);
  const lean = p.height * random.range(0.08, 0.2);
  const leanYaw = random.range(0, Math.PI * 2);
  const rings = Math.max(3, Math.round(trunkHeight / (trunkRadius * 2.2)));
  const straight = bevelledCylinder({
    slot: p.trunkSlot,
    family: PLANT_FAMILIES.trunk,
    radius: trunkRadius,
    height: trunkHeight,
    taper: 0.75,
    radialSegments: lodSegments(10, p.lod),
    bevelSegments: 1,
  });
  const offset = (y: number) => lean * (y / trunkHeight) * (y / trunkHeight);
  const ringed = deformMesh(straight, (point) => {
    const t = point.y / trunkHeight;
    const ring = 1 + 0.1 * Math.abs(Math.sin(Math.PI * rings * t));
    point.x = point.x * ring + Math.cos(leanYaw) * offset(point.y);
    point.z = point.z * ring + Math.sin(leanYaw) * offset(point.y);
  });
  const crown = {
    x: Math.cos(leanYaw) * lean,
    y: trunkHeight,
    z: Math.sin(leanYaw) * lean,
  };
  const parts = [withSway(ringed, 0, trunkHeight, 0, 0.3)];
  const fronds = Math.max(4, Math.min(11, p.canopyCount + 3));
  const length = Math.max(0.2, p.canopyRadius * 1.25);
  const leaves: MeshData[] = [];
  for (let i = 0; i < fronds; i++) {
    leaves.push(frond({
      slot: i % 3 === 0 ? p.accentSlot : p.canopySlot,
      family: PLANT_FAMILIES.leaves,
      seed: partSeed(seed, "frond", i),
      length,
      width: length * 0.3,
      droop: length * random.range(0.3, 0.45),
      leaflets: 4,
      pitch: random.range(0.2, 0.45),
      yaw: (i / fronds) * Math.PI * 2 + random.range(-0.2, 0.2),
      base: crown,
    }));
  }
  const heart = blob({
    slot: p.canopySlot,
    family: PLANT_FAMILIES.leaves,
    radius: trunkRadius * 1.3,
    noise: 0.1,
    seed: partSeed(seed, "heart", 0),
    detail: 1,
    stretch: { x: 1, y: 0.8, z: 1 },
  });
  leaves.push(transformMesh(heart, { position: { ...crown, y: crown.y - trunkRadius * 0.6 } }));
  for (const leaf of leaves) parts.push(swayByDistance(leaf, crown, length));
  return parts;
}

/**
 * Fronds a fern keeps at a mesh level of detail (TUNED, M23 contract §6.3): every frond at lod 0,
 * 60 % at lod 1 and 40 % at lod 2, never fewer than 3. A frond is one blob at its minimum detail,
 * so the frond count is what a far fern can lose.
 */
export function fernFronds(fronds: number, lod: 0 | 1 | 2 = 0): number {
  if (lod === 0) return fronds;
  return Math.max(3, Math.round(fronds * (lod === 1 ? 0.6 : 0.4)));
}

/**
 * A fern: 5–12 serrated fronds rising from the ground and arching over. At mesh lod 1 and 2 it
 * keeps fewer, wider fronds ({@link fernFronds}) around the same rosette; lod 0 is unchanged.
 */
export function fernParts(p: PlantParams, seed: Seed, random: SeededRandom): MeshData[] {
  const full = Math.max(5, Math.min(12, p.canopyCount + 4));
  const fronds = fernFronds(full, p.lod);
  // Fewer fronds at a far lod are widened (at most 1.4 ×) so the rosette keeps its mass.
  const widen = Math.min(1.4, full / fronds);
  const length = p.height * 1.15;
  const root = { x: 0, y: 0, z: 0 };
  const parts: MeshData[] = [];
  for (let i = 0; i < fronds; i++) {
    const leaf = frond({
      slot: i % 4 === 0 ? p.accentSlot : p.canopySlot,
      family: PLANT_FAMILIES.leaves,
      seed: partSeed(seed, "fern", i),
      length: length * random.range(0.8, 1),
      width: length * 0.22 * widen,
      droop: length * random.range(0.45, 0.6),
      leaflets: 6,
      pitch: random.range(0.75, 1.05),
      yaw: (i / fronds) * Math.PI * 2 + random.range(-0.25, 0.25),
      base: root,
    });
    parts.push(swayByDistance(leaf, root, length));
  }
  return parts;
}
