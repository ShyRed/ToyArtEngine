/**
 * World edits end to end (M13 contract §19.1 rows 3 and 6; own CI shard `world-edits`): one
 * DevHost in Development on a temp copy of the sandbox content (with the sandbox Vite dev server)
 * and a fixed signing key, so sessions outlive a restart (as `authority.e2e.ts` does). Two
 * tab-scoped guests open the sandbox Open World (`level.open-world`). Then:
 *
 * 1. Kit Piece: page A places a stone wall cell in the home Chunk (`openWorld.editKitPiece`);
 *    page B's socket receives the op, and B's Chunk's `editSeq` then reaches it. No wall-clock
 *    budget: "within 2 server Ticks" is judged on the server's Tick by `RoomFixtureNetworkTests`
 *    (M24 §6.4).
 * 2. Quota (TAE8952) and 3. request limits (TAE8962) moved to the server tests
 *    `EditQuotaTests` and `ChunkRequestLimitTests` (M24 §6.4).
 * 4. Restart: A saves (`saveNow`), the DevHost stops and starts on the same address and database.
 *    Both pages rejoin; the home Chunk's Edit Layer has the same ops as before (persisted), and
 *    B's first `ChunkEdits` for it is incremental (`reset` false, `fromSeq` = the seq B knew, only
 *    newer ops). Once both pages stay connected and ticking, a new edit from A still reaches B.
 *
 * Needs the .NET SDK (`global.json`) besides Playwright's Chromium.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Browser, BrowserContext, Page } from "playwright";
import { type ChunkEdits } from "../../../packages/net/src/generated/protocol.g.ts";
import {
  decodeMessage,
  decodeMessageJson,
} from "../../../packages/net/src/generated/protocol_codec.g.ts";
import { findFreePort } from "../../../tools/server/smoke_checks.ts";
import { type NetTrace, traceNet, traceSocketCloses } from "./net_trace.ts";
import {
  chunkInfo,
  type ChunkKeyData,
  OPEN_WORLD_QUERY,
  type OpenWorldGlobals,
  settle,
  waitForOpenWorld,
} from "./open_world_page.ts";
import { nextFrame, tapFrames } from "./realtime_frames.ts";
import { launchSwiftShader } from "./sandbox_page.ts";
import { createTempRoots, type DevHost, startDevHost, startVite } from "./server_harness.ts";
import { openRoomsPage, type RoomsPage, roomState, waitForRoom } from "./rooms_page.ts";

/** The Open World's home Chunk. */
const HOME: ChunkKeyData = { x: 0, z: 0 };
/** How long a page must stay connected and ticking before the edits after the restart, ms. */
const STEADY_MS = 3_000;
/**
 * A page whose Tick did not advance for this long is not steady, ms: well below the 10 s of
 * Snapshots the replication backlog holds without a Tick (`MAX_BACKLOG_SNAPSHOT_SECONDS`) before
 * it resyncs.
 */
const TICK_STALL_MS = 1_000;
/** Poll interval of {@link steady}, ms (outside the page's Frames, which may be starved). */
const STEADY_POLL_MS = 100;

const traces: NetTrace[] = [];

async function setupPage(context: BrowserContext): Promise<void> {
  context.on("page", (page) => {
    traces.push(traceNet(page, `page ${traces.length + 1}`));
    tapFrames(page);
  });
  await traceSocketCloses(context);
  // Keep the Vite client's HMR socket from reloading the pages after the restart.
  await context.routeWebSocket(/\/\?token=/, () => {});
}

/** A random 32-byte base64 signing key: tokens stay valid across the restart. */
function signingKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes));
}

/** A stone wall cell in the home Chunk (2 m cells). */
function wallCell(x: number, z: number): Record<string, unknown> {
  return { kit: "kit.stone-wall", cellSize: 2, layerHeight: 1, x, y: 0, z };
}

/**
 * Step 1. A places a wall cell; B's socket receives the op and B's engine applies it (its Chunk's
 * `editSeq` reaches the op). Returns the op's seq.
 */
async function kitPieceReachesB(a: Page, b: Page, cell: Record<string, unknown>): Promise<number> {
  const before = (await chunkInfo(b, HOME))!.editSeq;
  const opArrived = nextFrame(
    b,
    "received",
    (message) =>
      message.type === "EditOps" &&
      message.data.ops.some((op) =>
        op.kind === "kitPiece" && op.chunkX === HOME.x && op.chunkZ === HOME.z && op.seq > before
      ),
  );
  const outcome = await a.evaluate(([key, edit]) => {
    const openWorld = (globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!;
    return openWorld.editKitPiece(key, edit);
  }, [HOME, cell] as const);
  if (!outcome.ok) throw new Error(`EditKitPiece failed: ${JSON.stringify(outcome)}`);
  await opArrived;
  await waitForEditSeq(b, outcome.result.seq);
  return outcome.result.seq;
}

/** Waits until the page's home Chunk has applied every op up to `seq`. */
function waitForEditSeq(page: Page, seq: number): Promise<unknown> {
  return page.waitForFunction(
    ([key, until]) =>
      ((globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!.chunk(key)?.editSeq ?? 0) >=
        until,
    [HOME, seq] as const,
    { timeout: 10_000 },
  );
}

/** Collects every `ChunkEdits` of the home Chunk the page receives from now on. */
function collectChunkEdits(page: Page): ChunkEdits[] {
  const received: ChunkEdits[] = [];
  page.on("websocket", (socket) => {
    if (!new URL(socket.url()).pathname.endsWith("/ws")) return;
    socket.on("framereceived", ({ payload }) => {
      try {
        const message = typeof payload === "string"
          ? decodeMessageJson(payload)
          : decodeMessage(new Uint8Array(payload));
        if (
          message.type === "ChunkEdits" && message.data.chunkX === HOME.x &&
          message.data.chunkZ === HOME.z
        ) {
          received.push(message.data);
        }
      } catch {
        // not a protocol frame
      }
    });
  });
  return received;
}

/** Waits until the page is in an Open World Room other than `before` and settled. */
async function rejoined(page: Page, before: string): Promise<void> {
  await page.waitForFunction(
    (old) => {
      // deno-lint-ignore no-window
      const state = window.__toyart?.room.state();
      return state?.status === "connected" && state.roomId !== null && state.roomId !== old;
    },
    before,
    { timeout: 120_000 },
  );
  await waitForOpenWorld(page);
  await settle(page);
}

/**
 * Waits until the page stayed connected for {@link STEADY_MS} with its Tick advancing at least
 * every {@link TICK_STALL_MS}. After the restart both pages rebuild their Chunks at once in the
 * browser's one SwiftShader GPU process; on a busy runner that can starve `requestAnimationFrame`
 * for seconds while Snapshots keep arriving. Such a stall no longer counts towards the backlog's
 * time cap (`docs/architecture/m21-runtime-api.md`, note "CI fix, replication backlog"), but one
 * past the 10 s memory cap still resyncs (drops and resumes the connection), and a Game Action
 * sent then fails with TAE8111. Every Tick empties the backlog, so a page seen ticking this often
 * is not about to resync.
 */
async function steady(page: Page, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let since = -1;
  let lastTick = -1;
  let lastTickAt = -1;
  while (Date.now() < deadline) {
    const { tick, room } = await page.evaluate(() =>
      (globalThis as unknown as OpenWorldGlobals).__toyart!.state()
    );
    const now = Date.now();
    if (tick !== lastTick) {
      lastTick = tick;
      lastTickAt = now;
    }
    if (room?.status !== "connected" || now - lastTickAt >= TICK_STALL_MS) since = -1;
    else if (since < 0) since = now;
    else if (now - since >= STEADY_MS) return;
    await page.waitForTimeout(STEADY_POLL_MS);
  }
  throw new Error(`The page did not stay connected and ticking for ${STEADY_MS} ms`);
}

/** Step 4 after the restart. */
async function afterRestart(
  a: Page,
  b: Page,
  roomBefore: string,
  opsBefore: number,
  knownSeq: number,
  bEdits: ChunkEdits[],
): Promise<void> {
  await rejoined(a, roomBefore);
  await rejoined(b, roomBefore);
  for (const page of [a, b]) {
    const info = (await chunkInfo(page, HOME))!;
    assertEquals(info.editOps, opsBefore, "the Edit Layer survived the restart");
  }
  const first = bEdits[0];
  assert(first !== undefined, "B got ChunkEdits for the home Chunk after the restart");
  assertEquals(first.reset, false, "resync is incremental");
  assertEquals(first.fromSeq, knownSeq, "resync starts at the seq B knew");
  assert(first.ops.every((op) => op.seq > knownSeq), "only newer ops");
  await Promise.all([steady(a), steady(b)]);
  await kitPieceReachesB(a, b, wallCell(6, 10));
}

Deno.test({
  name: "World edits: Kit Piece reaches B, restart and resync",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const roots = await createTempRoots();
    const vitePort = findFreePort();
    const vite = await startVite(roots.content, vitePort);
    const viteUrl = `http://localhost:${vitePort}`;
    const env = { TOYART__AUTH__SIGNINGKEY: signingKey() };
    let host: DevHost | null = null;
    let browser: Browser | null = null;
    const logs: string[] = [];
    const pages: RoomsPage[] = [];
    try {
      host = await startDevHost(roots, viteUrl, env);
      browser = await launchSwiftShader();
      for (let i = 0; i < 2; i++) {
        const page = await openRoomsPage(browser, `${host.origin}/?${OPEN_WORLD_QUERY}#tab-guest`, {
          setup: setupPage,
        });
        pages.push(page);
        await waitForRoom(page.page, 60_000);
        await waitForOpenWorld(page.page);
        await settle(page.page);
      }
      const [a, b] = pages;
      const lastSeq = await kitPieceReachesB(a.page, b.page, wallCell(2, 10));

      // A and B have applied every op A made before the restart.
      await waitForEditSeq(a.page, lastSeq);
      await waitForEditSeq(b.page, lastSeq);
      const opsBefore = (await chunkInfo(a.page, HOME))!.editOps;
      const knownSeq = (await chunkInfo(b.page, HOME))!.editSeq;
      const roomBefore = (await roomState(a.page)).roomId!;
      await a.page.evaluate("window.game.room.saveNow()");
      const bEdits = collectChunkEdits(b.page);
      await host.stop();
      logs.push(...host.log);
      host = await startDevHost(roots, viteUrl, env, host.origin);
      await afterRestart(a.page, b.page, roomBefore, opsBefore, knownSeq, bEdits);
      for (const page of pages) {
        assertEquals(
          page.consoleErrors.filter((text) =>
            !/WebSocket|ERR_CONNECTION_REFUSED|Failed to load resource|TAE8101|net::/.test(text)
          ),
          [],
        );
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const output = [...logs, "--- after the restart ---\n", ...(host?.log ?? [])].join("");
      const trace = traces.map((entry) => entry.summary()).join("\n");
      throw new Error(`${reason}\n${trace}\n--- DevHost output ---\n${output}`);
    } finally {
      for (const page of pages) await page.context.close().catch(() => {});
      await browser?.close();
      await host?.stop();
      await vite.close();
      await roots.remove();
    }
  },
});
