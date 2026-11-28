/**
 * Closed-form particle motion (REN-15, M03 contract §9.3). Pure; the CPU reference of the vertex
 * stage in `backend/particles/particle_vertex.ts`, which evaluates the same formulas in TSL.
 *
 * ```text
 * τ = tickTime − birth;  k = drag
 * p(τ) = p0 + v0 · (1 − e^(−kτ)) / k + a · (τ / k − (1 − e^(−kτ)) / k²)   (k → 0: p0 + v0 τ + ½ a τ²)
 * orbit presets: p(τ) = p0 + r · (cos(ωτ + 2π·seed), 0, sin(ωτ + 2π·seed))
 * scale(τ) = size(τ) · easeOutBack(saturate(τ / 0.08)) · (1 − smoothstep(0.75 life, life, τ))
 * size(τ) = mix(sizeStart, sizeEnd, saturate(τ / life))        (only jumpRing grows: 0.3 → 1.0)
 * ```
 *
 * Outside `[0, life]` a particle is dead and its scale is 0 (the vertex stage collapses it).
 *
 * @module
 */

/** Seconds of the pop-in at birth. */
export const PARTICLE_POP_IN_S = 0.08;
/** Fraction of the life after which the particle shrinks away. */
export const PARTICLE_FADE_START = 0.75;
/** Below this drag the ballistic formula is used (the drag formula divides by k²). */
export const PARTICLE_DRAG_EPSILON = 1e-3;

/** The overshoot constant of easeOutBack (Penner's 1.70158). */
const BACK_OVERSHOOT = 1.70158;

/** Displacement along one axis after `age` seconds: start speed `velocity`, constant `accel`, linear drag. */
export function particleDisplacement(
  velocity: number,
  accel: number,
  drag: number,
  age: number,
): number {
  if (drag < PARTICLE_DRAG_EPSILON) return velocity * age + 0.5 * accel * age * age;
  const decay = (1 - Math.exp(-drag * age)) / drag;
  return velocity * decay + accel * (age / drag - decay / drag);
}

/** Offset from the spawn point of an orbiting particle (hitStars): a horizontal circle. */
export function orbitOffset(
  radius: number,
  omega: number,
  seed: number,
  age: number,
  out: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  const angle = omega * age + 2 * Math.PI * seed;
  out.x = radius * Math.cos(angle);
  out.y = 0;
  out.z = radius * Math.sin(angle);
  return out;
}

/** Penner's easeOutBack: overshoots to about 1.1 and settles at 1. */
export function easeOutBack(x: number): number {
  const t = x - 1;
  return 1 + (BACK_OVERSHOOT + 1) * t * t * t + BACK_OVERSHOOT * t * t;
}

/** GLSL/WGSL smoothstep. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** The scale of a particle `age` seconds after birth; 0 when dead (age outside [0, life]). */
export function particleScale(
  sizeStart: number,
  sizeEnd: number,
  life: number,
  age: number,
): number {
  if (age < 0 || age > life) return 0;
  const size = sizeStart + (sizeEnd - sizeStart) * Math.min(1, age / life);
  const popIn = easeOutBack(Math.min(1, age / PARTICLE_POP_IN_S));
  const fadeOut = 1 - smoothstep(PARTICLE_FADE_START * life, life, age);
  return size * popIn * fadeOut;
}

/** True while a particle born at `birth` with `life` seconds is alive at `now`. */
export function particleAlive(birth: number, life: number, now: number): boolean {
  const age = now - birth;
  return age >= 0 && age <= life;
}
