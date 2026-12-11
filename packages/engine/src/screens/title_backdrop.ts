/**
 * The title Screen's backdrop (UI-22, M22 contract §13.2): behind the main menu the start Level
 * keeps rendering with its Ticks held.
 *
 * - `live`: the camera orbits the point the game camera looks at, at
 *   {@link TITLE_ORBIT_DEG_PER_S}, through the renderer's View Override. The angle advances by the
 *   Frame's real time (render time stands still while Ticks are held); while the render clock is
 *   frozen (`?frozen=`, captures) the angle follows the frozen render time, so a capture is
 *   repeatable.
 * - `still`: one settled Frame, then `game.frameRate.holdStill()` until the title closes (the
 *   default at `low` Quality, where a moving backdrop costs too much, and under Reduce motion,
 *   where a moving full-screen camera is what the setting asks to avoid). A `live` backdrop whose
 *   Player turns Reduce motion on while the title shows stops orbiting at once. Only offline: while
 *   the Room is not offline (connecting, connected, reconnecting) the still backdrop holds nothing and is
 *   a non-moving view of the game camera at the normal frame rate, because the Room's Snapshots
 *   drain only on Ticks and a held-still loop works none (the replication backlog would drop the
 *   remote state and resume the connection). It follows the Room status while the title shows: a
 *   join releases the hold at once, falling back offline takes it again after a settled Frame.
 * - `none`: a plain backdrop; also what a Game without a renderer (headless) gets.
 *
 * The backdrop runs from the ui flush (`ui.schedule`), so it needs no System of its own.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import type { QualityLevel, ViewOverride } from "@toyart/render";
import type { UiSchedule } from "@toyart/ui";

/** Degrees per second the live backdrop camera orbits (TUNED). */
export const TITLE_ORBIT_DEG_PER_S = 4;
/** Flushes the still backdrop waits after the title opened before it holds (a settled Frame). */
export const TITLE_STILL_SETTLE_FRAMES = 2;
/** The orbit pivot is at most this far ahead of the camera, m (TUNED). */
const MAX_PIVOT_DISTANCE = 60;
/** The orbit pivot is at least this far ahead of the camera, m. */
const MIN_PIVOT_DISTANCE = 2;
/** Below this pitch the camera looks along the ground: the pivot sits this far ahead, m. */
const LEVEL_PIVOT_DISTANCE = 10;
const LEVEL_PITCH_DEG = 5;
const RAD = Math.PI / 180;

/** How the title shows the start Level behind it. */
export type TitleBackdropMode = "live" | "still" | "none";

/**
 * The backdrop the title uses: the requested one (default `live`); `live` becomes `still` at
 * `low` Quality and under Reduce motion (`ui.reduceMotion`), and anything becomes `none` without
 * a renderer that draws a View Override.
 */
export function resolveTitleBackdrop(
  requested: TitleBackdropMode | undefined,
  quality: QualityLevel | undefined,
  canRender: boolean,
  reduceMotion = false,
): TitleBackdropMode {
  const mode = requested ?? "live";
  if (!canRender || mode === "none") return "none";
  return mode === "live" && (quality === "low" || reduceMotion) ? "still" : mode;
}

/** The point the view looks at: where its ray meets the ground plane y = 0, clamped in distance. */
export function orbitPivot(view: ViewOverride): Vec3 {
  const yaw = view.yawDeg * RAD;
  const pitch = view.pitchDeg * RAD;
  let distance = LEVEL_PIVOT_DISTANCE;
  if (view.pitchDeg > LEVEL_PITCH_DEG && view.position.y > 0) {
    distance = view.position.y / Math.sin(pitch);
  }
  distance = Math.min(MAX_PIVOT_DISTANCE, Math.max(MIN_PIVOT_DISTANCE, distance));
  const horizontal = Math.cos(pitch) * distance;
  return {
    x: view.position.x - Math.sin(yaw) * horizontal,
    y: view.position.y - Math.sin(pitch) * distance,
    z: view.position.z - Math.cos(yaw) * horizontal,
  };
}

/**
 * `base` turned `angleDeg` about the vertical axis through `pivot` (counterclockwise seen from
 * above, the core yaw convention): the position moves on its circle and the yaw follows, so the
 * view keeps looking at the pivot.
 */
export function orbitView(base: ViewOverride, pivot: Vec3, angleDeg: number): ViewOverride {
  const angle = angleDeg * RAD;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = base.position.x - pivot.x;
  const dz = base.position.z - pivot.z;
  return {
    ...base,
    position: {
      x: pivot.x + dx * cos + dz * sin,
      y: base.position.y,
      z: pivot.z - dx * sin + dz * cos,
    },
    yawDeg: base.yawDeg + angleDeg,
  };
}

/** The orbit angle after `seconds` of backdrop time, in [0, 360). */
export function titleOrbitAngle(seconds: number): number {
  return (seconds * TITLE_ORBIT_DEG_PER_S) % 360;
}

/** What the backdrop drives. */
export interface TitleBackdropHost {
  /** The ui flush's schedule: the backdrop runs once per flush. */
  readonly schedule: UiSchedule;
  /** Seconds of real time of the current Frame (`time.realDelta`). */
  realDelta(): number;
  /** The renderer's View Override seams and clock (browser Games). */
  readonly view?: {
    currentView(): ViewOverride | null;
    setViewOverride(view: ViewOverride | null): void;
    readonly time?: { readonly frozen: boolean; readonly nowS: number };
  };
  /** `game.frameRate` (browser Games). */
  readonly frameRate?: { holdStill(): () => void; requestFrame(): void };
  /** `ui.reduceMotion`: while true a live orbit holds its angle. Missing: never reduced. */
  reduceMotion?(): boolean;
  /**
   * `game.room`: a still backdrop holds the frame rate only while `status` is `"offline"` and
   * follows `onChange`. Missing: always offline.
   */
  readonly room?: StillBackdropRoom;
}

/** The `game.room` members a still backdrop follows. */
export interface StillBackdropRoom {
  readonly status: string;
  onChange(listener: () => void): () => void;
}

/** A running backdrop. */
export interface TitleBackdrop {
  readonly mode: TitleBackdropMode;
  /** Seconds of backdrop time so far (live). */
  readonly elapsedS: number;
  /** Returns the game camera (live) or the free frame rate (still). Idempotent. */
  stop(): void;
}

/** Starts the backdrop `mode` (resolve it with {@link resolveTitleBackdrop} first). */
export function startTitleBackdrop(
  host: TitleBackdropHost,
  mode: TitleBackdropMode,
): TitleBackdrop {
  let stopped = false;
  let elapsedS = 0;
  let base: ViewOverride | null = null;
  let pivot: Vec3 | null = null;
  let settle = TITLE_STILL_SETTLE_FRAMES;
  let releaseStill: (() => void) | null = null;
  const view = host.view;

  const live = () => {
    if (stopped || view === undefined) return;
    if (base === null) {
      base = view.currentView(); // the game camera of the last drawn Frame
      if (base !== null) pivot = orbitPivot(base);
    } else {
      const clock = view.time;
      if (clock?.frozen === true) elapsedS = clock.nowS;
      else if (host.reduceMotion?.() !== true) elapsedS += host.realDelta();
      view.setViewOverride(orbitView(base, pivot!, titleOrbitAngle(elapsedS)));
    }
    host.schedule.read(live);
  };
  const online = () => host.room !== undefined && host.room.status !== "offline";
  let stillQueued = false;
  const queueStill = () => {
    if (stillQueued) return;
    stillQueued = true;
    host.schedule.read(still);
  };
  const still = () => {
    stillQueued = false;
    if (stopped || host.frameRate === undefined || online()) return;
    settle -= 1;
    if (settle > 0) {
      host.frameRate.requestFrame();
      queueStill();
      return;
    }
    releaseStill = host.frameRate.holdStill();
  };
  // Online the still backdrop holds nothing: a held-still loop works no Ticks (see the module doc).
  const followRoom = () => {
    if (stopped) return;
    if (online()) {
      releaseStill?.(); // the release asks for a Frame at once
      releaseStill = null;
    } else if (releaseStill === null && !stillQueued) {
      settle = TITLE_STILL_SETTLE_FRAMES;
      host.frameRate?.requestFrame();
      queueStill();
    }
  };
  let stopRoomWatch: (() => void) | undefined;
  if (mode === "live") host.schedule.read(live);
  else if (mode === "still") {
    queueStill();
    stopRoomWatch = host.room?.onChange(followRoom);
  }

  return {
    mode,
    get elapsedS() {
      return elapsedS;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      if (mode === "live" && base !== null) view?.setViewOverride(null);
      stopRoomWatch?.();
      releaseStill?.();
      releaseStill = null;
    },
  };
}
