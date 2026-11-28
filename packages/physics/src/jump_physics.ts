/**
 * Derived jump numbers (PHY-10; M02 contract §5.4): designers set `jump.height` and
 * `jump.timeToApex`; gravity and launch speed follow, with the launch speed compensated for the
 * discrete Tick so a held jump peaks at `jump.height`.
 *
 * Why the compensation: the feel state machine (§5.5) applies gravity before the move in every
 * Tick, the launch Tick included, so the first Tick already loses `g·dt` of speed. The continuous
 * formula `sqrt(2·g·h)` then peaks about `v·dt/2` short (1.915 m instead of 2 m with the
 * platformer defaults at 60 Hz); adding `g·dt/2` to the launch speed restores the apex.
 *
 * @module
 */

/** Gravity and launch speed of one jump height. */
export interface JumpPhysics {
  /** Upward gravity while rising, m/s² (positive number). */
  readonly gravity: number;
  /** Launch speed for `height`, m/s, compensated for the discrete Tick (see launchSpeedFor). */
  readonly speed: number;
}

/**
 * gravity = 2·height / timeToApex²; speed = launchSpeedFor(gravity, height, fixedDelta)
 * = 2·height / timeToApex + gravity·fixedDelta / 2. height 0 gives speed 0. Pure, no allocation
 * beyond the result.
 */
export function jumpPhysics(height: number, timeToApex: number, fixedDelta: number): JumpPhysics {
  const gravity = (2 * height) / (timeToApex * timeToApex);
  return { gravity, speed: launchSpeedFor(gravity, height, fixedDelta) };
}

/**
 * Launch speed that makes the §5.5 integration (gravity applied before the move in every Tick,
 * the launch Tick included) peak at `height`: sqrt(2·gravity·height) + gravity·fixedDelta / 2
 * (0 when height is 0). The continuous formula sqrt(2·g·h) loses ≈ v·dt/2 of height.
 */
export function launchSpeedFor(gravity: number, height: number, fixedDelta: number): number {
  if (height <= 0) return 0;
  return Math.sqrt(2 * gravity * height) + (gravity * fixedDelta) / 2;
}
