/**
 * The sandbox's input options (M02 contract §11.1): the engine defaults plus eight level-switch
 * Actions on Digit1..Digit8 (Digit5..Digit7 added in M03 §13.1–§13.2, Digit8 in M04 §14.6; an Action a recording lacks
 * stays released headless, so the M02 recordings are unaffected), the sound garden's drop key
 * KeyB (M14 §17.1) and the music box panel key KeyM (M15 §12.1).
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
    /** Digit5: load the Diorama reference Level. */
    levelReferenceDiorama: true;
    /** Digit6: load the Storybook reference Level. */
    levelReferenceStorybook: true;
    /** Digit7: load the platformer course with the Storybook backdrop. */
    levelPlatformerStorybook: true;
    /** Digit8: load the assets demo Level (`level.assets-demo`, a Level document). */
    levelAssetsDemo: true;
    /** KeyB: drop the sound garden's pedestal toys again (M14 §17.1; no-op in other Levels). */
    soundGardenDrop: true;
    /** KeyM: open or close the music box panel (M15 §12.1; works in every Level). */
    musicBoxPanel: true;
  }
}

/** The sandbox's input options: the defaults plus the level-switch Actions, the drop and panel keys. */
export const sandboxInputOptions: InputOptions = {
  actions: {
    levelHello: ["Digit1"],
    levelPlatformer: ["Digit2"],
    levelYard: ["Digit3"],
    levelPark: ["Digit4"],
    levelReferenceDiorama: ["Digit5"],
    levelReferenceStorybook: ["Digit6"],
    levelPlatformerStorybook: ["Digit7"],
    levelAssetsDemo: ["Digit8"],
    soundGardenDrop: ["KeyB"],
    musicBoxPanel: ["KeyM"],
  },
};
