/**
 * The sandbox's input options (M02 contract §11.1): the engine defaults plus four level-switch
 * Actions on Digit1..Digit4.
 *
 * Actions and Bindings can only be declared through `createGame({ input })`, so every sandbox Game
 * (`main.ts`, `make_recordings.ts`, the replay test and the Level tests) passes this one constant.
 * A recording made with other input options does not replay here (TAE3006).
 *
 * @module
 */

import type { InputOptions } from "@toyart/engine";

declare module "@toyart/engine" {
  interface InputActions {
    /** Digit1: load the hello Level. */
    levelHello: true;
    /** Digit2: load the platformer course. */
    levelPlatformer: true;
    /** Digit3: load the top-down yard. */
    levelYard: true;
    /** Digit4: load the third-person park. */
    levelPark: true;
  }
}

/** The sandbox's input options: the defaults plus the level-switch Actions. */
export const sandboxInputOptions: InputOptions = {
  actions: {
    levelHello: ["Digit1"],
    levelPlatformer: ["Digit2"],
    levelYard: ["Digit3"],
    levelPark: ["Digit4"],
  },
};
