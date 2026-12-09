/**
 * Generator `mushroom@1` (PROC-36; M21 contract §14.1): giant and small toy mushrooms: a vinyl
 * dome cap with a scalloped rim and raised spots on a curved, bulging clay stem; `count` > 1 makes a
 * cluster.
 *
 * @module
 */

import { deriveSeed, field, type Quat, type Seed, SeededRandom, type Vec2 } from "@toyart/core";
import { defineGenerator } from "../generator.ts";
import type { GeneratedMesh, MeshData } from "../mesh/mesh_data.ts";
import { transformMesh } from "../mesh/mesh_ops.ts";
import { blob } from "../mesh/primitives/blob.ts";
import { lathe } from "../mesh/primitives/lathe.ts";
import { NATURE_BAKES, natureMesh } from "./nature_mesh.ts";
import { deformMesh, scallopRim } from "./scallop.ts";

/** Cap height as a share of the cap radius. */
const CAP_DEPTH = 0.62;
/** Cap height at its rim as a share of the cap height. */
const RIM_SHARE = 0.08;

/** Resolved `mushroom@1` params. */
interface MushroomParams {
  readonly height: number;
  readonly capRadius: number;
  readonly scallops: number;
  readonly scallopDepth: number;
  readonly spots: number;
  readonly stemShare: number;
  readonly stemCurve: number;
  readonly stemBulge: number;
  readonly count: number;
  readonly capSlot: string;
  readonly stemSlot: string;
  readonly spotSlot: string;
}

/**
 * `mushroom@1`. Params (default, range): `height` m 0.05..4 (1.2), `capRadius` m 0.03..2.5 (0.6),
 * `scallops` 0..16 (0) and `scallopDepth` 0..0.3 (0.1) of the cap rim, `spots` 0..24 (6),
 * `stemShare` 0.1..0.6 (0.3; stem radius / cap radius), `stemCurve` 0..0.5 (0.1; sideways bend
 * per metre of stem), `stemBulge` 0..0.6 (0.2; extra radius at the base), `count` 1..7 (1; a
 * cluster around the first), `capSlot` (tomato), `stemSlot` (cream), `spotSlot` (cream).
 *
 * Parts: the cap and spots in `vinyl` (bake `speckle`), the stem in `clay` (bake `lumps`). Sway 0.
 */
export const mushroom = defineGenerator({
  name: "mushroom",
  version: 1,
  doc: "Giant and small toy mushrooms: scalloped vinyl caps with spots on curved clay stems.",
  output: "mesh",
  params: {
    height: field.number({ default: 1.2, min: 0.05, max: 4, unit: "m", doc: "Total height." }),
    capRadius: field.number({ default: 0.6, min: 0.03, max: 2.5, unit: "m", doc: "Cap radius." }),
    scallops: field.integer({ default: 0, min: 0, max: 16, doc: "Rim lobes; 0 = smooth." }),
    scallopDepth: field.number({ default: 0.1, min: 0, max: 0.3, doc: "Rim notch depth." }),
    spots: field.integer({ default: 6, min: 0, max: 24, doc: "Raised spots on the cap." }),
    stemShare: field.number({ default: 0.3, min: 0.1, max: 0.6, doc: "Stem / cap radius." }),
    stemCurve: field.number({ default: 0.1, min: 0, max: 0.5, doc: "Sideways bend of the stem." }),
    stemBulge: field.number({ default: 0.2, min: 0, max: 0.6, doc: "Extra radius at the base." }),
    count: field.integer({ default: 1, min: 1, max: 7, doc: "Mushrooms in a cluster." }),
    capSlot: field.string({ default: "tomato", doc: "Palette Slot of the cap." }),
    stemSlot: field.string({ default: "cream", doc: "Palette Slot of the stem." }),
    spotSlot: field.string({ default: "cream", doc: "Palette Slot of the spots." }),
  },
  run(seed, params): GeneratedMesh {
    const p = params as MushroomParams;
    const parts: MeshData[] = [];
    for (let i = 0; i < p.count; i++) {
      const local = new SeededRandom(deriveSeed(seed, "mushroom", i));
      const scale = i === 0 ? 1 : local.range(0.45, 0.8);
      const angle = local.range(0, Math.PI * 2);
      const distance = i === 0 ? 0 : p.capRadius * local.range(1.1, 1.6);
      const yaw = local.range(0, Math.PI * 2);
      for (const part of oneMushroom(p, deriveSeed(seed, "one", i), local)) {
        parts.push(transformMesh(part, {
          scale,
          rotationY: yaw,
          position: { x: Math.cos(angle) * distance, y: 0, z: Math.sin(angle) * distance },
        }));
      }
    }
    return natureMesh(
      parts,
      (family) => family === "vinyl" ? NATURE_BAKES.vinyl : NATURE_BAKES.lumps,
      [],
      { seed },
    );
  },
});

/** One mushroom at the origin: stem, cap, spots. */
function oneMushroom(p: MushroomParams, seed: Seed, random: SeededRandom): MeshData[] {
  const capHeight = Math.min(p.capRadius * CAP_DEPTH, p.height * 0.6);
  const stemHeight = Math.max(p.height - capHeight * 0.75, p.height * 0.2);
  const stemRadius = p.capRadius * p.stemShare;
  const bend = p.stemCurve * stemHeight;
  const segments = Math.min(48, Math.max(14, p.scallops * 3));
  const stem = deformMesh(
    lathe({ slot: p.stemSlot, family: "clay", profile: stemProfile(p, stemHeight, stemRadius) }),
    (point) => {
      const t = point.y / stemHeight;
      point.x += bend * t * t;
    },
  );
  const cap = scallopRim(
    lathe({
      slot: p.capSlot,
      family: "vinyl",
      profile: capProfile(p.capRadius, capHeight),
      segments,
    }),
    {
      count: p.scallops,
      depth: p.scallopDepth,
      rimY: capHeight * RIM_SHARE,
      band: capHeight * 0.3,
      phase: random.range(0, Math.PI),
    },
  );
  const capBase = { x: bend, y: stemHeight - capHeight * 0.3, z: 0 };
  const parts = [stem, transformMesh(cap, { position: capBase })];
  for (let i = 0; i < p.spots; i++) {
    const theta = random.range(0, Math.PI * 2);
    const phi = random.range(0.45, 1.3); // from the rim (0) towards the top (π/2)
    const normal = {
      x: Math.cos(phi) * Math.cos(theta) * capHeight / p.capRadius,
      y: Math.sin(phi),
      z: Math.cos(phi) * Math.sin(theta) * capHeight / p.capRadius,
    };
    const spotRadius = p.capRadius * random.range(0.1, 0.16);
    const spot = blob({
      slot: p.spotSlot,
      family: "vinyl",
      radius: spotRadius,
      noise: 0.05,
      seed: deriveSeed(seed, "spot", i),
      detail: 1,
      stretch: { x: 1, y: 0.3, z: 1 },
    });
    const surface = {
      x: capBase.x + Math.cos(phi) * Math.cos(theta) * p.capRadius * 0.96,
      y: capBase.y + capHeight * RIM_SHARE + Math.sin(phi) * capHeight * (1 - RIM_SHARE) * 0.96,
      z: capBase.z + Math.cos(phi) * Math.sin(theta) * p.capRadius * 0.96,
    };
    // Half the spot's thickness sinks into the cap, so only a raised dot shows.
    const rotation = upTo(normal);
    const sink = transformMesh(spot, { position: { x: 0, y: -spotRadius * 0.2, z: 0 } });
    parts.push(
      hugDome(
        transformMesh(sink, { rotation, position: surface }),
        capBase,
        p.capRadius,
        capHeight,
      ),
    );
  }
  return parts;
}

/** How far a spot may rise above the cap dome, as a share of the dome's size. */
const SPOT_RISE = 0.025;

/**
 * Pulls every vertex of a spot that rises more than {@link SPOT_RISE} above the cap's dome (an
 * ellipsoid of `radius` and `height` over `base`) back onto that shell, so flat spots follow the
 * curve instead of standing off it at the rim.
 */
function hugDome(
  spot: MeshData,
  base: { readonly x: number; readonly y: number; readonly z: number },
  radius: number,
  height: number,
): MeshData {
  const rim = height * RIM_SHARE;
  const dome = height - rim;
  return deformMesh(spot, (point) => {
    const x = point.x - base.x, y = point.y - base.y - rim, z = point.z - base.z;
    const s = Math.hypot(Math.hypot(x, z) / radius, y / dome);
    if (s <= 1 + SPOT_RISE) return;
    const k = (1 + SPOT_RISE) / s;
    point.x = base.x + x * k;
    point.y = base.y + rim + y * k;
    point.z = base.z + z * k;
  });
}

/** Stem profile (radius, y) bottom to top: a bulging base narrowing towards the cap. */
function stemProfile(p: MushroomParams, height: number, radius: number): Vec2[] {
  const profile: Vec2[] = [{ x: 0, y: 0 }];
  const rings = 6;
  for (let k = 0; k <= rings; k++) {
    const t = k / rings;
    const bulge = 1 + p.stemBulge * (1 - t) * (1 - t) * 1.4;
    profile.push({ x: radius * bulge * (1 - 0.18 * t), y: t * height });
  }
  profile.push({ x: 0, y: height });
  return profile;
}

/** Cap profile: a soft underside rising to the rim, then a dome to the top. */
function capProfile(radius: number, height: number): Vec2[] {
  const rim = height * RIM_SHARE;
  const profile: Vec2[] = [
    { x: 0, y: rim * 2.2 },
    { x: radius * 0.55, y: rim * 0.9 },
    { x: radius * 0.9, y: 0 },
    { x: radius, y: rim },
  ];
  const steps = 7;
  for (let k = 1; k <= steps; k++) {
    const phi = (k / steps) * (Math.PI / 2);
    profile.push({
      x: k === steps ? 0 : radius * Math.cos(phi),
      y: rim + (height - rim) * Math.sin(phi),
    });
  }
  return profile;
}

/** The rotation taking +Y onto the direction `to` (normalised here). */
function upTo(to: { x: number; y: number; z: number }): Quat {
  const length = Math.hypot(to.x, to.y, to.z);
  const x = to.x / length, y = to.y / length, z = to.z / length;
  // Axis = up × to = (z, 0, −x); half-angle form: q = (axis, 1 + up·to), normalised.
  const w = 1 + y;
  if (w < 1e-6) return { x: 1, y: 0, z: 0, w: 0 };
  const n = Math.hypot(z, x, w);
  return { x: z / n, y: 0, z: -x / n, w: w / n };
}
