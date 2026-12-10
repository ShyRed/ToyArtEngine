/**
 * Gamepad activity for a held-still loop (M22 §13.2). Pads raise no DOM events for buttons or
 * sticks: they are read by `input.poll` inside a worked Frame. While `game.frameRate.holdStill()`
 * holds the loop, no Frame works without a request, so the browser loop polls the pads here on
 * every animation frame and asks for a Frame when one is in use, so a gamepad-only Player can
 * drive the title and the Screens over it at `low` Quality.
 *
 * A pad is in use when a button is pressed, an axis is past {@link GAMEPAD_ACTIVITY_DEAD_ZONE}
 * away from where it rested when the pad appeared (some browsers rest triggers at -1), or its
 * state changed since the last poll (the Frame after a release sees the release). Holding a button or a stick keeps Frames working, so menu
 * hold-to-repeat runs.
 *
 * @module
 */

import type { GamepadLike } from "@toyart/input";

/** An axis counts as in use past this magnitude (TUNED: above stick drift, below a menu tilt). */
export const GAMEPAD_ACTIVITY_DEAD_ZONE = 0.2;
/** Pads compared per poll (the Gamepad API's usual four). */
const MAX_PADS = 4;
/** Buttons and axes remembered per pad (standard mapping: 17 buttons, 4 axes). */
const MAX_BUTTONS = 20;
const MAX_AXES = 8;

/** Compares each poll of `navigator.getGamepads()` with the last one (allocation-free). */
export class GamepadActivity {
  /** Per pad and button: 1 pressed, 0 not (or no pad). */
  readonly #pressed = new Uint8Array(MAX_PADS * MAX_BUTTONS);
  /** Per pad and axis: -1, 0 or 1 after the dead zone. */
  readonly #axes = new Int8Array(MAX_PADS * MAX_AXES);
  /** Per pad and axis: the side it rested on when the pad appeared. */
  readonly #rest = new Int8Array(MAX_PADS * MAX_AXES);
  /** Per pad: 1 while it is connected (its rest is known). */
  readonly #seen = new Uint8Array(MAX_PADS);

  /**
   * True when a pad is in use (a button held, an axis past the dead zone) or changed since the
   * last call. Remembers the state for the next call.
   */
  poll(pads: readonly (GamepadLike | null)[]): boolean {
    let active = false;
    for (let p = 0; p < MAX_PADS; p++) {
      const pad = p < pads.length ? pads[p] : null;
      const live = pad !== null && pad !== undefined && pad.connected;
      const appeared = live && this.#seen[p] === 0;
      if (this.#seen[p] !== (live ? 1 : 0)) active = true; // connected or gone
      this.#seen[p] = live ? 1 : 0;
      for (let b = 0; b < MAX_BUTTONS; b++) {
        const button = live && b < pad.buttons.length ? pad.buttons[b] : undefined;
        const pressed = button !== undefined && (button.pressed || button.value > 0.5) ? 1 : 0;
        const slot = p * MAX_BUTTONS + b;
        if (pressed === 1 || this.#pressed[slot] !== pressed) active = true;
        this.#pressed[slot] = pressed;
      }
      for (let a = 0; a < MAX_AXES; a++) {
        const value = live && a < pad.axes.length ? pad.axes[a] : 0;
        const side = value > GAMEPAD_ACTIVITY_DEAD_ZONE
          ? 1
          : value < -GAMEPAD_ACTIVITY_DEAD_ZONE
          ? -1
          : 0;
        const slot = p * MAX_AXES + a;
        if (appeared || !live) this.#rest[slot] = side;
        if (side !== this.#rest[slot] || this.#axes[slot] !== side) active = true;
        this.#axes[slot] = side;
      }
    }
    return active;
  }
}
