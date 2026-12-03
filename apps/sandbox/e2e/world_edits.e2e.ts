/**
 * World edits end to end (M13 contract §19.1 rows 3 and 6; own CI shard `world-edits`): one
 * DevHost in Development on a temp copy of the sandbox content (with the sandbox Vite dev server)
 * and a fixed signing key, so sessions outlive a restart (as `authority.e2e.ts` does). Two
 * tab-scoped guests open the sandbox Open World (`level.open-world`). Then:
 *
 * 1. Kit Piece: page A places a stone wall cell in the home Chunk (`openWorld.editKitPiece`);
 *    page B's socket receives the op at most 2 server Ticks after A's socket got the action's
 *    result (the server sends both in the same Tick), and B's Chunk's `editSeq` then grows.
 * 2. Quota: 11 edits within one second from A: at most 10 succeed, the rest fail with TAE8952.
 * 3. Request limits: a headless guest in the same Open World asks for a Chunk beyond the
 *    low-detail radius + 1 (refused `outOfRange`, TAE8962) and for one at exactly that distance
 *    (answered with a `ChunkSummary`).
 * 4. Restart: A saves (`saveNow`), the DevHost stops and starts on the same address and database.
 *    Both pages rejoin; the home Chunk's Edit Layer has the same ops as before (persisted), and
 *    B's first `ChunkEdits` for it is incremental (`reset` false, `fromSeq` = the seq B knew, only
 *    newer ops). A new edit from A still reaches B.
 *
 * Needs the .NET SDK (`global.json`) besides Playwright's Chromium.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Browser, BrowserContext, Page } from "playwright";
import {
  type ChunkEdits,
  decodeMessage,
  decodeMessageJson,
} from "../../../packages/net/src/generated/protocol.g.ts";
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
import { launchSwiftShader } from "./sandbox_page.ts";
import {
  createTempRoots,
  type DevHost,
  guestToken,
  startDevHost,
  startVite,
} from "./server_harness.ts";
import { openRoomsPage, type RoomsPage, roomState, waitForRoom } from "./rooms_page.ts";

/** The Open World's home Chunk. */
const HOME: ChunkKeyData = { x: 0, z: 0 };
/** Default low-detail radius + `OpenWorld:RequestSlack` (§11.3). */
const REQUEST_RANGE = 6 + 1;
/** Slack for socket delivery on top of the 2-Tick criterion, ms. */
const DELIVERY_SLACK_MS = 50;
/** How long a step waits for an expected realtime frame, ms. */
const FRAME_TIMEOUT_MS = 10_000;
/** Edits per second per Account (`OpenWorld:EditsPerSecond`). */
const EDITS_PER_SECOND = 10;

const traces: NetTrace[] = [];

/** A decoded message of a page's realtime socket. */
type Received = ReturnType<typeof decodeMessage>;
/** Listeners for each page's realtime socket frames, called as Playwright reports them. */
const frameListeners = new WeakMap<Page, Set<(message: Received) => void>>();

/** Decodes every frame the page's realtime sockets receive and hands it to its listeners. */
function tapFrames(page: Page): void {
  const listeners = new Set<(message: Received) => void>();
  frameListeners.set(page, listeners);
  page.on("websocket", (socket) => {
    if (!new URL(socket.url()).pathname.endsWith("/ws")) return;
    socket.on("framereceived", ({ payload }) => {
      if (listeners.size === 0) return;
      let message: Received;
      try {
        message = typeof payload === "string"
          ? decodeMessageJson(payload)
          : decodeMessage(new Uint8Array(payload));
      } catch {
        return; // not a protocol frame
      }
      for (const listener of [...listeners]) listener(message);
    });
  });
}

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
 * When the page's realtime socket received the first message `match` accepts, as a Date.now() of
 * this process (Playwright reports each frame as it arrives, whatever the page's frame rate).
 */
function frameArrival(page: Page, match: (message: Received) => boolean): Promise<number> {
  const listeners = frameListeners.get(page)!;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      listeners.delete(listener);
      reject(new Error(`no matching frame within ${FRAME_TIMEOUT_MS} ms`));
    }, FRAME_TIMEOUT_MS);
    const listener = (message: Received) => {
      if (!match(message)) return;
      listeners.delete(listener);
      clearTimeout(timer);
      resolve(Date.now());
    };
    listeners.add(listener);
  });
}

/**
 * Step 1. "Within 2 Ticks" is measured on the wire: B's socket receives the op at most 2 Ticks
 * (plus slack) after A's socket received the action's result (the server sends both in the same
 * Tick). Then B's engine applies it (`onChunk` sees the new `editSeq`); a headless SwiftShader page
 * runs only a few Frames per second, so that step has no tight wall-clock bound.
 */
async function kitPieceReachesB(a: Page, b: Page): Promise<void> {
  const before = (await chunkInfo(b, HOME))!.editSeq;
  await b.evaluate(([key, seq]) => {
    const scope = globalThis as unknown as OpenWorldGlobals & { __editSeen?: boolean };
    scope.__editSeen = false;
    const openWorld = scope.__toyart!.openWorld!;
    const stop = openWorld.onChunk((info) => {
      if (info.key.x === key.x && info.key.z === key.z && info.editSeq > seq) {
        scope.__editSeen = true;
        stop();
      }
    });
  }, [HOME, before] as const);
  const resultArrived = frameArrival(a, (message) => message.type === "GameActionResult");
  const opArrived = frameArrival(
    b,
    (message) =>
      message.type === "EditOps" &&
      message.data.ops.some((op) =>
        op.kind === "kitPiece" && op.chunkX === HOME.x && op.chunkZ === HOME.z && op.seq > before
      ),
  );
  const outcome = await a.evaluate(([key, cell]) => {
    const openWorld = (globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!;
    return openWorld.editKitPiece(key, cell);
  }, [HOME, wallCell(4, 10)] as const);
  assert(outcome.ok, `EditKitPiece failed: ${JSON.stringify(outcome)}`);
  const lag = (await opArrived) - (await resultArrived);
  assert(
    lag <= 2 * SERVER_TICK_MS + DELIVERY_SLACK_MS,
    `B received the Kit Piece ${lag} ms after A's result (2 Ticks = ${2 * SERVER_TICK_MS} ms)`,
  );
  await b.waitForFunction(
    () => (globalThis as unknown as { __editSeen?: boolean }).__editSeen === true,
    undefined,
    { timeout: 10_000 },
  );
}

/** Step 2. */
async function quota(a: Page): Promise<void> {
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
  const ok = outcomes.filter((outcome) => outcome.ok).length;
  const limited = outcomes.filter((outcome) => !outcome.ok && outcome.code === "TAE8952").length;
  assert(ok <= EDITS_PER_SECOND, `${ok} of 11 edits succeeded: ${JSON.stringify(outcomes)}`);
  assert(limited >= 1, `no edit was rate limited: ${JSON.stringify(outcomes)}`);
  assertEquals(ok + limited, outcomes.length, JSON.stringify(outcomes));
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
      await quota(a.page);
      await requestLimits(host.origin);

      // B has every op A made before the restart.
      await b.page.waitForFunction(
        ([key, seq]) =>
          ((globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!.chunk(key)?.editSeq ??
            0) >= seq,
        [HOME, (await chunkInfo(a.page, HOME))!.editSeq] as const,
      );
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
