/**
 * Authority end to end (M10 contract §16.1 rows 6 and 8, §16.3; own CI shard `authority`): one
 * DevHost in Development on a temp copy of the sandbox content (with the sandbox Vite dev server,
 * as `rooms.e2e.ts` starts them) and a fixed signing key, so sessions outlive a restart. Then:
 *
 * 1. Invite link: page A (a tab-scoped guest) opens `level.net-yard` and quick joins a Room;
 *    `__toyart.room.inviteLink()` is `<origin>/#join=CODE`. Page B (another browser context, so a
 *    guest of its own) opens exactly that link: it starts on the sandbox's default Level, joins the
 *    Room by code, loads the Room's Level (`RoomJoined` for another Level) and removes `join=` from
 *    its address.
 * 2. Ownership race: both pages request `crate-a` at once; exactly one is granted, and both pages
 *    then see that Player as the Owner.
 * 3. The Owner moves the crate (the other page sees it move), both Players move, both save
 *    (`saveNow`: the Player save and the Game World).
 * 4. Restart: the DevHost stops and starts again on the same address and database. Both pages
 *    reconnect, quick join the yard again, the crate stands where it was moved (`persist`) and each
 *    Player Character where it was saved (the server's spawn from the Player save).
 * 5. Level change: the host calls `changeLevel("level.assets-demo")`; both pages show the
 *    `waitingForPlayers` Screen, load the Level, and play there after `LevelStart`.
 *
 * Needs the .NET SDK (`global.json`) besides Playwright's Chromium.
 *
 * @module
 */

import { assert, assertEquals, assertNotEquals } from "@std/assert";
import type { Browser, BrowserContext } from "playwright";
import { findFreePort } from "../../../tools/server/smoke_checks.ts";
import { type NetTrace, traceNet, traceSocketCloses } from "./net_trace.ts";
import { launchSwiftShader } from "./sandbox_page.ts";
import { createTempRoots, type DevHost, startDevHost, startVite } from "./server_harness.ts";
import type { RoomAutomationState } from "@toyart/engine";
import { openRoomsPage, type RoomsPage, roomState, waitForRoom } from "./rooms_page.ts";
import {
  describeAuthority,
  loadedLevel,
  moveEntity,
  near,
  ownPosition,
  type Position,
  reconnectNow,
  sawWaitingScreen,
  teleportOwnTo,
  waitForPosition,
  watchWaitingScreen,
} from "./authority_page.ts";

const YARD = "level.net-yard";
const YARD_QUERY = `level=${YARD}&quality=low&renderer=webgl2`;
const NEXT_LEVEL = "level.assets-demo";
const CRATE = "crate-a";
/** Where the crate's Owner puts it (1.4 m from its Level position, inside the yard). */
const CRATE_TARGET: Position = { x: 0, y: 0.3, z: -1 };
/**
 * Where the Players stand when they save: more than `TELEPORT_HINT_DISTANCE_M` (5 m) from both
 * spawn points (-3, ±1), so the teleport reaches the server as one, and clear of the crates and the
 * patrol bot.
 */
const SAVED_A: Position = { x: 2, y: 0.6, z: -4 };
const SAVED_B: Position = { x: 4, y: 0.6, z: 3 };

/** A random 32-byte base64 signing key: tokens stay valid across the restart. */
function signingKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes));
}

/**
 * Console errors other than the network failures a restart causes on purpose and the assets
 * demo's placeholder pedestal (`mesh.prop-new` is missing by design, TAE7001 and TAE7004).
 */
function unexpected(errors: readonly string[]): string[] {
  return errors.filter((text) =>
    !/WebSocket|ERR_CONNECTION_REFUSED|Failed to load resource|TAE8101|net::|mesh.prop-new/.test(
      text,
    )
  );
}

/** Realtime traces of every page this test opens, printed when it fails. */
const traces: NetTrace[] = [];
/** Every Room page this test opened, in order ("page 1" is A): its state is printed on failure. */
const opened: RoomsPage[] = [];

/** Traces the context's pages, then mocks its Vite client socket ({@link quietViteClient}). */
async function setupPage(context: BrowserContext): Promise<void> {
  context.on("page", (page) => traces.push(traceNet(page, `page ${traces.length + 1}`)));
  await traceSocketCloses(context);
  await quietViteClient(context);
}

/**
 * The Vite client's HMR socket (`/?token=…`, proxied through the DevHost); never the realtime
 * `/ws` socket.
 */
const VITE_CLIENT_SOCKET = /\/\?token=/;

/**
 * Mocks the Vite client's HMR socket as an open socket that never closes: otherwise the client sees
 * it drop at the restart, polls, and reloads the page once the DevHost answers again, which would
 * end the test's Room.
 *
 * The URL is a RegExp, not a predicate: Playwright evaluates a predicate in the test process, so
 * it intercepts every socket of the context and relays each realtime message through this Deno
 * process. On a busy CI runner that relay delivered Snapshots in bursts of several seconds, which
 * looked like a stalled page to the replication backlog cap.
 */
function quietViteClient(context: BrowserContext): Promise<void> {
  return context.routeWebSocket(VITE_CLIENT_SOCKET, () => {});
}

/** Runs `script` in the page (a `__toyart.room` call) and returns its result. */
function room<T>(page: RoomsPage, script: string): Promise<T> {
  return page.page.evaluate(script) as Promise<T>;
}

/** {@link room}, but a rejection names the page and its Player, as the server log does. */
async function roomOf<T>(page: RoomsPage, script: string): Promise<T> {
  try {
    return await room<T>(page, script);
  } catch (error) {
    const state = await roomState(page.page).catch(() => null);
    const label = `page ${opened.indexOf(page) + 1} (Player ${state?.playerId ?? "?"})`;
    throw new Error(`${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** The state of every opened page, one line each, for a failure report. */
async function describePages(): Promise<string> {
  const lines = await Promise.all(
    opened.map(async (page, index) =>
      `page ${index + 1}: ${await describeAuthority(page.page, CRATE)}`
    ),
  );
  return `--- page state ---\n${lines.join("\n")}`;
}

/** Waits until both pages agree that `owner` owns the crate. */
async function waitForOwner(pages: readonly RoomsPage[], owner: number): Promise<void> {
  for (const { page } of pages) {
    await page.waitForFunction(
      ({ uid, wanted }) => {
        // deno-lint-ignore no-window
        return window.__toyart?.room.ownerOf(uid) === wanted;
      },
      { uid: CRATE, wanted: owner },
      { timeout: 10_000 },
    );
  }
}

/** Steps 1–3; returns the pages. */
async function joinRaceAndSave(browser: Browser, host: DevHost): Promise<[RoomsPage, RoomsPage]> {
  const a = await openRoomsPage(browser, `${host.origin}/?${YARD_QUERY}#tab-guest`, {
    setup: setupPage,
  });
  opened.push(a);
  const stateA = await waitForRoom(a.page, 60_000);
  // 1. The invite link joins the Room from another Level and leaves no join= behind.
  const link = await room<string | null>(a, "window.__toyart.room.inviteLink()");
  assertEquals(link, `${host.origin}/#join=${stateA.joinCode}`);
  const b = await openRoomsPage(browser, link!, { setup: setupPage });
  opened.push(b);
  const stateB = await waitForRoom(b.page, 60_000);
  assertEquals(stateB.roomId, stateA.roomId, "the invite link joins A's Room");
  assertNotEquals(stateB.playerId, stateA.playerId);
  await b.page.waitForFunction(
    () =>
      (globalThis as unknown as {
        game: { world: { resource(n: "level"): { currentId: string } } };
      })
        .game.world.resource("level").currentId === "level.net-yard",
    undefined,
    { timeout: 60_000 },
  );
  assert(!b.page.url().includes("join="), `join= is removed: ${b.page.url()}`);

  // 2. Both pages bind the crate, then race for it: exactly one wins.
  for (const page of [a, b]) {
    await page.page.waitForFunction(
      // deno-lint-ignore no-window
      (uid) => window.__toyart?.room.ownerOf(uid) !== null,
      CRATE,
      { timeout: 20_000 },
    );
  }
  const request = `window.__toyart.room.requestOwnership(${JSON.stringify(CRATE)})`;
  const grants = await Promise.all([roomOf<boolean>(a, request), roomOf<boolean>(b, request)]);
  assertEquals(grants.filter((granted) => granted).length, 1, `grants ${JSON.stringify(grants)}`);
  const [winner, other] = grants[0] ? [a, b] : [b, a];
  const winnerId = grants[0] ? stateA.playerId! : stateB.playerId!;
  await waitForOwner([a, b], winnerId);

  // 3. The Owner moves the crate; both Players move and save.
  await moveEntity(winner.page, CRATE, CRATE_TARGET);
  await waitForPosition(other.page, CRATE, CRATE_TARGET, 0.3);
  await teleportOwnTo(a.page, SAVED_A);
  await teleportOwnTo(b.page, SAVED_B);
  await a.page.waitForTimeout(1_000); // owned updates reach the server
  await room(a, "window.game.room.saveNow()");
  await room(b, "window.game.room.saveNow()");
  return [a, b];
}

/**
 * Waits until `page` is connected to a Room other than `before`: Rooms do not survive a restart, so
 * a page that still names the old Room has not noticed the restart yet (its state is stale).
 */
async function waitForNewRoom(page: RoomsPage, before: string): Promise<RoomAutomationState> {
  await page.page.waitForFunction(
    (old) => {
      // deno-lint-ignore no-window
      const state = window.__toyart?.room.state();
      return state?.status === "connected" && state.roomId !== null && state.roomId !== old &&
        state.playerId !== null;
    },
    before,
    { timeout: 120_000 },
  ).catch(async (error) => {
    const seen = JSON.stringify(await roomState(page.page));
    throw new Error(`${error instanceof Error ? error.message : error}; the page shows ${seen}`);
  });
  return await roomState(page.page);
}

/** Step 4: after the restart both pages are back in one Room, with the saved state. */
async function checkRestart(a: RoomsPage, b: RoomsPage, before: string): Promise<void> {
  for (const page of [a, b]) await reconnectNow(page.page);
  const stateA = await waitForNewRoom(a, before);
  const stateB = await waitForNewRoom(b, before);
  assertEquals(stateB.roomId, stateA.roomId, "both quick join the yard's new Room");
  for (const page of [a, b]) {
    assertEquals(await loadedLevel(page.page), YARD);
    await waitForPosition(page.page, CRATE, CRATE_TARGET, 0.4); // persist: true
  }
  for (const [page, saved] of [[a, SAVED_A], [b, SAVED_B]] as const) {
    const deadline = Date.now() + 10_000;
    let position = await ownPosition(page.page);
    while (!near(position, saved, 0.5) && Date.now() < deadline) {
      await page.page.waitForTimeout(100);
      position = await ownPosition(page.page);
    }
    assert(near(position, saved, 0.5), `${JSON.stringify(position)} is the saved position`);
  }
}

/** Step 5: the host changes the Level; both pages follow after the ready check. */
async function changeLevel(a: RoomsPage, b: RoomsPage): Promise<void> {
  const hostPage = (await room<boolean>(a, "window.game.room.isHost")) ? a : b;
  assert(await room<boolean>(hostPage, "window.game.room.isHost"), "one page is the host");
  for (const page of [a, b]) await watchWaitingScreen(page.page);
  await room(hostPage, `window.__toyart.room.changeLevel(${JSON.stringify(NEXT_LEVEL)})`);
  for (const page of [a, b]) {
    await page.page.waitForFunction(
      (level) => {
        // deno-lint-ignore no-window
        const toyart = window.__toyart!;
        const game = (globalThis as unknown as {
          game: { room: { info: { level: string } | null } };
        }).game;
        return game?.room?.info?.level === level && toyart.room.levelFlow().phase === "idle" &&
          toyart.room.worldId() === level;
      },
      NEXT_LEVEL,
      { timeout: 60_000 },
    ).catch(async (error) => {
      const seen = await page.page.evaluate(() => {
        // deno-lint-ignore no-window
        const toyart = window.__toyart;
        const game = (globalThis as unknown as { game?: { room?: { info?: unknown } } }).game;
        return JSON.stringify({
          info: game?.room?.info ?? null,
          flow: toyart?.room.levelFlow(),
          worldId: toyart?.room.worldId(),
          state: toyart?.room.state(),
        });
      });
      throw new Error(`${error instanceof Error ? error.message : error}; the page shows ${seen}`);
    });
    assertEquals(await loadedLevel(page.page), NEXT_LEVEL);
    assert(await sawWaitingScreen(page.page), "the waitingForPlayers Screen showed");
  }
  assertEquals((await roomState(a.page)).roomId, (await roomState(b.page)).roomId);
}

Deno.test({
  name: "Authority: invite link, ownership race, restart with saves, server Level change",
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
    let pages: RoomsPage[] = [];
    try {
      host = await startDevHost(roots, viteUrl, env);
      browser = await launchSwiftShader();
      pages = await joinRaceAndSave(browser, host);
      const [a, b] = pages;
      const before = (await roomState(a.page)).roomId!;
      await host.stop();
      logs.push(...host.log); // after stop(): the graceful shutdown's output too
      host = await startDevHost(roots, viteUrl, env, host.origin);
      await checkRestart(a, b, before);
      await changeLevel(a, b);
      assertEquals(unexpected(a.consoleErrors), []);
      assertEquals(unexpected(b.consoleErrors), []);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const output = [...logs, "--- after the restart ---\n", ...(host?.log ?? [])].join("");
      const trace = traces.map((entry) => entry.summary()).join("\n");
      const states = await describePages();
      throw new Error(`${reason}\n${states}\n${trace}\n--- DevHost output ---\n${output}`);
    } finally {
      for (const page of pages) await page.context.close().catch(() => {});
      await browser?.close();
      await host?.stop();
      await vite.close();
      await roots.remove();
    }
  },
});
