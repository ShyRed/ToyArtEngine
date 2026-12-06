/**
 * The Group Camera's **Tick framing** (M20 contract §8.5, ADR 0101; lazy): every Tick
 * (`engine.groupFraming`, postTick after physicsWriteback) `frameGroup` runs over the simulated
 * positions of the active Local Players' Characters (weight 1, their slot) and every
 * `groupCameraTarget` Entity (its weight, slots 4 and up), with the used camera's yaw, pitch, FOV
 * and one-Player distance taken from the Tick-evaluated Style Vector exactly as render's rigs do,
 * and the aspect of the last rendered Frame (headless 16/9). The result is published in the
 * `groupFraming` Resource; the keep-in-frame rules read it.
 *
 * Unjoined slots are left out. `deviceLost` Players are framed like active ones: device loss
 * comes from real pads and is not part of an Input Recording, so the simulation must not depend on
 * it (invariant 5; their Input is neutral anyway). Render's fallback framing frames them too. The Group Camera applies only when the
 * used camera has `groupCamera` and its resolved rig is threeQuarter or sideScroller; otherwise
 * the published framing is withdrawn.
 *
 * Steady state allocates nothing: targets come from a pool that grows only with the target count.
 *
 * @module
 */

import { type EntityId, type Query, type Vec3, vec3, type World } from "@toyart/core";
import {
  clearGroupFraming,
  createGroupFraming,
  frameGroup,
  GROUP_CAMERA_DEFAULTS,
  type GroupFraming,
  type GroupFramingState,
  type GroupFramingTarget,
  publishGroupFraming,
  resolveCameraRig,
  selectUsedCamera,
} from "@toyart/render";
import { styleChannel } from "@toyart/style";
import { localPlayerCharacter } from "./local_player_characters.ts";

/** Pitch limit of the threeQuarter and sideScroller rigs (render's `PITCH_LIMIT_DEG`). */
const PITCH_LIMIT_DEG = 89;
/** Companions get slots from here on, as in render. */
const COMPANION_SLOT = 4;

/** Style Vector offsets of the rig numbers (looked up once). */
const CHANNELS = {
  yaw: styleChannel("camera.yawDeg"),
  pitch: styleChannel("camera.pitchDeg"),
  fov: styleChannel("camera.fovDeg"),
  distance: styleChannel("camera.distance"),
  sidePitch: styleChannel("camera.sideScroller.pitchDeg"),
  sideFov: styleChannel("camera.sideScroller.fovDeg"),
  sideDistance: styleChannel("camera.sideScroller.distance"),
};

/** A pooled, mutable framing target with the Entity it stands for. */
interface PooledTarget {
  readonly position: Vec3;
  weight: number;
  slot: number;
  entity: EntityId;
}

/** The latest Tick framing and what the keep-in-frame rules need to read it. */
export class TickFraming {
  /** True when the Group Camera applied at the last Tick (a used groupCamera with a supported rig). */
  active = false;
  /** The last framing (valid while {@link active}). */
  readonly framing: GroupFraming = createGroupFraming();
  /** The framed targets of the last Tick; `targets[i]` matches `framing.inFrame[i]`. */
  readonly targets: GroupFramingTarget[] = [];
  /** The view of the last Tick (yaw, pitch, FOV, aspect, one-Player distance). */
  readonly view = { yawDeg: 0, pitchDeg: 0, verticalFovDeg: 50, aspect: 16 / 9, baseDistance: 1 };
  /** The resolved settings of the last Tick (maxDistance never 0). */
  readonly settings = {
    minDistance: 0,
    maxDistance: 1,
    margin: 0,
    progress: vec3.create() as Readonly<Vec3>,
  };
  /** `groupCamera.keepInFrame` of the last Tick. */
  keepInFrame: "push" | "catchUp" = "push";
  /** `groupCamera.catchUpSeconds` of the last Tick. */
  catchUpSeconds = 1;

  readonly #world: World;
  readonly #aspect: () => number;
  readonly #pool: PooledTarget[] = [];
  #count = 0;
  #cameras: Query<"camera"> | null = null;
  #companions: Query<"groupCameraTarget" | "transform"> | null = null;

  constructor(world: World, aspect: () => number) {
    this.#world = world;
    this.#aspect = aspect;
  }

  /** The Entity of target `index` (a Player Character or a companion). */
  entityAt(index: number): EntityId {
    return this.#pool[index].entity;
  }

  /** Computes and publishes the framing of `tick` (or withdraws it when the Group Camera does not apply). */
  update(tick: number): void {
    const world = this.#world;
    const published = world.resource("groupFraming");
    this.#cameras ??= world.query({ with: ["camera"] });
    const used = selectUsedCamera(this.#cameras.entities);
    const group = used?.groupCamera;
    const rig = used === undefined
      ? null
      : resolveCameraRig(used.camera, world.resource("perspective").current);
    if (
      used === undefined || group === undefined ||
      (rig !== "threeQuarter" && rig !== "sideScroller")
    ) {
      this.#deactivate(published);
      return;
    }
    if (this.#collectTargets() === 0) {
      this.#deactivate(published);
      return;
    }
    this.#fillView(used.camera, rig);
    const settings = this.settings;
    settings.minDistance = group.minDistance;
    if (group.maxDistance > 0) settings.maxDistance = group.maxDistance;
    else settings.maxDistance = this.view.baseDistance * GROUP_CAMERA_DEFAULTS.maxDistanceScale;
    settings.margin = group.margin;
    settings.progress = group.progress;
    this.keepInFrame = group.keepInFrame;
    this.catchUpSeconds = group.catchUpSeconds;
    frameGroup(this.targets, this.view, settings, this.framing);
    publishGroupFraming(published, tick, this.framing);
    this.active = true;
  }

  /** Withdraws the published framing (dispose, or the Group Camera stopped applying). */
  withdraw(): void {
    this.#deactivate(this.#world.resource("groupFraming"));
  }

  #deactivate(published: GroupFramingState): void {
    this.active = false;
    if (published.tick !== null) clearGroupFraming(published);
  }

  /** The rig's view from the Tick-evaluated Style Vector (render's `#fillView`, Tick values). */
  #fillView(
    camera: { readonly yawDeg: number; readonly pitchDeg: number; readonly zoom: number },
    rig: "threeQuarter" | "sideScroller",
  ): void {
    const vector = this.#world.resource("style").vector;
    const view = this.view;
    view.aspect = this.#aspect();
    let pitchDeg: number;
    if (rig === "threeQuarter") {
      view.yawDeg = vector[CHANNELS.yaw] + camera.yawDeg;
      pitchDeg = vector[CHANNELS.pitch] + camera.pitchDeg;
      view.verticalFovDeg = vector[CHANNELS.fov];
      view.baseDistance = vector[CHANNELS.distance] * camera.zoom;
    } else {
      view.yawDeg = 0;
      pitchDeg = vector[CHANNELS.sidePitch] + camera.pitchDeg;
      view.verticalFovDeg = vector[CHANNELS.sideFov];
      view.baseDistance = vector[CHANNELS.sideDistance] * camera.zoom;
    }
    view.pitchDeg = pitchDeg > PITCH_LIMIT_DEG
      ? PITCH_LIMIT_DEG
      : pitchDeg < -PITCH_LIMIT_DEG
      ? -PITCH_LIMIT_DEG
      : pitchDeg;
  }

  /** Refills the targets: joined Local Players' Characters, then companions. Returns the count. */
  #collectTargets(): number {
    const world = this.#world;
    this.#count = 0;
    const players = world.resource("localPlayers").players;
    for (let index = 0; index < players.length; index++) {
      const player = players[index]; // deviceLost counts too (see the module doc)
      const id = localPlayerCharacter(world, player.slot);
      const transform = id === null ? undefined : world.get(id)?.transform;
      if (id === null || transform === undefined) continue;
      this.#next(id, transform.position, player.slot).weight = 1;
    }
    this.#companions ??= world.query({ with: ["groupCameraTarget", "transform"] });
    let companionSlot = COMPANION_SLOT;
    for (const entity of this.#companions) {
      if (entity.playerInput !== undefined) continue; // Characters are framed by their slot
      const target = this.#next(entity.id, entity.transform.position, companionSlot++);
      target.weight = entity.groupCameraTarget.weight;
    }
    const targets = this.targets;
    const count = this.#count;
    for (let index = 0; index < count; index++) targets[index] = this.#pool[index];
    if (targets.length !== count) targets.length = count;
    return count;
  }

  /** The next pooled target at `position` (the caller sets its weight: no double crosses a call). */
  #next(entity: EntityId, position: Readonly<Vec3>, slot: number): PooledTarget {
    const index = this.#count++;
    let target = this.#pool[index];
    if (target === undefined) {
      target = { position: vec3.create(), weight: 1, slot: 0, entity };
      this.#pool.push(target);
    }
    vec3.copy(target.position, position);
    target.slot = slot;
    target.entity = entity;
    return target;
  }
}
