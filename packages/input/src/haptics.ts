/**
 * Haptics (INP-11; M02 contract §9.3): Haptic Presets and the `haptics` Resource. `play()` only
 * queues; System `input.haptics` (postRender) dispatches at most one strongest effect per Frame,
 * so catch-up Ticks and `step(600)` never spam devices. A side effect only: never changes
 * Component data.
 *
 * Devices reach the Resource through {@link HapticsRuntime.attachDevices}, which `attachDevices`
 * calls in browser Games; headless Games never attach, so nothing is dispatched there.
 *
 * @module
 */

import { defineResource, getLogger, type World } from "@toyart/core";
import { describeValue } from "./bindings.ts";
import type { GamepadLike } from "./devices/device_targets.ts";
import { inputErrors } from "./input_errors.ts";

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

/** Resource "haptics" (ResourceTypes.haptics = Haptics; also game.haptics). A side effect only: never changes Component data. */
export interface Haptics {
  /** True when a rumble-capable gamepad or navigator.vibrate is available (false headless). */
  readonly supported: boolean;
  /** Global intensity 0..1 multiplying every pattern (accessibility). Default 1. Outside 0..1 or NaN: TAE3008. */
  intensity: number;
  /** While true, play() does nothing (M09 re-simulation sets it). Default false. */
  muted: boolean;
  /** Queues an effect for this Frame's dispatch. Callable from any phase. Unknown preset or invalid pattern: TAE3008. Never throws for missing hardware. */
  play(effect: HapticPreset | HapticPattern): void;
  /** Drops the queue and stops a running effect. */
  stop(): void;
  /** The last accepted play() (also headless, for tests): effect name ("custom" for patterns) and time.tick, or null. */
  readonly lastPlay: { readonly effect: HapticPreset | "custom"; readonly tick: number } | null;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    haptics: Haptics;
  }
}

/** Where haptic effects go (browser Games): the last-used gamepad and navigator.vibrate. */
export interface HapticDevices {
  /** The gamepad the Player used last, or null. Read at dispatch time. */
  readonly lastGamepad: () => GamepadLike | null;
  /** Every connected gamepad (for `supported`). */
  readonly gamepads: () => readonly (GamepadLike | null)[];
  /** navigator.vibrate bound to navigator; undefined where missing. */
  readonly vibrate?: (pattern: number) => boolean;
}

/** Capacity of the per-Frame request queue. */
export const HAPTIC_QUEUE_SIZE = 16;
/** The Vibration API has no magnitude: touch devices vibrate only from this scaled strength on. */
export const VIBRATE_THRESHOLD = 0.25;
const PRESET_NAMES: readonly HapticPreset[] = ["thud", "tick", "buzz"];

/** Internal: the value of the `haptics` Resource. */
export class HapticsRuntime implements Haptics {
  muted = false;
  lastPlay: { readonly effect: HapticPreset | "custom"; readonly tick: number } | null = null;
  readonly #world: World;
  #intensity = 1;
  #devices: HapticDevices | null = null;
  /** Preallocated queue: strong, weak, durationMs per entry. */
  readonly #strong = new Float64Array(HAPTIC_QUEUE_SIZE);
  readonly #weak = new Float64Array(HAPTIC_QUEUE_SIZE);
  readonly #duration = new Float64Array(HAPTIC_QUEUE_SIZE);
  /** Order of arrival (ties go to the latest). */
  readonly #order = new Float64Array(HAPTIC_QUEUE_SIZE);
  #count = 0;
  #arrivals = 0;
  /** Where the last effect played, so stop() can end it. */
  #playingOn: "gamepad" | "touch" | null = null;
  #loggedRejection = false;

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

  play(effect: HapticPreset | HapticPattern): void {
    const pattern = resolveEffect(effect);
    if (this.muted) return;
    this.#enqueue(pattern.strong, pattern.weak, pattern.durationMs);
    this.lastPlay = {
      effect: typeof effect === "string" ? effect : "custom",
      tick: this.#world.resource("time").tick,
    };
  }

  stop(): void {
    this.#count = 0;
    const devices = this.#devices;
    const playingOn = this.#playingOn;
    this.#playingOn = null;
    if (devices === null || playingOn === null) return;
    if (playingOn === "gamepad") {
      const actuator = devices.lastGamepad()?.vibrationActuator;
      actuator?.reset?.().catch((error: unknown) => this.#logRejection(error));
    } else {
      devices.vibrate?.(0);
    }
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

  /** `input.haptics` (postRender): play the strongest queued request on the last-used device, then clear the queue. */
  dispatchFrame(): void {
    // The empty-queue check stays in its own small method: #dispatch creates a closure (the
    // rejection handler), so V8 allocates a context on each of its calls (PERF-05).
    if (this.#count > 0) this.#dispatch();
  }

  /** Play the strongest queued request (the queue is not empty). */
  #dispatch(): void {
    let best = 0;
    for (let i = 1; i < this.#count; i++) {
      const strength = this.#strong[i] + this.#weak[i];
      const bestStrength = this.#strong[best] + this.#weak[best];
      if (
        strength > bestStrength || (strength === bestStrength && this.#order[i] > this.#order[best])
      ) {
        best = i;
      }
    }
    this.#count = 0;
    const devices = this.#devices;
    const intensity = this.#intensity;
    if (devices === null || intensity === 0) return;
    const strong = this.#strong[best] * intensity;
    const weak = this.#weak[best] * intensity;
    const duration = this.#duration[best];
    const device = this.#world.resource("input").device;
    if (device === "gamepad") {
      const actuator = devices.lastGamepad()?.vibrationActuator;
      if (actuator === undefined || actuator === null) return;
      this.#playingOn = "gamepad";
      actuator.playEffect("dual-rumble", {
        duration,
        strongMagnitude: strong,
        weakMagnitude: weak,
        startDelay: 0,
      }).catch((error: unknown) => this.#logRejection(error));
    } else if (device === "touch" && devices.vibrate !== undefined) {
      if (Math.max(strong, weak) < VIBRATE_THRESHOLD) return;
      this.#playingOn = "touch";
      devices.vibrate(duration);
    }
  }

  /** Queue one request; when full, the weakest entry gives way to a request at least as strong. */
  #enqueue(strong: number, weak: number, durationMs: number): void {
    let slot = this.#count;
    if (slot === HAPTIC_QUEUE_SIZE) {
      slot = 0;
      for (let i = 1; i < HAPTIC_QUEUE_SIZE; i++) {
        if (this.#strong[i] + this.#weak[i] < this.#strong[slot] + this.#weak[slot]) slot = i;
      }
      if (strong + weak < this.#strong[slot] + this.#weak[slot]) return;
    } else {
      this.#count += 1;
    }
    this.#strong[slot] = strong;
    this.#weak[slot] = weak;
    this.#duration[slot] = durationMs;
    this.#order[slot] = this.#arrivals++;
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

function isUnit(value: unknown): boolean {
  return typeof value === "number" && value >= 0 && value <= 1;
}

function hasActuator(pad: GamepadLike): boolean {
  return pad.vibrationActuator !== undefined && pad.vibrationActuator !== null;
}

/** Resource "haptics". */
export const HapticsResource = defineResource("haptics", {
  doc:
    "Gamepad rumble and touch vibration: Haptic Presets or patterns, one strongest effect per Frame.",
  create: (world: World): Haptics => new HapticsRuntime(world),
});
