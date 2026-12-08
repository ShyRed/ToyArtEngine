/**
 * QA-12 cross-browser e2e (M18 contract §17), run by the `firefox`, `webkit` and `webgl2` CI
 * shards in the browser `TOYART_E2E_BROWSER` names (`e2e_browser.ts`):
 *
 * 1. sandbox `hello` draws at least 60 Frames without console errors and reports a backend;
 * 2. the platformer course moves the Player Character by keyboard and Space makes it jump;
 * 3. Escape opens the pause Screen, Controls opens on top, and text size 200 % applies
 *    (`--toy-text-scale` on the Overlay);
 * 4. `assetsDemo` loads its KTX2 texture and draws the skinned wind-up toy;
 * 5. the demo draws its first Frame.
 *
 * With `TOYART_E2E_FORCE_WEBGL2=1` every page gets `?renderer=webgl2` and each case asserts the
 * backend is `webgl2`. When Firefox or WebKit cannot create any WebGL2 context on the runner
 * (§0.1), the page logs the engine's TAE2001 error and the run fails, unless
 * `TOYART_E2E_ALLOW_NO_WEBGL` lists the browser (a recorded decision, with the open issue on the
 * milestone page): then it logs the open issue and reports the five cases as ignored steps.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Browser, Page } from "playwright";
import {
  currentE2eBrowser,
  launchE2eBrowser,
  noWebglAllowedForRun,
  webgl2Forced,
  withRenderer,
} from "./e2e_browser.ts";
import {
  type AutomationPage,
  automationState,
  DEMO_URL,
  openAutomationPage,
  SANDBOX_URL,
  unexpectedErrors,
  waitFrames,
} from "./perf_page.ts";
import { EXPECTED_CONSOLE_ERROR } from "./assets_page.ts";
import { describeMainThread, startMainThreadLog } from "./main_thread_log.ts";
import { waitTicks } from "./simulation_waits.ts";

/** The five cases, in order (also the names of the steps a recorded TAE2001 skips). */
const CASES = [
  "hello draws 60 Frames and reports a backend",
  "the platformer course moves and jumps by keyboard",
  "pause and Controls open; text size 200 % applies",
  "assetsDemo loads its KTX2 texture and the skinned toy",
  "the demo draws its first Frame",
] as const;

const browserName = currentE2eBrowser();
const forced = webgl2Forced();

/** The sandbox page `query` (with `renderer=webgl2` when forced). */
function sandboxUrl(query: string): string {
  return `${SANDBOX_URL}/?${withRenderer(query, forced)}`;
}

/** The backend check of every case. */
function assertBackend(backend: string): void {
  if (forced) assertEquals(backend, "webgl2", "TOYART_E2E_FORCE_WEBGL2=1 forces WebGL2");
  else assert(backend === "webgpu" || backend === "webgl2", `backend ${backend}`);
}

/**
 * When the browser could not create a renderer at all (the page logs TAE2001; the sandbox logs a
 * failed start and draws no error text), the page's console lines, which hold the browser's own
 * reason; null when the page became ready.
 */
async function noRendererConsole(browser: Browser): Promise<string[] | null> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    // Neither outcome within the wait is a hang: report what the page logged, not a timeout alone.
    const messages: string[] = [];
    page.on("console", (m) => messages.push(`${m.type()}: ${m.text()}`));
    page.on("pageerror", (error) => messages.push(`pageerror: ${error.message}`));
    // Listening before the navigation: the failed start can be logged before `goto` returns.
    // The losers of the race reject when the context closes; that rejection is expected.
    const failed = page.waitForEvent("console", {
      predicate: (message) => message.type() === "error" && message.text().includes("TAE2001"),
      timeout: 90_000,
    }).then(() => "TAE2001", () => null);
    await page.goto(sandboxUrl("level=hello&quality=low&automation=1"));
    const ready = page.waitForFunction(
      // deno-lint-ignore no-window
      () => window.__toyart?.state().ready === true,
      undefined,
      { timeout: 90_000 },
    ).then(() => "ready", () => null);
    const outcome = await new Promise<string>((resolve) => {
      for (const wait of [ready, failed]) wait.then((value) => value !== null && resolve(value));
      Promise.all([ready, failed]).then(() => resolve("neither"));
    });
    if (outcome === "neither") {
      throw new Error(
        `the page neither became ready nor showed TAE2001 within 90 s; console:\n${
          messages.slice(-40).join("\n")
        }`,
      );
    }
    return outcome === "TAE2001" ? messages.slice(-12) : null;
  } finally {
    await context.close();
  }
}

/** Opens a sandbox page; fails on unexpected console errors after the case. */
async function withSandbox(
  browser: Browser,
  query: string,
  run: (page: Page, opened: AutomationPage) => Promise<void>,
  tolerate?: RegExp,
): Promise<void> {
  const opened = await openAutomationPage(browser, sandboxUrl(query), { tolerate });
  try {
    await run(opened.page, opened);
    assertEquals(unexpectedErrors(opened.consoleErrors, tolerate), []);
  } finally {
    await opened.close();
  }
}

/**
 * Holds `key` while `ticks` Ticks pass. Counted in Ticks, not wall time: under SwiftShader a page
 * may draw a Frame only every 150–300 ms (see `simulation_waits.ts`), so a fixed 500 ms hold can
 * end before any Tick has sampled the key.
 */
async function holdForTicks(page: Page, key: string, ticks: number): Promise<void> {
  await page.keyboard.down(key);
  try {
    await waitTicks(page, ticks);
  } finally {
    await page.keyboard.up(key);
  }
}

/**
 * The Player Character's highest height while `ticks` Ticks pass, sampled once per animation frame
 * (counted in Ticks for the reason given at {@link holdForTicks}).
 */
async function highestDuringTicks(page: Page, ticks: number, timeoutMs = 60_000): Promise<number> {
  return await page.evaluate(
    ([count, timeout]) =>
      new Promise<number>((resolve, reject) => {
        // deno-lint-ignore no-window
        const t = window.__toyart!;
        const [player] = t.find({ name: "player" });
        const height = () => (t.get(player, "transform") as { position: { y: number } }).position.y;
        const end = t.state().tick + count;
        const deadline = performance.now() + timeout;
        let highest = height();
        const next = () => {
          highest = Math.max(highest, height());
          if (t.state().tick >= end) resolve(highest);
          else if (performance.now() > deadline) {
            reject(new Error(`${count} Ticks did not pass within ${timeout} ms`));
          } else requestAnimationFrame(next);
        };
        requestAnimationFrame(next);
      }),
    [ticks, timeoutMs] as const,
  );
}

/** The Tick and the Player Character's jump state and press stamp, as one line (diagnostics). */
async function jumpState(page: Page): Promise<string> {
  return await page.evaluate(() => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    const [player] = t.find({ name: "player" });
    const state = t.get(player, "characterState") as Record<string, unknown> | null;
    const intent = t.get(player, "characterIntent") as Record<string, unknown> | null;
    const pick = (data: Record<string, unknown> | null, keys: readonly string[]) =>
      data === null ? "none" : keys.map((key) => `${key}=${JSON.stringify(data[key])}`).join(" ");
    return `tick ${t.state().tick}; state ${
      pick(state, ["mode", "grounded", "lastGroundedTick", "jumpConsumedTick", "jumpedTick"])
    }; intent ${pick(intent, ["jumpPressedTick"])}`;
  });
}

/** The Player Character's position. */
async function playerPosition(page: Page): Promise<{ x: number; y: number; z: number }> {
  return await page.evaluate(() => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    const [player] = t.find({ name: "player" });
    return (t.get(player, "transform") as { position: { x: number; y: number; z: number } })
      .position;
  });
}

Deno.test({
  name: `cross-browser (${browserName}${
    forced ? ", forced WebGL2" : ""
  }): hello, platformer, menus, assets, demo`,
  sanitizeOps: false,
  sanitizeResources: false,
  async fn(t) {
    const browser = await launchE2eBrowser();
    try {
      const noRenderer = browserName === "chromium" ? null : await noRendererConsole(browser);
      if (noRenderer !== null) {
        const issue = `${browserName} ${browser.version()} cannot create a WebGL2 context on ` +
          "this runner; the page logs TAE2001";
        const consoleLines = ["The page's console:", ...noRenderer].join("\n");
        if (!noWebglAllowedForRun()) {
          throw new Error(
            `${issue}. If that is accepted for now, record it on the milestone page as an open ` +
              `issue and set TOYART_E2E_ALLOW_NO_WEBGL=${browserName} for this shard (M18 §0.1).` +
              "\n" + consoleLines,
          );
        }
        console.warn(`OPEN ISSUE (M18 §0.1): ${issue}; TOYART_E2E_ALLOW_NO_WEBGL skips the cases.`);
        for (const name of CASES) await t.step({ name, ignore: true, fn: () => {} });
        return;
      }

      await t.step(CASES[0], async () => {
        await withSandbox(browser, "level=hello&quality=low&automation=1&debug=1", async (page) => {
          await waitFrames(page, 60);
          assertBackend((await automationState(page)).backend);
        });
      });

      await t.step(CASES[1], async () => {
        await withSandbox(
          browser,
          "level=platformerCourse&quality=low&automation=1",
          async (page) => {
            assertBackend((await automationState(page)).backend);
            if (browserName === "chromium") await startMainThreadLog(page);
            const start = await playerPosition(page);
            await holdForTicks(page, "KeyD", 48);
            const moved = await playerPosition(page);
            assert(moved.x - start.x > 0.5, `moved ${moved.x - start.x} m`);
            const beforeJump = await jumpState(page);
            await page.keyboard.down("Space");
            let highest: number;
            try {
              highest = await highestDuringTicks(page, 30);
            } finally {
              await page.keyboard.up("Space");
            }
            if (!(highest - moved.y > 0.3)) {
              assert(
                false,
                [
                  `jumped ${highest - moved.y} m within 30 Ticks of holding Space`,
                  `before Space: ${beforeJump}`,
                  `after: ${await jumpState(page)}`,
                  await describeMainThread(page),
                ].join("\n"),
              );
            }
          },
        );
      });

      await t.step(CASES[2], async () => {
        await withSandbox(
          browser,
          "level=platformerCourse&quality=low&automation=1",
          async (page) => {
            await page.keyboard.press("Escape");
            await screens(page, ["pause"]);
            await page.keyboard.press("ArrowDown");
            await waitFrames(page, 4);
            await page.keyboard.press("Enter");
            await screens(page, ["pause", "controls"]);
            await page.evaluate(() =>
              // deno-lint-ignore no-window
              window.__toyart!.updateSettings({ accessibility: { textScale: 2 } })
            );
            await waitFrames(page, 2);
            const scale = await page.evaluate(() =>
              getComputedStyle(document.querySelector<HTMLElement>("[data-toyart-overlay]")!)
                .getPropertyValue("--toy-text-scale").trim()
            );
            assertEquals(Number(scale), 2, `--toy-text-scale "${scale}"`);
          },
        );
      });

      await t.step(CASES[3], async () => {
        await withSandbox(
          browser,
          "level=assetsDemo&quality=low&automation=1",
          async (page) => {
            await page.waitForFunction(() => {
              // deno-lint-ignore no-window
              const loaded = window.__toyart!.assets().filter((a) => a.status === "ready");
              return ["texture.felt-dots", "mesh.char-windup-toy"].every((id) =>
                loaded.some((asset) => asset.id === id)
              );
            });
            await waitFrames(page, 10);
            // deno-lint-ignore no-window
            const info = await page.evaluate(() => window.__toyart!.renderInfo());
            assertBackend(info.backend);
            assert(info.models.skinned >= 1, `skinned models ${JSON.stringify(info.models)}`);
          },
          EXPECTED_CONSOLE_ERROR,
        );
      });

      await t.step(CASES[4], async () => {
        const opened = await openAutomationPage(
          browser,
          `${DEMO_URL}/?${withRenderer("automation=1&seed=1&quality=low", forced)}`,
        );
        try {
          await waitFrames(opened.page, 1);
          assertBackend((await automationState(opened.page)).backend);
          assertEquals(opened.consoleErrors, []);
        } finally {
          await opened.close();
        }
      });
    } finally {
      await browser.close();
    }
  },
});

/** Waits until the Screen Stack equals `names`. */
async function screens(page: Page, names: readonly string[]): Promise<void> {
  await page.waitForFunction(
    // deno-lint-ignore no-window
    (expected) => JSON.stringify(window.__toyart!.ui().screens) === JSON.stringify(expected),
    [...names],
  );
}
