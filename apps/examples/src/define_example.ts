/**
 * `defineExample` (M16 contract §21): one example of the examples app is a code Level plus the
 * Plugins it adds to the examples Project, a String Table key for its title and a one-line doc.
 * The page (`main.ts`) and the example's headless test (`startExample`) run it the same way.
 *
 * @module
 */

import type { Game, LevelDefinition, Plugin } from "@toyart/engine";
// The kit's Component types (npcBrain, collectible, ...) for every example's spawn data.
import type {} from "@toyart/engine/kit";

/** One example: a code Level, its Plugins and an optional setup step. */
export interface ExampleDefinition {
  /** kebab-case, the `?example=` value and the file name (`src/examples/<name>.ts`). */
  readonly name: string;
  /** String Table key of the title shown in the list. */
  readonly titleKey: string;
  /** One sentence: what the example shows and how to try it. */
  readonly doc: string;
  /** The code Level the example runs. */
  readonly level: LevelDefinition;
  /** Plugins added after the Project's (which already installs the whole Gameplay Kit). */
  readonly plugins: readonly Plugin[];
  /** Runs once after `game.start()` (in the page and in the headless test). */
  readonly setup?: (game: Game) => void | Promise<void>;
}

/** The pattern of example names. */
export const EXAMPLE_NAME_PATTERN = /^[a-z]+(-[a-z]+)*$/;

/** Defines an example (an identity helper that checks the name). */
export function defineExample(definition: ExampleDefinition): ExampleDefinition {
  if (!EXAMPLE_NAME_PATTERN.test(definition.name)) {
    throw new Error(`Example name "${definition.name}" is not kebab-case.`);
  }
  return definition;
}
