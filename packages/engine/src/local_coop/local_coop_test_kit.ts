/**
 * Shared pieces of the engine's local co-op tests (not exported): fake standard gamepads and
 * Levels with top-down Player Characters on a ground slab.
 *
 * @module
 */

import { defineLevel, type GamepadLike, type LevelDefinition, type SpawnData } from "../../mod.ts";
import { GROUND, topDownCharacter } from "../testing/test_levels.ts";

/** Index of the South face button in the standard mapping. */
export const SOUTH = 0;

/** A connected standard-mapping pad whose buttons, sticks and connection the test sets. */
export interface FakePad extends GamepadLike {
  connected: boolean;
  /** Presses or releases a button. */
  set(button: number, pressed: boolean): void;
  /** Sets the left stick (x right, y down as the Gamepad API reports it). */
  stick(x: number, y: number): void;
}

/** A fresh fake pad. */
export function fakePad(): FakePad {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  const axes = [0, 0, 0, 0];
  return {
    connected: true,
    mapping: "standard",
    vibrationActuator: null,
    axes,
    buttons,
    set(button, pressed) {
      buttons[button] = { pressed, value: pressed ? 1 : 0 };
    },
    stick(x, y) {
      axes[0] = x;
      axes[1] = y;
    },
  };
}

/** A top-down Player Character of `slot` named `p<slot + 1>`, standing at `x`, `z`. */
export function slotCharacter(slot: number, x: number, z = 0, extra: SpawnData = {}): SpawnData {
  return topDownCharacter(`p${slot + 1}`, x, z, { playerInput: { slot }, ...extra });
}

/** A Level with the ground slab and `entities`. */
export function coopLevel(name: string, entities: readonly SpawnData[]): LevelDefinition {
  return defineLevel({ name, entities: [GROUND, ...entities] });
}

/** Presses a pad button for one step and releases it on the next. */
export function tap(game: { step(ticks?: number): void }, pad: FakePad, button: number): void {
  pad.set(button, true);
  game.step(1);
  pad.set(button, false);
  game.step(1);
}
