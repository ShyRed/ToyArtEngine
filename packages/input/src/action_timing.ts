/**
 * Per-Action Tick counters behind the interaction modifiers (INP-05; M02 contract §9.2):
 * `pressedWithin`, `heldFor`, `tapped`, `doubleTapped` and `consume`.
 *
 * Everything is computed by `input.latch` from the latched Tick view and the Tick number, so the
 * modifiers replay exactly. Ticks are stored in typed arrays (no allocation); "never" is
 * `-Infinity`, so `tick - never` is `Infinity` and every window check simply fails.
 *
 * Window rule (core `timer.windowTicks`): two events `k` Ticks apart are within a window of
 * `seconds` when `k <= windowTicks(seconds)`. A press in Tick `P` and its release seen in Tick `R`
 * are `R - P` Ticks apart (the Action was held in Ticks `P .. R - 1`).
 *
 * Internal module (not exported from mod.ts).
 *
 * @module
 */

import type { ActionSlot } from "./input_slots.ts";

/** "Never happened": every window check against it fails. */
const NEVER = -Infinity;

/** Tick bookkeeping for every Action of one runtime, indexed by `ActionSlot.index`. */
export class ActionTiming {
  /** Tick of the latest press. */
  readonly #lastPressTick: Float64Array;
  /** Tick the current hold started; NEVER while not held. */
  readonly #holdStartTick: Float64Array;
  /** Press Tick of the latest tap (for double taps). */
  readonly #previousTapPressTick: Float64Array;
  /** The lastPressTick that consume() marked as used. */
  readonly #consumedTick: Float64Array;
  /** 1 when the latest latched Tick saw a tap / a double tap. */
  readonly #tapped: Uint8Array;
  readonly #doubleTapped: Uint8Array;

  constructor(actionCount: number) {
    this.#lastPressTick = new Float64Array(actionCount).fill(NEVER);
    this.#holdStartTick = new Float64Array(actionCount).fill(NEVER);
    this.#previousTapPressTick = new Float64Array(actionCount).fill(NEVER);
    this.#consumedTick = new Float64Array(actionCount).fill(NEVER);
    this.#tapped = new Uint8Array(actionCount);
    this.#doubleTapped = new Uint8Array(actionCount);
  }

  /**
   * Called by `input.latch` once the Tick views are final (devices, injections or a replay).
   * `tapTicks` and `doubleTapTicks` are the windows in Ticks (`timer.windowTicks`).
   */
  latch(
    actions: readonly ActionSlot[],
    tick: number,
    tapTicks: number,
    doubleTapTicks: number,
  ): void {
    for (let i = 0; i < actions.length; i++) {
      const view = actions[i].tick;
      this.#tapped[i] = 0;
      this.#doubleTapped[i] = 0;
      const wasHeld = this.#holdStartTick[i] !== NEVER;
      if (wasHeld && view.released) {
        this.#endHold(i, this.#holdStartTick[i], tick, tapTicks, doubleTapTicks);
      }
      if (wasHeld && (view.released || !view.held)) this.#holdStartTick[i] = NEVER;
      if (view.pressed) {
        this.#lastPressTick[i] = tick;
        // Down and up inside this Tick: a one-Tick tap (also when it went down again after).
        const tappedWithinTick = !view.held || (!wasHeld && view.released);
        if (tappedWithinTick) this.#endHold(i, tick, tick, tapTicks, doubleTapTicks);
      }
      // A hold that starts without a press edge (a replay starting mid-hold) starts now.
      if (view.held && this.#holdStartTick[i] === NEVER) this.#holdStartTick[i] = tick;
    }
  }

  /** Pressed in `tick` or in the `windowTicks` Ticks before it, and not consumed since. */
  pressedWithin(index: number, tick: number, windowTicks: number): boolean {
    const pressTick = this.#lastPressTick[index];
    return tick - pressTick <= windowTicks && this.#consumedTick[index] !== pressTick;
  }

  /** Ticks the Action has been held continuously up to and including `tick`; 0 when not held. */
  heldTicks(index: number, tick: number): number {
    const start = this.#holdStartTick[index];
    return start === NEVER ? 0 : tick - start + 1;
  }

  /** The latest latched Tick saw a tap. */
  tapped(index: number): boolean {
    return this.#tapped[index] === 1;
  }

  /** The latest latched Tick saw a double tap. */
  doubleTapped(index: number): boolean {
    return this.#doubleTapped[index] === 1;
  }

  /** Mark the latest press as used: pressedWithin is false until the next press. */
  consume(index: number): void {
    this.#consumedTick[index] = this.#lastPressTick[index];
  }

  /** A hold from `pressTick` ended at `releaseTick`: a tap when short enough, a double tap when close to the previous tap. */
  #endHold(
    index: number,
    pressTick: number,
    releaseTick: number,
    tapTicks: number,
    doubleTapTicks: number,
  ): void {
    if (releaseTick - pressTick > tapTicks) return;
    this.#tapped[index] = 1;
    if (pressTick - this.#previousTapPressTick[index] <= doubleTapTicks) {
      this.#doubleTapped[index] = 1;
    }
    this.#previousTapPressTick[index] = pressTick;
  }
}
