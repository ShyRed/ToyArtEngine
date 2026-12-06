/**
 * Input injection of the Test World (M16 contract §19.1): every Local Player slot's Input driven
 * without devices. Slot 0 is `game.input`; slots 1–3 are the Inputs of injection-only Local Players
 * (`{ kind: "none" }`, joined at start by `createTestWorld`).
 *
 * - `press(action, slot, ticks)`: held from the next Tick for `ticks` Ticks, then released (one
 *   `pressed` edge when it starts).
 * - `hold` / `release`: held until released (device input counts again after).
 * - `axis(name, x, y, slot)`: replaces the Axis until changed; a 1D Axis takes `x`.
 *
 * Unknown Action or Axis names fail like `game.input` does (TAE3001, with did-you-mean); a slot
 * that has not joined fails with TAE9042.
 *
 * @module
 */

import type { ActionName, AxisName, GameInput } from "@toyart/input";
import type { HeadlessGame } from "../game.ts";
import { kitErrors } from "../kit/kit_errors.ts";

/** Injects input into the Local Players of one headless Game (see the module doc). */
export class TestInputInjector {
  readonly #game: HeadlessGame;

  constructor(game: HeadlessGame) {
    this.#game = game;
  }

  /** The Input of `slot`: `game.input` for 0, else the joined Local Player's (TAE9042 if none). */
  inputOf(slot: number): GameInput {
    if (slot === 0) return this.#game.input;
    const input = Number.isInteger(slot) ? this.#game.localPlayers.input(slot) : null;
    if (input === null) {
      throw kitErrors.testWorldLookupFailed({
        what:
          `joined Local Player in slot ${slot} (createTestWorld({ localPlayers }) joins slots 0 to n − 1)`,
      });
    }
    return input;
  }

  /** Holds `action` for `ticks` Ticks from the next one, then releases it. */
  press(action: string, slot: number, ticks: number): void {
    this.inputOf(slot).press(action as ActionName, { ticks });
  }

  /** Holds `action` until {@link release}. */
  hold(action: string, slot: number): void {
    this.inputOf(slot).press(action as ActionName);
  }

  /** Ends the injection of `action` now. */
  release(action: string, slot: number): void {
    this.inputOf(slot).release(action as ActionName);
  }

  /** Sets Axis `name` until changed: `{ x, y }` for a 2D Axis, `x` for a 1D Axis. */
  axis(name: string, x: number, y: number, slot: number): void {
    const input = this.inputOf(slot);
    const axis = name as AxisName;
    // Read outside phases: the Frame view tells the Axis's dimension (TAE3001 when unknown).
    const current: unknown = input.axis(axis);
    if (typeof current === "number") {
      (input.setAxis as (name: AxisName, value: number) => void)(axis, x);
    } else {
      (input.setAxis as (name: AxisName, value: { x: number; y: number }) => void)(axis, { x, y });
    }
  }
}
