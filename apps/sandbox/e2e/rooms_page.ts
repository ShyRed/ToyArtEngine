/**
 * Helpers of `rooms.e2e.ts` (M09 contract §15.1, §15.3): open the sandbox through the DevHost as a
 * tab-scoped guest, read `__toyart.room`, drive the Player Character, sample a Remote Copy every
 * Frame and judge the samples. Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import type { Browser, BrowserContext, Page } from "playwright";
import type { RoomAutomationState } from "@toyart/engine"; // also brings Window.__toyart
import { READY_POLL_MS, waitUntilReady } from "./hello_scenario.ts";
import type { CopySample } from "./rooms_jitter.ts";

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
 * One page at `url`, in `options.context` when given (tabs of one browser: shared cookies, as
 * `deno task dev --clients` opens them) or else in a new context; waits until the Game is ready
 * unless `ready` is false.
 */
export async function openRoomsPage(
  browser: Browser,
  url: string,
  options: {
    readonly ready?: boolean;
    readonly context?: BrowserContext;
    readonly setup?: (context: BrowserContext) => Promise<void>;
  } = {},
): Promise<RoomsPage> {
  const context = options.context ?? await browser.newContext({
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

/**
 * Waits until the page is connected and in a Room; returns the state then. The default limit is a
 * hang guard (ADR 0136), not a speed check.
 */
export async function waitForRoom(page: Page, timeout = 120_000): Promise<RoomAutomationState> {
  await page.waitForFunction(
    () => {
      // deno-lint-ignore no-window
      const state = window.__toyart?.room.state();
      return state?.status === "connected" && state.roomId !== null && state.playerId !== null;
    },
    undefined,
    { timeout, polling: READY_POLL_MS },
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
 * The default limit is a hang guard (ADR 0136): a first mesh compiles shaders under SwiftShader.
 */
export async function remoteCopyOf(page: Page, owner: number, timeout = 120_000): Promise<number> {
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
