/**
 * The DevHost end to end (M06 contract §16.3, own CI shard `server`; SRV-03, DEV-07, SEC-09,
 * A11Y-11, SRV-31): a temp copy of the sandbox content root, the sandbox Vite dev server watching
 * it on a free port (started here), and the DevHost (`dotnet run -c Debug`, Development, free port,
 * temp database and data root, `Dev:ViteUrl` pointing at that Vite server). Then:
 *
 * 1. The sandbox loads through the server URL; the console shows Vite's "connected" message (the
 *    HMR socket runs through the dev proxy, on the server's origin); editing the watched Level file
 *    reaches the page as `toyart:content-changed` (`lastHotReload()` names it, no page reload).
 * 2. `index.html` carries CSP, `X-Content-Type-Options` and `Referrer-Policy`; no
 *    `securitypolicyviolation` event fires while the sandbox runs for 3 s.
 * 3. A11Y-11: context A signs in as a guest (`__toyart.netAuth("guest")`), upgrades to a registered
 *    Account, turns reduce motion on (`__toyart.updateSettings`) and waits until the upload is
 *    done; context B (fresh storage) signs in with `netAuth("login", …)`, reloads, and sees
 *    `settingsSource === "account"`, `appliedBeforeFirstFrame === true` and reduce motion on the
 *    Overlay root at its first observed Frame.
 * 4. Saving the Level through the Project API (`PUT` with `If-Match`) rewrites the file in the temp
 *    content copy, and the running page reloads it.
 *
 * Needs the .NET SDK (`global.json`) besides Playwright's Chromium.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Browser, Page } from "playwright";
import { findFreePort, securityHeaderProblems } from "../../../tools/server/smoke_checks.ts";
import { crateX } from "./assets_page.ts";
import { waitUntilReady } from "./hello_scenario.ts";
import { launchSwiftShader } from "./sandbox_page.ts";
import {
  createTempRoots,
  type DevHost,
  guestToken,
  saveLevelThroughApi,
  SERVER_LEVEL_ID,
  serverLevel,
  startDevHost,
  startVite,
} from "./server_harness.ts";

const VIEWPORT = { width: 480, height: 270 } as const;
const QUERY = "quality=low&renderer=webgl2";

/** `__toyart.net()` (M06 §13.3). */
interface NetSnapshot {
  readonly serverUrl: string;
  readonly account: { readonly id: string; readonly guest: boolean } | null;
  readonly settingsSource: "local" | "account";
  readonly appliedBeforeFirstFrame: boolean;
  readonly pendingSettingsUpload: boolean;
}

/** The M06 additions to `window.__toyart` this test drives (additive to ToyArtAutomation v1). */
interface NetAutomation {
  net(): NetSnapshot | null;
  netAuth(
    method: "guest" | "register" | "login" | "upgrade" | "logout",
    args?: Record<string, string>,
  ): Promise<unknown>;
  updateSettings(patch: Record<string, unknown>): void;
}

/**
 * Collected before any page script runs: `securitypolicyviolation` events and the Overlay root's
 * `data-toy-reduce-motion` at the first animation frame in which `__toyart.state().frame >= 1`.
 */
const PAGE_PROBES = `
  globalThis.__cspViolations = [];
  document.addEventListener("securitypolicyviolation", (event) => {
    globalThis.__cspViolations.push(event.violatedDirective + " " + event.blockedURI);
  });
  const sample = () => {
    const frame = globalThis.__toyart?.state?.().frame ?? 0;
    if (frame >= 1) {
      const root = document.querySelector("[data-toy-reduce-motion]");
      globalThis.__reduceMotionAtFirstFrame = root?.getAttribute("data-toy-reduce-motion") ?? null;
      return;
    }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
`;

/** A page with the probes installed and its console collected. */
async function openPage(browser: Browser, url: string) {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  await context.addInitScript({ content: PAGE_PROBES });
  const page = await context.newPage();
  page.setDefaultTimeout(120_000);
  const consoleErrors: string[] = [];
  const consoleLines: string[] = [];
  page.on("console", (m) => {
    consoleLines.push(m.text());
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
  const sockets: string[] = [];
  page.on("websocket", (socket) => sockets.push(socket.url()));
  await page.goto(url);
  await waitUntilReady(page, consoleErrors);
  return { context, page, consoleErrors, consoleLines, sockets };
}

/** `__toyart` with the M06 additions. */
function net(page: Page): Promise<NetSnapshot | null> {
  return page.evaluate(() => (globalThis as unknown as { __toyart: NetAutomation }).__toyart.net());
}

/** `__toyart.netAuth(method, args)`. */
async function netAuth(page: Page, method: string, args?: Record<string, string>): Promise<void> {
  await page.evaluate(
    ([m, a]) =>
      (globalThis as unknown as { __toyart: NetAutomation }).__toyart.netAuth(
        m as "guest",
        a as Record<string, string> | undefined,
      ),
    [method, args] as const,
  );
}

/** Waits until `lastHotReload()` names the server Level with `crate-a` at `x`. */
async function waitForCrate(page: Page, x: number): Promise<void> {
  await page.waitForFunction(
    (wanted) => {
      // deno-lint-ignore no-window
      const crate = window.toyart!.inspect("crate-a") as
        | { transform: { position: { x: number } } }
        | null;
      return crate?.transform.position.x === wanted;
    },
    x,
    { timeout: 20_000 },
  );
  // deno-lint-ignore no-window
  const reload = await page.evaluate(() => window.toyart!.lastHotReload());
  assertEquals(reload?.assetId, SERVER_LEVEL_ID, "toyart:content-changed reached the page");
}

/** Steps 1, 2 and 4 on one page of the server Level. */
async function proxyHeadersAndSaves(browser: Browser, host: DevHost, levelFile: string) {
  const { context, page, consoleErrors, consoleLines, sockets } = await openPage(
    browser,
    `${host.origin}/?level=${SERVER_LEVEL_ID}&${QUERY}`,
  );
  try {
    // 1. HMR through the proxy, and a content edit on disk.
    const deadline = Date.now() + 15_000;
    while (
      !consoleLines.some((line) => line.includes("[vite] connected")) && Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert(consoleLines.some((l) => l.includes("[vite] connected")), consoleLines.join("\n"));
    const origin = host.origin.replace(/^http/, "ws");
    assert(sockets.some((url) => url.startsWith(origin)), `HMR sockets: ${sockets}`);
    assertEquals(await crateX(page), 0);
    const loadId = await page.evaluate(() => (globalThis as { __loadId?: string }).__loadId);
    await Deno.writeTextFile(levelFile, JSON.stringify(serverLevel(1), null, 2) + "\n");
    await waitForCrate(page, 1);

    // 2. Security headers, and no CSP violation while the sandbox runs for 3 s.
    const index = await fetch(`${host.origin}/`, { headers: { accept: "text/html" } });
    await index.body?.cancel();
    assertEquals(securityHeaderProblems(index.headers), []);
    await page.waitForTimeout(3_000);
    const violations = await page.evaluate(() =>
      (globalThis as { __cspViolations?: string[] }).__cspViolations ?? []
    );
    assertEquals(violations, []);

    // 4. A Level saved through the API lands in the content copy and reloads in the page.
    await saveLevelThroughApi(host.origin, await guestToken(host.origin), serverLevel(2));
    const saved = JSON.parse(await Deno.readTextFile(levelFile)) as ReturnType<typeof serverLevel>;
    const entities = saved.entities as { id: string; transform?: { position: { x: number } } }[];
    assertEquals(entities.find((e) => e.id === "crate-a")?.transform?.position.x, 2);
    await waitForCrate(page, 2);
    assertEquals(
      await page.evaluate(() => (globalThis as { __loadId?: string }).__loadId),
      loadId,
      "the page did not reload",
    );
    assertEquals(consoleErrors, []);
  } finally {
    await context.close();
  }
}

/** Step 3 (A11Y-11): settings set in context A apply in context B before its first Frame. */
async function settingsFollowTheAccount(browser: Browser, host: DevHost) {
  const username = `e2e${Date.now().toString(36)}`;
  const password = `pw-${crypto.randomUUID()}`;
  const url = `${host.origin}/?level=hello&${QUERY}`;
  const a = await openPage(browser, url);
  try {
    await netAuth(a.page, "guest");
    await netAuth(a.page, "upgrade", { username, password });
    await a.page.evaluate(() =>
      (globalThis as unknown as { __toyart: NetAutomation }).__toyart.updateSettings({
        accessibility: { reduceMotion: "on" },
      })
    );
    await a.page.waitForFunction(() =>
      (globalThis as unknown as { __toyart: NetAutomation }).__toyart.net()
        ?.pendingSettingsUpload === false
    );
  } finally {
    await a.context.close();
  }
  const b = await openPage(browser, url);
  try {
    await netAuth(b.page, "login", { username, password });
    await b.page.reload();
    await waitUntilReady(b.page, b.consoleErrors);
    const snapshot = await net(b.page);
    assertEquals(snapshot?.settingsSource, "account");
    assertEquals(snapshot?.appliedBeforeFirstFrame, true);
    await b.page.waitForFunction(() =>
      (globalThis as { __reduceMotionAtFirstFrame?: string | null }).__reduceMotionAtFirstFrame !==
        undefined
    );
    const atFirstFrame = await b.page.evaluate(() =>
      (globalThis as { __reduceMotionAtFirstFrame?: string | null }).__reduceMotionAtFirstFrame
    );
    assertEquals(atFirstFrame, "true", "reduce motion was on at the first Frame");
    assertEquals(b.consoleErrors, []);
  } finally {
    await b.context.close();
  }
}

Deno.test({
  name: "the DevHost serves the sandbox through its dev proxy, with headers, accounts and saves",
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
      await proxyHeadersAndSaves(browser, host, roots.levelFile);
      await settingsFollowTheAccount(browser, host);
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
