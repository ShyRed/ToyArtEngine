/**
 * Helpers of `rooms.e2e.ts` (M09 contract §15.1, §15.3): open the sandbox through the DevHost as a
 * tab-scoped guest, read `__toyart.room`, drive the Player Character, sample a Remote Copy every
 * Frame and judge the samples. Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import type { Browser, BrowserContext, Page } from "playwright";
import type { RoomAutomationState } from "@toyart/engine"; // also brings Window.__toyart
import { waitUntilReady } from "./hello_scenario.ts";

/** The sandbox page every room test opens: the platformer course, light rendering. */
export const ROOMS_QUERY = "level=platformerCourse&quality=low&renderer=webgl2";
/** The Level key of the platformer course (`platformerCourse` in kebab case). */
export const ROOMS_LEVEL_KEY = "platformer-course";

/** One open tab: its context, page and console errors. */
export interface RoomsPage {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly consoleErrors: string[];
}

/**
 * A new context (its own storage, so its own guest) with one page at `url`; waits until the Game is
 * ready unless `ready` is false.
 */
export async function openRoomsPage(
  browser: Browser,
  url: string,
  options: {
    readonly ready?: boolean;
    readonly setup?: (context: BrowserContext) => Promise<void>;
  } = {},
): Promise<RoomsPage> {
  const context = await browser.newContext({
    // Small: two SwiftShader pages share the CPU with the DevHost; the test reads state, not pixels.
    viewport: { width: 320, height: 180 },
    deviceScaleFactor: 1,
  });
  await options.setup?.(context);
  const page = await context.newPage();
  page.setDefaultTimeout(120_000);
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
  await page.goto(url);
  if (options.ready !== false) await waitUntilReady(page, consoleErrors);
  return { context, page, consoleErrors };
}

/** `__toyart.room.state()`. */
export function roomState(page: Page): Promise<RoomAutomationState> {
  // deno-lint-ignore no-window
  return page.evaluate(() => window.__toyart!.room.state());
}

/** Waits until the page is connected and in a Room; returns the state then. */
export async function waitForRoom(page: Page, timeout = 30_000): Promise<RoomAutomationState> {
  await page.waitForFunction(
    () => {
      // deno-lint-ignore no-window
      const state = window.__toyart?.room.state();
      return state?.status === "connected" && state.roomId !== null && state.playerId !== null;
    },
    undefined,
    { timeout },
  );
  return await roomState(page);
}

/** The Entity id of the page's own Player Character (`playerInput` and `transform`). */
export function ownPlayerCharacter(page: Page): Promise<number> {
  return page.evaluate(() => {
    // deno-lint-ignore no-window
    const ids = window.__toyart!.find({ with: ["playerInput", "transform"] });
    if (ids.length === 0) throw new Error("no Player Character");
    return ids[0];
  });
}

/** The x of an Entity's transform. */
export function entityX(page: Page, entity: number): Promise<number> {
  return page.evaluate((id) => {
    // deno-lint-ignore no-window
    const transform = window.__toyart!.get(id, "transform") as { position: { x: number } };
    return transform.position.x;
  }, entity);
}

/** Moves the page's own Player Character with the `teleport` Console Command. */
export async function teleportOwn(page: Page, x: number): Promise<void> {
  const result = await page.evaluate(async (wanted) => {
    const game = (globalThis as unknown as {
      game: { commands: { run(line: string): Promise<{ ok: boolean; message?: string }> } };
    }).game;
    return await game.commands.run(`teleport ${wanted} 0.6 0`);
  }, x);
  if (!result.ok) throw new Error(`teleport failed: ${JSON.stringify(result)}`);
}

/**
 * Waits until the page shows a materialized Remote Copy owned by `owner`; returns its Entity id.
 */
export async function remoteCopyOf(page: Page, owner: number, timeout = 20_000): Promise<number> {
  const handle = await page.waitForFunction(
    (wanted) => {
      // deno-lint-ignore no-window
      const copy = window.__toyart?.room.entities().find((entry) =>
        entry.remote && entry.owner === wanted && entry.entity !== null
      );
      return copy?.entity ?? false;
    },
    owner,
    { timeout },
  );
  return await handle.jsonValue() as number;
}

/**
 * One Frame's sample of a Remote Copy: wall clock (shared by every page), Tick, the Ticks the page
 * dropped so far (catch-up limit) and x.
 */
export interface CopySample {
  readonly at: number;
  readonly tick: number;
  readonly dropped: number;
  readonly x: number;
}

/** Starts sampling `entity`'s transform x on every animation frame (`stopSampling` ends it). */
export async function startSampling(page: Page, entity: number): Promise<void> {
  await page.evaluate((id) => {
    const scope = globalThis as unknown as { __copySamples: CopySample[]; __sampling: boolean };
    scope.__copySamples = [];
    scope.__sampling = true;
    const sample = () => {
      if (!scope.__sampling) return;
      // deno-lint-ignore no-window
      const toyart = window.__toyart!;
      const transform = toyart.get(id, "transform") as { position: { x: number } } | null;
      const time =
        (globalThis as unknown as { game: { time: { droppedTicks: number } } }).game.time;
      if (transform !== null) {
        scope.__copySamples.push({
          at: Date.now(),
          tick: toyart.state().tick,
          dropped: time.droppedTicks,
          x: transform.position.x,
        });
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }, entity);
}

/** Stops sampling; returns the samples. */
export function stopSampling(page: Page): Promise<CopySample[]> {
  return page.evaluate(() => {
    const scope = globalThis as unknown as { __copySamples: CopySample[]; __sampling: boolean };
    scope.__sampling = false;
    return scope.__copySamples;
  });
}

/** TUNED (§15.1): motion before this much time after it started is not judged for jitter. */
export const JITTER_WARMUP_MS = 300;
/** TUNED (§15.1): no Tick step may exceed this multiple of the median step. */
export const JITTER_STEP_FACTOR = 3;

/**
 * §15.1's smoothness rules on samples of a copy walking +x, judged while the Owner walks (up to
 * `until`, wall clock: the key release plus the interpolation delay, so the stop is not judged):
 * x never decreases by more than 1 mm between two Frames, and after the first
 * {@link JITTER_WARMUP_MS} of motion no per-Tick step exceeds {@link JITTER_STEP_FACTOR} × the
 * median step. A Tick step counts the Ticks the sampling page dropped too (an overloaded page runs
 * fewer Ticks than its clock while the copy follows the server clock). Returns the problems (empty
 * when smooth) and the whole distance travelled.
 */
export function jitterProblems(
  samples: readonly CopySample[],
  until: number,
): { readonly problems: string[]; readonly travelled: number } {
  const problems: string[] = [];
  if (samples.length < 2) return { problems: ["fewer than 2 samples"], travelled: 0 };
  for (let i = 1; i < samples.length && samples[i].at <= until; i++) {
    const back = samples[i - 1].x - samples[i].x;
    if (back > 0.001) {
      problems.push(`x went back ${back.toFixed(4)} m at tick ${samples[i].tick}`);
    }
  }
  const start = samples.find((sample) => sample.x > samples[0].x + 0.001);
  if (start === undefined) return { problems: [...problems, "the copy never moved"], travelled: 0 };
  const judged = samples.filter((sample) =>
    sample.at >= start.at + JITTER_WARMUP_MS && sample.at <= until
  );
  const steps: number[] = [];
  for (let i = 1; i < judged.length; i++) {
    const ticks = judged[i].tick - judged[i - 1].tick + judged[i].dropped - judged[i - 1].dropped;
    if (ticks > 0) steps.push((judged[i].x - judged[i - 1].x) / ticks);
  }
  if (steps.length < 10) {
    problems.push(`only ${steps.length} Tick steps to judge`);
  } else {
    const sorted = [...steps].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const largest = sorted[sorted.length - 1];
    if (largest > JITTER_STEP_FACTOR * median) {
      problems.push(
        `a Tick step of ${largest.toFixed(4)} m exceeds ${JITTER_STEP_FACTOR} × the median ${
          median.toFixed(4)
        } m`,
      );
    }
  }
  return { problems, travelled: samples[samples.length - 1].x - samples[0].x };
}
