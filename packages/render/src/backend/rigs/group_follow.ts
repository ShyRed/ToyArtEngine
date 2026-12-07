/**
 * The Group Camera in render (M20 contract §8.1, §8.4): feeds a smoothed group framing into the
 * threeQuarter and sideScroller rigs. Derived render state only; nothing is written to Components
 * or Resources, and Tick code never reads it (invariant 6).
 *
 * Per Frame, for the used camera:
 *
 * 1. No `groupCamera` → nothing changes. A rig of `follow`, `orbit` or `free` → TAE2016 once per
 *    camera, and the camera keeps `camera.follow`.
 * 2. Targets: every Entity with `playerInput` and `transform` (weight 1, its `playerInput.slot`),
 *    plus every other Entity with `groupCameraTarget` and `transform` (its weight, slot 4 and up).
 *    Render reads `playerInput` by name only (it never imports engine). Positions are the drawn
 *    (interpolated) slot positions, else the live transforms. No target → `camera.follow` as before.
 * 3. Goal: the latest Tick framing in the `groupFraming` Resource when one is published, else
 *    `frameGroup` over the drawn positions with the rig's view (headless, the first Frame).
 * 4. Smoothing toward the goal: the centre with `damp(…, centreLambda)`, the distance with
 *    `pullOutLambda` while growing and `pushInLambda` while shrinking. A snap (a new camera or rig,
 *    a deterministic capture) jumps to the goal.
 * 5. The rig frame's followed point becomes the smoothed centre (no followed Entity) and its
 *    `groupDistance` the smoothed distance.
 *
 * With exactly one target the rig follows that Entity as a plain `camera.follow` would (its drawn
 * position, its id as the followed Entity, `groupDistance` 0, no centre damping), so a single
 * Player sees the M01 framing (§8.2 rule 2), including the sideScroller's airborne ground hold.
 * The smoothed state tracks that target, so a second Player joining damps from there.
 *
 * Steady state allocates nothing: targets come from a pool that grows only with the target count.
 *
 * @module
 */

import {
  type ComponentName,
  type Entity,
  type EntityId,
  getLogger,
  type Query,
  type Vec3,
  vec3,
  type World,
} from "@toyart/core";
import "../../components.ts";
import type { CameraRigName } from "../../camera/rig_defaults.ts";
import {
  createGroupFraming,
  frameGroup,
  type GroupFramingTarget,
} from "../../camera/group_framing.ts";
import { GROUP_CAMERA_DEFAULTS } from "../../camera/group_framing_constants.ts";
import "../../camera/group_framing_resource.ts";
import { renderErrors } from "../../render_errors.ts";
import type { DrawnPositions } from "./followed_point.ts";
import { PITCH_LIMIT_DEG, type RigFrame } from "./rig_types.ts";
import { lagScaleOf } from "./camera_lag.ts";

/** The engine's Player Character marker, read by name (render never imports engine). */
const PLAYER_INPUT = "playerInput" as ComponentName;
/** Companions get slots from here on, so ties at the limit favour Local Players. */
const COMPANION_SLOT = 4;

/** A pooled, mutable framing target. */
interface PooledTarget {
  readonly position: Vec3;
  /** The target Entity (followed directly when it is the only target). */
  id: EntityId;
  weight: number;
  slot: number;
}

/** The view and settings refilled every Frame for {@link frameGroup}. */
interface MutableView {
  yawDeg: number;
  pitchDeg: number;
  verticalFovDeg: number;
  aspect: number;
  baseDistance: number;
}

/** Smoothed Group Camera state for the used camera. */
export class GroupFollow {
  /** The smoothed centre the rig follows (float64 World Position). */
  readonly centre: Vec3 = vec3.create();
  /** The smoothed camera distance (m); 0 before the Group Camera first applied. */
  distance = 0;

  readonly #world: World;
  readonly #log = getLogger("render");
  readonly #warned = new Set<EntityId>();
  readonly #pool: PooledTarget[] = [];
  readonly #targets: GroupFramingTarget[] = [];
  readonly #framing = createGroupFraming();
  readonly #view: MutableView = {
    yawDeg: 0,
    pitchDeg: 0,
    verticalFovDeg: 50,
    aspect: 16 / 9,
    baseDistance: 1,
  };
  readonly #settings = {
    minDistance: 0,
    maxDistance: 1,
    margin: 0,
    progress: vec3.create() as Readonly<Vec3>,
  };
  readonly #goal: Vec3 = vec3.create();
  #goalDistance = 0;
  /** How many entries of `#pool` the current Frame uses (`#targets` keeps its length otherwise). */
  #targetCount = 0;
  #players: Query<ComponentName> | null | undefined = undefined;
  #companions: Query<"groupCameraTarget" | "transform"> | undefined = undefined;
  /** The camera the smoothed state belongs to; null when the Group Camera did not apply last Frame. */
  #cameraId: EntityId | null = null;
  readonly #saved = { centre: vec3.create(), distance: 0, cameraId: null as EntityId | null };

  constructor(world: World) {
    this.#world = world;
  }

  /**
   * Applies the Group Camera to `frame` for the resolved rig: true when it applies (the followed
   * point and `groupDistance` were replaced, or, with one target, the followed point and Entity
   * became that target's), false otherwise (`groupDistance` is 0).
   */
  apply(frame: RigFrame, rigName: CameraRigName, drawn: DrawnPositions): boolean {
    frame.groupDistance = 0;
    const used = frame.camera;
    const group = used?.groupCamera;
    if (used === undefined || group === undefined) return this.#off();
    if (rigName !== "threeQuarter" && rigName !== "sideScroller") {
      if (!this.#warned.has(used.id)) {
        this.#warned.add(used.id);
        this.#log.warn(renderErrors.groupCameraRigUnsupported({ entity: used.id, rig: rigName }));
      }
      return this.#off();
    }
    const count = this.#collectTargets(drawn);
    if (count === 0) return this.#off();

    this.#fillView(frame, rigName);
    const view = this.#view;
    if (count === 1) return this.#followAlone(frame, used.id);
    const settings = this.#settings;
    settings.minDistance = group.minDistance;
    // Two stores, not a ternary: mixing a stored and a computed number would box it (PERF-05).
    if (group.maxDistance > 0) settings.maxDistance = group.maxDistance;
    else settings.maxDistance = view.baseDistance * GROUP_CAMERA_DEFAULTS.maxDistanceScale;
    settings.margin = group.margin;
    settings.progress = group.progress;

    const published = this.#world.resource("groupFraming");
    if (published.tick !== null) {
      vec3.copy(this.#goal, published.centre);
      this.#goalDistance = published.distance;
    } else {
      frameGroup(this.#targets, view, settings, this.#framing);
      vec3.copy(this.#goal, this.#framing.centre);
      this.#goalDistance = this.#framing.distance;
    }
    this.#smooth(frame, used.id);

    vec3.copy(frame.followed, this.centre);
    frame.followedId = null;
    frame.groupDistance = this.distance;
    return true;
  }

  /** Keeps a copy of the smoothed state (deterministic capture). */
  save(): void {
    vec3.copy(this.#saved.centre, this.centre);
    this.#saved.distance = this.distance;
    this.#saved.cameraId = this.#cameraId;
  }

  /** Restores the copy {@link save} kept. */
  restore(): void {
    vec3.copy(this.centre, this.#saved.centre);
    this.distance = this.#saved.distance;
    this.#cameraId = this.#saved.cameraId;
  }

  /**
   * One target: the rig follows it like `camera.follow` (M01 framing, `groupDistance` stays 0);
   * the smoothed state jumps to it so a second target damps from the one-Player framing.
   */
  #followAlone(frame: RigFrame, cameraId: EntityId): true {
    const target = this.#pool[0];
    vec3.copy(frame.followed, target.position);
    frame.followedId = target.id;
    vec3.copy(this.centre, target.position);
    this.distance = this.#view.baseDistance;
    this.#cameraId = cameraId;
    return true;
  }

  #off(): false {
    this.#cameraId = null;
    return false;
  }

  /** Damps the smoothed centre and distance toward the goal (jumps on a snap or a new camera). */
  #smooth(frame: Readonly<RigFrame>, cameraId: EntityId): void {
    const goal = this.#goal;
    const goalDistance = this.#goalDistance;
    const jump = frame.snap || this.#cameraId !== cameraId || !(this.distance > 0);
    this.#cameraId = cameraId;
    if (jump) {
      vec3.copy(this.centre, goal);
      this.distance = goalDistance;
      return;
    }
    const dt = frame.dt;
    if (!(dt > 0)) return;
    // core `damp` written out: no call takes a double, so nothing is boxed (PERF-05). The
    // catch-up rates are divided by the accessibility lag scale (M18 §13.1): less lag, same curve.
    const lag = lagScaleOf(frame);
    const centreBlend = 1 - Math.exp(-GROUP_CAMERA_DEFAULTS.centreLambda / lag * dt);
    const centre = this.centre;
    centre.x += (goal.x - centre.x) * centreBlend;
    centre.y += (goal.y - centre.y) * centreBlend;
    centre.z += (goal.z - centre.z) * centreBlend;
    const distanceLambda = goalDistance > this.distance
      ? GROUP_CAMERA_DEFAULTS.pullOutLambda
      : GROUP_CAMERA_DEFAULTS.pushInLambda;
    this.distance += (goalDistance - this.distance) * (1 - Math.exp(-distanceLambda / lag * dt));
  }

  /** The used rig's view: the same yaw, pitch, FOV and one-Player distance the rig uses. */
  #fillView(frame: Readonly<RigFrame>, rigName: "threeQuarter" | "sideScroller"): void {
    const camera = frame.camera?.camera;
    const zoom = camera?.zoom ?? 1;
    const view = this.#view;
    view.aspect = frame.aspect;
    let pitchDeg: number;
    if (rigName === "threeQuarter") {
      const style = frame.cameraStyle;
      view.yawDeg = style.yawDeg + (camera?.yawDeg ?? 0);
      pitchDeg = style.pitchDeg + (camera?.pitchDeg ?? 0);
      view.verticalFovDeg = style.fovDeg;
      view.baseDistance = style.distance * zoom;
    } else {
      const side = frame.cameraStyle.sideScroller;
      view.yawDeg = 0;
      pitchDeg = side.pitchDeg + (camera?.pitchDeg ?? 0);
      view.verticalFovDeg = side.fovDeg;
      view.baseDistance = side.distance * zoom;
    }
    // limitPitch written out: no call takes a double, so nothing is boxed (PERF-05).
    view.pitchDeg = pitchDeg > PITCH_LIMIT_DEG
      ? PITCH_LIMIT_DEG
      : pitchDeg < -PITCH_LIMIT_DEG
      ? -PITCH_LIMIT_DEG
      : pitchDeg;
  }

  /** Refills the target list from Player Characters and companions; returns the count. */
  #collectTargets(drawn: DrawnPositions): number {
    this.#targetCount = 0;
    const players = this.#playerQuery();
    if (players !== null) {
      for (const entity of players) {
        const target = this.#nextTarget(entity, drawn);
        target.weight = 1;
        target.slot = (entity as unknown as { readonly playerInput?: { readonly slot?: number } })
          .playerInput?.slot ?? 0;
      }
    }
    this.#companions ??= this.#world.query({ with: ["groupCameraTarget", "transform"] });
    let companionSlot = COMPANION_SLOT;
    for (const entity of this.#companions) {
      if (players !== null && entity[PLAYER_INPUT] !== undefined) continue; // framed once, as a Player
      const target = this.#nextTarget(entity, drawn);
      target.weight = entity.groupCameraTarget.weight;
      target.slot = companionSlot++;
    }
    // Resize only when the count changes: truncating to 0 every Frame would drop the backing store.
    const targets = this.#targets;
    const count = this.#targetCount;
    for (let index = 0; index < count; index++) targets[index] = this.#pool[index];
    if (targets.length !== count) targets.length = count;
    return count;
  }

  /** The `playerInput` + `transform` query, or null when no Plugin registered `playerInput`. */
  #playerQuery(): Query<ComponentName> | null {
    if (this.#players === undefined) {
      this.#players = this.#world.registry.component(PLAYER_INPUT) === undefined
        ? null
        : this.#world.query({ with: [PLAYER_INPUT, "transform"] });
    }
    return this.#players;
  }

  /** The next pooled target, at the Entity's drawn position (else its transform). */
  #nextTarget(entity: Entity, drawn: DrawnPositions): PooledTarget {
    const index = this.#targetCount++;
    let target = this.#pool[index];
    if (target === undefined) {
      target = { position: vec3.create(), id: entity.id, weight: 1, slot: 0 };
      this.#pool.push(target);
    }
    target.id = entity.id;
    const slotPose = drawn.slotOf(entity.id);
    if (slotPose !== undefined) vec3.copy(target.position, slotPose.worldPosition);
    else if (entity.transform !== undefined) vec3.copy(target.position, entity.transform.position);
    return target;
  }
}
