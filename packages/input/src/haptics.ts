/**
 * Haptics (INP-11, UI-18; M02 contract §9.3, M20 contract §6): Haptic Presets and the `haptics`
 * Resource. `play()` only queues; System `input.haptics` (postRender) dispatches at most one
 * strongest effect per pad (and one for touch) per Frame, so catch-up Ticks and `step(600)` never
 * spam devices. `play(effect, { slot })` rumbles that Local Player's gamepad; without `slot` the
 * effect goes to the last used device as in M02. A side effect only: never changes Component data.
 *
 * Devices reach the Resource through {@link HapticsRuntime.attachDevices}, which `attachDevices`
 * calls in browser Games; headless Games never attach, so nothing is dispatched there. The queue
 * lives in `haptics_queue.ts`.
 *
 * @module
 */

import { defineResource, getLogger, type World } from "@toyart/core";
import { describeValue } from "./bindings.ts";
import type { GamepadLike } from "./devices/device_targets.ts";
import { HapticQueue, LAST_PAD_TARGET, NO_TARGET, TOUCH_TARGET } from "./haptics_queue.ts";
import { inputErrors } from "./input_errors.ts";
import type { HapticPlayOptions, LocalPlayerSlot } from "./local/local_player_types.ts";

export { HAPTIC_QUEUE_SIZE } from "./haptics_queue.ts";

/** Named haptic effects. */
export type HapticPreset = "thud" | "tick" | "buzz";

/** A rumble effect: two motor strengths and a duration. */
export interface HapticPattern {
  /** Low-frequency motor 0..1. */
  readonly strong: number;
  /** High-frequency motor 0..1. */
  readonly weak: number;
  /** 1..5000. */
  readonly durationMs: number;
}

/** The Haptic Presets. */
export const HAPTIC_PRESETS: {
  /** Landing, heavy bump. */
  readonly thud: { readonly strong: 0.8; readonly weak: 0.3; readonly durationMs: 120 };
  /** Pickup, UI tick. */
  readonly tick: { readonly strong: 0; readonly weak: 0.45; readonly durationMs: 40 };
  /** Dash, wind-up hum, warning. */
  readonly buzz: { readonly strong: 0.35; readonly weak: 0.6; readonly durationMs: 300 };
} = Object.freeze({
  thud: Object.freeze({ strong: 0.8, weak: 0.3, durationMs: 120 } as const),
  tick: Object.freeze({ strong: 0, weak: 0.45, durationMs: 40 } as const),
  buzz: Object.freeze({ strong: 0.35, weak: 0.6, durationMs: 300 } as const),
});

/** The last accepted `play()`: effect name ("custom" for patterns), `time.tick` and target slot. */
export interface HapticLastPlay {
  /** The preset name, or "custom" for a pattern. */
  readonly effect: HapticPreset | "custom";
  /** `time.tick` at the play. */
  readonly tick: number;
  /** The `slot` option, or null when the effect went to the last used device (M20 §6). */
  readonly slot: LocalPlayerSlot | null;
}

/** Resource "haptics" (ResourceTypes.haptics = Haptics; also game.haptics). A side effect only: never changes Component data. */
export interface Haptics {
  /** True when a rumble-capable gamepad or navigator.vibrate is available (false headless). */
  readonly supported: boolean;
  /** Global intensity 0..1 multiplying every pattern (accessibility). Default 1. Outside 0..1 or NaN: TAE3008. */
  intensity: number;
  /** While true, play() does nothing (M09 re-simulation sets it). Default false. */
  muted: boolean;
  /**
   * Queues an effect for this Frame's dispatch. Callable from any phase. Unknown preset, invalid
   * pattern or a `slot` outside 0–3: TAE3008. Never throws for missing hardware. With `slot`,
   * that Local Player's gamepad rumbles (nothing when it has none); without, the last used device.
   */
  play(effect: HapticPreset | HapticPattern, options?: HapticPlayOptions): void;
  /** Drops the queue and stops every running effect. */
  stop(): void;
  /** The last accepted play() (also headless, for tests), or null. */
  readonly lastPlay: HapticLastPlay | null;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    haptics: Haptics;
  }
}

/** Where haptic effects go (browser Games): the gamepads and navigator.vibrate. */
export interface HapticDevices {
  /** The gamepad the Player used last, or null. Read at dispatch time. */
  readonly lastGamepad: () => GamepadLike | null;
  /** Every connected gamepad (for `supported` and per-slot routing). */
  readonly gamepads: () => readonly (GamepadLike | null)[];
  /** navigator.vibrate bound to navigator; undefined where missing. */
  readonly vibrate?: (pattern: number) => boolean;
  /** The `gamepads()` index of the last used pad, or -1 (absent: requests share `lastGamepad`). */
  readonly lastGamepadIndex?: () => number;
  /** The `gamepads()` index of a Local Player's pad, or -1 (absent: `{ slot }` plays nowhere). */
  readonly padOfSlot?: (slot: LocalPlayerSlot) => number;
}

/** The Vibration API has no magnitude: touch devices vibrate only from this scaled strength on. */
export const VIBRATE_THRESHOLD = 0.25;
const PRESET_NAMES: readonly HapticPreset[] = ["thud", "tick", "buzz"];

/** Internal: the value of the `haptics` Resource. */
export class HapticsRuntime implements Haptics {
  muted = false;
  lastPlay: HapticLastPlay | null = null;
  readonly #world: World;
  #intensity = 1;
  #devices: HapticDevices | null = null;
  readonly #queue = new HapticQueue();
  /** Pads (bit per `gamepads()` index) with a running effect, so stop() can end them. */
  #playingPads = 0;
  #playingLastPad = false;
  #playingTouch = false;
  #loggedRejection = false;
  /** Routes `padOfSlot` through a method so the dispatch passes no new closure. */
  readonly #padOfSlot = (slot: number): number =>
    this.#devices?.padOfSlot?.(slot as LocalPlayerSlot) ?? NO_TARGET;

  constructor(world: World) {
    this.#world = world;
  }

  /** True when a rumble-capable gamepad or navigator.vibrate is available (false headless). */
  get supported(): boolean {
    const devices = this.#devices;
    if (devices === null) return false;
    if (devices.vibrate !== undefined) return true;
    for (const pad of devices.gamepads()) {
      if (pad !== null && pad.connected && hasActuator(pad)) return true;
    }
    return false;
  }

  /** Global intensity 0..1 (TAE3008 outside it or NaN). */
  get intensity(): number {
    return this.#intensity;
  }

  set intensity(value: number) {
    if (typeof value !== "number" || !(value >= 0 && value <= 1)) {
      throw inputErrors.invalidHapticEffect({
        site: "haptics.intensity",
        value: describeValue(value),
      });
    }
    this.#intensity = value;
  }

  play(effect: HapticPreset | HapticPattern, options?: HapticPlayOptions): void {
    const pattern = resolveEffect(effect);
    const slot = resolveSlot(options);
    if (this.muted) return;
    this.#queue.push(pattern.strong, pattern.weak, pattern.durationMs, slot ?? -1);
    this.lastPlay = {
      effect: typeof effect === "string" ? effect : "custom",
      tick: this.#world.resource("time").tick,
      slot,
    };
  }

  stop(): void {
    this.#queue.clear();
    const devices = this.#devices;
    const pads = this.#playingPads;
    const lastPad = this.#playingLastPad;
    const touch = this.#playingTouch;
    this.#playingPads = 0;
    this.#playingLastPad = false;
    this.#playingTouch = false;
    if (devices === null) return;
    if (lastPad) this.#reset(devices.lastGamepad());
    if (pads !== 0) {
      const all = devices.gamepads();
      for (let index = 0; index < all.length && index < 31; index++) {
        if ((pads & (1 << index)) !== 0) this.#reset(all[index]);
      }
    }
    if (touch) devices.vibrate?.(0);
  }

  /**
   * Connect devices (browser Games; `attachDevices` does it). Returns the detach function, which
   * stops a running effect first.
   */
  attachDevices(devices: HapticDevices): () => void {
    this.#devices = devices;
    return () => {
      if (this.#devices !== devices) return;
      this.stop();
      this.#devices = null;
    };
  }

  /** `input.haptics` (postRender): play the strongest queued request per target, then clear the queue. */
  dispatchFrame(): void {
    // The empty-queue check stays in its own small method: #dispatch creates a closure (the
    // rejection handler), so V8 allocates a context on each of its calls (PERF-05).
    if (this.#queue.count > 0) this.#dispatch();
  }

  /** Play the strongest queued request per pad (and for touch); the queue is not empty. */
  #dispatch(): void {
    const queue = this.#queue;
    const devices = this.#devices;
    const intensity = this.#intensity;
    if (devices === null || intensity === 0) {
      queue.clear();
      return;
    }
    queue.resolveTargets(this.#defaultTarget(devices), this.#padOfSlot);
    const onRejected = (error: unknown) => this.#logRejection(error);
    for (let i = 0; i < queue.count; i++) {
      if (!queue.wins(i)) continue;
      const strong = queue.strong[i] * intensity;
      const weak = queue.weak[i] * intensity;
      const duration = queue.duration[i];
      const target = queue.target[i];
      if (target === TOUCH_TARGET) {
        if (Math.max(strong, weak) < VIBRATE_THRESHOLD) continue;
        this.#playingTouch = true;
        devices.vibrate?.(duration);
        continue;
      }
      const pad = target === LAST_PAD_TARGET ? devices.lastGamepad() : devices.gamepads()[target];
      const actuator = pad?.vibrationActuator;
      if (actuator === undefined || actuator === null) continue;
      if (target === LAST_PAD_TARGET) this.#playingLastPad = true;
      else if (target < 31) this.#playingPads |= 1 << target;
      actuator.playEffect("dual-rumble", {
        duration,
        strongMagnitude: strong,
        weakMagnitude: weak,
        startDelay: 0,
      }).catch(onRejected);
    }
    queue.clear();
  }

  /** Where requests without a slot go: the last used pad, touch, or nowhere (M02 routing). */
  #defaultTarget(devices: HapticDevices): number {
    const device = this.#world.resource("input").device;
    if (device === "gamepad") {
      const index = devices.lastGamepadIndex?.() ?? LAST_PAD_TARGET;
      return index === -1 ? NO_TARGET : index;
    }
    if (device === "touch" && devices.vibrate !== undefined) return TOUCH_TARGET;
    return NO_TARGET;
  }

  #reset(pad: GamepadLike | null | undefined): void {
    pad?.vibrationActuator?.reset?.().catch((error: unknown) => this.#logRejection(error));
  }

  #logRejection(error: unknown): void {
    if (this.#loggedRejection) return;
    this.#loggedRejection = true;
    getLogger("input").debug(
      "A gamepad rumble effect was rejected (further rejections are not logged).",
      {
        error: String(error),
      },
    );
  }
}

/** The pattern of a preset or a validated custom pattern; TAE3008 otherwise. */
function resolveEffect(effect: HapticPreset | HapticPattern): HapticPattern {
  if (typeof effect === "string") {
    if ((PRESET_NAMES as readonly string[]).includes(effect)) return HAPTIC_PRESETS[effect];
    throw inputErrors.invalidHapticEffect({ site: "haptics.play()", value: describeValue(effect) });
  }
  const pattern = effect as Partial<HapticPattern> | null;
  const valid = typeof pattern === "object" && pattern !== null &&
    isUnit(pattern.strong) && isUnit(pattern.weak) && typeof pattern.durationMs === "number" &&
    pattern.durationMs >= 1 && pattern.durationMs <= 5000;
  if (!valid) {
    throw inputErrors.invalidHapticEffect({ site: "haptics.play()", value: describeValue(effect) });
  }
  return effect;
}

/** The `slot` option (0–3) or null; TAE3008 for anything else. */
function resolveSlot(options: HapticPlayOptions | undefined): LocalPlayerSlot | null {
  const slot: unknown = options?.slot;
  if (slot === undefined) return null;
  if (slot === 0 || slot === 1 || slot === 2 || slot === 3) return slot;
  throw inputErrors.invalidHapticEffect({
    site: "haptics.play(effect, { slot })",
    value: describeValue(slot),
  });
}

function isUnit(value: unknown): boolean {
  return typeof value === "number" && value >= 0 && value <= 1;
}

function hasActuator(pad: GamepadLike): boolean {
  return pad.vibrationActuator !== undefined && pad.vibrationActuator !== null;
}

/** Resource "haptics". */
export const HapticsResource = defineResource("haptics", {
  doc:
    "Gamepad rumble and touch vibration: Haptic Presets or patterns, one strongest effect per pad and Frame.",
  create: (world: World): Haptics => new HapticsRuntime(world),
});
