/**
 * Frame Rate Cap (REN-31; M18 contract §7): `game.frameRate`. The cap comes from the
 * `frameRateCap` option and, once the Player chose one, from Local Settings
 * (`graphics.frameRateCap`); an invalid cap is TAE9047.
 *
 * The browser Frame loop asks {@link FrameRateController.shouldWork} on every animation frame and
 * does Frame work only when `now − lastWork ≥ 1000 / targetFps − FRAME_CAP_TOLERANCE_MS`; skipped
 * callbacks do nothing else. Uncapped (reason `display`), every animation frame works. The target is the lowest applicable rate:
 *
 * - the setting: `"60"` / `"30"`, `"display"` = the display rate, `"auto"` = 30 on `low` Quality
 *   with a coarse pointer, else the display rate (never above the display rate);
 * - `paused` (a Tick hold or `time.paused`) and `unfocused` (visible without focus): at most
 *   {@link BACKGROUND_FPS};
 * - `idle`: Edit Mode with no activity (input event, `requestFrame()`) for
 *   {@link IDLE_AFTER_MS} renders on activity plus once per {@link IDLE_FRAME_INTERVAL_MS}.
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
  readonly reason: "setting" | "paused" | "unfocused" | "idle" | "display";
}

/** `game.frameRate` (browser Games). */
export interface FrameRateControl {
  cap: FrameRateCap;
  readonly state: FrameRateState;
  /** Edit Mode and Games call this when something changed while idle (render on demand). */
  requestFrame(): void;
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
  /** `time.paused` or a Tick hold. */
  paused(): boolean;
  /** `document.hasFocus()`. */
  focused(): boolean;
  /** The editor is in Edit Mode. */
  editing(): boolean;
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
];
const DISPLAY = 0, SETTING = 1, PAUSED = 2, UNFOCUSED = 3, IDLE = 4;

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

  constructor(cap: FrameRateCap | undefined, host: FrameRateHost) {
    const initial = cap ?? "auto";
    assertFrameRateCap(initial, "createGame({ frameRateCap })");
    this.#cap = initial;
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
   * True while the target is lowered below the gameplay rate (reason `paused`, `unfocused` or
   * `idle`): the renderer then counts no Adaptive Quality step-up headroom (M18 §8.3).
   */
  get relaxed(): boolean {
    return this.#reason >= PAUSED;
  }

  requestFrame(): void {
    this.noteActivity();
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
    let work: boolean;
    // Uncapped (the target is the display rate): every animation frame works, so rAF jitter
    // around the estimated rate never drops a Frame.
    if (Number.isNaN(last) || this.#reason === DISPLAY) work = true;
    else if (idle) {
      work = this.#demand || now - last >= IDLE_FRAME_INTERVAL_MS - FRAME_CAP_TOLERANCE_MS;
    } else work = now - last >= 1000 / times[2] - FRAME_CAP_TOLERANCE_MS;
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
    this.#times[2] = target;
    this.#reason = reason;
  }
}
