/**
 * Physics Assists (A11Y-07; M18 contract §13.6): `physics.assists`. The jump step multiplies each
 * Player-input Character Controller's `coyoteTime` by `coyoteTimeScale` and its `bufferTime` by
 * `jumpBufferScale`; the settings applier sets { coyoteTimeScale: 2, jumpBufferScale: 1.5 } while
 * Jump Assist is on. Both scales change only the local Player's own simulation (I3).
 *
 * @module
 */

/** `physics.assists`. */
export interface PhysicsAssists {
  /** Multiplies coyote time of Player-input controllers. Default 1; Jump Assist 2. */
  readonly coyoteTimeScale: number;
  /** Multiplies the jump buffer of Player-input controllers. Default 1; Jump Assist 1.5. */
  readonly jumpBufferScale: number;
}

/** The assists while Jump Assist is off. */
export const DEFAULT_PHYSICS_ASSISTS: PhysicsAssists = /* @__PURE__ */ Object.freeze({
  coyoteTimeScale: 1,
  jumpBufferScale: 1,
});
