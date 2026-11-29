/**
 * The sandbox Vite dev server with app-local `.tsx` (M05 contract §14, §19.3; shard `ui`): starts
 * `vite` in dev mode, opens the page, opens pause and the Preact Controls Screen with the keyboard
 * (which loads `src/ui/rebinding_screen.tsx` through the dev transform), and fails when the server
 * log says "Failed to run dependency scan" (the optimizer needs Preact as its JSX import source
 * too, or pre-bundling silently stops for the whole dev server).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { waitUntilReady } from "./hello_scenario.ts";
import { launchSwiftShader } from "./sandbox_page.ts";
import { tap, waitForScreens } from "./ui_page.ts";

/** A port away from `deno task dev` (5173) and the preview servers (4173, 4174). */
const DEV_PORT = 5193;
const DEV_URL = `http://localhost:${DEV_PORT}`;
const SCAN_FAILURE = "Failed to run dependency scan";

/** Collects a child stream as text. */
async function collect(stream: ReadableStream<Uint8Array>, into: string[]): Promise<void> {
  const decoder = new TextDecoder();
  for await (const chunk of stream) into.push(decoder.decode(chunk, { stream: true }));
}

/** Polls the dev server until it answers. */
async function waitForServer(log: string[]): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(DEV_URL);
      await response.body?.cancel();
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`the dev server did not answer on ${DEV_URL}:\n${log.join("")}`);
}

Deno.test({
  name: "the dev server pre-bundles with app-local .tsx and serves the Preact Controls Screen",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const server = new Deno.Command(Deno.execPath(), {
      args: [
        "run",
        "-A",
        "npm:vite",
        "--configLoader",
        "native",
        "--port",
        String(DEV_PORT),
        "--strictPort",
      ],
      cwd: new URL("../", import.meta.url),
      stdin: "null",
      stdout: "piped",
      stderr: "piped",
    }).spawn();
    const log: string[] = [];
    const reading = Promise.all([collect(server.stdout, log), collect(server.stderr, log)]);
    const browser = await launchSwiftShader();
    try {
      await waitForServer(log);
      const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
      page.setDefaultTimeout(120_000);
      const consoleErrors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") consoleErrors.push(m.text());
      });
      page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
      const tsx: number[] = [];
      page.on("response", (response) => {
        if (response.url().includes("rebinding_screen.tsx")) tsx.push(response.status());
      });
      await page.goto(`${DEV_URL}/?level=hello&quality=low&renderer=webgl2`);
      await waitUntilReady(page, consoleErrors);
      await tap(page, "Escape");
      await waitForScreens(page, ["pause"]);
      await tap(page, "ArrowDown");
      await tap(page, "Enter");
      await waitForScreens(page, ["pause", "controls"]);
      assertEquals(tsx, [200], "the Controls Screen module was served once");
      assert(await page.locator("#rebind-jump-keyboardMouse").isVisible(), "Preact rendered it");
      assertEquals(consoleErrors, []);
      const text = log.join("");
      assert(!text.includes(SCAN_FAILURE), `the dependency scan failed:\n${text}`);
    } finally {
      await browser.close();
      try {
        server.kill("SIGTERM");
      } catch {
        // already exited
      }
      await server.status;
      await reading.catch(() => {});
    }
  },
});
