/**
 * The run-mode smoke of the template's Open World (M13 contract §17): opens
 * `/?level=level.openworld` in the running Game, waits until the page is in the Open World Room
 * (`__toyart.openWorld.active`), then for `__toyart.openWorld.whenSettled()` and checks the result
 * with {@link openWorldProblems}: at least {@link OPEN_WORLD_MIN_BUILT_CHUNKS} Chunks built in the
 * simulate and render rings, no Recenter while settling (the Player starts near the origin), no
 * failed or refused Chunk, and no console errors on the page.
 *
 * @module
 */

import type { Browser } from "playwright";

/** The template's Open World Level. */
export const OPEN_WORLD_LEVEL = "level.openworld";

/** Built Chunks the settle must reach: the 3 × 3 simulate ring at least (render adds more). */
export const OPEN_WORLD_MIN_BUILT_CHUNKS = 9;

/** What the smoke reads from `__toyart.openWorld` after it settled. */
export interface OpenWorldObservation {
  /** `openWorld.active`: the page is in the Open World Room. */
  readonly active: boolean;
  /** `stats().chunks.simulate`. */
  readonly simulateChunks: number;
  /** `stats().chunks.render`. */
  readonly renderChunks: number;
  /** `stats().recenters` after settling. */
  readonly recenters: number;
  /** Keys ("x,z") of Chunks whose data is `failed` or `refused`. */
  readonly failedChunks: readonly string[];
  /** Console errors and page errors the page logged. */
  readonly consoleErrors: readonly string[];
}

/**
 * The problems of the template's Open World after `whenSettled` (M13 §17): active, at least
 * {@link OPEN_WORLD_MIN_BUILT_CHUNKS} simulate and render Chunks, no Recenter, no failed or
 * refused Chunk, no console errors. Empty when it passed.
 */
export function openWorldProblems(observation: OpenWorldObservation): string[] {
  const problems: string[] = [];
  if (!observation.active) problems.push("the page is not in an Open World Room");
  const built = observation.simulateChunks + observation.renderChunks;
  if (!(built >= OPEN_WORLD_MIN_BUILT_CHUNKS)) {
    problems.push(
      `${built} simulate and render Chunks built (${observation.simulateChunks} simulate, ` +
        `${observation.renderChunks} render; at least ${OPEN_WORLD_MIN_BUILT_CHUNKS} expected)`,
    );
  }
  if (observation.recenters !== 0) {
    problems.push(`${observation.recenters} Recenter(s) while settling near the origin`);
  }
  if (observation.failedChunks.length > 0) {
    problems.push(`failed or refused Chunks: ${observation.failedChunks.join("; ")}`);
  }
  if (observation.consoleErrors.length > 0) {
    problems.push(`console errors:\n    ${observation.consoleErrors.join("\n    ")}`);
  }
  return problems;
}

/** The automation members the check reads (structural, so the tool needs no engine import). */
interface OpenWorldProbe {
  __toyart?: {
    state(): { ready: boolean; room?: { status: string; roomId: string | null } };
    openWorld?: {
      readonly active: boolean;
      whenSettled(options?: { timeoutMs?: number }): Promise<void>;
      chunks(): readonly { key: { x: number; z: number }; data: string }[];
      stats(): { recenters: number; chunks: Record<string, number> };
    };
  };
}

/** Runs the check in a new page of `browser`; throws with every problem. */
export async function checkOpenWorld(
  browser: Browser,
  origin: string,
  timeoutMs: number,
): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
  try {
    page.setDefaultTimeout(timeoutMs);
    await page.goto(`${origin}/?level=${OPEN_WORLD_LEVEL}`);
    await page.waitForFunction(() => {
      const toyart = (globalThis as unknown as OpenWorldProbe).__toyart;
      const state = toyart?.state();
      return state?.ready === true && state.room?.status === "connected" &&
        toyart?.openWorld?.active === true;
    });
    await page.evaluate(
      (timeout) =>
        (globalThis as unknown as OpenWorldProbe).__toyart!.openWorld!.whenSettled({
          timeoutMs: timeout,
        }),
      timeoutMs,
    );
    const read = await page.evaluate(() => {
      const openWorld = (globalThis as unknown as OpenWorldProbe).__toyart!.openWorld!;
      const stats = openWorld.stats();
      return {
        active: openWorld.active,
        simulateChunks: stats.chunks.simulate ?? 0,
        renderChunks: stats.chunks.render ?? 0,
        recenters: stats.recenters,
        failedChunks: openWorld.chunks()
          .filter((chunk) => chunk.data === "failed" || chunk.data === "refused")
          .map((chunk) => `${chunk.key.x},${chunk.key.z} ${chunk.data}`),
      };
    });
    const problems = openWorldProblems({ ...read, consoleErrors });
    if (problems.length > 0) {
      throw new Error(`${OPEN_WORLD_LEVEL}:\n  ${problems.join("\n  ")}`);
    }
    console.log(
      `template:smoke: ${OPEN_WORLD_LEVEL} settled with ${read.simulateChunks} simulate and ` +
        `${read.renderChunks} render Chunks`,
    );
  } finally {
    await page.close();
  }
}
