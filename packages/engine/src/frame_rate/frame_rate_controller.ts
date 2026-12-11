/**
 * Frame Rate Cap (REN-31; M18 contract §7): `game.frameRate`. The cap comes from the
 * `frameRateCap` option and, once the Player chose one other than the default `auto`, from Local
 * Settings (`graphics.frameRateCap`; the setting `auto` applies the option, {@link
 * FrameRateController.optionCap}); an invalid cap is TAE9047.
 *
 * The browser Frame loop asks {@link FrameRateController.shouldWork} on every animation frame and
 * does Frame work only when `now ≥ due − FRAME_CAP_TOLERANCE_MS`, where `due` is one period
 * (`1000 / targetFps`) after the previous Frame was due (an accumulated schedule, re-anchored on
 * `now` when a whole period behind), so the worked rate averages the target even when the display
 * period does not divide it; skipped callbacks do nothing else. Uncapped (reason `display`), every
 * animation frame works. The target is the lowest applicable rate:
 *
 * - the setting: `"60"` / `"30"`, `"display"` = the display rate, `"auto"` = 30 on `low` Quality
 *   with a coarse pointer, else the display rate (never above the display rate);
 * - `paused` (`time.paused` or a Tick hold other than {@link NON_PAUSING_HOLDS}) and `unfocused` (visible without focus): at most
 *   {@link BACKGROUND_FPS};
 * - `idle`: Edit Mode with no activity (input event, `requestFrame()`) for
 *   {@link IDLE_AFTER_MS} renders on activity plus once per {@link IDLE_FRAME_INTERVAL_MS};
 * - `still` (M22 §13.2): while a {@link FrameRateControl.holdStill} hold is taken, the loop works
 *   only on activity (`requestFrame()`, an input event, a pad in use, see `gamepad_activity.ts`)
 *   and at most {@link BACKGROUND_FPS} while the ui is busy ({@link FrameRateHost.uiBusy}: a
 *   toast shows or waits) or the Game is online ({@link FrameRateHost.online}: a connected Game
 *   must keep working Ticks, or the Room's Snapshots pile up until the connection resumes); the
 *   title Screen's still backdrop at `low` takes it offline. Releasing the last hold asks for a
 *   Frame at once.
 *
 * @module
 */

import { FRAME_RATE_CAPS, type FrameRateCap } from "./frame_rate_cap.ts";
import { frameRateErrors } from "./frame_rate_errors.ts";

/** What the loop aims at now. */
export interface FrameRateState {
  /** The Player's (or Game's) cap setting. */
  readonly cap: FrameRateCap;
  /** Frames per second the loop aims at now; the display rate when uncapped. */
  readonly targetFps: number;
  readonly reason: "setting" | "paused" | "unfocused" | "idle" | "display" | "still";
}

/** `game.frameRate` (browser Games). */
export interface FrameRateControl {
  cap: FrameRateCap;
  readonly state: FrameRateState;
  /** Edit Mode and Games call this when something changed while idle (render on demand). */
  requestFrame(): void;
  /**
   * Renders only on `requestFrame()` until the returned release runs (reason `"still"`, M22
   * §13.2). Holds nest: the loop runs freely again once every release ran; a release is
   * idempotent.
   */
  holdStill(): () => void;
}

/** Early allowance of a worked Frame, ms (TUNED): rAF jitter must not halve a 60 fps cap. */
export const FRAME_CAP_TOLERANCE_MS = 2;
/** The rate a paused or unfocused Game runs at most, fps. */
export const BACKGROUND_FPS = 30;
/** The `auto` cap on `low` Quality with a coarse pointer, fps. */
export const AUTO_LOW_FPS = 30;
/** Edit Mode becomes idle after this long without activity, ms. */
export const IDLE_AFTER_MS = 1000;
/** An idle Edit Mode still renders once per this interval, ms. */
export const IDLE_FRAME_INTERVAL_MS = 1000;

/** What the controller reads of the Game each animation frame (a test seam). */
export interface FrameRateHost {
  /** `game.platform.displayHz`. */
  displayHz(): number;
  /** True on `low` Quality with a coarse pointer (the `auto` rule). */
  lowOnCoarsePointer(): boolean;
  /** `time.paused` or a Tick hold other than {@link NON_PAUSING_HOLDS}. */
  paused(): boolean;
  /** `document.hasFocus()`. */
  focused(): boolean;
  /** The editor is in Edit Mode. */
  editing(): boolean;
  /**
   * True while the ui has timed work a held-still loop must keep flushing (a toast shows or
   * waits): it then works at most {@link BACKGROUND_FPS}. Missing: never busy.
   */
  uiBusy?(): boolean;
  /**
   * True while the Game is not offline (`game.room.status`): a held-still loop then still works at
   * most {@link BACKGROUND_FPS}, so Ticks drain the Room's Snapshots. Missing: never online.
   */
  online?(): boolean;
}

/**
 * Tick hold reasons that freeze gameplay for a moment without pausing the Game: they keep the
 * full frame rate (the Gameplay Kit's hit-stop, `kit.hitStop`, is a presentation freeze).
 */
export const NON_PAUSING_HOLDS: readonly string[] = ["kit.hitStop"];

/** True when one of `holds` (`time.holds`) pauses the Game for the cap (allocation-free). */
export function holdsPause(holds: readonly string[]): boolean {
  for (let i = 0; i < holds.length; i++) {
    if (!NON_PAUSING_HOLDS.includes(holds[i])) return true;
  }
  return false;
}

/** Throws TAE9047 unless `value` is a {@link FrameRateCap}. */
export function assertFrameRateCap(value: unknown, site: string): asserts value is FrameRateCap {
  if (!FRAME_RATE_CAPS.includes(value as FrameRateCap)) {
    throw frameRateErrors.invalidFrameRateCap({
      site,
      value: JSON.stringify(value) ?? "undefined",
    });
  }
}

/** The reason codes by index (the controller keeps an index, not a string, per Frame). */
const REASONS: readonly FrameRateState["reason"][] = [
  "display",
  "setting",
  "paused",
  "unfocused",
  "idle",
  "still",
];
const DISPLAY = 0, SETTING = 1, PAUSED = 2, UNFOCUSED = 3, IDLE = 4, STILL = 5;

/** Internal: `game.frameRate` of one browser Game (see the module doc). */
export class FrameRateController implements FrameRateControl {
  #cap: FrameRateCap;
  readonly #host: FrameRateHost;
  /**
   * [0] last worked Frame (NaN: none yet), [1] last activity, [2] target fps, [3] last animation
   * frame (typed slots: no boxed numbers per Frame).
   */
  readonly #times = new Float64Array([Number.NaN, Number.NaN, 60, Number.NaN]);
  #reason = DISPLAY;
  /** Activity since the last worked Frame (an idle loop works on it). */
  #demand = false;
  /** `holdStill()` holds not yet released. */
  #stillHolds = 0;
  /**
   * The Game's `createGame({ frameRateCap })` (default "auto"): what the `graphics.frameRateCap`
   * setting's default "auto" applies, so a Player who never chose keeps the Game's cap.
   */
  readonly optionCap: FrameRateCap;

  constructor(cap: FrameRateCap | undefined, host: FrameRateHost) {
    const initial = cap ?? "auto";
    assertFrameRateCap(initial, "createGame({ frameRateCap })");
    this.#cap = initial;
    this.optionCap = initial;
    this.#host = host;
  }

  get cap(): FrameRateCap {
    return this.#cap;
  }

  set cap(value: FrameRateCap) {
    assertFrameRateCap(value, "game.frameRate.cap");
    this.#cap = value;
  }

  get state(): FrameRateState {
    this.#resolve(this.#idleAt(this.#times[3]));
    return { cap: this.#cap, targetFps: this.#times[2], reason: REASONS[this.#reason] };
  }

  /** The current target, fps (also what the renderer judges frame times against). */
  get targetFps(): number {
    return this.#times[2];
  }

  /**
   * True while the target is lowered below the gameplay rate (reason `paused`, `unfocused`,
   * `idle` or `still`): the renderer then counts no Adaptive Quality step-up headroom (M18 §8.3).
   */
  get relaxed(): boolean {
    return this.#reason >= PAUSED;
  }

  requestFrame(): void {
    this.noteActivity();
  }

  /** True while a {@link holdStill} hold is taken (the loop then polls the pads, M22 §13.2). */
  get heldStill(): boolean {
    return this.#stillHolds > 0;
  }

  holdStill(): () => void {
    this.#stillHolds += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.#stillHolds -= 1;
      if (this.#stillHolds === 0) this.noteActivity(); // the moving view comes back at once
    };
  }

  /** An input event, camera movement or edit: leaves idle and asks for a Frame. */
  noteActivity(): void {
    this.#demand = true;
    this.#times[1] = Number.NaN; // "now": the next shouldWork stamps it
  }

  /**
   * Called on every animation frame with its timestamp (ms): true when this callback does Frame
   * work. Updates the target and the reason first.
   */
  shouldWork(now: number): boolean {
    const times = this.#times;
    times[3] = now;
    if (Number.isNaN(times[1])) times[1] = now;
    const idle = this.#idleAt(now);
    this.#resolve(idle);
    const last = times[0];
    if (this.#reason === STILL) {
      // Still: only activity works (the first Frame too, so a still view is drawn), plus a
      // background cadence while the ui has timed work (a toast expires on a flushed Frame) or
      // the Game is online (its Ticks drain the Room's Snapshots).
      const work = this.#demand || Number.isNaN(last) ||
        ((this.#host.uiBusy?.() === true || this.#host.online?.() === true) &&
          now - last >= 1000 / BACKGROUND_FPS - FRAME_CAP_TOLERANCE_MS);
      if (work) {
        times[0] = now;
        this.#demand = false;
      }
      return work;
    }
    let work: boolean;
    // Uncapped (the target is the display rate): every animation frame works, so rAF jitter
    // around the estimated rate never drops a Frame.
    if (Number.isNaN(last) || this.#reason === DISPLAY) work = true;
    else if (idle) {
      work = this.#demand || now - last >= IDLE_FRAME_INTERVAL_MS - FRAME_CAP_TOLERANCE_MS;
    } else {
      // Capped: an accumulated schedule (the next Frame is due one period after the last one was
      // due, not after it ran), so a display period that does not divide the target's still
      // averages the target: 60 fps on 75 Hz works 4 of 5 callbacks, not every second one.
      const period = 1000 / times[2];
      const due = last + period;
      work = now >= due - FRAME_CAP_TOLERANCE_MS;
      if (work) {
        // Far behind (a stall, a lower target before): re-anchor on now instead of catching up.
        times[0] = now - due >= period ? now : due;
        this.#demand = false;
      }
      return work;
    }
    if (work) {
      times[0] = now;
      this.#demand = false;
    }
    return work;
  }

  /** Forgets the last worked Frame (the page became visible again: work at once). */
  resetClock(): void {
    this.#times[0] = Number.NaN;
  }

  /** True when Edit Mode had no activity for IDLE_AFTER_MS at `now`. */
  #idleAt(now: number): boolean {
    if (!this.#host.editing() || this.#demand) return false;
    const activity = this.#times[1];
    return !Number.isNaN(activity) && !Number.isNaN(now) && now - activity >= IDLE_AFTER_MS;
  }

  /** Writes the target fps and the reason: the lowest applicable rate wins. */
  #resolve(idle: boolean): void {
    const host = this.#host;
    const display = host.displayHz();
    const cap = this.#cap;
    let target = display;
    let reason = DISPLAY;
    const setting = cap === "60"
      ? 60
      : cap === "30"
      ? 30
      : cap === "auto" && host.lowOnCoarsePointer()
      ? AUTO_LOW_FPS
      : display;
    if (setting < target) {
      target = setting;
      reason = SETTING;
    }
    if (BACKGROUND_FPS < target) {
      if (host.paused()) {
        target = BACKGROUND_FPS;
        reason = PAUSED;
      } else if (!host.focused()) {
        target = BACKGROUND_FPS;
        reason = UNFOCUSED;
      }
    }
    if (idle) {
      target = 1000 / IDLE_FRAME_INTERVAL_MS;
      reason = IDLE;
    }
    if (this.#stillHolds > 0) reason = STILL; // the target stays: a requested Frame is judged by it
    this.#times[2] = target;
    this.#reason = reason;
  }
}
