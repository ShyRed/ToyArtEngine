/**
 * Rooms end to end (M09 contract §15.1, §15.3; own CI shard `rooms`): one DevHost in Development
 * on a temp copy of the sandbox content (with the sandbox Vite dev server, as `server.e2e.ts`
 * starts them), then:
 *
 * 1. `--clients 2`: two pages of one browser context (shared cookies, like two tabs) open
 *    `/?level=platformerCourse…#tab-guest`; both are separate guests (different `playerId`) in one
 *    Room (same `roomId`). Page A walks right for 2 s
 *    (held key); page B samples A's Remote Copy every Frame: x never decreases by more than 1 mm
 *    (except a correction after a stall of A's page, within the extrapolation limit; logged), and
 *    no Tick step exceeds 3× the median step after the first 300 ms.
 * 2. The sandbox Component `toyBadge` set on A's Player Character appears on B's copy (an opaque
 *    blob: the server has no C# type for it).
 * 3. With `simulate({ latencyMs: 75, lossPercent: 2 })` on A (150 ms RTT, 2 % loss), A's own
 *    Player Character moves within 2 animation frames of a key press (Prediction).
 * 4. `dropConnection()` on A: the client reconnects and resumes, same `playerId` and Room, within
 *    5 s (a timing budget of `timing_budget.ts`; the resume itself is always asserted). Then the
 *    F2 Network panel on A: simulator inputs, JSON toggle, traffic rows, Drop connection
 *    (`rooms_network_panel.ts`).
 * 5. Version mismatch: `routeWebSocket("**\/ws")` answers the Hello with an encoded
 *    `Refused{ versionMismatch }`; `[data-toy-screen="engine.net.versionMismatch"]` shows a Reload
 *    button. M17 §4.4: a `Refused{ versionMismatch, "TAE8978", serverEngineVersion }` (another
 *    engine release) shows the same Screen with both engine versions.
 * 6. Two headless `createRealtimeClient`s (Deno's `WebSocket`) sign in as guests over HTTP, quick
 *    join one Room and receive Snapshots.
 *
 * Needs the .NET SDK (`global.json`) besides Playwright's Chromium.
 *
 * @module
 */

import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { Buffer } from "node:buffer";
import type { Browser } from "playwright";
import { createRealtimeClient, encodeMessage, PROTOCOL_VERSION } from "@toyart/net";
import { ENGINE_VERSION } from "../../../packages/engine/src/engine_version.g.ts";
import { findFreePort } from "../../../tools/server/smoke_checks.ts";
import { launchSwiftShader } from "./sandbox_page.ts";
import {
  createTempRoots,
  type DevHost,
  guestToken,
  startDevHost,
  startVite,
} from "./server_harness.ts";
import {
  entityX,
  openRoomsPage,
  ownPlayerCharacter,
  remoteCopyOf,
  ROOMS_LEVEL_KEY,
  ROOMS_QUERY,
  type RoomsPage,
  roomState,
  startSampling,
  stopSampling,
  teleportOwn,
  waitForRoom,
} from "./rooms_page.ts";
import { jitterProblems } from "./rooms_jitter.ts";
import { describeMainThread, startMainThreadLog } from "./main_thread_log.ts";
import { checkNetworkPanel } from "./rooms_network_panel.ts";
import { checkTimingBudget } from "./timing_budget.ts";

/** Step 4: a dropped connection resumes within this many ms (a timing budget). */
const RESUME_BUDGET_MS = 5_000;
/** How long the resume wait runs before the test fails as hung, ms. */
const RESUME_HANG_GUARD_MS = 60_000;

/** Steps 1–4 on two tab-scoped guests. */
async function twoTabs(browser: Browser, host: DevHost): Promise<void> {
  const url = `${host.origin}/?${ROOMS_QUERY}#tab-guest`;
  const a = await openRoomsPage(browser, url);
  let b: RoomsPage | null = null;
  try {
    const stateA = await waitForRoom(a.page);
    // A second tab of the same browser: without #tab-guest it would restore A's session cookie.
    b = await openRoomsPage(browser, url, { context: a.context });
    const stateB = await waitForRoom(b.page);
    // 1. Separate guests, one Room of the course.
    assertEquals(stateB.roomId, stateA.roomId, "both tabs share one Room");
    assertNotEquals(stateB.playerId, stateA.playerId, "each tab is its own Player");
    assertEquals(stateA.players >= 1 && stateB.players === 2, true, JSON.stringify(stateB));
    const level = await a.page.evaluate(() =>
      (globalThis as unknown as { game: { room: { info: { level: string } | null } } }).game.room
        .info?.level
    );
    assertEquals(level, ROOMS_LEVEL_KEY, "the Room is the course's (its Level key)");

    // Clear paths: B stands beyond the first gap, A starts at the left end of the start ground.
    await teleportOwn(b.page, 18);
    await teleportOwn(a.page, -5);
    const copyOfA = await remoteCopyOf(b.page, stateA.playerId!);
    await b.page.waitForFunction(
      (id) => {
        // deno-lint-ignore no-window
        const t = window.__toyart!.get(id, "transform") as { position: { x: number } } | null;
        return t !== null && Math.abs(t.position.x - -5) < 0.05;
      },
      copyOfA,
      { timeout: 10_000 },
    );
    // A materializes B's copy too (a first mesh compiles shaders under SwiftShader); let both
    // pages settle before the walk, so a compile stall does not slow A's simulation mid-walk.
    await remoteCopyOf(a.page, stateB.playerId!);
    await a.page.waitForTimeout(1_500);
    await startMainThreadLog(a.page);
    await startMainThreadLog(b.page);
    const ownA = await ownPlayerCharacter(a.page);
    // A's own Frames too: an Owner stall explains a bounded step back of B's copy (rooms_jitter.ts).
    await startSampling(a.page, ownA);
    await startSampling(b.page, copyOfA);
    const startX = await entityX(a.page, ownA);
    await a.page.keyboard.down("ArrowRight");
    await a.page.waitForTimeout(2_000);
    await a.page.keyboard.up("ArrowRight");
    const releasedAt = Date.now();
    const endX = await entityX(a.page, ownA);
    assert(endX > startX + 5, `A walked right (from ${startX} to ${endX})`);
    await b.page.waitForTimeout(500);
    const samples = await stopSampling(b.page);
    const ownerSamples = await stopSampling(a.page);
    // B shows A 100 ms (the interpolation delay) behind: until then A was still walking.
    const { problems, explained, travelled } = jitterProblems(
      samples,
      releasedAt + 100,
      ownerSamples,
    );
    for (const step of explained) console.log(`rooms.e2e: ${step}`);
    if (problems.length > 0) {
      assertEquals(
        problems,
        [],
        `${samples.length} samples: ${
          JSON.stringify(samples.map((sample) => [sample.tick, sample.x]))
        }
${await describeMainThread(a.page, "A")}
${await describeMainThread(b.page, "B")}`,
      );
    }
    assert(travelled > 5, `B saw A's copy move ${travelled} m`);

    // 2. toyBadge: a Game Component with no C# type replicates as an opaque blob.
    await a.page.evaluate((id) => {
      // deno-lint-ignore no-window
      window.__toyart!.set(id, "toyBadge", { label: "red", hue: 10 });
    }, ownA);
    await b.page.waitForFunction(
      (id) => {
        // deno-lint-ignore no-window
        const badge = window.__toyart!.get(id, "toyBadge") as { label: string; hue: number } | null;
        return badge?.label === "red" && badge.hue === 10;
      },
      copyOfA,
      { timeout: 10_000 },
    );

    // 3. 150 ms RTT and 2 % loss: the own Player Character still responds on the next Frame.
    await a.page.evaluate(() => {
      // deno-lint-ignore no-window
      window.__toyart!.room.simulate({ latencyMs: 75, lossPercent: 2 });
    });
    await a.page.waitForTimeout(500); // A stands still again
    await a.page.evaluate((id) => {
      const scope = globalThis as unknown as { __responseFrames: number | null };
      scope.__responseFrames = null;
      // deno-lint-ignore no-window
      const toyart = window.__toyart!;
      const x0 = (toyart.get(id, "transform") as { position: { x: number } }).position.x;
      addEventListener("keydown", () => {
        let frames = 0;
        const watch = () => {
          frames += 1;
          const x = (toyart.get(id, "transform") as { position: { x: number } }).position.x;
          if (x !== x0) scope.__responseFrames = frames;
          else if (frames < 30) requestAnimationFrame(watch);
          else scope.__responseFrames = frames;
        };
        requestAnimationFrame(watch);
      }, { once: true });
    }, ownA);
    await a.page.keyboard.down("ArrowLeft");
    const frames = await (await a.page.waitForFunction(() =>
      (globalThis as unknown as { __responseFrames: number | null }).__responseFrames ?? false
    )).jsonValue();
    await a.page.keyboard.up("ArrowLeft");
    assert(Number(frames) <= 2, `the own Player Character moved after ${frames} frames`);
    await a.page.evaluate(() => {
      // deno-lint-ignore no-window
      window.__toyart!.room.simulate({ latencyMs: 0, jitterMs: 0, lossPercent: 0 });
    });

    // 4. A dropped connection reconnects and resumes: same Player, same Room. The resume is
    // asserted; "within 5 s" is a timing budget, and the wait itself only guards against a hang.
    const before = await roomState(a.page);
    const droppedAt = Date.now();
    await a.page.evaluate(() => {
      // deno-lint-ignore no-window
      window.__toyart!.room.dropConnection();
    });
    await a.page.waitForFunction(
      (wanted) => {
        // deno-lint-ignore no-window
        const state = window.__toyart!.room.state();
        return state.status === "connected" && state.playerId === wanted.playerId &&
          state.roomId === wanted.roomId;
      },
      { playerId: before.playerId, roomId: before.roomId },
      { timeout: RESUME_HANG_GUARD_MS },
    );
    checkTimingBudget({
      name: "rooms: resume after dropConnection()",
      measuredMs: Date.now() - droppedAt,
      limitMs: RESUME_BUDGET_MS,
      detail: "same playerId and roomId, status connected",
    });
    await checkNetworkPanel(a.page);
    assertEquals(a.consoleErrors, []);
    assertEquals(b.consoleErrors, []);
  } finally {
    await a.context.close(); // b's page lives in the same context
  }
}

/**
 * Opens a rooms page whose `/ws` answers every Hello with `refused`; resolves with the text of the
 * `versionMismatch` Screen once it shows a Reload button and the Room is closed.
 */
async function refusedVersionScreen(
  browser: Browser,
  host: DevHost,
  refused: Uint8Array,
): Promise<string> {
  const tab = await openRoomsPage(browser, `${host.origin}/?${ROOMS_QUERY}#tab-guest`, {
    ready: false,
    setup: (context) =>
      context.routeWebSocket("**/ws", (socket) => {
        socket.onMessage(() => socket.send(Buffer.from(refused)));
      }),
  });
  try {
    const screen = tab.page.locator('[data-toy-screen="engine.net.versionMismatch"]');
    await screen.waitFor({ timeout: 60_000 });
    assert(await screen.locator('[data-toy-action="reload"]').isVisible(), "a Reload button");
    const state = await roomState(tab.page);
    assertEquals(state.status, "closed");
    return await screen.innerText();
  } finally {
    await tab.context.close();
  }
}

/** Step 5: a server speaking another protocol version shows the reload Screen. */
async function versionMismatch(browser: Browser, host: DevHost): Promise<void> {
  const refused = encodeMessage({
    type: "Refused",
    data: {
      reason: "versionMismatch",
      code: "TAE8902",
      serverProtocolVersion: PROTOCOL_VERSION + 1,
      message: "the e2e server speaks another version",
      serverEngineVersion: null,
    },
  }).slice();
  const text = await refusedVersionScreen(browser, host, refused);
  assert(!text.includes("Your version"), `a protocol mismatch shows no versions: ${text}`);
}

/**
 * Step 5b (M17 §4.4): a server of another engine release (Refused TAE8978) shows the reload Screen
 * with both engine versions.
 */
async function engineVersionMismatch(browser: Browser, host: DevHost): Promise<void> {
  const serverEngineVersion = "9.9.9-e2e";
  const refused = encodeMessage({
    type: "Refused",
    data: {
      reason: "versionMismatch",
      code: "TAE8978",
      serverProtocolVersion: PROTOCOL_VERSION,
      message: "the e2e server runs another engine release",
      serverEngineVersion,
    },
  }).slice();
  const text = await refusedVersionScreen(browser, host, refused);
  assert(
    text.includes(`Your version: ${ENGINE_VERSION} · Server: ${serverEngineVersion}`),
    `both engine versions on the Screen: ${text}`,
  );
}

/** Step 6: two headless clients over Deno's WebSocket join one Room and receive Snapshots. */
async function headlessClients(host: DevHost): Promise<void> {
  const clients = await Promise.all([0, 1].map(async () => {
    const token = await guestToken(host.origin);
    const client = createRealtimeClient({ serverUrl: host.origin, accessToken: () => token });
    const snapshots = { count: 0 };
    client.on("Snapshot", () => snapshots.count++);
    await client.connect();
    return { client, snapshots };
  }));
  try {
    const first = await clients[0].client.quickJoin("level.headless-e2e");
    const second = await clients[1].client.quickJoin("level.headless-e2e");
    assertEquals(second.info.roomId, first.info.roomId);
    assertNotEquals(second.playerId, first.playerId);
    const deadline = Date.now() + 10_000;
    while (clients.some(({ snapshots }) => snapshots.count < 3) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    for (const { snapshots } of clients) assert(snapshots.count >= 3, `${snapshots.count}`);
  } finally {
    for (const { client } of clients) client.close();
  }
}

Deno.test({
  name: "Rooms: two tabs share a Room and see each other move; reconnect, versions, headless",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const roots = await createTempRoots();
    const vitePort = findFreePort();
    const vite = await startVite(roots.content, vitePort);
    let host: DevHost | null = null;
    let browser: Browser | null = null;
    try {
      host = await startDevHost(roots, `http://localhost:${vitePort}`);
      browser = await launchSwiftShader();
      await twoTabs(browser, host);
      await versionMismatch(browser, host);
      await engineVersionMismatch(browser, host);
      await headlessClients(host);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`${reason}\n--- DevHost output ---\n${host?.log.join("") ?? ""}`);
    } finally {
      await browser?.close();
      await host?.stop();
      await vite.close();
      await roots.remove();
    }
  },
});
