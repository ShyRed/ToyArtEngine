/**
 * The body of a Toy Figure (M21 contract §15.1): torso or body blob, neck, head, arms, hands, legs
 * and feet as rounded lathes on the Toy Rig layout, each with its skinning rule. Torso, arms and
 * legs are bone chains (smooth blends at the joints); head, hands and feet are rigid. Pure.
 *
 * Slots: torso and arms `colors.body`, head and hands `colors.skin`, legs `colors.accent`, feet
 * `colors.body` (humanoid); a critter is all `colors.body` with `colors.skin` paws. One Material
 * Family (`vinyl`).
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { FigurePiece, SkinRule } from "./figure_skin.ts";
import {
  bodyShape,
  capsuleShape,
  type ShapePaint,
  sphereShape,
  type Tessellation,
} from "./figure_shapes.ts";
import { RIG, type ToyRigLayout } from "./toy_rig.ts";
import type { ToyFigureSpec } from "./toy_figure_spec.ts";

/** Material Family of every body piece. */
export const FIGURE_BODY_FAMILY = "vinyl";

const UP: Vec3 = { x: 0, y: 1, z: 0 };
const DOWN: Vec3 = { x: 0, y: -1, z: 0 };

/** The body pieces of `spec` on `layout`. */
export function buildFigureBody(
  spec: ToyFigureSpec,
  layout: ToyRigLayout,
  tess: Tessellation,
): FigurePiece[] {
  const l = layout;
  const critter = spec.archetype === "critter";
  const body: ShapePaint = { slot: spec.colors.body, family: FIGURE_BODY_FAMILY };
  const skin: ShapePaint = { slot: spec.colors.skin, family: FIGURE_BODY_FAMILY };
  const legs: ShapePaint = critter
    ? body
    : { slot: spec.colors.accent, family: FIGURE_BODY_FAMILY };
  const limbTess: Tessellation = { segments: tess.segments, rings: Math.max(4, tess.rings - 2) };
  const smallTess: Tessellation = {
    segments: Math.max(6, tess.segments - 2),
    rings: Math.max(4, tess.rings - 4),
  };
  const torso: SkinRule = {
    kind: "chain",
    bones: [RIG.hips, RIG.spine, RIG.chest, RIG.neck],
    origin: { x: 0, y: 0, z: 0 },
    axis: UP,
    joints: [l.spineY, l.chestY, l.neckY],
  };
  const pieces: FigurePiece[] = [
    {
      mesh: bodyShape(body, tess, {
        bottom: l.torsoBottomY,
        height: l.torsoTopY - l.torsoBottomY,
        radius: l.bodyRadius,
        exponent: critter ? 2 : 2 + 3 * (1 - spec.bodyRoundness),
        taper: critter ? 0.12 : 0.28,
        depth: critter ? 0.95 : 0.85,
      }),
      skin: torso,
    },
    {
      mesh: sphereShape(skin, tess, { x: 0, y: l.headCenterY, z: 0 }, l.headRadius, {
        x: 1,
        y: 0.96,
        z: 0.98,
      }),
      skin: { kind: "rigid", bone: RIG.head },
    },
  ];
  if (!critter) {
    pieces.push({
      mesh: capsuleShape(skin, smallTess, { x: 0, y: l.neckY - l.height * 0.03, z: 0 }, {
        x: 0,
        y: l.headY + l.height * 0.02,
        z: 0,
      }, l.headRadius * 0.32),
      skin: { kind: "rigid", bone: RIG.neck },
    });
  }
  for (const side of [1, -1] as const) {
    const arm = side === 1 ? RIG.upperArmL : RIG.upperArmR;
    const handBone = side === 1 ? RIG.handL : RIG.handR;
    const shoulder = { x: side * l.shoulderX, y: l.shoulderY, z: 0 };
    const hand = { x: side * l.handX, y: l.handY, z: 0 };
    pieces.push({
      mesh: capsuleShape(body, limbTess, shoulder, hand, l.armRadius),
      skin: chainBetween([RIG.chest, arm, handBone], shoulder, hand),
    });
    pieces.push({
      mesh: sphereShape(skin, smallTess, hand, l.handRadius),
      skin: { kind: "rigid", bone: handBone },
    });
    const leg = side === 1 ? RIG.upperLegL : RIG.upperLegR;
    const footBone = side === 1 ? RIG.footL : RIG.footR;
    const hip = { x: side * l.hipX, y: l.hipsY, z: 0 };
    const ankle = { x: side * l.hipX, y: l.ankleY + l.foot.y * 0.5, z: 0 };
    pieces.push({
      mesh: capsuleShape(legs, limbTess, hip, ankle, l.legRadius),
      skin: {
        kind: "chain",
        bones: [RIG.hips, leg, footBone],
        origin: hip,
        axis: DOWN,
        joints: [0, hip.y - ankle.y],
      },
    });
    pieces.push({
      mesh: sphereShape(
        critter ? skin : body,
        smallTess,
        {
          x: side * l.hipX,
          y: l.foot.y,
          z: l.foot.z * 0.35,
        },
        l.foot.y,
        { x: l.foot.x / l.foot.y, y: 1, z: l.foot.z / l.foot.y },
      ),
      skin: { kind: "rigid", bone: footBone },
    });
  }
  return pieces;
}

/** A chain rule from `from` to `to` over `bones` (joints at both ends). */
function chainBetween(bones: readonly number[], from: Vec3, to: Vec3): SkinRule {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const length = Math.hypot(dx, dy, dz) || 1;
  return {
    kind: "chain",
    bones,
    origin: from,
    axis: { x: dx / length, y: dy / length, z: dz / length },
    joints: [0, length],
  };
}
