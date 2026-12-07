/**
 * The Dynamic Resolution controller (REN-24; M18 contract §8.2, ADR 0119), pure: fed once per
 * worked Frame with the frame interval and, when known, the GPU time, it picks the render
 * resolution factor on the {@link DYNAMIC_RESOLUTION_STEP} grid between
 * {@link DYNAMIC_RESOLUTION_MIN} and the ceiling (`renderer.resolutionScale`).
 *
 * Windows of {@link DYNAMIC_RESOLUTION_WINDOW_MS} of frame intervals; target `T = 1000 / targetFps`:
 *
 * - Down: two consecutive windows with a mean interval above 1.15 T → one step down (floor 0.5).
 * - Up: eight consecutive windows (4 s) with a mean interval at most 1.05 T and, when GPU time is
 *   known, a GPU mean at most 0.7 T → one step up (ceiling).
 * - At most one change per {@link DYNAMIC_RESOLUTION_COOLDOWN_MS}; {@link reset} (a Quality switch,
 *   a resize, a device restore) returns to the ceiling and ignores the next 120 Frames.
 * - Disabled: the scale is the ceiling.
 *
 * Every input travels in a {@link ResolutionFrameSample} (no fractional call arguments, PERF-05);
 * nothing allocates per Frame. It never touches style (I1): the backend applies the scale through
 * `setPixelRatio` only.
 *
 * @module
 */

import { DYNAMIC_RESOLUTION_MIN, DYNAMIC_RESOLUTION_STEP } from "../../dynamic_resolution.ts";

/** The averaging window (ms of frame intervals). */
export const DYNAMIC_RESOLUTION_WINDOW_MS = 500;
/** Shortest time between two scale changes (ms of frame intervals, TUNED). */
export const DYNAMIC_RESOLUTION_COOLDOWN_MS = 2000;
/** Frames ignored after a reset (compiles, warm-up hitches). */
export const DYNAMIC_RESOLUTION_WARMUP_FRAMES = 120;
/** Consecutive slow windows before a step down. */
export const DYNAMIC_RESOLUTION_DOWN_WINDOWS = 2;
/** Consecutive fast windows before a step up. */
export const DYNAMIC_RESOLUTION_UP_WINDOWS = 8;
/** A window is slow above this multiple of the frame budget. */
export const DYNAMIC_RESOLUTION_SLOW_RATIO = 1.15;
/** A window is fast at or below this multiple of the frame budget... */
export const DYNAMIC_RESOLUTION_FAST_RATIO = 1.05;
/** ...and, when GPU time is known, with a GPU mean at or below this multiple. */
export const DYNAMIC_RESOLUTION_FAST_GPU_RATIO = 0.7;

/** One worked Frame's timings (refilled in place by the caller). */
export interface ResolutionFrameSample {
  /** Real time since the previous worked Frame (ms). */
  intervalMs: number;
  /** The frame budget `1000 / targetFps` (ms). */
  targetMs: number;
  /** GPU time of a recent Frame (ms); NaN when unknown (no timestamp queries). */
  gpuMs: number;
}

/** The state `renderer.dynamicResolution` exposes; the controller writes `scale`. */
export interface DynamicResolutionState {
  /** Settings `graphics.dynamicResolution`. */
  enabled: boolean;
  /** The current factor (ceiling when disabled). */
  scale: number;
  /** `renderer.resolutionScale`. */
  ceiling: number;
}

/** Scales are compared in hundredths (`Math.round(x * 100)`), so grid steps are exact integers. */
const MIN_HUNDREDTHS = Math.round(DYNAMIC_RESOLUTION_MIN * 100);
const STEP_HUNDREDTHS = Math.round(DYNAMIC_RESOLUTION_STEP * 100);

/** The Dynamic Resolution controller of one backend (see the module doc). */
export class DynamicResolutionController {
  readonly #state: DynamicResolutionState;
  #warmup = DYNAMIC_RESOLUTION_WARMUP_FRAMES;
  #windowMs = 0;
  #windowFrames = 0;
  #gpuSum = 0;
  #gpuFrames = 0;
  #slowWindows = 0;
  #fastWindows = 0;
  /** Interval time since the last change (or reset). */
  #sinceChangeMs = 0;

  constructor(state: DynamicResolutionState) {
    this.#state = state;
    state.scale = state.ceiling;
  }

  /** True when the scale is at its floor, or the controller is disabled (§8.3 step-down rule). */
  get atFloor(): boolean {
    const state = this.#state;
    return !state.enabled || Math.round(state.scale * 100) <= MIN_HUNDREDTHS;
  }

  /** True when the scale sits at its ceiling. */
  get atCeiling(): boolean {
    const state = this.#state;
    return Math.round(state.scale * 100) >= Math.round(state.ceiling * 100);
  }

  /** Back to the ceiling; the next {@link DYNAMIC_RESOLUTION_WARMUP_FRAMES} Frames are ignored. */
  reset(): void {
    this.#state.scale = this.#state.ceiling;
    this.#warmup = DYNAMIC_RESOLUTION_WARMUP_FRAMES;
    this.#clearWindow();
    this.#slowWindows = 0;
    this.#fastWindows = 0;
    this.#sinceChangeMs = 0;
  }

  /**
   * One worked Frame (call only while the page is visible). Returns true when the scale changed
   * (the caller applies the new pixel ratio).
   */
  frame(sample: Readonly<ResolutionFrameSample>): boolean {
    const state = this.#state;
    if (!state.enabled) {
      if (state.scale === state.ceiling) return false;
      state.scale = state.ceiling;
      return true;
    }
    if (state.scale > state.ceiling) {
      state.scale = state.ceiling; // the Player lowered resolutionScale below the current factor
      return true;
    }
    const intervalMs = sample.intervalMs;
    if (!(intervalMs > 0) || intervalMs === Infinity) return false;
    if (this.#warmup > 0) {
      this.#warmup--;
      return false;
    }
    this.#sinceChangeMs += intervalMs;
    this.#windowMs += intervalMs;
    this.#windowFrames++;
    const gpuMs = sample.gpuMs;
    if (gpuMs === gpuMs) {
      this.#gpuSum += gpuMs;
      this.#gpuFrames++;
    }
    if (this.#windowMs < DYNAMIC_RESOLUTION_WINDOW_MS) return false;
    this.#closeWindow(sample);
    if (this.#sinceChangeMs < DYNAMIC_RESOLUTION_COOLDOWN_MS) return false;
    if (this.#slowWindows >= DYNAMIC_RESOLUTION_DOWN_WINDOWS && !this.atFloor) {
      this.#change(-1);
      return true;
    }
    if (this.#fastWindows >= DYNAMIC_RESOLUTION_UP_WINDOWS && !this.atCeiling) {
      this.#change(1);
      return true;
    }
    return false;
  }

  /** Classifies the finished window as slow, fast or neither. */
  #closeWindow(sample: Readonly<ResolutionFrameSample>): void {
    const targetMs = sample.targetMs;
    const mean = this.#windowMs / this.#windowFrames;
    const gpuKnown = this.#gpuFrames > 0;
    const gpuMean = gpuKnown ? this.#gpuSum / this.#gpuFrames : 0;
    this.#clearWindow();
    if (mean > DYNAMIC_RESOLUTION_SLOW_RATIO * targetMs) {
      this.#slowWindows++;
      this.#fastWindows = 0;
    } else if (
      mean <= DYNAMIC_RESOLUTION_FAST_RATIO * targetMs &&
      (!gpuKnown || gpuMean <= DYNAMIC_RESOLUTION_FAST_GPU_RATIO * targetMs)
    ) {
      this.#fastWindows++;
      this.#slowWindows = 0;
    } else {
      this.#slowWindows = 0;
      this.#fastWindows = 0;
    }
  }

  /** One grid step down (-1) or up (+1), clamped to [MIN, ceiling]. */
  #change(direction: -1 | 1): void {
    const state = this.#state;
    const step = STEP_HUNDREDTHS;
    const current = Math.round(state.scale * 100);
    const next = direction < 0
      ? Math.max(MIN_HUNDREDTHS, Math.ceil(current / step) * step - step)
      : Math.min(Math.round(state.ceiling * 100), Math.floor(current / step) * step + step);
    state.scale = next / 100;
    this.#slowWindows = 0;
    this.#fastWindows = 0;
    this.#sinceChangeMs = 0;
  }

  #clearWindow(): void {
    this.#windowMs = 0;
    this.#windowFrames = 0;
    this.#gpuSum = 0;
    this.#gpuFrames = 0;
  }
}
