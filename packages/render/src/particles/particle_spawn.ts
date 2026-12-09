/**
 * Particle spawn records (REN-15, M03 contract §9.3): what the CPU writes once per particle. Pure and
 * allocation-free; all randomness comes from the burst's generator as {@link SPAWN_DRAWS} uniform
 * draws per particle (always the same number, in a `Float64Array`), so the records of a burst are a
 * function of (seed, preset, position, birth, VFX scales).
 *
 * Directions (TUNED where storybook.md gives none):
 *
 * - `radial`: any azimuth, elevation −15°..75° (collect bursts fly out and up, then fall).
 * - `sideways`: evenly spaced horizontal directions (landing puffs ring out along the ground).
 * - `back`: opposite the emitter's heading ±25°, slightly up (run dust trails behind the runner).
 * - `up`: straight up tilted by at most 15°; `upCone`: within 30° of straight up.
 * - `none`: at rest (jump rings grow in place); `orbit`: circles the spawn point (hit stars).
 *
 * @module
 */

import {
  PARTICLE_PRESETS,
  type ParticlePreset,
  type ParticlePresetName,
} from "./particle_presets.ts";
import type { SpawnRandom } from "./particle_random.ts";
import type { VfxParams } from "./vfx_params.ts";

/** Radius of the hitStars orbit around the burst position, in meters (TUNED). */
export const ORBIT_RADIUS = 0.35;
/** Random spread of puff spawn points around the burst position, in meters (TUNED). */
const PUFF_SPREAD = 0.05;
/** Spin speed per shape, in radians per second (sign chosen per particle; TUNED). */
const SPIN_RAD_PER_S: Readonly<Record<ParticlePreset["shape"], number>> = {
  star: 6,
  puff: 1,
  ring: 0,
  quad: 9,
  sphere: 0,
};
/** Emissive twinkle amplitude per preset: emissive × (1 − a + a · sin(2π · 1.5 · τ + seed)). */
const TWINKLE: Readonly<Partial<Record<ParticlePresetName, number>>> = {
  dustMotes: 0.4,
  shaftMotes: 0.3,
};
const DEG = Math.PI / 180;

/**
 * Uniform [0, 1) draws each particle consumes, in this order: speed, azimuth, direction detail
 * (elevation, sideways jitter or back spread), size, spawn spread x, spawn spread z, spin sign, seed.
 */
export const SPAWN_DRAWS = 8;

/** One particle's spawn record (reused; the ring buffer copies it into its attributes). */
export interface ParticleSpawnRecord {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Birth time in seconds of Tick time (`tick · fixedDelta` of the emitting Tick). */
  birth: number;
  life: number;
  /** Vertical acceleration in m/s², already times `vfx.gravityScale`. */
  accelY: number;
  drag: number;
  /** 0 = ballistic; > 0 = orbit radius in meters. */
  orbitRadius: number;
  /** Orbit angular speed in rad/s. */
  orbitOmega: number;
  /** Sizes in meters, already times `vfx.sizeScale`; only jumpRing has sizeEnd ≠ sizeStart. */
  sizeStart: number;
  sizeEnd: number;
  /** Spin in rad/s around the particle's own axis. */
  spin: number;
  /** 0..1: spin axis, twinkle phase, orbit phase. */
  seed: number;
  /** Emissive twinkle amplitude (dustMotes 0.4: emissive × (0.6 + 0.4 · sin(2π · 1.5 · τ + seed))). */
  twinkle: number;
}

/** A zeroed record to reuse. */
export function createSpawnRecord(): ParticleSpawnRecord {
  return {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    birth: 0,
    life: 0,
    accelY: 0,
    drag: 0,
    orbitRadius: 0,
    orbitOmega: 0,
    sizeStart: 0,
    sizeEnd: 0,
    spin: 0,
    seed: 0,
    twinkle: 0,
  };
}

/**
 * How many particles a burst spawns: `requested` (or a seeded draw from the preset's count range
 * when 0) × `vfx.countScale` × the Quality multiplier, rounded, at least 1 unless a scale is 0.
 */
export function burstCount(
  preset: Readonly<ParticlePreset>,
  requested: number,
  countScale: number,
  multiplier: number,
  random: SpawnRandom,
): number {
  const base = requested > 0 ? requested : random.int(preset.count[0], preset.count[1]);
  const scaled = base * countScale * multiplier;
  return scaled <= 0 ? 0 : Math.max(1, Math.round(scaled));
}

/**
 * Where and when the particles of one burst or emitter step start. The caller fills one reused
 * object instead of passing numbers: V8 boxes a double passed to a call it does not inline, which
 * would allocate per particle (U11).
 */
export interface SpawnOrigin {
  x: number;
  y: number;
  z: number;
  /** Birth time in seconds of Tick time (`tick · fixedDelta` of the emitting Tick). */
  birth: number;
  /** The emitter's yaw (`quat.yawOf`: facing −Z at 0); bursts use 0. */
  headingRad: number;
}

/** A zeroed origin to reuse. */
export function createSpawnOrigin(): SpawnOrigin {
  return { x: 0, y: 0, z: 0, birth: 0, headingRad: 0 };
}

/**
 * Fills `out` with particle `index` of `count` of a burst of preset `name` starting at `origin`,
 * from {@link SPAWN_DRAWS} uniform draws in `draws`.
 */
export function writeSpawnRecord(
  out: ParticleSpawnRecord,
  name: ParticlePresetName,
  draws: Readonly<Float64Array>,
  index: number,
  count: number,
  origin: Readonly<SpawnOrigin>,
  vfx: Readonly<VfxParams>,
): ParticleSpawnRecord {
  const preset = PARTICLE_PRESETS[name];
  writeMotion(out, preset, draws, index, count, origin);
  const size = between(preset.size, draws[3]) * vfx.sizeScale;
  const spread = preset.shape === "puff" ? PUFF_SPREAD : 0;
  out.x = origin.x + spread * (2 * draws[4] - 1);
  out.y = origin.y;
  out.z = origin.z + spread * (2 * draws[5] - 1);
  out.birth = origin.birth;
  out.life = preset.lifeS;
  out.accelY = preset.accelY * vfx.gravityScale;
  out.drag = preset.drag;
  const ring = preset.shape === "ring";
  out.sizeStart = ring ? preset.size[0] * vfx.sizeScale : size;
  out.sizeEnd = ring ? preset.size[1] * vfx.sizeScale : size;
  out.spin = SPIN_RAD_PER_S[preset.shape] * (draws[6] < 0.5 ? -1 : 1);
  // Orbiting particles spread evenly around the circle; the rest take a random seed.
  const orbit = preset.direction === "orbit";
  out.seed = orbit ? (index + 0.2 * draws[7]) / count : draws[7];
  out.twinkle = TWINKLE[name] ?? 0;
  return out;
}

/** Start velocity (or orbit) of particle `index` of `count`, from the preset's speed and direction. */
function writeMotion(
  out: ParticleSpawnRecord,
  preset: Readonly<ParticlePreset>,
  draws: Readonly<Float64Array>,
  index: number,
  count: number,
  origin: Readonly<SpawnOrigin>,
): void {
  const speed = between(preset.speed, draws[0]);
  const orbit = preset.direction === "orbit";
  out.orbitRadius = orbit ? ORBIT_RADIUS : 0;
  out.orbitOmega = orbit ? 2 * Math.PI * speed : 0; // orbit speed in revolutions per second
  let azimuth = draws[1] * 2 * Math.PI;
  let elevation = 0;
  switch (preset.direction) {
    case "radial":
      elevation = (-15 + 90 * draws[2]) * DEG;
      break;
    case "sideways":
      azimuth = ((index + 0.3 * draws[2]) / count) * 2 * Math.PI;
      break;
    case "back":
      // Facing is -Z rotated by the yaw, so straight back is the azimuth of +Z rotated by it.
      azimuth = origin.headingRad + (-25 + 50 * draws[2]) * DEG;
      elevation = 15 * DEG;
      break;
    case "up":
      elevation = (90 - draws[2] * 15) * DEG;
      break;
    case "upCone":
      elevation = (90 - draws[2] * 30) * DEG;
      break;
    case "none":
    case "orbit":
      out.vx = 0;
      out.vy = 0;
      out.vz = 0;
      return;
  }
  const horizontal = Math.cos(elevation) * speed;
  out.vx = Math.sin(azimuth) * horizontal;
  out.vy = Math.sin(elevation) * speed;
  out.vz = Math.cos(azimuth) * horizontal;
}

/** A value of the range `[min, max]` at uniform draw `t`. */
function between(range: readonly [number, number], t: number): number {
  return range[0] + t * (range[1] - range[0]);
}
