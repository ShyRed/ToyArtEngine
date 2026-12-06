/**
 * The keyboard split (M20 §3.2, §4.1 rule 3): when a right-hand keyboard Player joins next to the
 * Player holding the whole keyboard, that holder gets the `keyboardLeftHand` Binding Preset; when
 * the right-hand Player leaves, the holder's Bindings return to what they were before (its
 * overrides and preset name, restored with `bindings.load`).
 *
 * @module
 */

import type { InputRuntime } from "../input_runtime.ts";
import { KEYBOARD_LEFT_PRESET } from "./device_assignment.ts";

/** The holder's Bindings before the split. */
interface SplitSnapshot {
  readonly holder: number;
  readonly input: InputRuntime;
  readonly overrides: Readonly<Record<string, readonly string[]>>;
  readonly preset: string;
}

/** Remembers which Player was halved and how to undo it. */
export class KeyboardSplit {
  #snapshot: SplitSnapshot | null = null;

  /** The slot halved by the current split, or -1. */
  get holder(): number {
    return this.#snapshot?.holder ?? -1;
  }

  /** Halves `holder`: remembers its Bindings, applies the left-hand preset. Frame phases only. */
  halve(holder: number, input: InputRuntime): void {
    const bindings = input.bindings;
    this.#snapshot = { holder, input, overrides: bindings.overrides(), preset: bindings.preset };
    bindings.applyPreset(KEYBOARD_LEFT_PRESET);
  }

  /** Restores the halved Player's Bindings (the right half left). Frame phases only. */
  restore(): void {
    const snapshot = this.#snapshot;
    this.#snapshot = null;
    if (snapshot === null) return;
    snapshot.input.bindings.load(snapshot.overrides, { preset: snapshot.preset });
  }

  /** Forgets the split without restoring (the halved Player left itself). */
  forget(): void {
    this.#snapshot = null;
  }
}
