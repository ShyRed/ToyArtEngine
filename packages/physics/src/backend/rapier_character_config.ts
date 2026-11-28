/**
 * Rapier settings of Character Controllers (PHY-09; M02 contract §5.3): the KCC offset, the
 * measured slope and step margins, the capsule collider descriptor and the configuration of the own
 * and the carry KCC. The per-Tick move is in rapier_character.ts.
 *
 * @module
 */

import type { ComponentData } from "@toyart/core";
import { SOLVER_CLASS } from "../collision_layers.ts";
import type { CharacterController } from "../components/character_controller.ts";
import type {
  ColliderDesc,
  KinematicCharacterController,
  RapierModule,
  RapierVector,
} from "./rapier_types.ts";

/** Component data of `characterController`. */
type CharacterControllerData = ComponentData<typeof CharacterController>;

const DEG = Math.PI / 180;
const UP: RapierVector = { x: 0, y: 1, z: 0 };

/** KCC offset (skin) of both controllers, m (`world.createCharacterController(CHARACTER_OFFSET)`). */
export const CHARACTER_OFFSET = 0.01;
/** Added to slopeLimitDeg for Rapier's climb angle: a slope exactly at the limit stalls (§0.1). */
export const SLOPE_MARGIN_DEG = 0.5;
/** Added to stepHeight for autostep: 0.30 m steps climb, 0.40 m block (§0.1). */
export const STEP_MARGIN = 0.05;
/** Autostep minimum free width on the step, m. */
export const AUTOSTEP_MIN_WIDTH = 0.2;
/** One-way colliders block only feet at or above their top minus this, m (§6.2). */
export const ONE_WAY_TOLERANCE = 0.02;
/** Ground normals within this of cos(slopeLimitDeg) still count (Rapier normals are f32). */
export const GROUND_NORMAL_TOLERANCE = 1e-4;
/** A collision with |normal.y| below this is a wall (§5.5 step 8). */
export const WALL_NORMAL_Y = 0.3;
/** A collision with normal.y below this is a ceiling (§5.5 step 8). */
export const CEILING_NORMAL_Y = -0.7;
/** Half the capsule's cylinder part: (height − 2·radius) / 2, never negative. */
export function capsuleHalfHeight(height: number, radius: number): number {
  return Math.max(0, (height - 2 * radius) / 2);
}

/**
 * The character's capsule collider (§5.3): `ActiveCollisionTypes.ALL` so it enters static sensors,
 * solver class DEFAULT, the layer's collision groups.
 */
export function characterColliderDesc(
  rapier: RapierModule,
  data: Readonly<CharacterControllerData>,
  collisionGroups: number,
): ColliderDesc {
  return rapier.ColliderDesc.capsule(capsuleHalfHeight(data.height, data.radius), data.radius)
    .setCollisionGroups(collisionGroups)
    .setSolverGroups(SOLVER_CLASS.DEFAULT)
    .setActiveCollisionTypes(rapier.ActiveCollisionTypes.ALL);
}

/**
 * The §5.3 settings, applied at creation and whenever slopeLimitDeg, stepHeight, snapDistance or
 * pushMass change. Own KCC: up (0, 1, 0), climb angle slopeLimitDeg + 0.5°, slide angle
 * slopeLimitDeg, autostep stepHeight + 0.05 m (min width 0.2 m, dynamic bodies included), snap to
 * ground snapDistance, sliding on, pushes dynamic bodies with pushMass. Carry KCC: up, no snap, no
 * autostep, Rapier's default slopes, sliding on, no pushing.
 */
export function configureCharacterControllers(
  kcc: KinematicCharacterController,
  carryKcc: KinematicCharacterController,
  data: Readonly<CharacterControllerData>,
): void {
  kcc.setUp(UP);
  kcc.setMaxSlopeClimbAngle((data.slopeLimitDeg + SLOPE_MARGIN_DEG) * DEG);
  kcc.setMinSlopeSlideAngle(data.slopeLimitDeg * DEG);
  if (data.stepHeight > 0) {
    kcc.enableAutostep(data.stepHeight + STEP_MARGIN, AUTOSTEP_MIN_WIDTH, true);
  } else {
    kcc.disableAutostep();
  }
  if (data.snapDistance > 0) kcc.enableSnapToGround(data.snapDistance);
  else kcc.disableSnapToGround();
  kcc.setSlideEnabled(true);
  kcc.setApplyImpulsesToDynamicBodies(data.pushMass > 0);
  kcc.setCharacterMass(data.pushMass > 0 ? data.pushMass : null);
  carryKcc.setUp(UP);
  carryKcc.disableAutostep();
  carryKcc.disableSnapToGround();
  carryKcc.setSlideEnabled(true);
  carryKcc.setApplyImpulsesToDynamicBodies(false);
}
