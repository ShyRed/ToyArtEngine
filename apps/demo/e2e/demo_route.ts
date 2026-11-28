/**
 * The demo's scripted route (M02 contract §15.5), driven only through the automation API, so the
 * same function runs in Chromium (`demo.e2e.ts`, through `window.__toyart`) and headless
 * (`src/demo_route_test.ts`, through `game.automation`):
 *
 * 1. walk north: a gear on the table, then up the south ramp to the gear on the book stack;
 * 2. step onto dash lane B, run east and dash across its 2.5 m gap to the third gear;
 * 3. drop off the lane, walk to the portal and enter it: Shelf 1 loads (`shelfGoal` exists);
 * 4. run right on the shelf to its first gear.
 *
 * `runDemoRoute` is passed to the page as source text, so it must stay self-contained: no imports
 * used inside it, no references to anything outside its body (types are erased).
 *
 * @module
 */

import type { ToyArtAutomation } from "@toyart/engine";

/** The part of the automation API the route uses (`window.__toyart` or `game.automation`). */
export type RouteAutomation = Pick<ToyArtAutomation, "pause" | "step" | "find" | "get" | "input">;

/** What the route reports; every field is JSON. */
export interface DemoRouteResult {
  /** Gears not yet collected in the Tabletop at the start. */
  readonly tabletopGearsAtStart: number;
  /** Gears not yet collected in the Tabletop just before entering the portal. */
  readonly tabletopGearsLeft: number;
  /** `find({ name: "shelfGoal" })` was non-empty after the portal. */
  readonly shelfLoaded: boolean;
  /** Gears not yet collected in Shelf 1 right after it loaded, and after the run. */
  readonly shelfGearsAtStart: number;
  readonly shelfGearsLeft: number;
  /** Ticks the route ran. */
  readonly ticks: number;
}

/** Runs the route; throws an Error naming the step and the Player's position when a step fails. */
export function runDemoRoute(t: RouteAutomation): DemoRouteResult {
  type Position = { x: number; y: number; z: number };
  let ticks = 0;
  const player = (): number => t.find({ name: "player" })[0];
  const position = (): Position =>
    (t.get(player(), "transform") as { position: Position }).position;
  // Gears not collected yet: a collected gear stays for its pickup squash before it despawns.
  const gears = (): number =>
    t.find({ with: ["gear"] }).filter((id) =>
      !(t.get(id, "gear") as { collected: boolean }).collected
    )
      .length;
  const shelfLoaded = (): boolean => t.find({ name: "shelfGoal" }).length > 0;
  /** Step `chunk` Ticks at a time until `done()`; throw after `maxTicks`. */
  const stepUntil = (what: string, done: () => boolean, maxTicks: number, chunk = 1): void => {
    for (let ran = 0; ran < maxTicks; ran += chunk) {
      if (done()) return;
      t.step(chunk);
      ticks += chunk;
    }
    if (!done()) {
      throw new Error(`demo route: "${what}" failed at ${JSON.stringify(position())}`);
    }
  };
  const move = (x: number, y: number): void => t.input.setAxis("move", { x, y });

  t.pause();
  const tabletopGearsAtStart = gears();

  // 1. North (move.y +1 = away from the camera = -Z): gear 1, then the ramp to gear 4.
  move(0, 1);
  stepUntil("two gears on the way north", () => gears() === tabletopGearsAtStart - 2, 300, 2);
  // 2. South on the book stack to lane B (z -5.2..-4.0), east along it, dash over the gap at x = 6.
  move(0, -1);
  stepUntil("onto lane B", () => position().z > -4.7, 60);
  move(1, 0);
  stepUntil("to the end of lane B's first part", () => position().x > 5.5, 120);
  t.input.press("dash", { ticks: 2 });
  stepUntil("the dash gear", () => gears() === tabletopGearsAtStart - 3, 90);
  const tabletopGearsLeft = gears();
  // 3. Off the lane to the south, then west into the portal at x = 9, z = 5.
  stepUntil("the east end of lane B", () => position().x > 10.8, 60);
  move(0, -1);
  stepUntil("south to the portal row", () => position().z > 4.9, 300, 2);
  move(-1, 0);
  stepUntil("the portal to Shelf 1", shelfLoaded, 120);
  const shelfGearsAtStart = gears();
  // 4. Shelf 1: run right to its first gear.
  move(1, 0);
  stepUntil("the first shelf gear", () => gears() === shelfGearsAtStart - 1, 120);
  t.input.clear();
  return {
    tabletopGearsAtStart,
    tabletopGearsLeft,
    shelfLoaded: shelfLoaded(),
    shelfGearsAtStart,
    shelfGearsLeft: gears(),
    ticks,
  };
}
