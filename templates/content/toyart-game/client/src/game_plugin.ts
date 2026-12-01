/**
 * Plugin "game": the Game's own Components, Resources and Systems. The Project Definition
 * (`toyart.project.ts`) passes it to the Game, so the page, headless tests and the content tools
 * all know the `marble`, `toyBox` and `toyCar` Components.
 *
 * Add a gameplay feature by writing its Component, Resource and System (see `marbles.ts`) and
 * listing them here. Gameplay that must be fair across Players (what a Player owns, what is in the
 * world) is decided by the server: declare a Game Action in `../protocol/schema.ts`, run
 * `deno task codegen` and write its Rule Handler in `Server/Rules/`.
 *
 * @module
 */

import { definePlugin } from "@toyart/engine";
import { dropMarbles } from "./marble_drops.ts";
import { collectMarbles, Marble, Marbles } from "./marbles.ts";
import { Online } from "./online.ts";
import { Carry, carryToys, ToyBox } from "./toy_boxes.ts";
import { Bumps, bumpToys } from "./toy_bumps.ts";
import { roamCars, ToyCar } from "./toy_cars.ts";

/** Plugin "game": marbles, toy boxes and toy cars. */
export const gamePlugin = definePlugin({
  name: "game",
  doc:
    "The starter Game's gameplay: marbles the Player collects (and drops in a Room), toy boxes to carry and throw, toy cars on a loop.",
  components: [Marble, ToyBox, ToyCar],
  resources: [Marbles, Online, Carry, Bumps],
  systems: { collectMarbles, dropMarbles, carryToys, bumpToys, roamCars },
});
