/**
 * World edits end to end (M13 contract §19.1 rows 3 and 6; own CI shard `world-edits`): one
 * DevHost in Development on a temp copy of the sandbox content (with the sandbox Vite dev server)
 * and a fixed signing key, so sessions outlive a restart (as `authority.e2e.ts` does). Two
 * tab-scoped guests open the sandbox Open World (`level.open-world`). Then:
 *
 * 1. Kit Piece: page A places a stone wall cell in the home Chunk (`openWorld.editKitPiece`);
 *    page B's socket receives the op at most 2 server Ticks (plus delivery slack) after A's socket
 *    sent the Game Action (best of 3 edits after a warm-up; a timing budget of
 *    `timing_budget.ts`), and B's Chunk's `editSeq` then grows.
 * 2. Quota: with a full bucket, 11 edits at once from A: the first 10 succeed, the 11th fails with
 *    TAE8952.
 * 3. Request limits: a headless guest in the same Open World asks for a Chunk beyond the
 *    low-detail radius + 1 (refused `outOfRange`, TAE8962) and for one at exactly that distance
 *    (answered with a `ChunkSummary`).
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
  OPEN_WORLD_LEVEL,
  OPEN_WORLD_QUERY,
  type OpenWorldGlobals,
  SERVER_TICK_MS,
  settle,
  waitForOpenWorld,
} from "./open_world_page.ts";
import { OpenWorldSocket } from "./open_world_socket.ts";
import { nextFrame, tapFrames } from "./realtime_frames.ts";
import { launchSwiftShader } from "./sandbox_page.ts";
import {
  createTempRoots,
  type DevHost,
  guestToken,
  startDevHost,
  startVite,
} from "./server_harness.ts";
import { openRoomsPage, type RoomsPage, roomState, waitForRoom } from "./rooms_page.ts";
import { checkTimingBudget } from "./timing_budget.ts";

/** The Open World's home Chunk. */
const HOME: ChunkKeyData = { x: 0, z: 0 };
/** Default low-detail radius + `OpenWorld:RequestSlack` (§11.3). */
const REQUEST_RANGE = 6 + 1;
/** Slack for socket delivery on top of the 2-Tick criterion, ms. */
const DELIVERY_SLACK_MS = 50;
/** Edits per second per Account (`OpenWorld:EditsPerSecond`). */
const EDITS_PER_SECOND = 10;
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
 * A places a wall cell; returns how long after A's socket sent the Game Action B's socket received
 * the op, ms, once B's engine has applied it (its Chunk's `editSeq` reached the op).
 */
async function timeKitPiece(a: Page, b: Page, cell: Record<string, unknown>): Promise<number> {
  const before = (await chunkInfo(b, HOME))!.editSeq;
  const actionSent = nextFrame(a, "sent", (message) => message.type === "GameAction");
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
  const lag = (await opArrived).at - (await actionSent).at;
  await waitForEditSeq(b, outcome.result.seq);
  return lag;
}

/**
 * Step 1. "Within 2 Ticks" is measured on the wire: B's socket receives the op at most 2 Ticks
 * (plus slack) after A's socket sent the Game Action, so a server that applies the action late
 * (a slow permission lookup, a queued Tick) fails it. The DevHost runs JIT-compiled, so one
 * warm-up edit goes first, and the gate takes the best of 3 edits: a server that is late every
 * time still fails, one delivery hiccup on a busy runner does not (§19.2). B's engine applying the
 * op has no tight wall-clock bound (a headless SwiftShader page runs a few Frames per second).
 */
async function kitPieceReachesB(a: Page, b: Page): Promise<void> {
  await timeKitPiece(a, b, wallCell(2, 10));
  const lags: number[] = [];
  for (const x of [4, 6, 8]) lags.push(await timeKitPiece(a, b, wallCell(x, 10)));
  console.log(`world edits: A's action to B's op ${lags.join(", ")} ms`);
  // Deterministic in `timeKitPiece`: B received each op and its Chunk's `editSeq` reached it.
  // M24 (QA-25): "within 2 server Ticks" needs the server Tick on the wire (a Tick stamp on `EditOps`, or
  // the Snapshot Tick that carries it) to be judged in Ticks instead of wall time.
  checkTimingBudget({
    name: "world edits: A's Kit Piece action to B's op (best of 3)",
    measuredMs: Math.min(...lags),
    limitMs: 2 * SERVER_TICK_MS + DELIVERY_SLACK_MS,
    detail: `2 Ticks = ${2 * SERVER_TICK_MS} ms + ${DELIVERY_SLACK_MS} ms slack; lags ${
      lags.join(", ")
    } ms`,
  });
}

/**
 * Step 2. The bucket refills to its burst (10) in 1 s; the 11 edits leave in one burst and the
 * server takes them in order, so exactly the 11th is limited.
 */
async function quota(a: Page): Promise<number> {
  await a.waitForTimeout(1_100); // the bucket refills to its burst
  const outcomes = await a.evaluate(([key, count]) => {
    const openWorld = (globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!;
    const edits = Array.from({ length: count }, (_, i) =>
      openWorld.editKitPiece(key, {
        kit: "kit.stone-wall",
        cellSize: 2,
        layerHeight: 1,
        x: 10 + i,
        y: 0,
        z: 20,
      }));
    return Promise.all(edits);
  }, [HOME, EDITS_PER_SECOND + 1] as const);
  const results = outcomes.map((outcome) => outcome.ok ? "ok" : outcome.code);
  const expected = [...Array<string>(EDITS_PER_SECOND).fill("ok"), "TAE8952"];
  assertEquals(results, expected, JSON.stringify(outcomes));
  return Math.max(...outcomes.map((outcome) => outcome.ok ? outcome.result.seq : 0));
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

/** Step 3. */
async function requestLimits(origin: string): Promise<void> {
  const socket = await OpenWorldSocket.join(origin, await guestToken(origin), OPEN_WORLD_LEVEL);
  try {
    const far = HOME.x + REQUEST_RANGE + 1;
    socket.requestChunks([{ chunkX: far, chunkZ: HOME.z, detail: "low" }]);
    const refused = await socket.expect("ChunkRefused", (data) => data.chunkX === far);
    assertEquals([refused.reason, refused.code], ["outOfRange", "TAE8962"]);
    const edge = HOME.x + REQUEST_RANGE;
    socket.requestChunks([{ chunkX: edge, chunkZ: HOME.z, detail: "low" }]);
    const summary = await socket.expect("ChunkSummary", (data) => data.chunkX === edge);
    assertEquals(summary.chunkZ, HOME.z);
  } finally {
    socket.close();
  }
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
  await kitPieceReachesB(a, b);
}

Deno.test({
  name: "World edits: Kit Piece within 2 Ticks, quota, request limits, restart and resync",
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
      await kitPieceReachesB(a.page, b.page);
      const lastSeq = await quota(a.page);
      await requestLimits(host.origin);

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
