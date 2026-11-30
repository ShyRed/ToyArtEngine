/**
 * Plugin "game": the Game's own Components, Resources and Systems. The Project Definition
 * (`toyart.project.ts`) passes it to the Game, so the page, headless tests and the content tools
 * all know the `marble` Component.
 *
 * Add a gameplay feature by writing its Component, Resource and System (see `marbles.ts`) and
 * listing them here.
 *
 * @module
 */

import { definePlugin } from "@toyart/engine";
import { collectMarbles, Marble, Marbles } from "./marbles.ts";

/** Plugin "game": marbles the Player collects. */
export const gamePlugin = definePlugin({
  name: "game",
  doc: "The starter Game's gameplay: marbles the Player collects by touch.",
  components: [Marble],
  resources: [Marbles],
  systems: { collectMarbles },
});
