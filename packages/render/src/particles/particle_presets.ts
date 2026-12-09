/**
 * Particle presets (REN-15, M03 contract §9.3): pure data from storybook.md's particle table and
 * diorama.md's dust motes.
 *
 * @module
 */

/** A particle preset name. */
export type ParticlePresetName =
  | "collectBurst"
  | "landingPuff"
  | "runDust"
  | "jumpRing"
  | "confetti"
  | "smoke"
  | "sparkle"
  | "hitStars"
  | "dustMotes"
  | "shaftMotes";

/** The names in table order (used by field.enum). */
export const PARTICLE_PRESET_NAMES: readonly [ParticlePresetName, ...ParticlePresetName[]] = [
  "collectBurst",
  "landingPuff",
  "runDust",
  "jumpRing",
  "confetti",
  "smoke",
  "sparkle",
  "hitStars",
  "dustMotes",
  "shaftMotes",
];

/** One Particle Preset: the shape, amount, motion and look of a burst (§9.3 table). */
export interface ParticlePreset {
  /** The particle geometry. */
  readonly shape: "star" | "puff" | "ring" | "quad" | "sphere";
  /** Particles per burst (min, max), before the Quality Preset's particle multiplier. */
  readonly count: readonly [number, number];
  /** Particle size range in meters (at birth, at death). */
  readonly size: readonly [number, number];
  /** Launch speed range in m/s (`orbit`: revolutions per second). */
  readonly speed: readonly [number, number];
  /** Launch direction pattern relative to the burst's direction. */
  readonly direction: "radial" | "sideways" | "back" | "up" | "upCone" | "none" | "orbit";
  /** Lifetime in seconds. */
  readonly lifeS: number;
  /** Vertical acceleration in m/s², before `vfx.gravityScale`. */
  readonly accelY: number;
  /** Velocity damping per second (0 = ballistic). */
  readonly drag: number;
  /** Palette Slots to pick colors from; when empty, `vfx.palette` (cycled). */
  readonly colors: readonly string[];
  /** The particle material kind (toon solid, two-sided paper, emissive). */
  readonly material: "toon" | "paper" | "emissive";
}

/** Every preset, values from the §9.3 table (hitStars orbit speed: 1 rev/s, carried by `speed`). */
export const PARTICLE_PRESETS: Readonly<Record<ParticlePresetName, ParticlePreset>> = Object
  .freeze({
    collectBurst: preset("star", [6, 10], [0.12, 0.2], [3, 5], "radial", 0.5, -6, 0, [
      "collectible",
      "cream",
    ], "toon"),
    landingPuff: preset("puff", [3, 5], [0.25, 0.4], [1, 2], "sideways", 0.35, 0, 1.5, [
      "cream",
    ], "toon"),
    runDust: preset("puff", [1, 1], [0.15, 0.25], [0.5, 0.5], "back", 0.3, 0, 2, ["cream"], "toon"),
    jumpRing: preset("ring", [1, 1], [0.3, 1.0], [0, 0], "none", 0.25, 0, 0, ["cream"], "paper"),
    confetti: preset("quad", [20, 40], [0.08, 0.08], [4, 7], "upCone", 1.5, -4, 2, [
      "flower-1",
      "flower-2",
      "flower-3",
      "block-accent",
    ], "paper"),
    smoke: preset("puff", [4, 8], [0.4, 0.8], [0.5, 1.5], "up", 0.8, 0.5, 1.5, ["cream"], "toon"),
    sparkle: preset("star", [1, 3], [0.1, 0.18], [0.2, 0.2], "radial", 0.4, 0, 0, [
      "collectible",
    ], "emissive"),
    hitStars: preset("star", [3, 5], [0.12, 0.12], [1, 1], "orbit", 1.0, 0, 0, [
      "sunflower",
    ], "toon"),
    dustMotes: preset("star", [1, 1], [0.04, 0.07], [0.05, 0.15], "up", 4.0, 0, 0.5, [
      "cream",
    ], "emissive"),
    // M21 §6.3 (TUNED): motes drifting in light shafts, spawned by `backend/shafts/shaft_motes.ts`.
    shaftMotes: preset("star", [1, 1], [0.025, 0.045], [0.02, 0.06], "up", 5.0, 0, 0.6, [
      "cream",
    ], "emissive"),
  });

function preset(
  shape: ParticlePreset["shape"],
  count: readonly [number, number],
  size: readonly [number, number],
  speed: readonly [number, number],
  direction: ParticlePreset["direction"],
  lifeS: number,
  accelY: number,
  drag: number,
  colors: readonly string[],
  material: ParticlePreset["material"],
): ParticlePreset {
  return Object.freeze({
    shape,
    count: Object.freeze([...count]) as unknown as readonly [number, number],
    size: Object.freeze([...size]) as unknown as readonly [number, number],
    speed: Object.freeze([...speed]) as unknown as readonly [number, number],
    direction,
    lifeS,
    accelY,
    drag,
    colors: Object.freeze([...colors]),
    material,
  });
}
