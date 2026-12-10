/**
 * The per-page checks of the Look Target shards (M21 contract §9.2, §17.1, §20.1), shared by
 * `look_targets.e2e.ts` (each Look Target Level: its warm-up, every Quality and its render node
 * entries, on one page per Level) and `render_nodes.e2e.ts` (the render node entries on the other
 * Levels):
 *
 * - {@link qualityProblems}: the backend is the run's, `renderInfo().quality` is the Quality asked
 *   for, a 960 × 540 capture is a drawn Frame, and the page logged no error, TAE2013 or TAE2023;
 * - {@link nodeProblems}: the same for a render node entry at its Quality and style (640 × 360);
 * - {@link playSquare} and {@link warmUpProblems}: 10 s of scripted play after the Level's warm-up
 *   builds no pipeline (and, on a real GPU, no Frame is longer than `compileHitchMs`).
 *
 * Not a test file.
 *
 * @module
 */

import type { Page } from "playwright";
import { base64ToBytes } from "../../../tools/visual/rgba_image.ts";
import { undrawnProblem } from "./look_checks.ts";
import { failingLogged, pipelineCounters, runBackend, settleLookPage } from "./look_page.ts";
import { type AutomationPage, delay, unexpectedErrors } from "./perf_page.ts";
import { measureUnchanged } from "./settle_page.ts";
import type { RenderNodeCase } from "./render_nodes_list.ts";
import { checkTimingBudget } from "./timing_budget.ts";

/**
 * Every problem of the page at its current Quality (§17.1). Call it right after
 * {@link switchQuality}: the page settled there, so the capture does not settle again (M24 §3.5).
 */
export async function qualityProblems(
  page: Page,
  quality: string,
  consoleErrors: readonly string[],
): Promise<string[]> {
  const problems: string[] = [];
  const info = await measureUnchanged(page, `quality ${quality}`, () =>
    page.evaluate(async () => {
      // deno-lint-ignore no-window
      const t = window.__toyart!;
      const render = t.renderInfo();
      const raw = await t.capturePixels({ width: 960, height: 540, deterministic: true });
      return { backend: render.backend, quality: render.quality, raw };
    }));
  if (info.backend !== runBackend()) problems.push(`backend ${info.backend} != ${runBackend()}`);
  if (info.quality !== quality) problems.push(`quality ${info.quality} != ${quality}`);
  const undrawn = undrawnProblem({
    width: info.raw.width,
    height: info.raw.height,
    rgba: base64ToBytes(info.raw.rgba),
  });
  if (undrawn !== null) problems.push(undrawn);
  problems.push(...await failingLogged(page));
  problems.push(...unexpectedErrors(consoleErrors).map((text) => `console error: ${text}`));
  return problems;
}

/** Switches the page to `quality` (`__toyart.setQuality`) and waits until it settles. */
export async function switchQuality(page: Page, quality: string): Promise<void> {
  await page.evaluate(async (q) => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    if (t.renderInfo().quality !== q) await t.setQuality(q as never);
  }, quality);
  await settleLookPage(page);
}

/** Switches the page to the entry's Quality and style and returns its problems (§20.1). */
export async function nodeProblems(
  opened: AutomationPage,
  node: RenderNodeCase,
): Promise<string[]> {
  const page = opened.page;
  await page.evaluate(async ({ quality, style }) => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    if (t.renderInfo().quality !== quality) await t.setQuality(quality as never);
    if (style !== undefined) t.setStyle(style as never);
  }, { quality: node.quality, style: node.style });
  await settleLookPage(page);
  const label = `render node ${node.level} ${node.quality}`;
  const raw = await measureUnchanged(page, label, () =>
    page.evaluate(() =>
      // deno-lint-ignore no-window
      window.__toyart!.capturePixels({ width: 640, height: 360, deterministic: true })
    ));
  const problems: string[] = [];
  const undrawn = undrawnProblem({
    width: raw.width,
    height: raw.height,
    rgba: base64ToBytes(raw.rgba),
  });
  if (undrawn !== null) problems.push(undrawn);
  problems.push(...await failingLogged(page));
  problems.push(...unexpectedErrors(opened.consoleErrors).map((text) => `console error: ${text}`));
  return problems;
}

/** Scripted play: walk each side of a square for this long, ms (4 × 2.5 s = 10 s). */
const SIDE_MS = 2_500;
const SQUARE: readonly { readonly x: number; readonly y: number }[] = [
  { x: 0, y: 1 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: -1, y: 0 },
];

/** Walks the hero around the square in real time; the Game runs its Frames in between. */
export async function playSquare(page: Page): Promise<void> {
  for (const direction of SQUARE) {
    await page.evaluate((move) => {
      // deno-lint-ignore no-window
      window.__toyart!.input.setAxis("move", move);
    }, direction);
    await delay(SIDE_MS);
  }
  await page.evaluate(() => {
    // deno-lint-ignore no-window
    window.__toyart!.input.setAxis("move", { x: 0, y: 0 });
  });
}

/**
 * §9.2 on a page opened cold at `high` (live time): plays {@link playSquare} and returns the
 * problems: a pipeline built since the warm-up, a failing logged code, and on WebGPU a Frame of
 * the play longer than `compileHitchMs` (a timing budget of `timing_budget.ts`: a problem when
 * enforced, a report line with `TOYART_E2E_TIMING=report`). `label` prefixes the log lines.
 */
export async function warmUpProblems(
  page: Page,
  label: string,
  compileHitchMs: number,
): Promise<string[]> {
  const start = await pipelineCounters(page);
  await playSquare(page);
  const end = await pipelineCounters(page);
  console.log(
    `${label}: ${end.pipelines} pipelines, ` +
      `${start.pipelinesSinceWarmUp} -> ${end.pipelinesSinceWarmUp} since warm-up`,
  );
  const problems: string[] = [];
  if (end.pipelinesSinceWarmUp !== 0) {
    problems.push(`${end.pipelinesSinceWarmUp} pipelines built after the warm-up`);
  }
  problems.push(...await failingLogged(page));
  if (runBackend() === "webgpu") {
    // The last 600 Frame durations: at 60 fps, the 10 s of play.
    // deno-lint-ignore no-window
    const frames = await page.evaluate(() => window.__toyart!.frameTimes());
    const worst = Math.max(...frames);
    console.log(`${label}: worst Frame ${worst.toFixed(1)} ms (recorded)`);
    try {
      checkTimingBudget({
        name: `${label}: worst Frame`,
        measuredMs: worst,
        limitMs: compileHitchMs,
      });
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }
  return problems;
}
