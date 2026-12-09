/**
 * Support for the M13 Open World e2e tests (`large_coords.e2e.ts`, `streaming.e2e.ts`,
 * `world_edits.e2e.ts`) and `deno task probe:streaming`: the sandbox Open World's query, a
 * structural view of `__toyart.openWorld` (M13 §8.6, so the tests need no engine import), and
 * page helpers to wait for the Open World Room, settle, teleport, read stats and fly the Player
 * Character. Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import type { Page } from "playwright";
import { READY_POLL_MS } from "./hello_scenario.ts";

/** The sandbox Open World Level (`apps/sandbox/content/levels/open-world.level.json`). */
export const OPEN_WORLD_LEVEL = "level.open-world";
/** Page query of the Open World on SwiftShader (low Quality, WebGL2). */
export const OPEN_WORLD_QUERY = `level=${OPEN_WORLD_LEVEL}&quality=low&renderer=webgl2`;
/** Server Ticks per second (`ToyArt:TickRateHz` default). */
export const SERVER_TICK_RATE_HZ = 20;
/** One server Tick, ms. */
export const SERVER_TICK_MS = 1000 / SERVER_TICK_RATE_HZ;
/** Recenters snap to multiples of this, m (`FLOATING_ORIGIN_TILE_M`, ADR 0088). */
export const TILE_M = 1024;
/** A Recenter is due beyond this distance from the origin, m (§6.1). */
export const RECENTER_THRESHOLD_M = 1000;

/** A World Position. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A Chunk Key. */
export interface ChunkKeyData {
  readonly x: number;
  readonly z: number;
}

/** `game.openWorld.chunk(key)` (§8.6). */
export interface ChunkInfoData {
  readonly key: ChunkKeyData;
  readonly state: string;
  readonly desired: string;
  readonly data: string;
  readonly revision: number;
  readonly editSeq: number;
  readonly editOps: number;
  readonly colliders: boolean;
  readonly stalled: boolean;
  readonly generationMs: number | null;
}

/** `game.openWorld.stats()` (§8.6). */
export interface OpenWorldStatsData {
  readonly origin: Vec3;
  readonly recenters: number;
  readonly activation: {
    readonly frames: number;
    readonly lastMs: number;
    readonly maxMs: number;
    readonly p95Ms: number;
    readonly overBudgetFrames: number;
  };
  /**
   * Generation timing of Open World jobs: `p95Ms` over the recent jobs and `warmMaxMs`, the
   * slowest job after the first few (shader and JIT warm-up excluded).
   */
  readonly generation: {
    readonly jobs: number;
    readonly lastMs: number;
    readonly maxMs: number;
    readonly p95Ms: number;
    readonly warmMaxMs: number;
  };
  readonly chunks: Readonly<Record<string, number>>;
  readonly outstandingRequests: number;
  readonly stalls: number;
  readonly holding: boolean;
}

/** The answer of a built-in edit action (`GameActionOutcome`). */
export type EditOutcome<T> =
  | { readonly ok: true; readonly result: T }
  | { readonly ok: false; readonly code: string; readonly key: string };

/** An `EditOpRef`. */
export interface EditOpRefData {
  readonly chunkX: number;
  readonly chunkZ: number;
  readonly seq: number;
}

/** `__toyart.openWorld`: the facade plus `withhold` (dev and automation builds, §8.6). */
export interface OpenWorldAutomation {
  readonly active: boolean;
  readonly center: ChunkKeyData;
  focus: number | null;
  chunk(key: ChunkKeyData): ChunkInfoData | null;
  chunks(): ChunkInfoData[];
  onChunk(listener: (info: ChunkInfoData) => void): () => void;
  teleport(position: Vec3): void;
  whenSettled(options?: { timeoutMs?: number }): Promise<void>;
  editKitPiece(
    key: ChunkKeyData,
    edit: Record<string, unknown>,
  ): Promise<EditOutcome<EditOpRefData>>;
  editTerrain(
    brush: Record<string, unknown>,
  ): Promise<EditOutcome<{ readonly ops: readonly EditOpRefData[] }>>;
  stats(): OpenWorldStatsData;
  withhold(key: ChunkKeyData, on: boolean): void;
}

/** The page globals the helpers read (structural). */
export interface OpenWorldGlobals {
  __toyart?: {
    openWorld?: OpenWorldAutomation;
    find(query: { with: readonly string[]; without?: readonly string[] }): number[];
    get(id: number, component: string): unknown;
    set(id: number, component: string, patch: Record<string, unknown>): void;
    state(): { tick: number; room?: { status: string; roomId: string | null } };
    critical: { heightAt(x: number, z: number): number | null };
  };
}

/** Waits until the page is in the Open World Room (`openWorld.active`). */
export async function waitForOpenWorld(page: Page, timeout = 120_000): Promise<void> {
  await page.waitForFunction(
    () => (globalThis as unknown as OpenWorldGlobals).__toyart?.openWorld?.active === true,
    undefined,
    { timeout, polling: READY_POLL_MS },
  );
}

/** `openWorld.whenSettled({ timeoutMs })`: every simulate and render Chunk is built. */
export async function settle(page: Page, timeoutMs = 120_000): Promise<void> {
  await page.evaluate(
    (timeout) =>
      (globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!.whenSettled({
        timeoutMs: timeout,
      }),
    timeoutMs,
  );
}

/** `openWorld.stats()`. */
export function openWorldStats(page: Page): Promise<OpenWorldStatsData> {
  return page.evaluate(() =>
    (globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!.stats()
  );
}

/** `openWorld.chunk(key)`. */
export function chunkInfo(page: Page, key: ChunkKeyData): Promise<ChunkInfoData | null> {
  return page.evaluate(
    (wanted) => (globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!.chunk(wanted),
    key,
  );
}

/** The page's own Player Character's World Position. */
export function ownPosition(page: Page): Promise<Vec3> {
  return page.evaluate(() => {
    const toyart = (globalThis as unknown as OpenWorldGlobals).__toyart!;
    const [id] = toyart.find({ with: ["playerInput", "transform", "characterController"] });
    const { position } = toyart.get(id, "transform") as { position: Vec3 };
    return { x: position.x, y: position.y, z: position.z };
  });
}

/**
 * Teleports the focus (the own Player Character) to (x, 30 m, z) with `openWorld.teleport`, then
 * waits for the settle; the character is held until its Chunk has colliders and then lands.
 */
export async function teleportAndSettle(
  page: Page,
  x: number,
  z: number,
  timeoutMs = 120_000,
): Promise<void> {
  await page.evaluate(
    (target) => (globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!.teleport(target),
    { x, y: 30, z },
  );
  await settle(page, timeoutMs);
}

/** The Chunk Key of a World Position (64 m Chunks, floor). */
export function chunkKeyOf(position: { readonly x: number; readonly z: number }): ChunkKeyData {
  return { x: Math.floor(position.x / 64), z: Math.floor(position.z / 64) };
}

/**
 * Starts flying the own Player Character along +x at `speed` m/s, `height` m above the origin,
 * by writing its transform every animation frame (the Streaming Rings follow it); `stopFlying`
 * ends it and returns the distance flown.
 */
export async function startFlying(page: Page, speed: number, height = 40): Promise<void> {
  await page.evaluate(([metresPerSecond, y]) => {
    const scope = globalThis as unknown as OpenWorldGlobals & {
      __flight?: { running: boolean; flown: number };
    };
    const toyart = scope.__toyart!;
    const [id] = toyart.find({ with: ["playerInput", "transform", "characterController"] });
    const { position } = toyart.get(id, "transform") as { position: Vec3 };
    const start = { x: position.x, z: position.z };
    const started = performance.now();
    const flight = { running: true, flown: 0 };
    scope.__flight = flight;
    const step = () => {
      if (!flight.running) return;
      flight.flown = ((performance.now() - started) / 1000) * metresPerSecond;
      toyart.set(id, "transform", {
        position: { x: start.x + flight.flown, y, z: start.z },
      });
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, [speed, height] as const);
}

/** Stops {@link startFlying}; returns the metres flown. */
export function stopFlying(page: Page): Promise<number> {
  return page.evaluate(() => {
    const scope = globalThis as unknown as { __flight?: { running: boolean; flown: number } };
    if (scope.__flight === undefined) return 0;
    scope.__flight.running = false;
    return scope.__flight.flown;
  });
}
