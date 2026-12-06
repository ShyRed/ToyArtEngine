/**
 * Join detection on devices (M20 §4.1, §4.3): rising edges of the join buttons on every gamepad
 * (face buttons 0–3 and Start 9 of the standard mapping) and key downs on the keyboard. The watcher
 * only observes; the driver decides whether an edge joins a new Player, restores a lost one or
 * belongs to a Player who already owns the device.
 *
 * Pad edges are computed every `input.poll` from `getGamepads()`, whether joining is open or not,
 * so opening joins while a button is held does not join on that held button. Key downs arrive as
 * DOM events between polls and are kept until the next poll takes them.
 *
 * `update` allocates nothing in steady state (the per-pad arrays grow only when a new pad index
 * appears).
 *
 * @module
 */

import type { EventTargetLike, GamepadLike, KeyboardScope } from "../devices/device_targets.ts";
import { gameOwnsKeys } from "../devices/keyboard.ts";

/** Standard-mapping buttons that join or restore a Player: South, East, West, North, Start. */
export const JOIN_BUTTONS: readonly number[] = [0, 1, 2, 3, 9];

/** The part of a KeyboardEvent the watcher reads. */
interface JoinKeyEvent {
  readonly code: string;
  readonly repeat?: boolean;
  readonly target?: unknown;
}

/** Edges of the join buttons per pad and the key downs since the last poll. */
export class JoinWatcher {
  /** Per `getGamepads()` index: bit i set while JOIN_BUTTONS[i] is down. */
  readonly #held: number[] = [];
  /** Per index: bits that went down in the latest update. */
  readonly #rising: number[] = [];
  #padCount = 0;
  readonly #keys: string[] = [];
  #keyCount = 0;
  #detachKeyboard: (() => void) | null = null;

  /** Listens for key downs on `keyboard` (the window) when given. */
  constructor(keyboard?: EventTargetLike, scope?: KeyboardScope) {
    if (keyboard === undefined) return;
    const onKeyDown = (event: Event): void => {
      const key = event as unknown as JoinKeyEvent;
      if (key.repeat === true || !gameOwnsKeys(key.target, scope)) return;
      if (this.#keyCount < this.#keys.length) this.#keys[this.#keyCount] = key.code;
      else this.#keys.push(key.code);
      this.#keyCount += 1;
    };
    keyboard.addEventListener("keydown", onKeyDown);
    this.#detachKeyboard = () => keyboard.removeEventListener("keydown", onKeyDown);
  }

  /** Reads every pad and computes this poll's rising edges. */
  update(pads: readonly (GamepadLike | null)[]): void {
    const count = pads.length;
    while (this.#held.length < count) {
      this.#held.push(0);
      this.#rising.push(0);
    }
    for (let index = 0; index < this.#held.length; index++) {
      const pad = index < count ? pads[index] : null;
      const mask = pad === null || pad === undefined || !pad.connected ||
          pad.mapping !== "standard"
        ? 0
        : joinMask(pad);
      this.#rising[index] = mask & ~this.#held[index];
      this.#held[index] = mask;
    }
    this.#padCount = count;
  }

  /** Pads seen in the latest update (`getGamepads().length`). */
  get padCount(): number {
    return this.#padCount;
  }

  /**
   * The standard-mapping index of a join button that went down on the pad at `index` in the latest
   * update, or -1.
   */
  risingButton(index: number): number {
    const rising = this.#rising[index] ?? 0;
    if (rising === 0) return -1;
    for (let bit = 0; bit < JOIN_BUTTONS.length; bit++) {
      if ((rising & (1 << bit)) !== 0) return JOIN_BUTTONS[bit];
    }
    return -1;
  }

  /** Key downs since the previous {@link clearKeys}. */
  get keyCount(): number {
    return this.#keyCount;
  }

  /** The `i`-th key down (KeyboardEvent.code) since the previous {@link clearKeys}. */
  key(i: number): string {
    return this.#keys[i];
  }

  /** Forgets the key downs (end of every poll). */
  clearKeys(): void {
    this.#keyCount = 0;
  }

  /** Stops listening to the keyboard. */
  dispose(): void {
    this.#detachKeyboard?.();
    this.#detachKeyboard = null;
  }
}

function joinMask(pad: GamepadLike): number {
  let mask = 0;
  for (let bit = 0; bit < JOIN_BUTTONS.length; bit++) {
    if (pad.buttons[JOIN_BUTTONS[bit]]?.pressed === true) mask |= 1 << bit;
  }
  return mask;
}
