/**
 * Large coordinates end to end (QA-18, M13 contract §19.1 row 1; own CI shard `large-coords`):
 * one DevHost in Development on a temp copy of the sandbox content (with the sandbox Vite dev
 * server, as `critical.e2e.ts` starts them). Two tab-scoped guests open the sandbox Open World
 * (`level.open-world`) and share its Open World Room. Then:
 *
 * 1. At the origin: both characters and B's Remote Copy on A rest (a guest that joins later spawns
 *    on the ground, not below the heightfield), then two idle captures of page A 0.5 s of
 *    simulation (30 Ticks) apart give the reference difference (wind sway and dust keep moving).
 * 2. For 20 km and 1,000 km: both pages teleport there (`openWorld.teleport`, B 4 m beside A) and
 *    settle, then both characters land and B's Remote Copy on A rests (grounded and still for 30
 *    Ticks). The Floating Origin is a multiple of 1024 m within 1 km of the Player (Recenter);
 *    A's resting character varies in y by less than 1 mm over 120 Ticks (physics stable); two idle
 *    captures 30 Ticks apart differ by less than the M03 noise thresholds, or not more than at the
 *    origin (no jitter); the ring centre is `chunkKeyOf` the Player's position and that Chunk is
 *    simulated; B sees A's Remote Copy within 2 mm of A's own position.
 *
 * Needs the .NET SDK (`global.json`) besides Playwright's Chromium.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Browser, BrowserContext, Page } from "playwright";
import { findFreePort } from "../../../tools/server/smoke_checks.ts";
import {
  compareImages,
  type DiffResult,
  type RgbaImage,
} from "../../../tools/visual/compare_images.ts";
import { diffImage } from "../../../tools/visual/diff_image.ts";
import { writePng } from "../../../tools/visual/png_encode.ts";
import { readVisualManifest } from "../../../tools/visual/visual_manifest.ts";
import { type NetTrace, traceNet, traceSocketCloses } from "./net_trace.ts";
import {
  chunkKeyOf,
  OPEN_WORLD_QUERY,
  type OpenWorldGlobals,
  openWorldStats,
  ownPosition,
  RECENTER_THRESHOLD_M,
  settle,
  TILE_M,
  type Vec3,
  waitForOpenWorld,
} from "./open_world_page.ts";
import { capturePixels, launchSwiftShader } from "./sandbox_page.ts";
import { createTempRoots, type DevHost, startDevHost, startVite } from "./server_harness.ts";
import { openRoomsPage, type RoomsPage, roomState, waitForRoom } from "./rooms_page.ts";
import { restSpread, TICKS_PER_SECOND, waitForRest, waitTicks } from "./simulation_waits.ts";

const manifest = await readVisualManifest(new URL("../baselines/manifest.json", import.meta.url));

/** The distances of QA-18, m. */
const DISTANCES_M = [20_000, 1_000_000];
/** A resting character's y may vary by less than this over {@link REST_SAMPLE_TICKS}, m. */
const REST_TOLERANCE_M = 0.001;
/** The physics stability window: 2 s of simulation (not wall time: a slow page drops Ticks). */
const REST_SAMPLE_TICKS = 2 * TICKS_PER_SECOND;
/** The idle captures are 0.5 s of simulation apart, so wind sway moves alike at every distance. */
const IDLE_TICKS = TICKS_PER_SECOND / 2;
/** Where a failed idle comparison saves its captures. */
const OUT_DIR = new URL("./out/large-coords/", import.meta.url);
/** B's Remote Copy of A must be this close to A's own position, m. */
const REMOTE_TOLERANCE_M = 0.002;
/** Capture size for the jitter check (small: SwiftShader shares the CPU with the DevHost). */
const CAPTURE = { width: 320, height: 180 };

const traces: NetTrace[] = [];

async function setupPage(context: BrowserContext): Promise<void> {
  context.on("page", (page) => traces.push(traceNet(page, `page ${traces.length + 1}`)));
  await traceSocketCloses(context);
}

/** Two idle captures and their comparison. */
interface IdleDifference {
  readonly diff: DiffResult;
  readonly first: RgbaImage;
  readonly second: RgbaImage;
  /** `openWorld.stats()` and generation stats before the first and after the second capture. */
  readonly before: unknown;
  readonly after: unknown;
}

/** Streaming and generation state around the idle captures (saved with them on a failure). */
function idleState(page: Page): Promise<unknown> {
  return page.evaluate(() => {
    // deno-lint-ignore no-window
    const toyart = window.__toyart!;
    const [id] = toyart.find({ with: ["playerInput", "transform", "characterController"] });
    return {
      tick: toyart.state().tick,
      openWorld: toyart.openWorld!.stats(),
      generation: toyart.generation.stats(),
      own: toyart.get(id, "transform"),
      characterState: toyart.get(id, "characterState") ?? null,
    };
  });
}

/** Two idle captures {@link IDLE_TICKS} Ticks apart, compared with the M03 thresholds. */
async function idleDifference(page: Page): Promise<IdleDifference> {
  const before = await idleState(page);
  const first = await capturePixels(page, CAPTURE);
  await waitTicks(page, IDLE_TICKS);
  const second = await capturePixels(page, CAPTURE);
  const after = await idleState(page);
  const diff = await compareImages(first, second, manifest.thresholds);
  return { diff, first, second, before, after };
}

/**
 * Saves both captures, the diff image and the state around them under
 * `apps/sandbox/e2e/out/large-coords/<label>/` (uploaded by CI's `large-coords` shard).
 */
async function saveIdleDifference(label: string, idle: IdleDifference): Promise<string> {
  const dir = new URL(`${label.replace(/\W+/g, "-")}/`, OUT_DIR);
  await Deno.mkdir(dir, { recursive: true });
  await writePng(new URL("first.png", dir), idle.first);
  await writePng(new URL("second.png", dir), idle.second);
  await writePng(new URL("diff.png", dir), diffImage(idle.first, idle.diff, manifest.thresholds));
  const { deltaE: _, ...numbers } = idle.diff;
  const state = { diff: numbers, before: idle.before, after: idle.after };
  await Deno.writeTextFile(new URL("state.json", dir), JSON.stringify(state, null, 2) + "\n");
  return decodeURIComponent(dir.pathname);
}

/** B's Remote Copy of A's Player Character, as a World Position. */
async function remoteCopyPosition(b: Page, ownerPlayer: number): Promise<Vec3> {
  const handle = await b.waitForFunction(
    (owner) => {
      // deno-lint-ignore no-window
      const toyart = window.__toyart!;
      const copy = toyart.room.entities().find((entry) =>
        entry.remote && entry.owner === owner && entry.entity !== null
      );
      if (copy === undefined || copy.entity === null) return false;
      const { position } = toyart.get(copy.entity, "transform") as { position: Vec3 };
      return { x: position.x, y: position.y, z: position.z };
    },
    ownerPlayer,
    { timeout: 30_000 },
  );
  return await handle.jsonValue() as Vec3;
}

/** Step 2 at one distance. */
async function checkDistance(
  a: Page,
  b: Page,
  distance: number,
  players: { readonly a: number; readonly b: number },
  origin: IdleDifference,
): Promise<void> {
  const label = `${distance / 1000} km`;
  const target = { x: distance + 32, y: 30, z: distance + 32 };
  for (const [page, offset] of [[a, 0], [b, 4]] as const) {
    await page.evaluate(
      (position) =>
        (globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!.teleport(position),
      { ...target, x: target.x + offset },
    );
  }
  await settle(a);
  await settle(b);
  // Settled is not landed: on a slow page the characters still fall from 30 m for seconds.
  await waitForRest(a, `${label} A`, { kind: "own" });
  // B lands 4 m away in A's view: still falling, it would move between the idle captures.
  await waitForRest(b, `${label} B`, { kind: "own" });
  await waitForRest(a, `${label} B's Remote Copy on A`, { kind: "remote", owner: players.b });

  const position = await ownPosition(a);
  const stats = await openWorldStats(a);
  assert(stats.recenters >= 1, `${label}: a Recenter happened (${stats.recenters})`);
  for (const axis of ["x", "z"] as const) {
    assertEquals(stats.origin[axis] % TILE_M, 0, `${label}: origin.${axis} ${stats.origin[axis]}`);
    assert(
      Math.abs(stats.origin[axis] - position[axis]) <= RECENTER_THRESHOLD_M,
      `${label}: origin.${axis} ${stats.origin[axis]} is more than 1 km from ${position[axis]}`,
    );
  }
  assertEquals(stats.origin.y, 0, `${label}: origin.y`);

  const rest = await restSpread(a, REST_SAMPLE_TICKS);
  assert(
    rest.grounded && rest.spread < REST_TOLERANCE_M,
    `${label}: resting y varied by ${rest.spread} m over ${REST_SAMPLE_TICKS} Ticks ` +
      `(${rest.frames} Frames, grounded throughout: ${rest.grounded})`,
  );

  const center = await a.evaluate(() =>
    (globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!.center
  );
  const key = chunkKeyOf(position);
  assertEquals(center, key, `${label}: ring centre vs chunkKeyOf(${JSON.stringify(position)})`);
  const chunk = await a.evaluate(
    (wanted) => (globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!.chunk(wanted),
    key,
  );
  assert(
    chunk !== null && chunk.state === "simulate" && chunk.colliders,
    `${label}: ${JSON.stringify(chunk)}`,
  );

  const idle = await idleDifference(a);
  const { diff } = idle;
  if (!(diff.pass || diff.meanDeltaE <= origin.diff.meanDeltaE * 1.5 + 1e-4)) {
    await saveIdleDifference("origin", origin);
    const saved = await saveIdleDifference(label, idle);
    throw new Error(
      `${label}: idle captures differ (${diff.failure}, mean ΔE ${diff.meanDeltaE}, at the ` +
        `origin ${origin.diff.meanDeltaE}); captures and state in ${saved}`,
    );
  }

  const own = await ownPosition(a);
  const copy = await remoteCopyPosition(b, players.a);
  const gap = Math.hypot(copy.x - own.x, copy.y - own.y, copy.z - own.z);
  assert(gap <= REMOTE_TOLERANCE_M, `${label}: B's Remote Copy of A is ${gap} m from A`);
}

Deno.test({
  name: "Large coordinates: Recenter, rest, no jitter and replication at 20 km and 1,000 km",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const roots = await createTempRoots();
    const vitePort = findFreePort();
    const vite = await startVite(roots.content, vitePort);
    let host: DevHost | null = null;
    let browser: Browser | null = null;
    const pages: RoomsPage[] = [];
    try {
      host = await startDevHost(roots, `http://localhost:${vitePort}`);
      browser = await launchSwiftShader();
      for (let i = 0; i < 2; i++) {
        const page = await openRoomsPage(browser, `${host.origin}/?${OPEN_WORLD_QUERY}#tab-guest`, {
          setup: setupPage,
        });
        pages.push(page);
        await waitForRoom(page.page, 60_000);
        await waitForOpenWorld(page.page);
      }
      const [a, b] = pages;
      assertEquals((await roomState(a.page)).roomId, (await roomState(b.page)).roomId);
      const players = {
        a: (await roomState(a.page)).playerId!,
        b: (await roomState(b.page)).playerId!,
      };
      await settle(a.page);
      await settle(b.page);
      // Both land: the server spawns B at the home Chunk's spawn point, held until its colliders exist.
      await waitForRest(a.page, "origin A", { kind: "own" });
      await waitForRest(b.page, "origin B", { kind: "own" });
      await waitForRest(a.page, "origin B's Remote Copy on A", {
        kind: "remote",
        owner: players.b,
      });
      const origin = await idleDifference(a.page);
      for (const distance of DISTANCES_M) {
        await checkDistance(a.page, b.page, distance, players, origin);
      }
      for (const page of pages) {
        assertEquals(
          page.consoleErrors.filter((text) => !/Failed to load resource/.test(text)),
          [],
        );
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const trace = traces.map((entry) => entry.summary()).join("\n");
      throw new Error(`${reason}\n${trace}\n--- DevHost output ---\n${host?.log.join("") ?? ""}`);
    } finally {
      for (const page of pages) await page.context.close().catch(() => {});
      await browser?.close();
      await host?.stop();
      await vite.close();
      await roots.remove();
    }
  },
});
