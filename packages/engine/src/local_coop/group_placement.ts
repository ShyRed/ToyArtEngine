/**
 * Placing a Player Character beside the group (M20 contract §9.2, §9.3; lazy): the body of
 * `respawnNearGroup` and the placement of join spawns.
 *
 * The anchor is the other joined Local Player Character nearest to the Tick framing's centre
 * (among the framed ones while the Group Camera is at its limit; without a Tick framing, nearest
 * to their mean). Candidates are the anchor's position plus {@link SPAWN_OFFSETS} rotated by the
 * camera yaw; each is checked with a downward ray of 4 m from 2 m above through the engine's
 * physics seam, and the first hit wins (raised by the anchor's height above its own ground, so the
 * Character stands as the anchor does). Without a hit: the anchor's position plus 0.5 m up.
 *
 * `deviceLost` Players count like active ones: device loss is not recorded, so a replay must place
 * Characters exactly as the live run did (invariant 5).
 *
 * @module
 */

import { degToRad, type EntityId, type Vec3, type World } from "@toyart/core";
import { teleport } from "@toyart/physics";
import { type CameraPhysics, usedCameraYawDeg } from "@toyart/render";
import { localPlayerCharacter } from "./local_player_characters.ts";
import type { TickFraming } from "./tick_framing.ts";

/** Offsets (m) tried around the anchor, in camera space (x right, z toward the camera). TUNED. */
export const SPAWN_OFFSETS: readonly (readonly [number, number, number])[] = /* @__PURE__ */ Object
  .freeze([
    [1.2, 0, 0],
    [-1.2, 0, 0],
    [0, 0, 1.2],
    [0, 0, -1.2],
  ]);
/** The ground ray starts this far above a candidate (m). */
const RAY_START_ABOVE = 2;
/** The ground ray's length (m). */
const RAY_LENGTH = 4;
/** Without a ground hit the Character is placed this far above the anchor (m). */
const FALLBACK_LIFT = 0.5;

/** Places Characters beside the group of one World. */
export class GroupPlacement {
  readonly #world: World;
  readonly #framing: TickFraming;
  readonly #physics: Pick<CameraPhysics, "groundBelow">;
  readonly #origin: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(
    world: World,
    framing: TickFraming,
    physics: Pick<CameraPhysics, "groundBelow">,
  ) {
    this.#world = world;
    this.#framing = framing;
    this.#physics = physics;
  }

  /**
   * The anchor for placing `entity`: the nearest other joined, framed Local Player Character to
   * the framing centre, or null when there is none.
   */
  anchor(entity: EntityId | null): EntityId | null {
    const world = this.#world;
    const framing = this.#framing;
    const centre = framing.active ? framing.framing.centre : this.#meanOfOthers(entity);
    if (centre === null) return null;
    let best: EntityId | null = null;
    let bestDistance = Infinity;
    const players = world.resource("localPlayers").players;
    for (let index = 0; index < players.length; index++) {
      const id = localPlayerCharacter(world, players[index].slot);
      if (id === null || id === entity || !this.#isFramed(id)) continue;
      const position = world.get(id)?.transform?.position;
      if (position === undefined) continue;
      const dx = position.x - centre.x;
      const dy = position.y - centre.y;
      const dz = position.z - centre.z;
      const distance = dx * dx + dy * dy + dz * dz;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = id;
      }
    }
    return best;
  }

  /**
   * Writes a place beside the anchor of `entity` into `out`; false (out untouched) when no anchor
   * exists. `entity` is excluded from the rays and from the anchors (null when spawning).
   */
  place(entity: EntityId | null, out: Vec3): boolean {
    const world = this.#world;
    const anchor = this.anchor(entity);
    const anchorEntity = anchor === null ? undefined : world.get(anchor);
    const position = anchorEntity?.transform?.position;
    if (anchor === null || position === undefined) return false;
    const groundY = anchorEntity?.characterState?.groundY;
    const lift = groundY === undefined || !Number.isFinite(groundY) ? 0 : position.y - groundY;
    const yaw = degToRad(
      this.#framing.active ? this.#framing.view.yawDeg : usedCameraYawDeg(world),
    );
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const origin = this.#origin;
    for (const [ox, , oz] of SPAWN_OFFSETS) {
      // Camera right is (cos, 0, -sin) and "toward the camera" is (sin, 0, cos) at this yaw.
      origin.x = position.x + cos * ox + sin * oz;
      origin.y = position.y + RAY_START_ABOVE;
      origin.z = position.z - sin * ox + cos * oz;
      const hit = this.#physics.groundBelow(origin, RAY_LENGTH, entity);
      if (hit === null) continue;
      out.x = origin.x;
      out.y = hit + lift;
      out.z = origin.z;
      return true;
    }
    out.x = position.x;
    out.y = position.y + FALLBACK_LIFT;
    out.z = position.z;
    return true;
  }

  /** `respawnNearGroup`: teleports `entity` beside the group (velocity reset); false without an anchor. */
  respawn(entity: EntityId): boolean {
    const target: Vec3 = { x: 0, y: 0, z: 0 };
    if (this.#world.get(entity) === undefined || !this.place(entity, target)) return false;
    teleport(this.#world, entity, target);
    return true;
  }

  /** In frame at the last Tick framing (every target counts while it is not at the limit). */
  #isFramed(entity: EntityId): boolean {
    const framing = this.#framing;
    if (!framing.active || !framing.framing.atLimit) return true;
    const targets = framing.targets;
    for (let index = 0; index < targets.length; index++) {
      if (framing.entityAt(index) === entity) return framing.framing.inFrame[index] === true;
    }
    return false;
  }

  /** The mean position of the joined Characters other than `entity`, or null when there is none. */
  #meanOfOthers(entity: EntityId | null): Vec3 | null {
    const world = this.#world;
    const mean = { x: 0, y: 0, z: 0 };
    let count = 0;
    for (const player of world.resource("localPlayers").players) {
      const id = localPlayerCharacter(world, player.slot);
      const position = id === null || id === entity
        ? undefined
        : world.get(id)?.transform?.position;
      if (position === undefined) continue;
      mean.x += position.x;
      mean.y += position.y;
      mean.z += position.z;
      count++;
    }
    if (count === 0) return null;
    mean.x /= count;
    mean.y /= count;
    mean.z /= count;
    return mean;
  }
}
