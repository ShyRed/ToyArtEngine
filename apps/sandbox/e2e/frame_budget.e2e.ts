/**
 * PERF-01 draw calls and triangles, PERF-12 remote Players (M18 contract §4.2, §17, M21 §18.3): every sandbox
 * reference Level and the three starter-like sandbox Levels (the side-scroller course, the
 * top-down yard, the third-person park) stay within the budget file's `limits.frame.desktopHigh`
 * at `high` and `limits.frame.mobileLow` at `low` (`renderInfo()` draw calls and triangles, the
 * highest of several Frames). A `low` case adds 15 wind-up toys around the Player Character
 * through the `spawn` console command (`limits.frame.remotePlayers.mobileLow`), standing in for
 * Remote Copies: they draw like them (skinned, outlined, blob shadows). Since M21 the four Look
 * Target Levels are measured the same way at `high` and `low` after their generated content is
 * applied; a missing Look Target Level file fails the test. A case in `DRAW_CALL_EXCEPTIONS` is
 * held to its own draw-call ceiling until the milestone it names.
 *
 * `TOYART_E2E_FRAME_BUDGET_SHARD=<index>/<count>` runs every `count`-th case starting at `index`
 * (the `frame-budget-*` CI shards: each case is a fresh page whose SwiftShader shader compile
 * takes up to about two minutes on a CI runner, so all eleven would not fit one 10-minute job);
 * unset runs them all. The cases live in `frame_budget_cases.ts`, which imports no browser, so
 * `e2e_shards_test.ts` can check the shards under the unit test permissions.
 *
 * @module
 */

import { assert } from "@std/assert";
import { type Browser, chromium, type Page } from "playwright";
import { type PerfBudgets, readBudgets } from "../../../tools/perf/budgets.ts";
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import { openAutomationPage, SANDBOX_URL, waitFrames } from "./perf_page.ts";
import { drawCallLimit, frameBudgetCases } from "./frame_budget_cases.ts";
import { requireLevel } from "./look_levels.ts";

/** The Prefab spawned as stand-ins for Remote Copies. */
const REMOTE_PREFAB = "prefab.windup-toy";

/** Highest draw calls and triangles over `samples` Frames, a few Frames apart. */
async function peakCounts(page: Page, samples: number) {
  let drawCalls = 0;
  let triangles = 0;
  for (let i = 0; i < samples; i++) {
    await waitFrames(page, 3);
    // deno-lint-ignore no-window
    const info = await page.evaluate(() => window.__toyart!.renderInfo());
    drawCalls = Math.max(drawCalls, info.drawCalls);
    triangles = Math.max(triangles, info.triangles);
  }
  return { drawCalls, triangles };
}

/** The limits of a Quality level. */
function limitsFor(budgets: PerfBudgets, quality: "high" | "low") {
  return quality === "high" ? budgets.limits.frame.desktopHigh : budgets.limits.frame.mobileLow;
}

Deno.test({
  name: "PERF-01: draw calls and triangles of the reference and starter-like Levels",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn(t) {
    const budgets = await readBudgets();
    const browser = await chromium.launch({ args: [...SWIFTSHADER_FLAGS] });
    try {
      for (const item of frameBudgetCases(Deno.env.get("TOYART_E2E_FRAME_BUDGET_SHARD"))) {
        if (item.kind === "remotePlayers") {
          await t.step(
            "PERF-12: 15 wind-up toys around the Player Character at low",
            () => remotePlayers(browser, budgets),
          );
          continue;
        }
        const { level, quality } = item;
        await requireLevel(level);
        await t.step(`${level} at ${quality}`, async () => {
          const limit = limitsFor(budgets, quality);
          const drawCalls = drawCallLimit(level, quality, limit.drawCalls);
          const opened = await openAutomationPage(
            browser,
            `${SANDBOX_URL}/?level=${level}&quality=${quality}&renderer=webgl2&automation=1&ui=0`,
            { context: { viewport: { width: 1280, height: 720 } } },
          );
          try {
            if (item.look === true) {
              // deno-lint-ignore no-window
              await opened.page.evaluate(() => window.__toyart!.generation.whenIdle());
            }
            const peak = await peakCounts(opened.page, 5);
            console.log(
              `${level} ${quality}: ${peak.drawCalls} draw calls, ${peak.triangles} triangles`,
            );
            if (drawCalls.exception !== null) {
              console.log(
                `${level} ${quality}: draw-call exception until ${drawCalls.exception.until}, ` +
                  `ceiling ${drawCalls.drawCalls} (budget ${limit.drawCalls})`,
              );
            }
            assert(
              peak.drawCalls <= drawCalls.drawCalls,
              `${peak.drawCalls} draw calls > ${drawCalls.drawCalls}`,
            );
            assert(
              peak.triangles <= limit.triangles,
              `${peak.triangles} triangles > ${limit.triangles}`,
            );
          } finally {
            await opened.close();
          }
        });
      }
    } finally {
      await browser.close();
    }
  },
});

/** PERF-12: 15 wind-up toys around the Player Character at `low` stay within the mobile budget. */
async function remotePlayers(browser: Browser, budgets: PerfBudgets): Promise<void> {
  const remotes = budgets.limits.frame.remotePlayers.mobileLow;
  const limit = budgets.limits.frame.mobileLow;
  const opened = await openAutomationPage(
    browser,
    `${SANDBOX_URL}/?level=topdownYard&quality=low&renderer=webgl2&automation=1&ui=0`,
    { context: { viewport: { width: 1280, height: 720 } } },
  );
  try {
    const page = opened.page;
    const origin = await page.evaluate(() => {
      // deno-lint-ignore no-window
      const t = window.__toyart!;
      const [player] = t.find({ name: "player" });
      return (t.get(player, "transform") as { position: { x: number; y: number; z: number } })
        .position;
    });
    for (let i = 0; i < remotes; i++) {
      const angle = (i / remotes) * Math.PI * 2;
      const x = origin.x + Math.cos(angle) * 4;
      const z = origin.z + Math.sin(angle) * 4;
      const result = await page.evaluate(
        // deno-lint-ignore no-window
        (line) => window.__toyart!.runCommand(line),
        `spawn ${REMOTE_PREFAB} ${x.toFixed(2)} ${origin.y.toFixed(2)} ${z.toFixed(2)}`,
      );
      assert(result.ok, `spawn failed: ${result.output} ${JSON.stringify(result.error)}`);
    }
    const peak = await peakCounts(page, 5);
    console.log(
      `${remotes} toys at low: ${peak.drawCalls} draw calls, ${peak.triangles} triangles`,
    );
    assert(
      peak.drawCalls <= limit.drawCalls,
      `${peak.drawCalls} draw calls > ${limit.drawCalls}`,
    );
    assert(
      peak.triangles <= limit.triangles,
      `${peak.triangles} triangles > ${limit.triangles}`,
    );
  } finally {
    await opened.close();
  }
}
