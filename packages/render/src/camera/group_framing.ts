/**
 * Group Camera framing (M20 contract §8.2): pure and three-free. `frameGroup` finds the weighted
 * centre and the camera distance that fits every target with a margin, clamped to the Group
 * Camera's limits; at the limit it frames the anchor subset. Seeded as types and stubs; the body is
 * M20 stream B.
 *
 * @module
 */

import type { Vec2, Vec3 } from "@toyart/core";

/** One Entity the Group Camera keeps in frame. */
export interface GroupFramingTarget {
  /** World position (simulated in Tick framing, drawn in render fallback framing). */
  readonly position: Readonly<Vec3>;
  /** Weight in the centre (1 for Player Characters, `groupCameraTarget.weight` otherwise). */
  readonly weight: number;
  /** The Local Player slot, or a value above 3 for companions (ties go to the lowest slot). */
  readonly slot: number;
}

/** The used camera's view the framing is computed for. */
export interface GroupFramingView {
  /** Camera yaw in degrees. */
  readonly yawDeg: number;
  /** Camera pitch in degrees. */
  readonly pitchDeg: number;
  /** Vertical field of view in degrees. */
  readonly verticalFovDeg: number;
  /** Width / height. */
  readonly aspect: number;
  /** The rig's distance × camera.zoom (the one-Player distance). */
  readonly baseDistance: number;
}

/** The resolved `groupCamera` settings. */
export interface GroupFramingSettings {
  /** Closest camera distance in metres. */
  readonly minDistance: number;
  /** The zoom-out limit in metres, resolved (never 0). */
  readonly maxDistance: number;
  /** Screen-space margin as a fraction of the half view (0–0.45). */
  readonly margin: number;
  /** Direction of progress for choosing the anchor subset; zero = none. */
  readonly progress: Readonly<Vec3>;
}

/** The result of {@link frameGroup}; reused across calls. */
export interface GroupFraming {
  /** The point the rig aims at (weighted centre of the framed subset). */
  readonly centre: Vec3;
  /** Camera distance, in [max(minDistance, baseDistance), maxDistance]. */
  distance: number;
  /** True when the targets need more than maxDistance. */
  atLimit: boolean;
  /** Per target index: inside the frame (with margin) at this framing. */
  readonly inFrame: boolean[];
}

/** Computes the framing into `out` (no allocation once `out` is sized). */
export function frameGroup(
  _targets: readonly GroupFramingTarget[],
  _view: GroupFramingView,
  _settings: GroupFramingSettings,
  _out: GroupFraming,
): GroupFraming {
  throw new Error("frameGroup: not implemented (M20 stream B)");
}

/** The world-space half extents (right, up axes) of the frame at `distance` (margin applied). */
export function frameHalfExtents(
  _view: GroupFramingView,
  _distance: number,
  _margin: number,
  _out: Vec2,
): Vec2 {
  throw new Error("frameHalfExtents: not implemented (M20 stream B)");
}
