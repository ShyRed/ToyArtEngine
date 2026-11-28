/**
 * Support for `assets.e2e.ts` (M04 §17.4): the sandbox Vite dev server, the hot reload Level file,
 * a readiness wait that tolerates the assets demo's intended errors, and `toyart.assets()` reads.
 * Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import type { Page } from "playwright";
import { createServer, type ViteDevServer } from "vite";

/** Port of the dev server the assets e2e test starts (the preview servers use 4173 and 4174). */
export const DEV_SERVER_PORT = 5185;

/** The two intended problems of the missing pedestal Asset: unknown ID (registry), placeholder (render). */
export const EXPECTED_CODES: readonly string[] = ["TAE7001", "TAE7004"];

/** A console error the missing pedestal Asset causes on purpose. */
export const EXPECTED_CONSOLE_ERROR = /(TAE7001|TAE7004) .*"mesh\.prop-new"/;

const SANDBOX_DIR = new URL("../", import.meta.url);

/** The local path of a file: URL ("/D:/repo/" becomes "D:/repo/" on Windows). */
function localPath(url: URL): string {
  return decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:)/, "$1");
}

/** The sandbox dev server (the sandbox's own vite.config.ts, content plugin included). */
export async function startDevServer(): Promise<ViteDevServer> {
  const server = await createServer({
    configFile: localPath(new URL("vite.config.ts", SANDBOX_DIR)),
    root: localPath(SANDBOX_DIR),
    server: { port: DEV_SERVER_PORT, strictPort: true },
    configLoader: "native", // Deno imports vite.config.ts itself, resolving @toyart/engine/vite
    clearScreen: false,
    logLevel: "warn",
  });
  await server.listen();
  return server;
}

/** The hot reload Level file (git-ignored by `e2e-*.level.json`). */
export const HOT_LEVEL_FILE = new URL("../content/levels/e2e-hot.level.json", import.meta.url);

/** `level.e2e-hot` with `crate-a` at `crateX` (a plain mesh, so physics never rebuilds a body). */
export function hotLevel(crateX: number): string {
  const box = (size: { x: number; y: number; z: number }) => ({
    shape: "roundedBox",
    size,
    color: "light-wood",
    family: "wood",
  });
  const level = {
    type: "level",
    formatVersion: 2,
    id: "level.e2e-hot",
    name: "e2eHot",
    settings: { perspective: "full3d", style: "diorama" },
    componentVersions: { camera: 1, mesh: 1, transform: 1 },
    entities: [
      {
        id: "floor",
        transform: { position: { x: 0, y: -0.25, z: 0 } },
        mesh: box({ x: 12, y: 0.5, z: 8 }),
      },
      {
        id: "crate-a",
        transform: { position: { x: crateX, y: 0.3, z: 0 } },
        mesh: box({ x: 0.8, y: 0.6, z: 0.6 }),
      },
      { id: "camera", camera: {} },
    ],
  };
  return JSON.stringify(level, null, 2) + "\n";
}

/**
 * Wait until `__toyart.state().ready`; an unexpected console error fails at once (the pedestal's
 * intended TAE7001/TAE7004 do not).
 */
export async function waitUntilReady(page: Page, consoleErrors: readonly string[]): Promise<void> {
  const failed = new Promise<never>((_resolve, reject) => {
    page.on("pageerror", (error) => reject(new Error(`page error before ready: ${error.message}`)));
    page.on("console", (m) => {
      if (m.type() === "error" && !EXPECTED_CONSOLE_ERROR.test(m.text())) {
        reject(new Error(`console error before ready: ${m.text()}`));
      }
    });
  });
  // deno-lint-ignore no-window
  const ready = page.waitForFunction(() => window.__toyart?.state().ready === true);
  try {
    await Promise.race([ready, failed]);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `The sandbox did not become ready: ${reason}; console errors: ${consoleErrors}`,
    );
  }
}

/** `toyart.assets()` as id -> ref count. */
export async function refCounts(page: Page): Promise<Record<string, number>> {
  const rows = await page.evaluate(() =>
    // deno-lint-ignore no-window
    window.toyart!.assets().map((a) => [a.id, a.refs] as const)
  );
  return Object.fromEntries(rows);
}

/** Wait until every id in `ids` is `ready` in `toyart.assets()`. */
export async function waitForReady(page: Page, ids: readonly string[]): Promise<void> {
  await page.waitForFunction((wanted) => {
    // deno-lint-ignore no-window
    const rows = window.toyart!.assets();
    return wanted.every((id) => rows.some((row) => row.id === id && row.status === "ready"));
  }, ids);
}

/** `toyart.inspect("crate-a").transform.position.x`, or NaN when the Entity is not alive. */
export function crateX(page: Page): Promise<number> {
  return page.evaluate(() => {
    // deno-lint-ignore no-window
    const crate = window.toyart!.inspect("crate-a") as
      | { transform: { position: { x: number } } }
      | null;
    return crate === null ? Number.NaN : crate.transform.position.x;
  });
}
