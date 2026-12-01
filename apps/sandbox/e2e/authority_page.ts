/**
 * Helpers of `authority.e2e.ts` (M10 contract §16.1 rows 6 and 8): read and move Entities by
 * Stable ID, the own Player Character's position, the Level a page shows and whether the
 * `waitingForPlayers` Screen appeared. Every helper goes through `window.__toyart` or the sandbox's
 * `window.game` (automation builds only). Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import type { Page } from "playwright";
import type {} from "@toyart/engine"; // Window.__toyart

/** A World Position. */
export interface Position {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** The position of the Entity with Stable ID `uid` on the page, or null when it has none. */
export function positionOf(page: Page, uid: string): Promise<Position | null> {
  return page.evaluate((stableId) => {
    const game = (globalThis as unknown as {
      game: { world: { resource(name: "stableIds"): { get(uid: string): number | undefined } } };
    }).game;
    const id = game.world.resource("stableIds").get(stableId);
    if (id === undefined || id === null) return null;
    // deno-lint-ignore no-window
    const transform = window.__toyart!.get(id, "transform") as { position: Position } | null;
    return transform === null ? null : { ...transform.position };
  }, uid);
}

/** The position of the page's own Player Character. */
export function ownPosition(page: Page): Promise<Position> {
  return page.evaluate(() => {
    // deno-lint-ignore no-window
    const toyart = window.__toyart!;
    const [id] = toyart.find({ with: ["playerInput", "transform"] });
    if (id === undefined) throw new Error("no Player Character");
    return { ...(toyart.get(id, "transform") as { position: Position }).position };
  });
}

/** Waits until the Entity `uid` stands within `tolerance` m of `target` (x and z) on the page. */
export async function waitForPosition(
  page: Page,
  uid: string,
  target: Position,
  tolerance: number,
  timeout = 20_000,
): Promise<void> {
  const deadline = Date.now() + timeout;
  let last: Position | null = null;
  while (Date.now() < deadline) {
    last = await positionOf(page, uid);
    if (last !== null && near(last, target, tolerance)) return;
    await page.waitForTimeout(100);
  }
  throw new Error(
    `${uid} never came within ${tolerance} m of ${JSON.stringify(target)}: ${JSON.stringify(last)}`,
  );
}

/** True when `a` and `b` are within `tolerance` m on the ground plane. */
export function near(a: Position, b: Position, tolerance: number): boolean {
  return Math.hypot(a.x - b.x, a.z - b.z) <= tolerance;
}

/** Moves the Entity `uid` (owned by this page) by writing its transform: physics teleports it. */
export async function moveEntity(page: Page, uid: string, to: Position): Promise<void> {
  await page.evaluate(({ stableId, position }) => {
    const game = (globalThis as unknown as {
      game: { world: { resource(name: "stableIds"): { get(uid: string): number | undefined } } };
    }).game;
    const id = game.world.resource("stableIds").get(stableId);
    if (id === undefined) throw new Error(`no Entity ${stableId}`);
    // deno-lint-ignore no-window
    window.__toyart!.set(id, "transform", { position });
  }, { stableId: uid, position: to });
}

/** Moves the page's Player Character with the `teleport` Console Command. */
export async function teleportOwnTo(page: Page, to: Position): Promise<void> {
  const result = await page.evaluate(async (wanted) => {
    const game = (globalThis as unknown as {
      game: { commands: { run(line: string): Promise<{ ok: boolean; message?: string }> } };
    }).game;
    return await game.commands.run(`teleport ${wanted.x} ${wanted.y} ${wanted.z}`);
  }, to);
  if (!result.ok) throw new Error(`teleport failed: ${JSON.stringify(result)}`);
}

/** The Asset ID or name of the Level the page has loaded. */
export function loadedLevel(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const game = (globalThis as unknown as {
      game: { world: { resource(name: "level"): { currentId: string | null; current: string } } };
    }).game;
    const level = game.world.resource("level");
    return level.currentId ?? level.current;
  });
}

/** Starts recording whether the `waitingForPlayers` Screen appears (read with `sawWaitingScreen`). */
export async function watchWaitingScreen(page: Page): Promise<void> {
  await page.evaluate(() => {
    const scope = globalThis as unknown as { __sawWaiting: boolean };
    scope.__sawWaiting = false;
    const selector = '[data-toy-screen="engine.net.waitingForPlayers"]';
    const observer = new MutationObserver(() => {
      if (document.querySelector(selector) !== null) {
        scope.__sawWaiting = true;
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
}

/** Whether the `waitingForPlayers` Screen appeared since `watchWaitingScreen`. */
export function sawWaitingScreen(page: Page): Promise<boolean> {
  return page.evaluate(() => (globalThis as unknown as { __sawWaiting: boolean }).__sawWaiting);
}

/** Starts a reconnect attempt now instead of waiting for the backoff (the Screen's "Retry now"). */
export async function reconnectNow(page: Page): Promise<void> {
  await page.evaluate(() => {
    const room = (globalThis as unknown as { game: { room: { reconnect?: () => void } } }).game
      .room;
    room.reconnect?.();
  });
}
