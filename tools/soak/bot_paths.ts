/**
 * Seeded walks of the Soak Bots (M18 contract §16.2): 3 m/s on the spawn's height, a new heading
 * every 2–6 s, never farther than 64 m from the spawn. A walk is a pure function of its seed and
 * the time steps it is advanced by, so a soak run is repeatable and two runs with the same
 * `--seed` walk the same paths.
 *
 * @module
 */

import { SeededRandom } from "@toyart/core";

/** A World Position in metres. */
export interface BotPosition {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Options of {@link BotPath}. */
export interface BotPathOptions {
  /** The walk's seed (the soak seed derived per bot). */
  readonly seed: number;
  /** Where the walk starts; it stays on this height and within {@link radiusM} of it. */
  readonly spawn: BotPosition;
  /** Walking speed, m/s. Default {@link BOT_SPEED_MPS}. */
  readonly speedMps?: number;
  /** Shortest time between turns, s. Default {@link BOT_MIN_TURN_S}. */
  readonly minTurnS?: number;
  /** Longest time between turns, s. Default {@link BOT_MAX_TURN_S}. */
  readonly maxTurnS?: number;
  /** Farthest distance from the spawn, m. Default {@link BOT_RADIUS_M}. */
  readonly radiusM?: number;
}

/** Walking speed of a Soak Bot, m/s (§16.2). */
export const BOT_SPEED_MPS = 3;
/** Shortest time between two turns, s (§16.2). */
export const BOT_MIN_TURN_S = 2;
/** Longest time between two turns, s (§16.2). */
export const BOT_MAX_TURN_S = 6;
/** Farthest distance from the spawn, m (§16.2). */
export const BOT_RADIUS_M = 64;
/** Beyond this share of the radius a turn heads back towards the spawn (TUNED). */
const TURN_HOME_SHARE = 0.75;

/**
 * One bot's walk. {@link advance} moves it along its heading; at the end of each leg it turns by
 * up to ±90°, or back towards the spawn (±45°) when it is beyond 75 % of the radius. A step that
 * would leave the radius turns towards the spawn at once instead, so the walk never leaves it.
 */
export class BotPath {
  readonly #random: SeededRandom;
  readonly #spawn: BotPosition;
  readonly #speed: number;
  readonly #minTurn: number;
  readonly #maxTurn: number;
  readonly #radius: number;
  #x: number;
  #z: number;
  #heading: number;
  #legLeftS: number;

  constructor(options: BotPathOptions) {
    this.#random = new SeededRandom(options.seed);
    this.#spawn = { x: options.spawn.x, y: options.spawn.y, z: options.spawn.z };
    this.#speed = options.speedMps ?? BOT_SPEED_MPS;
    this.#minTurn = options.minTurnS ?? BOT_MIN_TURN_S;
    this.#maxTurn = options.maxTurnS ?? BOT_MAX_TURN_S;
    this.#radius = options.radiusM ?? BOT_RADIUS_M;
    if (!(this.#speed >= 0) || !(this.#minTurn > 0) || !(this.#maxTurn >= this.#minTurn)) {
      throw new RangeError("BotPath needs speed ≥ 0 and 0 < minTurnS ≤ maxTurnS");
    }
    if (!(this.#radius > 0)) throw new RangeError("BotPath needs radiusM > 0");
    this.#x = this.#spawn.x;
    this.#z = this.#spawn.z;
    this.#heading = this.#random.range(0, 2 * Math.PI);
    this.#legLeftS = this.#random.range(this.#minTurn, this.#maxTurn);
  }

  /** The current position. */
  get position(): BotPosition {
    return { x: this.#x, y: this.#spawn.y, z: this.#z };
  }

  /** The current heading in radians (0 = +x, π/2 = +z). */
  get heading(): number {
    return this.#heading;
  }

  /** The velocity along the heading, m/s. */
  get velocity(): BotPosition {
    return {
      x: Math.cos(this.#heading) * this.#speed,
      y: 0,
      z: Math.sin(this.#heading) * this.#speed,
    };
  }

  /** Walks `seconds` further, turning at every leg end on the way; returns the new position. */
  advance(seconds: number): BotPosition {
    let left = Math.max(0, seconds);
    while (left > 0) {
      const step = Math.min(left, this.#legLeftS);
      this.#walk(step);
      left -= step;
      this.#legLeftS -= step;
      if (this.#legLeftS <= 0) this.#turn();
    }
    return this.position;
  }

  /** Moves the walk to `position` (a Correction from the server); the height stays the spawn's. */
  reset(position: BotPosition): void {
    const dx = position.x - this.#spawn.x;
    const dz = position.z - this.#spawn.z;
    const distance = Math.hypot(dx, dz);
    const scale = distance > this.#radius ? this.#radius / distance : 1;
    this.#x = this.#spawn.x + dx * scale;
    this.#z = this.#spawn.z + dz * scale;
  }

  #walk(seconds: number): void {
    let x = this.#x + Math.cos(this.#heading) * this.#speed * seconds;
    let z = this.#z + Math.sin(this.#heading) * this.#speed * seconds;
    if (Math.hypot(x - this.#spawn.x, z - this.#spawn.z) > this.#radius) {
      this.#heading = this.#homeHeading(Math.PI / 8);
      x = this.#x + Math.cos(this.#heading) * this.#speed * seconds;
      z = this.#z + Math.sin(this.#heading) * this.#speed * seconds;
      if (Math.hypot(x - this.#spawn.x, z - this.#spawn.z) > this.#radius) return; // Stay put this step.
    }
    this.#x = x;
    this.#z = z;
  }

  #turn(): void {
    const away = Math.hypot(this.#x - this.#spawn.x, this.#z - this.#spawn.z);
    this.#heading = away > this.#radius * TURN_HOME_SHARE
      ? this.#homeHeading(Math.PI / 4)
      : this.#heading + this.#random.range(-Math.PI / 2, Math.PI / 2);
    this.#legLeftS = this.#random.range(this.#minTurn, this.#maxTurn);
  }

  /** The heading towards the spawn, plus a seeded spread of up to ±`spread`. */
  #homeHeading(spread: number): number {
    const home = Math.atan2(this.#spawn.z - this.#z, this.#spawn.x - this.#x);
    return home + this.#random.range(-spread, spread);
  }
}

/** The seed of bot `index` of a soak run seeded with `soakSeed` (distinct per bot, stable per run). */
export function botSeed(soakSeed: number, index: number): number {
  return (Math.imul(soakSeed >>> 0, 0x9e3779b1) + Math.imul(index + 1, 0x85ebca6b)) >>> 0;
}
