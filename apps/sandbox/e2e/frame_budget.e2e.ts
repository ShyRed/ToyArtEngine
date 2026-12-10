/**
 * PERF-01 draw calls and triangles, PERF-12 remote Players (M18 contract §4.2, §17, M21 §18.3): every sandbox
 * reference Level and the three starter-like sandbox Levels (the side-scroller course, the
 * top-down yard, the third-person park) stay within the budget file's `limits.frame.desktopHigh`
 * at `high` and `limits.frame.mobileLow` at `low` (`renderInfo()` draw calls and triangles, the
 * highest of several Frames). A `low` case adds 15 wind-up toys around the Player Character
 * through the `spawn` console command (`limits.frame.remotePlayers.mobileLow`), standing in for
 * Remote Copies: they draw like them (skinned, outlined, blob shadows). Since M21 the four Look
 * Target Levels are measured the same way at `high` and `low`; a missing Look Target Level file
 * fails the test. A case in `DRAW_CALL_EXCEPTIONS` is held to its own draw-call ceiling until the
 * milestone it names.
 *
 * Since M24 (PERF-17, QA-24, §3.5, §4.3) every case settles once after its page opens and then
 * samples inside `measureUnchanged`, so no Work Queue has pending work or completes any while it
 * measures; each sample's per-pass draws must sum
 * to its totals (I3); every case prints its breakdown (`scene 140, shadow[0] 61, …`), a failure
 * names the largest pass, and the shard writes `frame-budget-passes.json` into its report folder.
 *
 * `TOYART_E2E_FRAME_BUDGET_SHARD=<index>/<count>` runs one `frame-budget-*` CI shard: the cases
 * are balanced over the shards by their measured weights in `shard_weights.json` (M24 §7.2,
 * `frame_budget_shards.ts`); unset runs them all. The Level cases of a shard open their pages in
 * the shard's shared Generation Cache context (§7.3), so a later case of the same Level opens
 * warm; the remote Players case keeps a fresh context. The cases live in `frame_budget_cases.ts`,
 * which imports no browser, so `e2e_shards_test.ts` can check the shards under the unit test
 * permissions. A Look Target case settles with the Look Target limit (its first open in a shard
 * is cold), the others with the default. Each case logs `frame budget timing <case>: {openMs,
 * settleMs, samplesMs}`.
 *
 * @module
 */

import { assert } from "@std/assert";
import { type Browser, chromium, type Page } from "playwright";
import { type PerfBudgets, readBudgets } from "../../../tools/perf/budgets.ts";
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import { openAutomationPage, SANDBOX_URL, waitFrames } from "./perf_page.ts";
import { drawCallLimit, frameBudgetCases } from "./frame_budget_cases.ts";
import {
  type FrameBudgetPassRecord,
  frameBudgetPassRecord,
  type FramePeak,
  type FrameSample,
  largestPass,
  passBreakdown,
  passSumError,
  peakSample,
  writeFrameBudgetPasses,
} from "./frame_budget_passes.ts";
import { LOOK_LEVELS, requireLevel } from "./look_levels.ts";
import { settleLookPage } from "./look_page.ts";
import { measureUnchanged, settlePage } from "./settle_page.ts";
import { sharedCacheContext } from "./shared_cache_context.ts";

/** The Prefab spawned as stand-ins for Remote Copies. */
const REMOTE_PREFAB = "prefab.windup-toy";

/**
 * The peaks over `samples` Frames a few Frames apart, sampled inside `measureUnchanged` (M24 §3.5;
 * settle the page first): the samples with the most draw calls and the most triangles. Every
 * sample's passes must sum to its totals (I3).
 */
function peakCounts(page: Page, label: string, samples: number): Promise<FramePeak> {
  return measureUnchanged(page, label, async () => {
    const taken: FrameSample[] = [];
    for (let i = 0; i < samples; i++) {
      await waitFrames(page, 3);
      const sample = await page.evaluate(() => {
        // deno-lint-ignore no-window
        const info = window.__toyart!.renderInfo();
        return { drawCalls: info.drawCalls, triangles: info.triangles, passes: info.passes };
      });
      const sumError = passSumError(sample);
      assert(sumError === null, `${label}: ${sumError}`);
      taken.push(sample);
    }
    return peakSample(taken);
  });
}

/** Logs how long the case took to open, settle and sample (shard weights, M24 §7.2). */
function logCaseTiming(label: string, opening: number, settling: number, sampling: number): void {
  const timing = {
    openMs: Math.round(settling - opening),
    settleMs: Math.round(sampling - settling),
    samplesMs: Math.round(performance.now() - sampling),
  };
  console.log(`frame budget timing ${label}: ${JSON.stringify(timing)}`);
}

/** Prints the case's counts and breakdown, and records it for `frame-budget-passes.json`. */
async function report(
  records: FrameBudgetPassRecord[],
  level: string,
  quality: "high" | "low",
  label: string,
  peak: FramePeak,
): Promise<void> {
  const { drawCallPeak, trianglePeak } = peak;
  console.log(
    `${label}: ${drawCallPeak.drawCalls} draw calls, ${drawCallPeak.triangles} triangles ` +
      `(${passBreakdown(drawCallPeak.passes)})` +
      (trianglePeak === drawCallPeak ? "" : `; most triangles ${trianglePeak.triangles}`),
  );
  records.push(frameBudgetPassRecord(level, quality, peak));
  await writeFrameBudgetPasses(records);
}

/** The draw-call and triangle checks of a case, each naming the largest pass of its peak. */
function assertWithinLimits(
  peak: FramePeak,
  limits: { readonly drawCalls: number; readonly triangles: number },
): void {
  const { drawCallPeak, trianglePeak } = peak;
  assert(
    drawCallPeak.drawCalls <= limits.drawCalls,
    `${drawCallPeak.drawCalls} draw calls > ${limits.drawCalls}, ` +
      largestPass(drawCallPeak.passes),
  );
  assert(
    trianglePeak.triangles <= limits.triangles,
    `${trianglePeak.triangles} triangles > ${limits.triangles}, ` +
      largestPass(trianglePeak.passes, "triangles"),
  );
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
    const records: FrameBudgetPassRecord[] = [];
    const browser = await chromium.launch({ args: [...SWIFTSHADER_FLAGS] });
    try {
      for (const item of frameBudgetCases(Deno.env.get("TOYART_E2E_FRAME_BUDGET_SHARD"))) {
        if (item.kind === "remotePlayers") {
          await t.step(
            "PERF-12: 15 wind-up toys around the Player Character at low",
            () => remotePlayers(browser, budgets, records),
          );
          continue;
        }
        const { level, quality } = item;
        await requireLevel(level);
        await t.step(`${level} at ${quality}`, async () => {
          const limit = limitsFor(budgets, quality);
          const drawCalls = drawCallLimit(level, quality, limit.drawCalls);
          const opening = performance.now();
          const opened = await openAutomationPage(
            browser,
            `${SANDBOX_URL}/?level=${level}&quality=${quality}&renderer=webgl2&automation=1&ui=0`,
            {
              context: { viewport: { width: 1280, height: 720 } },
              // One Generation Cache per shard (M24 §7.3): later cases of a Level open warm.
              inContext: await sharedCacheContext(browser),
            },
          );
          try {
            const label = `${level} ${quality}`;
            const settling = performance.now();
            // A Look Target's first open in the shard is cold: its Texture Bakes drain with the
            // Look Target limit, as every Look Target page does (M24 §3.5 note (A)), not the
            // default 60 s (TAE9051 for lookGlade at high).
            if (LOOK_LEVELS.some((look) => look.name === level)) await settleLookPage(opened.page);
            else await settlePage(opened.page);
            const sampling = performance.now();
            const peak = await peakCounts(opened.page, label, 5);
            logCaseTiming(label, opening, settling, sampling);
            await report(records, level, quality, label, peak);
            if (drawCalls.exception !== null) {
              console.log(
                `${level} ${quality}: draw-call exception until ${drawCalls.exception.until}, ` +
                  `ceiling ${drawCalls.drawCalls} (budget ${limit.drawCalls})`,
              );
            }
            assertWithinLimits(peak, {
              drawCalls: drawCalls.drawCalls,
              triangles: limit.triangles,
            });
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
async function remotePlayers(
  browser: Browser,
  budgets: PerfBudgets,
  records: FrameBudgetPassRecord[],
): Promise<void> {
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
    const label = `${remotes} toys at low`;
    await settlePage(page); // the spawned toys load and build before the samples
    const peak = await peakCounts(page, label, 5);
    await report(records, "remotePlayers", "low", label, peak);
    assertWithinLimits(peak, limit);
  } finally {
    await opened.close();
  }
}
