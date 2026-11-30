/**
 * The demo's scripted route (M02 contract §15.5, M04 §14.7), driven only through the automation API,
 * so the same function runs in Chromium (`demo.e2e.ts`, through `window.__toyart`) and headless
 * (`src/demo_route_test.ts`, through `game.automation`):
 *
 * 1. walk north: a gear on the table, then up the south ramp to the gear on the book stack;
 * 2. step onto dash lane B, run east and dash across its 2.5 m gap to the third gear;
 * 3. drop off the lane, walk to the portal and enter it: its `levelPortal` fades out, Shelf 1
 *    (`level.shelf-one`) loads and fades in;
 * 4. run right on the shelf to its first gear.
 *
 * Level switches are Tick-deterministic (M04 D10): when the switch Tick arrives before Shelf 1's
 * documents have loaded, the Game holds its Ticks (`level().phase === "loading"`) and a `step()`
 * would throw TAE7305. The route therefore steps one Tick at a time while a switch is pending and,
 * when a Tick ends with Ticks held, waits for the load before it looks at the World again. Whether
 * that happens depends on I/O timing (only `loadWaits` shows it): with or without the wait, the
 * route sees the new Level after the same Tick, so it changes its input on the same Tick and runs
 * the same Ticks. Headless, `step` may also be `game.stepAsync`.
 *
 * `runDemoRoute` is passed to the page as source text, so it must stay self-contained: no imports
 * used inside it, no references to anything outside its body (types are erased).
 *
 * @module
 */

import type { ToyArtAutomation } from "@toyart/engine";

/**
 * The part of the automation API the route uses (`window.__toyart` or `game.automation`). `step`
 * may return a promise (headless `game.stepAsync`); the route awaits it.
 */
export interface RouteAutomation
  extends Pick<ToyArtAutomation, "pause" | "find" | "get" | "input" | "level"> {
  step(ticks: number): unknown;
}

/** What the route reports; every field is JSON. */
export interface DemoRouteResult {
  /** Gears not yet collected in the Tabletop at the start. */
  readonly tabletopGearsAtStart: number;
  /** Gears not yet collected in the Tabletop just before entering the portal. */
  readonly tabletopGearsLeft: number;
  /** `level()` right after the portal switched: name and Asset ID of the new Level. */
  readonly levelAfterPortal: { readonly current: string | null; readonly currentId: string | null };
  /** Gears not yet collected in Shelf 1 right after it loaded, and after the run. */
  readonly shelfGearsAtStart: number;
  readonly shelfGearsLeft: number;
  /** Ticks the route ran. */
  readonly ticks: number;
  /**
   * Times the route found a Level switch holding Ticks while its documents loaded, and waited.
   * Depends on load timing (0 when the documents loaded before the switch Tick); nothing else does.
   */
  readonly loadWaits: number;
}

/** Runs the route; rejects with an Error naming the step and the Player's position when a step fails. */
export async function runDemoRoute(t: RouteAutomation): Promise<DemoRouteResult> {
  type Position = { x: number; y: number; z: number };
  let ticks = 0;
  let loadWaits = 0;
  const player = (): number => t.find({ with: ["playerInput"] })[0];
  const position = (): Position =>
    (t.get(player(), "transform") as { position: Position }).position;
  // Gears not collected yet: a collected gear stays for its pickup squash before it despawns.
  const gears = (): number =>
    t.find({ with: ["gear"] }).filter((id) =>
      !(t.get(id, "gear") as { collected: boolean }).collected
    ).length;
  const onShelf = (): boolean => t.level().currentId === "level.shelf-one";
  /** Waits (between Frames) until a Level switch that holds Ticks has loaded its documents. */
  const waitForLevelLoad = async (): Promise<void> => {
    loadWaits++;
    for (let waitedMs = 0; t.level().phase === "loading"; waitedMs += 10) {
      if (waitedMs > 30_000) throw new Error("demo route: the Level did not finish loading");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };
  /**
   * Runs exactly `count` Ticks; one at a time while a Level switch is pending. A Tick that ends
   * with the switch holding Ticks is followed by the wait, so the caller never sees the hold: it
   * sees the switched Level after the same Tick as when the documents had loaded in time, and its
   * next input lands on the same Tick whatever the load took.
   */
  const run = async (count: number): Promise<void> => {
    for (let ran = 0; ran < count;) {
      if (t.level().phase === "loading") await waitForLevelLoad();
      const chunk = t.level().pending === null ? count - ran : 1;
      await t.step(chunk);
      ran += chunk;
      ticks += chunk;
      if (t.level().phase === "loading") await waitForLevelLoad();
    }
  };
  /** Step `chunk` Ticks at a time until `done()`; throw after `maxTicks`. */
  const stepUntil = async (
    what: string,
    done: () => boolean,
    maxTicks: number,
    chunk = 1,
  ): Promise<void> => {
    for (let ran = 0; ran < maxTicks; ran += chunk) {
      if (done()) return;
      await run(chunk);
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
  await stepUntil("two gears on the way north", () => gears() === tabletopGearsAtStart - 2, 300, 2);
  // 2. South on the book stack to lane B (z -5.2..-4.0), east along it, dash over the gap at x = 6.
  move(0, -1);
  await stepUntil("onto lane B", () => position().z > -4.7, 60);
  move(1, 0);
  await stepUntil("to the end of lane B's first part", () => position().x > 5.5, 120);
  t.input.press("dash", { ticks: 2 });
  await stepUntil("the dash gear", () => gears() === tabletopGearsAtStart - 3, 90);
  const tabletopGearsLeft = gears();
  // 3. Off the lane to the south, then west into the portal at x = 9, z = 5 (fade out, load, switch).
  await stepUntil("the east end of lane B", () => position().x > 10.8, 60);
  move(0, -1);
  await stepUntil("south to the portal row", () => position().z > 4.9, 300, 2);
  move(-1, 0);
  await stepUntil("the portal to Shelf 1", onShelf, 180);
  const { current, currentId } = t.level();
  const shelfGearsAtStart = gears();
  // 4. Shelf 1: run right to its first gear.
  move(1, 0);
  await stepUntil("the first shelf gear", () => gears() === shelfGearsAtStart - 1, 120);
  t.input.clear();
  return {
    tabletopGearsAtStart,
    tabletopGearsLeft,
    levelAfterPortal: { current, currentId },
    shelfGearsAtStart,
    shelfGearsLeft: gears(),
    ticks,
    loadWaits,
  };
}
