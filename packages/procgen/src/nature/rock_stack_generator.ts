/**
 * Generator `rockStack@1` (PROC-36; M21 contract §14.1): stacks of rounded, bevelled blocks
 * (cairns, stepping stones), cliff tiers with rolled grass lips, and strewn toy bones.
 *
 * - Implementation note (N): the shipped Recipe `bones.toy` (§14.2) needs a Generator and none of
 *   §14.1 names one, so `rockStack@1` builds it as `form: "bones"`: the same rounded-block toolkit
 *   lying on the ground.
 *
 * @module
 */

import { deriveSeed, field, SeededRandom } from "@toyart/core";
import { defineGenerator } from "../generator.ts";
import type { GeneratedMesh, MeshData } from "../mesh/mesh_data.ts";
import { transformMesh } from "../mesh/mesh_ops.ts";
import { blob } from "../mesh/primitives/blob.ts";
import { pill } from "../mesh/primitives/pill.ts";
import { roundedBox } from "../mesh/primitives/rounded_box.ts";
import { NATURE_BAKES, natureBakeOf, natureMesh } from "./nature_mesh.ts";

/** Resolved `rockStack@1` params. */
interface RockStackParams {
  readonly form: "stack" | "cliffTier" | "bones";
  readonly count: number;
  readonly size: number;
  readonly squash: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly tiers: number;
  readonly bevel: number;
  readonly slot: string;
  readonly lipSlot: string;
  readonly family: string;
}

/** Rotation taking +Y to +X (a pill lying along +X). */
const LIE_ALONG_X = { x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 } as const;

/**
 * `rockStack@1`. Params (default, range): `form` stack/cliffTier/bones (stack); stacks and bones:
 * `count` 1..6 (3) blocks or bones, `size` m 0.1..4 (0.8; block width, bone length), `squash`
 * 0.1..1 (0.45; block height / width); cliff tiers: `width` m 0.5..16 (4), `height` m 0.2..8 (2),
 * `depth` m 0.3..8 (2), `tiers` 1..4 (2); `bevel` 0..0.5 (0.3; edge radius / block height), `slot`
 * (pebble-blue-gray), `lipSlot` (felt-grass; rolled lips of cliff tiers), `family` (clay).
 *
 * Parts: blocks in `family` (bake `layerLines`; bones bake their family's), lips in `felt` (bake
 * `paintedStrokes`). Sway 0.
 */
export const rockStack = defineGenerator({
  name: "rockStack",
  version: 1,
  doc: "Stacks of rounded blocks, cliff tiers with rolled grass lips, and strewn toy bones.",
  output: "mesh",
  params: {
    form: field.enum(["stack", "cliffTier", "bones"], { default: "stack", doc: "What to build." }),
    count: field.integer({ default: 3, min: 1, max: 6, doc: "Blocks of a stack, bones." }),
    size: field.number({ default: 0.8, min: 0.1, max: 4, unit: "m", doc: "Block width." }),
    squash: field.number({ default: 0.45, min: 0.1, max: 1, doc: "Block height / width." }),
    width: field.number({ default: 4, min: 0.5, max: 16, unit: "m", doc: "Cliff width." }),
    height: field.number({ default: 2, min: 0.2, max: 8, unit: "m", doc: "Cliff height." }),
    depth: field.number({ default: 2, min: 0.3, max: 8, unit: "m", doc: "Cliff depth." }),
    tiers: field.integer({ default: 2, min: 1, max: 4, doc: "Cliff tiers." }),
    bevel: field.number({ default: 0.3, min: 0, max: 0.5, doc: "Edge radius / block height." }),
    slot: field.string({ default: "pebble-blue-gray", doc: "Palette Slot of the blocks." }),
    lipSlot: field.string({ default: "felt-grass", doc: "Palette Slot of rolled lips." }),
    family: field.string({ default: "clay", doc: "Material Family of the blocks." }),
  },
  run(seed, params): GeneratedMesh {
    const p = params as RockStackParams;
    const random = new SeededRandom(seed);
    if (p.form === "bones") {
      return natureMesh(boneParts(p, seed, random), natureBakeOf, [], { seed });
    }
    const parts = p.form === "stack" ? stackParts(p, random) : cliffParts(p, random);
    return natureMesh(
      parts,
      (family) => family === p.family ? NATURE_BAKES.stone : NATURE_BAKES.leaves,
      [],
      { seed },
    );
  },
});

/** `count` blocks, each a little smaller than the one below, turned and nudged by the seed. */
function stackParts(p: RockStackParams, random: SeededRandom): MeshData[] {
  const parts: MeshData[] = [];
  let y = 0;
  for (let i = 0; i < p.count; i++) {
    const shrink = 1 - (0.5 * i) / Math.max(1, p.count);
    const width = p.size * shrink * random.range(0.85, 1.1);
    const depth = width * random.range(0.7, 1);
    const height = Math.max(0.02, width * p.squash * random.range(0.85, 1.15));
    const block = roundedBox({
      slot: p.slot,
      family: p.family,
      size: { x: width, y: height, z: depth },
      radius: height * p.bevel + 1e-4,
    });
    const nudge = width * 0.08;
    parts.push(transformMesh(block, {
      rotationY: random.range(0, Math.PI),
      position: { x: random.range(-nudge, nudge), y, z: random.range(-nudge, nudge) },
    }));
    y += height * 0.96;
  }
  return parts;
}

/** `tiers` receding blocks, each with a rolled lip along its front top edge. */
function cliffParts(p: RockStackParams, random: SeededRandom): MeshData[] {
  const parts: MeshData[] = [];
  const tierHeight = p.height / p.tiers;
  const lipRadius = Math.min(0.15, tierHeight * 0.12, p.depth * 0.1);
  for (let t = 0; t < p.tiers; t++) {
    const width = p.width * (1 - 0.08 * t) * random.range(0.95, 1);
    const depth = p.depth * (1 - 0.22 * t);
    const back = (p.depth - depth) / 2 + p.depth * 0.06 * t;
    const block = roundedBox({
      slot: p.slot,
      family: p.family,
      size: { x: width, y: tierHeight, z: depth },
      radius: Math.min(tierHeight, depth) * p.bevel * 0.6 + 1e-4,
    });
    parts.push(transformMesh(block, { position: { x: 0, y: t * tierHeight, z: -back } }));
    const lip = pill({ slot: p.lipSlot, family: "felt", radius: lipRadius, length: width * 0.98 });
    parts.push(transformMesh(lip, {
      rotation: LIE_ALONG_X,
      position: {
        x: -width * 0.49,
        y: (t + 1) * tierHeight - lipRadius * 0.4,
        z: -back + depth / 2 - lipRadius * 0.8,
      },
    }));
  }
  return parts;
}

/** `count` toy bones (a shaft with two knobs at each end) lying around the origin. */
function boneParts(p: RockStackParams, seed: number, random: SeededRandom): MeshData[] {
  const parts: MeshData[] = [];
  for (let i = 0; i < p.count; i++) {
    const length = p.size * (i === 0 ? 1 : random.range(0.6, 0.9));
    const radius = length * 0.08;
    const knob = radius * 1.6;
    const shaft = transformMesh(pill({ slot: p.slot, family: p.family, radius, length }), {
      rotation: LIE_ALONG_X,
      position: { x: -length / 2, y: knob, z: 0 },
    });
    const bone = [shaft];
    for (const end of [-1, 1]) {
      for (const side of [-1, 1]) {
        const ball = blob({
          slot: p.slot,
          family: p.family,
          radius: knob,
          noise: 0.04,
          seed: deriveSeed(seed, "knob", i * 4 + (end + 1) + (side + 1) / 2),
          detail: 1,
        });
        bone.push(transformMesh(ball, {
          position: { x: end * (length / 2 - knob * 0.6), y: 0, z: side * knob * 0.75 },
        }));
      }
    }
    const angle = random.range(0, Math.PI * 2);
    const distance = i === 0 ? 0 : p.size * random.range(0.3, 0.7);
    const yaw = random.range(0, Math.PI * 2);
    for (const piece of bone) {
      parts.push(transformMesh(piece, {
        rotationY: yaw,
        position: { x: Math.cos(angle) * distance, y: 0, z: Math.sin(angle) * distance },
      }));
    }
  }
  return parts;
}
