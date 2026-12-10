/**
 * The shared Playwright scenario of `hello.e2e.ts` and `hello.webgpu.e2e.ts` (§12.6 and §14.4 of the
 * M01 contract), driven entirely through `window.__toyart`:
 *
 * 1. open the sandbox with `?renderer=<backend>&automation=1&debug=1&seed=1` and wait until ready;
 * 2. pause, inject the `move` Axis for 60 Ticks and `step(60)`;
 * 3. the toy moved exactly as it does in a headless Game (4 m, bit-identical transform);
 * 4. `__toyart.capture()` and `game.renderer.capture()` both give a non-blank PNG;
 * 5. no error was logged, and the profiler panel (F3) names the backend;
 * 6. the caller's `afterScenario` checks run on the same page (M03: no TAE2013, the zero-recompile
 *    check on WebGPU).
 *
 * Not a test file itself (no `_test`/`.e2e` suffix); `serve_and_test.ts` runs the `*.e2e.ts` files.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { chromium, type LaunchOptions, type Page } from "playwright";
import { type BrowserGame, createGame } from "@toyart/engine"; // also brings the Window.__toyart declaration
import { hello } from "../src/hello_plugin.ts";
import { helloLevel } from "../src/hello_level.ts";

/** Where `serve_and_test.ts` serves the production build. */
export const baseUrl = Deno.env.get("TOYART_E2E_URL") ?? "http://localhost:4173";

/** Shape of `transform` as JSON. */
interface TransformJson {
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly rotation: { readonly x: number; readonly y: number; readonly z: number; w: number };
  readonly scale: { readonly x: number; readonly y: number; readonly z: number };
}

/** The toy's transform after the same 60 injected Ticks in a headless Game (invariant 6). */
async function headlessToyTransform(): Promise<TransformJson> {
  const game = createGame({ headless: true, plugins: [hello], level: helloLevel, seed: 1 });
  await game.start();
  const automation = await game.loadAutomation();
  const [toy] = automation.find({ name: "toy" });
  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 60 });
  game.step(60);
  const transform = automation.get(toy, "transform") as TransformJson;
  game.stop();
  return transform;
}

/**
 * How long the sandbox may take to become ready by default, ms. A hang guard, not a budget (ADR
 * 0130): a slow CI runner took 68.7 s to a second page's first playable Frame while the first page
 * still ran (run 48401134630). The first playable budgets are timed by `checkTimingBudget`.
 */
export const READY_TIMEOUT_MS = 120_000;
/**
 * Poll interval of the ready checks, ms. A timer, not animation frames: on a loaded software-GPU
 * runner a page's animation frames can stall while its timers and sockets still run.
 */
export const READY_POLL_MS = 250;
/** How long the page may take to answer the report of a failed ready wait, ms. */
const READY_REPORT_TIMEOUT_MS = 5_000;

/**
 * Wait until `__toyart.state().ready`. The first page error or console error fails at once with
 * that error (a failed start removes `__toyart`, so waiting would only end in a bare timeout), and a
 * timeout names every console error seen so far and what the page reports then
 * ({@link readinessReport}). `timeoutMs` defaults to {@link READY_TIMEOUT_MS}.
 */
export async function waitUntilReady(
  page: Page,
  consoleErrors: readonly string[],
  timeoutMs: number = READY_TIMEOUT_MS,
): Promise<void> {
  const failed = new Promise<never>((_resolve, reject) => {
    page.on("pageerror", (error) => reject(new Error(`page error before ready: ${error.message}`)));
    page.on("console", (m) => {
      if (m.type() === "error") reject(new Error(`console error before ready: ${m.text()}`));
    });
  });
  // The callback runs in the page, where `window` is the browser window.
  // deno-lint-ignore no-window
  const ready = page.waitForFunction(() => window.__toyart?.state().ready === true, undefined, {
    timeout: timeoutMs,
    polling: READY_POLL_MS,
  });
  try {
    await Promise.race([ready, failed]);
  } catch (error) {
    const seen = consoleErrors.length === 0 ? "none" : consoleErrors.join("\n");
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `The sandbox did not become ready: ${reason}\nPage: ${await readinessReport(page)}\n` +
        `Console errors so far: ${seen}`,
    );
  }
}

/**
 * What a page that did not become ready reports: `__toyart` present, its `state()` (ready, Frame,
 * Tick, fps, first playable Frame, Room status), the page visibility and how long one animation
 * frame took to come (null: none within 2 s). A page that does not answer within 5 s is named so:
 * its main thread is blocked.
 */
export async function readinessReport(page: Page): Promise<string> {
  const report = page.evaluate(async () => {
    // deno-lint-ignore no-window
    const toyart = window.__toyart;
    const state = toyart?.state();
    const start = performance.now();
    const animationFrameMs = await new Promise<number | null>((resolve) => {
      requestAnimationFrame(() => resolve(Math.round(performance.now() - start)));
      setTimeout(() => resolve(null), 2_000);
    });
    return JSON.stringify({
      toyart: toyart !== undefined,
      ready: state?.ready,
      frame: state?.frame,
      tick: state?.tick,
      fps: state?.fps,
      firstPlayableMs: state?.firstPlayableMs,
      room: state?.room.status,
      visibility: document.visibilityState,
      animationFrameMs,
    });
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<string>((resolve) => {
    timer = setTimeout(
      () => resolve(`no answer within ${READY_REPORT_TIMEOUT_MS} ms`),
      READY_REPORT_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([report.catch((error) => `no report: ${error}`), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Run the hello scenario on one backend, then `afterScenario` on the same page. */
export async function runHelloScenario(
  backend: "webgl2" | "webgpu",
  launchOptions: LaunchOptions,
  afterScenario?: (page: Page) => Promise<void>,
): Promise<void> {
  const expected = await headlessToyTransform();
  const browser = await chromium.launch(launchOptions);
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    page.setDefaultTimeout(120_000);
    const consoleErrors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text());
    });
    page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
    await page.goto(`${baseUrl}/?renderer=${backend}&quality=low&automation=1&debug=1&seed=1`);
    await waitUntilReady(page, consoleErrors);

    const result = await page.evaluate(async () => {
      // deno-lint-ignore no-window
      const t = window.__toyart!;
      t.pause();
      const [toy] = t.find({ name: "toy" });
      const before = t.get(toy, "transform") as TransformJson;
      t.input.setAxis("move", { x: 1, y: 0 }, { ticks: 60 });
      const state = t.step(60);
      const after = t.get(toy, "transform") as TransformJson;
      const shot = await t.capture({ width: 640, height: 360 });
      // The exit criterion names game.renderer.capture(); the sandbox exposes `game` on globalThis
      // wherever window.__toyart exists.
      const game = (globalThis as unknown as { game: BrowserGame }).game;
      const blob = await game.renderer.capture({ width: 640, height: 360 });
      return {
        before,
        after,
        state,
        stats: shot.stats,
        size: { width: shot.width, height: shot.height },
        png: shot.dataUrl.slice(0, 22),
        blob: { type: blob.type, size: blob.size },
        errors: t.errors(),
      };
    });

    assertAlmostEquals(result.after.position.x - result.before.position.x, 4, 1e-6);
    assertEquals(result.after, expected, "the browser toy moves exactly as the headless one");
    assertEquals(result.state.backend, backend);
    assertEquals(result.state.paused, true);
    assertEquals(result.size, { width: 640, height: 360 });
    assertEquals(result.png, "data:image/png;base64,");
    assertEquals(result.blob.type, "image/png");
    assert(result.blob.size > 1000, `tiny PNG: ${result.blob.size} bytes`);
    assert(
      result.stats.distinctColors > 16 && result.stats.lumaStdDev > 2,
      `blank capture: ${JSON.stringify(result.stats)}`,
    );
    assertEquals(result.errors.filter((e) => e.level === "error"), []);
    // M22 §12.2: F3 opens the profiler panel in the Tool Dock (it starts closed).
    await page.keyboard.press("F3");
    await page.waitForSelector("[data-toyart-overlay-backend]");
    const overlayBackend = await page.textContent("[data-toyart-overlay-backend]");
    const label = backend === "webgpu" ? "WebGPU" : "WebGL2";
    assert(overlayBackend?.includes(label), `overlay backend label: ${overlayBackend}`);
    assertEquals(consoleErrors, []);
    await afterScenario?.(page);
  } finally {
    await browser.close();
  }
}
