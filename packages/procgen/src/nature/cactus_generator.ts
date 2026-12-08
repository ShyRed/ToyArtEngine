/**
 * Generator `cactus@1` (PROC-36; M21 contract §14.1): segmented toy cacti (barrels and columns
 * with arms) whose ribs carry soft spikes as bumps, with an optional crown (a flower, or the curled
 * stem that makes a lobed barrel a gourd).
 *
 * @module
 */

import { deriveSeed, field, type Seed, SeededRandom, type Vec2 } from "@toyart/core";
import { defineGenerator } from "../generator.ts";
import type { GeneratedMesh, MeshData } from "../mesh/mesh_data.ts";
import { transformMesh } from "../mesh/mesh_ops.ts";
import { bevelledCylinder } from "../mesh/primitives/bevelled_cylinder.ts";
import { blob } from "../mesh/primitives/blob.ts";
import { lathe } from "../mesh/primitives/lathe.ts";
import { pill } from "../mesh/primitives/pill.ts";
import { natureBakeOf, natureMesh } from "./nature_mesh.ts";
import { deformMesh, scallopFactor } from "./scallop.ts";

/** Resolved `cactus@1` params. */
interface CactusParams {
  readonly form: "column" | "barrel";
  readonly height: number;
  readonly radius: number;
  readonly ribs: number;
  readonly ribDepth: number;
  readonly arms: number;
  readonly spikes: number;
  readonly crown: "none" | "flower" | "stem";
  readonly bodySlot: string;
  readonly crownSlot: string;
  readonly family: string;
}

/** Rotation taking +Y to +X (a pill lying along +X). */
const LIE_ALONG_X = { x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 } as const;

/**
 * `cactus@1`. Params (default, range): `form` column/barrel (column), `height` m 0.1..4 (1.4),
 * `radius` m 0.05..1.5 (0.25), `ribs` 0..16 (8) and `ribDepth` 0..0.4 (0.12), `arms` 0..4 (2;
 * columns only), `spikes` 0..1 (0.5; height of the soft bumps on the rib crests), `crown`
 * none/flower/stem (none), `bodySlot` (felt-grass), `crownSlot` (bubblegum; the gourd's stem
 * takes it too), `family` (felt; of the body).
 *
 * Parts: the body in `family`, a flower crown in `felt`, a stem crown in `wood`; each names the
 * bake of its family. Sway 0.
 */
export const cactus = defineGenerator({
  name: "cactus",
  version: 1,
  doc: "Segmented toy cacti and lobed gourds: ribbed bodies with soft bumps, arms and crowns.",
  output: "mesh",
  params: {
    form: field.enum(["column", "barrel"], { default: "column", doc: "Body form." }),
    height: field.number({ default: 1.4, min: 0.1, max: 4, unit: "m", doc: "Body height." }),
    radius: field.number({ default: 0.25, min: 0.05, max: 1.5, unit: "m", doc: "Body radius." }),
    ribs: field.integer({ default: 8, min: 0, max: 16, doc: "Ribs (lobes) around the body." }),
    ribDepth: field.number({ default: 0.12, min: 0, max: 0.4, doc: "Groove depth between ribs." }),
    arms: field.integer({ default: 2, min: 0, max: 4, doc: "Arms of a column." }),
    spikes: field.number({ default: 0.5, min: 0, max: 1, doc: "Soft bumps on the rib crests." }),
    crown: field.enum(["none", "flower", "stem"], { default: "none", doc: "What tops the body." }),
    bodySlot: field.string({ default: "felt-grass", doc: "Palette Slot of the body." }),
    crownSlot: field.string({ default: "bubblegum", doc: "Palette Slot of the crown." }),
    family: field.string({ default: "felt", doc: "Material Family of the body." }),
  },
  run(seed, params): GeneratedMesh {
    const p = params as CactusParams;
    const random = new SeededRandom(seed);
    const body = ribbedBody(p, p.radius, p.height, p.form, random.range(0, Math.PI));
    const parts: MeshData[] = [body];
    if (p.form === "column") parts.push(...armParts(p, random));
    parts.push(...crownParts(p, seed, random));
    return natureMesh(parts, natureBakeOf, [], { seed });
  },
});

/** A ribbed body of `radius` and `height` resting on y = 0. */
function ribbedBody(
  p: CactusParams,
  radius: number,
  height: number,
  form: "column" | "barrel",
  phase: number,
): MeshData {
  const profile = form === "column" ? columnProfile(radius, height) : barrelProfile(radius, height);
  const segments = Math.min(48, Math.max(14, p.ribs * 4));
  const smooth = lathe({ slot: p.bodySlot, family: p.family, profile, segments });
  const spacing = Math.max(0.04, radius * 0.7);
  return deformMesh(smooth, (point) => {
    const theta = Math.atan2(point.z, point.x) + phase;
    const crest = p.ribs > 0 ? Math.abs(Math.cos((p.ribs * theta) / 2)) ** 8 : 0;
    const wave = Math.max(0, Math.cos((2 * Math.PI * point.y) / spacing)) ** 4;
    const factor = scallopFactor(theta, p.ribs, p.ribDepth) + p.spikes * 0.07 * crest * wave;
    point.x *= factor;
    point.z *= factor;
  });
}

/** A column: rounded base, straight sides, a domed top. */
function columnProfile(radius: number, height: number): Vec2[] {
  const dome = Math.min(radius, height / 2);
  const profile: Vec2[] = [{ x: 0, y: 0 }, { x: radius * 0.85, y: 0 }, {
    x: radius,
    y: Math.min(radius * 0.25, height * 0.1),
  }];
  const body = height - dome;
  for (let k = 1; k <= 3; k++) profile.push({ x: radius, y: (body * k) / 3 });
  const steps = 5;
  for (let k = 1; k <= steps; k++) {
    const phi = (k / steps) * (Math.PI / 2);
    profile.push({ x: k === steps ? 0 : radius * Math.cos(phi), y: body + dome * Math.sin(phi) });
  }
  return dedupeProfile(profile);
}

/** A barrel: a squashed sphere with a flat base. */
function barrelProfile(radius: number, height: number): Vec2[] {
  const profile: Vec2[] = [{ x: 0, y: 0 }];
  const steps = 9;
  for (let k = 1; k <= steps; k++) {
    const phi = 0.35 + (k / steps) * (Math.PI - 0.35);
    profile.push({
      x: k === steps ? 0 : radius * Math.sin(phi),
      y: (height * (1 - Math.cos(phi))) / (1 - Math.cos(Math.PI)),
    });
  }
  profile.splice(1, 0, { x: radius * Math.sin(0.35) * 0.9, y: 0 });
  return dedupeProfile(profile);
}

/** Arms of a column: an elbow out of the body, then a ribbed column rising. */
function armParts(p: CactusParams, random: SeededRandom): MeshData[] {
  const parts: MeshData[] = [];
  const start = random.range(0, Math.PI * 2);
  for (let i = 0; i < p.arms; i++) {
    const yaw = start + (i / Math.max(1, p.arms)) * Math.PI * 2 + random.range(-0.3, 0.3);
    const armRadius = p.radius * random.range(0.5, 0.65);
    const y = p.height * random.range(0.3, 0.55);
    const reach = p.radius + armRadius * 1.6;
    const rise = Math.max(armRadius * 2.2, (p.height - y) * random.range(0.45, 0.75));
    const elbow = transformMesh(
      pill({ slot: p.bodySlot, family: p.family, radius: armRadius, length: reach + armRadius }),
      { rotation: LIE_ALONG_X, position: { x: -armRadius * 0.5, y: y + armRadius, z: 0 } },
    );
    const column = transformMesh(
      ribbedBody(p, armRadius, rise, "column", random.range(0, Math.PI)),
      { position: { x: reach - armRadius * 0.5, y: y + armRadius, z: 0 } },
    );
    for (const part of [elbow, column]) parts.push(transformMesh(part, { rotationY: yaw }));
  }
  return parts;
}

/** The crown: five petals around a centre, or a short curled stem. */
function crownParts(p: CactusParams, seed: Seed, random: SeededRandom): MeshData[] {
  if (p.crown === "none") return [];
  const top = p.height;
  if (p.crown === "stem") {
    const stemRadius = Math.max(0.01, p.radius * 0.12);
    const stem = bevelledCylinder({
      slot: p.crownSlot,
      family: "wood",
      radius: stemRadius,
      height: Math.max(stemRadius * 3, p.radius * 0.5),
      taper: 0.7,
      radialSegments: 8,
      bevelSegments: 1,
    });
    const curl = { x: Math.sin(0.25), y: 0, z: 0, w: Math.cos(0.25) };
    return [transformMesh(stem, {
      rotation: curl,
      rotationY: random.range(0, Math.PI * 2),
      position: { x: 0, y: top - stemRadius * 1.5, z: 0 },
    })];
  }
  const petal = p.radius * 0.35;
  const parts: MeshData[] = [];
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 + random.range(-0.15, 0.15);
    const leaf = blob({
      slot: p.crownSlot,
      family: "felt",
      radius: petal,
      noise: 0,
      seed: deriveSeed(seed, "petal", i),
      detail: 1,
      stretch: { x: 0.6, y: 0.35, z: 1.2 },
    });
    parts.push(transformMesh(leaf, {
      rotationY: angle,
      position: {
        x: Math.sin(angle) * petal * 0.9,
        y: top - petal * 0.25,
        z: Math.cos(angle) * petal * 0.9,
      },
    }));
  }
  const centre = blob({
    slot: "sunflower",
    family: "felt",
    radius: petal * 0.55,
    noise: 0,
    seed: deriveSeed(seed, "centre", 0),
    detail: 1,
  });
  parts.push(transformMesh(centre, { position: { x: 0, y: top - petal * 0.2, z: 0 } }));
  return parts;
}

/** Drops consecutive duplicate points of a profile. */
function dedupeProfile(points: Vec2[]): Vec2[] {
  return points.filter((point, index) =>
    index === 0 ||
    Math.hypot(point.x - points[index - 1].x, point.y - points[index - 1].y) > 1e-9
  );
}
