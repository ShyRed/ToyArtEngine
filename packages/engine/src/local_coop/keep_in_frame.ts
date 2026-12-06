/**
 * The Group Camera's Keep-in-Frame Rules (M20 contract §8.5, ADR 0101; lazy). Both run only while
 * the last Tick framing has two or more targets and reached its limit (`atLimit`), and both are
 * pure functions of simulated state (invariant 5):
 *
 * - **push** (`engine.groupPush`, tick, after `engine.playerIntent`): for each active Local Player
 *   Character whose position lies within `pushEdgeSlack` of the limit frame's edge or beyond, the
 *   part of `characterIntent.move` (in world XZ, after the camera-yaw rotation) that points out of
 *   the frame is removed. Nobody is teleported by push.
 * - **catch-up timers** (`engine.groupFraming`, postTick, after the Tick framing): a Player
 *   outside the frame (`inFrame` false) for `catchUpSeconds` worth of Ticks is respawned beside
 *   the anchor subset (`respawnNearGroup`); the timer resets when back in frame. Under push this
 *   catches a Player that physics pushed out; under catchUp it is the rule itself.
 *
 * Allocation-free per Tick.
 *
 * @module
 */

import { degToRad, type World } from "@toyart/core";
import { GROUP_CAMERA_DEFAULTS } from "@toyart/render";
import type { GroupPlacement } from "./group_placement.ts";
import type { TickFraming } from "./tick_framing.ts";

/** The frame axes and slopes of the last Tick framing (module scratch, refilled per run). */
const basis = { rightX: 0, rightZ: 0, upX: 0, upY: 0, upZ: 0, fwdX: 0, fwdY: 0, fwdZ: 0 };
/** Up to two outward normals in world XZ (right edge, then the top/bottom edge). */
const normals = { count: 0, x0: 0, z0: 0, x1: 0, z1: 0 };

/** The keep-in-frame rules of one World. */
export class KeepInFrame {
  readonly #world: World;
  readonly #framing: TickFraming;
  readonly #placement: GroupPlacement;
  /** Ticks outside the frame per slot (0–3). */
  readonly #outside = new Int32Array(4);

  constructor(world: World, framing: TickFraming, placement: GroupPlacement) {
    this.#world = world;
    this.#framing = framing;
    this.#placement = placement;
  }

  /** True when the rules apply to the last Tick framing (two or more targets, at the limit). */
  get engaged(): boolean {
    const framing = this.#framing;
    return framing.active && framing.targets.length >= 2 && framing.framing.atLimit;
  }

  /** `engine.groupPush`: removes outward move intent at the limit frame's edge (push mode only). */
  push(): void {
    const framing = this.#framing;
    if (!this.engaged || framing.keepInFrame !== "push") return;
    fillBasis(framing);
    const view = framing.view;
    const slope = Math.tan(degToRad(view.verticalFovDeg) / 2) * (1 - framing.settings.margin);
    const slopeX = slope * view.aspect;
    const keep = 1 - GROUP_CAMERA_DEFAULTS.pushEdgeSlack;
    const centre = framing.framing.centre;
    const distance = framing.framing.distance;
    const world = this.#world;
    const targets = framing.targets;
    for (let index = 0; index < targets.length; index++) {
      if (targets[index].slot > 3) continue; // companions have no intent to clamp
      const entity = world.get(framing.entityAt(index));
      const intent = entity?.characterIntent;
      const position = entity?.transform?.position;
      if (entity === undefined || intent === undefined || position === undefined) continue;
      const dx = position.x - centre.x;
      const dy = position.y - centre.y;
      const dz = position.z - centre.z;
      const right = dx * basis.rightX + dz * basis.rightZ;
      const up = dx * basis.upX + dy * basis.upY + dz * basis.upZ;
      const depth = dx * basis.fwdX + dy * basis.fwdY + dz * basis.fwdZ;
      const halfY = slope * (distance + depth);
      const halfX = slopeX * (distance + depth);
      normals.count = 0;
      if (Math.abs(right) >= halfX * keep) {
        const sign = right > 0 ? 1 : -1;
        addNormal(sign * basis.rightX, sign * basis.rightZ);
      }
      if (Math.abs(up) >= halfY * keep) {
        const length = Math.sqrt(basis.upX * basis.upX + basis.upZ * basis.upZ);
        if (length > 1e-6) {
          const sign = up > 0 ? 1 : -1;
          addNormal((sign * basis.upX) / length, (sign * basis.upZ) / length);
        }
      }
      if (normals.count === 0) continue;
      const platformer = entity.characterController?.movement.mode === "platformer";
      clampIntent(intent, platformer);
    }
  }

  /** `engine.groupFraming` after the framing: counts Ticks outside the frame and respawns. */
  catchUp(): void {
    const outside = this.#outside;
    if (!this.engaged) {
      outside.fill(0);
      return;
    }
    const framing = this.#framing;
    const limit = Math.max(
      1,
      Math.round(framing.catchUpSeconds * this.#world.resource("time").tickRate),
    );
    const targets = framing.targets;
    let seen = 0;
    for (let index = 0; index < targets.length; index++) {
      const slot = targets[index].slot;
      if (slot > 3) continue;
      seen |= 1 << slot;
      if (framing.framing.inFrame[index]) {
        outside[slot] = 0;
        continue;
      }
      outside[slot]++;
      if (outside[slot] >= limit) {
        outside[slot] = 0;
        this.#placement.respawn(framing.entityAt(index));
      }
    }
    for (let slot = 0; slot < 4; slot++) if ((seen & (1 << slot)) === 0) outside[slot] = 0;
  }
}

/** The camera basis of the framing's view (followPose conventions, as `frameGroup`). */
function fillBasis(framing: TickFraming): void {
  const yaw = degToRad(framing.view.yawDeg);
  const pitch = degToRad(framing.view.pitchDeg);
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);
  const sinPitch = Math.sin(pitch);
  const cosPitch = Math.cos(pitch);
  basis.rightX = cosYaw;
  basis.rightZ = -sinYaw;
  basis.upX = -sinYaw * sinPitch;
  basis.upY = cosPitch;
  basis.upZ = -cosYaw * sinPitch;
  basis.fwdX = -sinYaw * cosPitch;
  basis.fwdY = -sinPitch;
  basis.fwdZ = -cosYaw * cosPitch;
}

function addNormal(x: number, z: number): void {
  if (normals.count === 0) {
    normals.x0 = x;
    normals.z0 = z;
  } else {
    normals.x1 = x;
    normals.z1 = z;
  }
  normals.count++;
}

/**
 * Removes the outward parts of `intent.move` along the collected normals: the move is rotated
 * into world XZ by `moveYawDeg` (platformer: `move.x` is +X), clamped, and rotated back. Values
 * are written only when they change.
 */
function clampIntent(
  intent: { readonly move: { x: number; y: number }; readonly moveYawDeg: number },
  platformer: boolean,
): void {
  const yaw = degToRad(intent.moveYawDeg);
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const mx = intent.move.x;
  const my = intent.move.y;
  let x = platformer ? mx : cos * mx - sin * my;
  let z = platformer ? 0 : -sin * mx - cos * my;
  let clamped = false;
  let along = x * normals.x0 + z * normals.z0;
  if (along > 0) {
    x -= along * normals.x0;
    z -= along * normals.z0;
    clamped = true;
  }
  if (normals.count > 1) {
    along = x * normals.x1 + z * normals.z1;
    if (along > 0) {
      x -= along * normals.x1;
      z -= along * normals.z1;
      clamped = true;
    }
  }
  if (!clamped) return; // the rotation round trip would only add rounding noise
  const nextX = platformer ? x : cos * x - sin * z;
  const nextY = platformer ? my : -sin * x - cos * z;
  if (intent.move.x !== nextX) intent.move.x = nextX;
  if (intent.move.y !== nextY) intent.move.y = nextY;
}
