/**
 * Frame Rate Cap (REN-31; M18 contract §7): `game.frameRate`. The cap comes from the
 * `frameRateCap` option and, once the Player chose one, from Local Settings
 * (`graphics.frameRateCap`); an invalid cap is TAE9047.
 *
 * This is the eager facade: it stores the cap and reports the display rate as the target. The
 * loop throttle (paused, unfocused and idle rates, the `auto` resolution) comes with the frame
 * rate stream.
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

/** Throws TAE9047 unless `value` is a {@link FrameRateCap}. */
export function assertFrameRateCap(value: unknown, site: string): asserts value is FrameRateCap {
  if (!FRAME_RATE_CAPS.includes(value as FrameRateCap)) {
    throw frameRateErrors.invalidFrameRateCap({
      site,
      value: JSON.stringify(value) ?? "undefined",
    });
  }
}

/** Internal: `game.frameRate` of one browser Game (see the module doc). */
export class FrameRateController implements FrameRateControl {
  #cap: FrameRateCap;
  readonly #displayHz: () => number;

  constructor(cap: FrameRateCap | undefined, displayHz: () => number) {
    const initial = cap ?? "auto";
    assertFrameRateCap(initial, "createGame({ frameRateCap })");
    this.#cap = initial;
    this.#displayHz = displayHz;
  }

  get cap(): FrameRateCap {
    return this.#cap;
  }

  set cap(value: FrameRateCap) {
    assertFrameRateCap(value, "game.frameRate.cap");
    this.#cap = value;
  }

  get state(): FrameRateState {
    const display = this.#displayHz();
    const cap = this.#cap;
    const fixed = cap === "60" || cap === "30" ? Number(cap) : display;
    return {
      cap,
      targetFps: Math.min(fixed, display),
      reason: fixed < display ? "setting" : "display",
    };
  }

  requestFrame(): void {}
}
