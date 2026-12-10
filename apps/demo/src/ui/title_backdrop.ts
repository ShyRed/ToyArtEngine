/**
 * The title Screen's live backdrop (M22 contract §13.2, §17): behind the demo's title the loaded
 * Tabletop keeps rendering with its Ticks held while the camera slowly circles the point the game
 * camera looks at. At `low` Quality one settled Frame is held still instead
 * (`game.frameRate.holdStill()`), and a Game without a renderer (headless) gets a plain backdrop.
 * Like the engine's title, the still Frame holds the frame rate only while `game.room` is offline:
 * a connected Game must keep working Ticks so the Room's Snapshots drain, so online the still
 * backdrop is a non-moving view of the game camera at the normal frame rate, and it follows the
 * Room status while the title shows.
 *
 * The engine's default main menu has the same backdrop; the demo keeps its own title Screen (its
 * name, ids and steppers are what its tests and e2e read), so it drives the backdrop through the
 * public renderer seams: `currentView()` for the game camera of the last drawn Frame and
 * `setViewOverride()` to draw through the orbiting view. It runs from the ui flush
 * (`ui.schedule`), so it needs no System.
 *
 * @module
 */

import type { FrameRateControl, QualityLevel, Renderer, UiSchedule } from "@toyart/engine";

/** The camera pose the renderer draws through (`renderer.currentView()`). */
export type BackdropView = NonNullable<ReturnType<NonNullable<Renderer["currentView"]>>>;

/** How the title shows the Tabletop behind it. */
export type TitleBackdropMode = "live" | "still" | "none";

/** Degrees per second the live backdrop camera circles (the engine's title uses the same). */
export const TITLE_ORBIT_DEG_PER_S = 4;
/** Flushes the still backdrop waits after the title opened before it holds (a settled Frame). */
export const TITLE_STILL_SETTLE_FRAMES = 2;
/** Distance clamp (m) of the orbit pivot ahead of the camera. */
const MIN_PIVOT_DISTANCE = 2;
const MAX_PIVOT_DISTANCE = 60;
/** A camera pitched less than this looks along the floor: the pivot sits this far ahead (m). */
const LEVEL_PITCH_DEG = 5;
const LEVEL_PIVOT_DISTANCE = 10;
const RAD = Math.PI / 180;

/** What the backdrop drives; main.ts passes the Game's renderer and frame rate. */
export interface TitleBackdropSource {
  readonly renderer?: Pick<Renderer, "currentView" | "setViewOverride" | "quality"> & {
    readonly time?: { readonly frozen: boolean; readonly nowS: number };
  };
  readonly frameRate?: Pick<FrameRateControl, "holdStill" | "requestFrame">;
  /** `game.room`: the still Frame holds only while it is offline. Missing: always offline. */
  readonly room?: {
    readonly status: string;
    onChange(listener: () => void): () => void;
  };
}

/** A running backdrop. */
export interface TitleBackdrop {
  readonly mode: TitleBackdropMode;
  /** Seconds the live camera has circled so far. */
  readonly elapsedS: number;
  /** Returns the game camera (live) or the free frame rate (still). Idempotent. */
  stop(): void;
}

/**
 * `live`, except `still` at `low` Quality or under Reduce motion (`ui.reduceMotion`), and `none`
 * without the renderer seams (the engine's title follows the same rule).
 */
export function resolveTitleBackdrop(
  quality: QualityLevel | undefined,
  canRender: boolean,
  reduceMotion = false,
): TitleBackdropMode {
  if (!canRender) return "none";
  return quality === "low" || reduceMotion ? "still" : "live";
}

/** Where the view's ray meets the floor plane y = 0, clamped in distance. */
export function orbitPivot(view: BackdropView): { x: number; y: number; z: number } {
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
 * above, the yaw convention): the position moves on its circle and the yaw follows, so the view
 * keeps looking at the pivot.
 */
export function orbitView(
  base: BackdropView,
  pivot: { readonly x: number; readonly z: number },
  angleDeg: number,
): BackdropView {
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

/**
 * Starts the backdrop for a title Screen: `schedule` is the ui flush's, `realDelta` the Frame's
 * real seconds (render time stands still while the title holds Ticks; with a frozen render clock
 * the angle follows the frozen time, so captures repeat). `reduceMotion` is `ui.reduceMotion`: on at
 * start it holds a still Frame, turned on later it stops the orbit at its current angle.
 */
export function startTitleBackdrop(
  source: TitleBackdropSource,
  schedule: UiSchedule,
  realDelta: () => number,
  reduceMotion: () => boolean = () => false,
): TitleBackdrop {
  const renderer = source.renderer;
  const canRender = renderer?.currentView !== undefined &&
    renderer.setViewOverride !== undefined && source.frameRate !== undefined;
  const mode = resolveTitleBackdrop(renderer?.quality, canRender, reduceMotion());
  let stopped = false;
  let elapsedS = 0;
  let base: BackdropView | null = null;
  let pivot: { x: number; z: number } | null = null;
  let settle = TITLE_STILL_SETTLE_FRAMES;
  let releaseStill: (() => void) | null = null;

  const live = () => {
    if (stopped) return;
    if (base === null) {
      base = renderer!.currentView!() ?? null; // the game camera of the last drawn Frame
      if (base !== null) pivot = orbitPivot(base);
    } else {
      const clock = renderer!.time;
      if (clock?.frozen === true) elapsedS = clock.nowS;
      else if (!reduceMotion()) elapsedS += realDelta();
      const angle = (elapsedS * TITLE_ORBIT_DEG_PER_S) % 360;
      renderer!.setViewOverride!(orbitView(base, pivot!, angle));
    }
    schedule.read(live);
  };
  const room = source.room;
  const online = () => room !== undefined && room.status !== "offline";
  let stillQueued = false;
  const queueStill = () => {
    if (stillQueued) return;
    stillQueued = true;
    schedule.read(still);
  };
  const still = () => {
    stillQueued = false;
    if (stopped || online()) return;
    settle -= 1;
    if (settle > 0) {
      source.frameRate!.requestFrame();
      queueStill();
      return;
    }
    releaseStill = source.frameRate!.holdStill();
  };
  // Online the still Frame holds nothing: a held-still loop works no Ticks, and the Room's
  // Snapshots would pile up until the connection resumes.
  const followRoom = () => {
    if (stopped) return;
    if (online()) {
      releaseStill?.();
      releaseStill = null;
    } else if (releaseStill === null && !stillQueued) {
      settle = TITLE_STILL_SETTLE_FRAMES;
      source.frameRate!.requestFrame();
      queueStill();
    }
  };
  let stopRoomWatch: (() => void) | undefined;
  if (mode === "live") schedule.read(live);
  else if (mode === "still") {
    queueStill();
    stopRoomWatch = room?.onChange(followRoom);
  }

  return {
    mode,
    get elapsedS() {
      return elapsedS;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      if (mode === "live" && base !== null) renderer!.setViewOverride!(null);
      stopRoomWatch?.();
      releaseStill?.();
      releaseStill = null;
    },
  };
}
