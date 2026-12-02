/**
 * Flower and grass tuft parts of `plant@1` (internal; M11 contract §8).
 *
 * @module
 */

import type { SeededRandom } from "@toyart/core";
import { MeshBuilder } from "../mesh/mesh_builder.ts";
import type { MeshData } from "../mesh/mesh_data.ts";
import { transformMesh } from "../mesh/mesh_ops.ts";
import { bevelledCylinder } from "../mesh/primitives/bevelled_cylinder.ts";
import { blob } from "../mesh/primitives/blob.ts";
import { blade, partSeed, PLANT_FAMILIES, type PlantParams, withSway } from "./plant_parts.ts";

/** A flower: a felt stem with two leaves, a center in `trunkSlot`, petals in `accentSlot`. */
export function flowerParts(p: PlantParams, seed: number, random: SeededRandom): MeshData[] {
  const stemHeight = p.height * 0.78;
  const stem = bevelledCylinder({
    slot: p.canopySlot,
    family: PLANT_FAMILIES.leaves,
    radius: Math.max(0.012, Math.min(p.trunkRadius, p.height * 0.05)),
    height: stemHeight,
    taper: 0.8,
    radialSegments: 6,
    bevelSegments: 1,
  });
  const head = p.height * 0.1;
  const parts = [stem];
  const centerBlob = blob({
    slot: p.trunkSlot,
    family: PLANT_FAMILIES.leaves,
    radius: head * 0.8,
    noise: 0,
    seed,
    detail: 1,
    stretch: { x: 1, y: 0.7, z: 1 },
  });
  parts.push(transformMesh(centerBlob, { position: { x: 0, y: stemHeight, z: 0 } }));
  const petals = Math.max(5, Math.min(8, p.canopyCount + 3));
  for (let i = 0; i < petals; i++) {
    const angle = (i / petals) * Math.PI * 2 + random.range(-0.1, 0.1);
    const petal = blob({
      slot: p.accentSlot,
      family: PLANT_FAMILIES.leaves,
      radius: head * 0.75,
      noise: 0,
      seed: partSeed(seed, "petal", i),
      detail: 1,
      stretch: { x: 0.6, y: 0.35, z: 1.3 },
    });
    parts.push(
      transformMesh(petal, {
        rotationY: angle,
        position: {
          x: Math.sin(angle) * head * 1.2,
          y: stemHeight + head * 0.1,
          z: Math.cos(angle) * head * 1.2,
        },
      }),
    );
  }
  const leaf = blob({
    slot: p.canopySlot,
    family: PLANT_FAMILIES.leaves,
    radius: head,
    noise: 0,
    seed,
    detail: 1,
    stretch: { x: 0.5, y: 0.25, z: 1.4 },
  });
  for (const side of [0, 1]) {
    const angle = side * Math.PI + random.range(-0.4, 0.4);
    parts.push(
      transformMesh(leaf, {
        rotationY: angle,
        position: {
          x: Math.sin(angle) * head,
          y: stemHeight * (0.3 + side * 0.15),
          z: Math.cos(angle) * head,
        },
      }),
    );
  }
  return parts.map((part) => withSway(part, 0, p.height, 0, 1));
}

/** A tuft of 3–7 folded felt blades (canopyCount ± 1), every third in `accentSlot`. */
export function tuftPart(p: PlantParams, random: SeededRandom): MeshData {
  const builder = new MeshBuilder({ family: PLANT_FAMILIES.leaves });
  const slot = builder.slot(p.canopySlot);
  const accent = builder.slot(p.accentSlot);
  const blades = Math.max(3, Math.min(7, p.canopyCount + random.int(-1, 1)));
  const spread = p.height * 0.22;
  for (let i = 0; i < blades; i++) {
    const angle = (i / blades) * Math.PI * 2 + random.range(-0.3, 0.3);
    const at = {
      x: Math.cos(angle) * spread * random.range(0.2, 1),
      z: Math.sin(angle) * spread * random.range(0.2, 1),
    };
    blade(builder, i % 3 === 2 ? accent : slot, random, p.height, p.height * 0.2, at);
  }
  return builder.build();
}
