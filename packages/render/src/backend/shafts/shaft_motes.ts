/**
 * Shaft motes (REN-34; M21 contract §6.3): the `shaftMotes` particle preset spawned inside every
 * Shaft Card (`lightShafts: "cards"`) or in the lit air in front of the camera (god rays), through
 * the particle system's `extraEmitter` seam and `spawnOne`.
 *
 * ```text
 * cards:    live motes per card ≈ MOTES_PER_SHAFT · shafts.motes · shafts.strength · card.strength
 * god rays: live motes ≈ (GOD_RAY_MOTE_AREA_M2 / 10) · shafts.motes · shafts.strength · sunInView
 * rate     = live / lifeS (shaftMotes)        accumulated per Tick, like particle emitters
 * ```
 *
 * Deterministic: a mote's place and randomness hash `(card.seed, tick, index)` (cards) or
 * `(tick, index)` (god rays), so replays and captures match. Reduced motion
 * (`ShaftParams.moteVelocityScale` 0) spawns motes that stay where they are born, still visible.
 * The inputs ({@link ShaftMoteInputs}) are written by the environment member at the end of the
 * previous drawn Frame (`beforeDraw`), one Frame behind the particle update. Allocation-free per
 * Tick once every card has its accumulator.
 *
 * @module
 */

import { type EntityId, type Vec3, vec3, type World } from "@toyart/core";
import { PARTICLE_PRESETS } from "../../particles/particle_presets.ts";
import type { ParticleSpawnRequest } from "../particles/particle_system.ts";
import type { SyncFrame } from "../render_sync_types.ts";
import { rotatedUp } from "./shaft_card_layout.ts";
import type { ShaftCardEntity } from "./shaft_cards.ts";

/** Live motes in one card at `shafts.motes` 1 (TUNED). */
export const MOTES_PER_SHAFT = 24;
/** Area of lit air in front of the camera that god-ray motes fill, m² (TUNED). */
export const GOD_RAY_MOTE_AREA_M2 = 400;
/** Nearest distance of the god-ray mote area in front of the camera, m. */
const GOD_RAY_MOTE_AHEAD_M = 1;
/** Heights of the god-ray motes relative to the camera, m. */
const GOD_RAY_MOTE_LOW_M = -2;
const GOD_RAY_MOTE_HIGH_M = 2;
/** Life of one mote, s (catch-up after a stall stops there). */
const LIFE_S = PARTICLE_PRESETS.shaftMotes.lifeS;

/** Where the motes go this Frame (written by the environment member). */
export interface ShaftMoteInputs {
  mode: "off" | "cards" | "godRays";
  /** `shafts.motes × shafts.strength` (0 = none). */
  density: number;
  /** 0..1, god rays only: how much of the light is in view. */
  sunInView: number;
  /** 1, or 0 under reduced motion. */
  velocityScale: number;
  /** Unit direction toward the key light (world). */
  readonly toLight: Vec3;
  /** Camera position in render space (relative to the Floating Origin). */
  readonly camera: Vec3;
  /** Unit horizontal camera forward, world. */
  readonly forward: Vec3;
}

/** The spawning seam of `ParticleSystem`. */
export interface MoteSpawner {
  spawnOne(world: World, request: Readonly<ParticleSpawnRequest>): void;
}

/** Shaft motes of one backend (see the module doc). */
export class ShaftMotes {
  /** The Floating Origin of the last particle update (World = render space + origin). */
  readonly origin: Vec3 = vec3.create();
  readonly inputs: ShaftMoteInputs = {
    mode: "off",
    density: 0,
    sunInView: 0,
    velocityScale: 1,
    toLight: vec3.create(0, 1, 0),
    camera: vec3.create(),
    forward: vec3.create(0, 0, -1),
  };
  readonly #cards: readonly ShaftCardEntity[];
  readonly #spawner: MoteSpawner;
  readonly #fixedDelta: number;
  readonly #carried = new Map<EntityId, { carried: number }>();
  readonly #godRays = { carried: 0 };
  readonly #request: ParticleSpawnRequest = {
    preset: "shaftMotes",
    x: 0,
    y: 0,
    z: 0,
    birthS: 0,
    seed: 0,
    velocityScale: 1,
  };
  readonly #axis = vec3.create();
  readonly #side = vec3.create();
  readonly #depth = vec3.create();
  #lastTick = -1;

  constructor(cards: readonly ShaftCardEntity[], spawner: MoteSpawner, fixedDelta: number) {
    this.#cards = cards;
    this.#spawner = spawner;
    this.#fixedDelta = fixedDelta;
  }

  /** The `ParticleSystem.extraEmitter` callback: spawns the motes of the Ticks since the last call. */
  readonly emit = (world: World, frame: SyncFrame): void => {
    vec3.copy(this.origin, frame.origin);
    const tick = frame.tick;
    const first = this.#lastTick < 0
      ? tick
      : Math.max(this.#lastTick, tick - Math.ceil(LIFE_S / this.#fixedDelta) - 1);
    this.#lastTick = tick;
    const inputs = this.inputs;
    if (first >= tick || inputs.mode === "off" || inputs.density <= 0) return;
    this.#request.velocityScale = inputs.velocityScale;
    if (inputs.mode === "cards") this.#emitCards(world, first, tick);
    else this.#emitGodRays(world, first, tick);
  };

  #emitCards(world: World, first: number, tick: number): void {
    const cards = this.#cards;
    const perTick = (MOTES_PER_SHAFT * this.inputs.density / LIFE_S) * this.#fixedDelta;
    for (let index = 0; index < cards.length; index++) {
      const entity = cards[index];
      const card = entity.shaftCard;
      let accumulator = this.#carried.get(entity.id);
      if (accumulator === undefined) {
        accumulator = { carried: 0 };
        this.#carried.set(entity.id, accumulator);
      }
      if (card.alignToLight) vec3.copy(this.#axis, this.inputs.toLight);
      else rotatedUp(entity.transform.rotation, this.#axis);
      perpendiculars(this.#axis, this.#side, this.#depth);
      const position = entity.transform.position;
      for (let t = first; t < tick; t++) {
        accumulator.carried += perTick * card.strength;
        const whole = Math.floor(accumulator.carried);
        accumulator.carried -= whole;
        for (let k = 0; k < whole; k++) {
          const seed = hash3(card.seed, t, k);
          const along = unit(seed, 1) * card.size.y;
          const across = (unit(seed, 2) - 0.5) * card.size.x;
          const deep = (unit(seed, 3) - 0.5) * card.size.x * 0.5;
          this.#place(position, along, across, deep);
          this.#spawn(world, t, seed);
        }
      }
    }
  }

  #emitGodRays(world: World, first: number, tick: number): void {
    const inputs = this.inputs;
    const live = (GOD_RAY_MOTE_AREA_M2 / 10) * inputs.density * inputs.sunInView;
    const perTick = (live / LIFE_S) * this.#fixedDelta;
    const half = Math.sqrt(GOD_RAY_MOTE_AREA_M2) / 2;
    const { camera, forward } = inputs;
    const origin = this.origin;
    for (let t = first; t < tick; t++) {
      this.#godRays.carried += perTick;
      const whole = Math.floor(this.#godRays.carried);
      this.#godRays.carried -= whole;
      for (let k = 0; k < whole; k++) {
        const seed = hash3(0x5eed, t, k);
        const ahead = GOD_RAY_MOTE_AHEAD_M + unit(seed, 1) * 2 * half;
        const across = (unit(seed, 2) - 0.5) * 2 * half;
        const request = this.#request;
        request.x = origin.x + camera.x + forward.x * ahead - forward.z * across;
        request.y = origin.y + camera.y + GOD_RAY_MOTE_LOW_M +
          unit(seed, 3) * (GOD_RAY_MOTE_HIGH_M - GOD_RAY_MOTE_LOW_M);
        request.z = origin.z + camera.z + forward.z * ahead + forward.x * across;
        this.#spawn(world, t, seed);
      }
    }
  }

  /** `position + axis · along + side · across + depth · deep`, into the request. */
  #place(position: Readonly<Vec3>, along: number, across: number, deep: number): void {
    const a = this.#axis, s = this.#side, d = this.#depth, request = this.#request;
    request.x = position.x + a.x * along + s.x * across + d.x * deep;
    request.y = position.y + a.y * along + s.y * across + d.y * deep;
    request.z = position.z + a.z * along + s.z * across + d.z * deep;
  }

  #spawn(world: World, tick: number, seed: number): void {
    const request = this.#request;
    request.birthS = tick * this.#fixedDelta;
    request.seed = seed;
    this.#spawner.spawnOne(world, request);
  }
}

/** Two unit vectors perpendicular to unit `axis` and to each other. */
export function perpendiculars(axis: Readonly<Vec3>, side: Vec3, depth: Vec3): void {
  // Cross with the world axis least aligned with `axis`.
  const useX = Math.abs(axis.x) < 0.9;
  side.x = useX ? 0 : axis.z;
  side.y = useX ? axis.z : 0;
  side.z = useX ? -axis.y : -axis.x;
  const length = Math.hypot(side.x, side.y, side.z) || 1;
  side.x /= length;
  side.y /= length;
  side.z /= length;
  depth.x = axis.y * side.z - axis.z * side.y;
  depth.y = axis.z * side.x - axis.x * side.z;
  depth.z = axis.x * side.y - axis.y * side.x;
}

/** A 32-bit integer hash of three integers (positive, never 0). */
export function hash3(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca77) ^
    Math.imul(c | 0, 0xc2b2ae3d);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 1) + 1;
}

/** A 0..1 number from `seed` and a stream index. */
function unit(seed: number, stream: number): number {
  return (hash3(seed, stream, 0x2545) >>> 0) / 0x80000000;
}
