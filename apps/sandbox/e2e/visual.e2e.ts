/**
 * QA-04 visual regression (M03 contract §13.3, §13.4, §16.1 exit criterion 2, invariants U9 and
 * U12): every case of `apps/sandbox/baselines/manifest.json` (6 reference Level × Quality Preset
 * cases, a 50/50 blend and three negative controls) captured in SwiftShader Chromium and compared
 * with the in-repo OKLab comparator. Run by `deno task e2e` and `deno task visual`.
 *
 * 1. The manifest's Chromium flags and Playwright version must equal `SWIFTSHADER_FLAGS` and the
 *    installed Playwright, else "browser setup changed: regenerate baselines".
 * 2. One Chromium and one browser context per run (shard), one page per case, device scale 1. The
 *    shared context keeps the IndexedDB Generation Cache warm, so only the first case of a Level
 *    and Quality pays a cold open (M21: a cold Look Target open at `high` takes minutes in
 *    SwiftShader); a case that waits for generation gets the Look Target ready limit. The page's canvas is tiny (160 × 90): captures
 *    render into their own 640 × 360 target, so a small canvas only makes the page's regular Frames
 *    between captures cheap.
 * 3. `/?level=&quality=&renderer=webgl2&automation=1&paused=1&seed=1&ui=0` (no sandbox UI, M05 §16.6),
 *    wait until ready.
 * 4. The case's `style` through `__toyart.setStyle` (instant).
 * 5. `step(30)`, then `capturePixels({ deterministic: true })` twice: byte-identical (U6, U12);
 *    then, when the case checks a readability probe, one capture at the art-style reference size
 *    (1920×1080) for them.
 * 6. Baseline from `baselines/<key>/<id>.png` or `baselines/local/<key>/<id>.png`; a missing one
 *    fails only when `TOYART_VISUAL_REQUIRE` lists the key (CI), else it is reported and skipped;
 *    `--local` writes missing local baselines.
 * 7. `match` passes when the comparator, the checklist pixel probes, the program and draw-call
 *    budgets and the guard log (no TAE2013, no TAE2023, no errors) hold (the program budget caps
 *    the reference Levels; every case is held to its Quality's pipeline budget by TAE2023); a
 *    negative control passes only when the comparator fails against its `against` baseline
 *    ("comparator not sensitive" otherwise).
 *    `negctl-gear-outline-off` must also fail `gearReadable`: the probe sees the gear's outline. A
 *    negative control must also stay within its `differsAtMost` bounds and pass its `probesPass`
 *    probes (its difference is the intended change, not a broken frame).
 * 8. With `TOYART_VISUAL_REQUIRE` set (CI), every case must measure one of those backend keys, and
 *    all cases the same key.
 * 9. Artifacts in `apps/sandbox/e2e/out/visual/<key>/<id>/` and `report.json`.
 *
 * M21 (§17.2): a `frozen` case opens the page with `?frozen=<capture.frozenTimeS>`; `waitFor:
 * "generation"` waits for `__toyart.generation.whenIdle()` before stepping and again after it
 * (the paused page's first Ticks request the Toy Figures); a `viewpoint` moves the
 * hero to that marker Entity first; a `pending` case (its Level does not exist yet) is skipped with
 * a message; the gear probe applies to the reference Levels only (`visual_cases.ts`); and the cases
 * of a `series` are compared pairwise after the run (the "no pop" rule fails the later case). A
 * `viewpoint` case (a dedicated crop of one pass) checks `noPureBlack` only, so it takes no
 * readability capture; its Level's base case at that Quality checks the hero.
 *
 * `TOYART_VISUAL_SHARD=<index>/<count>` runs only that shard's cases (balanced by estimated time,
 * a series kept in one shard: `visual_shards.ts`; CI runs the shards as parallel jobs and `deno
 * task visual:accept` merges their artifacts).
 * Each case logs where its time goes (`visual timing <id>`).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { DETAIL_RECIPE_VERSIONS } from "@toyart/render";
import { readVisualManifest, type VisualCase } from "../../../tools/visual/visual_manifest.ts";
import type { VisualCaseReport, VisualReport } from "../../../tools/visual/visual_report.ts";
import { formatReportSummary } from "../../../tools/visual/visual_report.ts";
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import { READABILITY_CAPTURE, runChecklistProbes } from "./checklist_probes.ts";
import { capturePixels, guardWarnings, launchSwiftShader, openSandbox } from "./sandbox_page.ts";
import type { RgbaImage } from "../../../tools/visual/rgba_image.ts";
import { writePng } from "../../../tools/visual/png_encode.ts";
import {
  caseQuery,
  caseReadyTimeoutMs,
  checkedProbeNames,
  filterVisualCases,
  needsReadabilityCapture,
  pendingNote,
  seriesPopFailure,
  seriesPops,
} from "./visual_cases.ts";
import { shardVisualCases } from "./visual_shards.ts";
import {
  backendKey,
  BROWSER_SETUP_CHANGED,
  browserSetupProblems,
  type CaseCapture,
  evaluateCase,
  gatingFailures,
  installedPlaywrightVersion,
  parseVisualShard,
  recordNewCases,
  REPO_ROOT,
  VISUAL_OUT_DIR,
} from "./visual_runner.ts";

const manifest = await readVisualManifest(
  new URL("apps/sandbox/baselines/manifest.json", REPO_ROOT),
);

/**
 * The page's own canvas size. Captures render into their own target of the manifest size, whatever
 * the canvas size (M03 contract §11.6 step 5), so a tiny canvas keeps the page's regular Frames
 * between captures cheap in SwiftShader without changing a captured pixel.
 */
const PAGE_VIEWPORT = { width: 160, height: 90 } as const;

/** three's version from the root import map ("npm:three@0.187.0"). */
async function threeVersion(): Promise<string> {
  const root = JSON.parse(await Deno.readTextFile(new URL("deno.json", REPO_ROOT)));
  return String(root.imports.three).replace(/^npm:three@/, "");
}

/** M21 §17.2: wait for generated content, then move the hero to the case's viewpoint marker. */
async function prepareCase(page: Page, visualCase: VisualCase): Promise<void> {
  if (visualCase.waitFor === "generation") {
    // deno-lint-ignore no-window
    await page.evaluate(() => window.__toyart!.generation.whenIdle());
  }
  if (visualCase.viewpoint === undefined) return;
  const moved = await page.evaluate((name) => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    const [marker] = t.find({ name });
    const [hero] = t.find({ name: "hero" });
    if (marker === undefined || hero === undefined) return false;
    const { position } = t.get(marker, "transform") as { position: unknown };
    t.set(hero, "transform", { position });
    return true;
  }, visualCase.viewpoint);
  if (!moved) {
    throw new Error(`${visualCase.id}: no Entity "${visualCase.viewpoint}" or "hero" to move`);
  }
}

/** Steps 4 and 5 plus the probe inputs, in the page. */
async function captureCase(page: Page, visualCase: VisualCase) {
  const { width, height, ticks } = manifest.capture;
  const started = performance.now();
  await prepareCase(page, visualCase);
  if (visualCase.style !== undefined) {
    // deno-lint-ignore no-window
    await page.evaluate((style) => window.__toyart!.setStyle(style as never), visualCase.style);
  }
  // deno-lint-ignore no-window
  await page.evaluate((n) => window.__toyart!.step(n), ticks);
  // The paused page's first Ticks request the Toy Figures (system `engine.toyFigures`): wait for
  // them too, or a slow runner captures before and after a figure lands (U12).
  if (visualCase.waitFor === "generation") {
    // deno-lint-ignore no-window
    await page.evaluate(() => window.__toyart!.generation.whenIdle());
  }
  const options = { width, height, deterministic: true };
  const stepped = performance.now();
  const first = await capturePixels(page, options);
  const second = await capturePixels(page, options);
  // deno-lint-ignore no-window
  const render = await page.evaluate(() => window.__toyart!.renderInfo());
  const captured = performance.now();
  const readability = needsReadabilityCapture(visualCase)
    ? await capturePixels(page, { ...READABILITY_CAPTURE, deterministic: true })
    : null;
  const timings = {
    stepMs: Math.round(stepped - started),
    capturesMs: Math.round(captured - stepped),
    readabilityMs: Math.round(performance.now() - captured),
  };
  const rects = await page.evaluate(({ width, height }) => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    const rect = (name: string) => {
      const [id] = t.find({ name });
      return id === undefined ? null : t.screenRect(id, { width, height });
    };
    return { hero: rect("hero"), gear: rect("gear") };
  }, READABILITY_CAPTURE);
  return { first, second, readability, timings, info: { render, ...rects } };
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

Deno.test({
  name: "QA-04: every manifest case matches its baseline and every negative control differs",
  // Playwright keeps its connection and timers alive between calls.
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const setup = browserSetupProblems(
      manifest,
      SWIFTSHADER_FLAGS,
      await installedPlaywrightVersion(),
    );
    if (setup.length > 0) throw new Error(`${BROWSER_SETUP_CHANGED}\n- ${setup.join("\n- ")}`);
    const writeLocal = Deno.env.get("TOYART_VISUAL_LOCAL") === "1";
    // CI splits the cases over parallel jobs (.github/workflows/ci.yml); locally all run.
    const shard = parseVisualShard(Deno.env.get("TOYART_VISUAL_SHARD"));
    const selectedCases = filterVisualCases(
      shardVisualCases(manifest.cases, shard),
      Deno.env.get("TOYART_VISUAL_CASES"),
    );
    if (shard !== null) {
      console.log(
        `visual shard ${shard.index}/${shard.count}: ${selectedCases.map((c) => c.id).join(", ")}`,
      );
    }
    const browser = await launchSwiftShader();
    const context = await browser.newContext({ viewport: PAGE_VIEWPORT, deviceScaleFactor: 1 });
    // Pages share IndexedDB (the Generation Cache) but never Local Settings left by an earlier case.
    // deno-lint-ignore no-window
    await context.addInitScript(() => window.localStorage.clear());
    const cases: VisualCaseReport[] = [];
    const measuredKeys = new Set<string>();
    const seriesCaptures = new Map<string, RgbaImage>();
    let skipped = 0;
    let key = "unknown";
    try {
      for (const visualCase of selectedCases) {
        const pending = pendingNote(visualCase);
        if (pending !== null) {
          console.log(pending);
          skipped++;
          continue;
        }
        const query = caseQuery(manifest, visualCase);
        const opening = performance.now();
        const { page, consoleErrors } = await openSandbox(context, query, PAGE_VIEWPORT, {
          readyTimeoutMs: caseReadyTimeoutMs(visualCase),
        });
        const openMs = Math.round(performance.now() - opening);
        try {
          const { first, second, readability, timings, info } = await captureCase(page, visualCase);
          // Where the time goes per case (the visual run is the slowest e2e on CI).
          console.log(`visual timing ${visualCase.id}: ${JSON.stringify({ openMs, ...timings })}`);
          key = backendKey(info.render.backend, info.render.adapter);
          measuredKeys.add(key);
          // TAE2013 (recompile guard) and TAE2023 (the Quality's pipeline budget, M21 §9.2).
          const guard = await guardWarnings(page, ["TAE2013", "TAE2023"]);
          const capture: CaseCapture = {
            actual: first,
            repeatable: sameBytes(first.rgba, second.rgba),
            programs: info.render.programs,
            drawCalls: info.render.drawCalls,
            probes: runChecklistProbes(
              first,
              { hero: info.hero, gear: info.gear },
              readability ?? first,
            ).filter((probe) => checkedProbeNames(visualCase).includes(probe.name)),
            badCodes: [
              ...guard,
              ...consoleErrors.map((text) => `console error: ${text}`),
            ],
          };
          cases.push(await evaluateCase(manifest, visualCase, key, capture, { writeLocal }));
          // Non-repeatable captures: keep the second one next to actual.png to see what moved.
          if (!capture.repeatable) {
            await writePng(new URL(`${key}/${visualCase.id}/second.png`, VISUAL_OUT_DIR), second);
          }
          if (visualCase.series !== undefined) seriesCaptures.set(visualCase.id, first);
        } finally {
          await page.close();
        }
      }
      for (const pop of await seriesPops(manifest, seriesCaptures)) {
        const index = cases.findIndex((item) => item.id === pop.id);
        const failure = [cases[index].failure, seriesPopFailure(pop)].filter((f) => f !== null);
        cases[index] = { ...cases[index], status: "fail", failure: failure.join("; ") };
      }
    } finally {
      await browser.close();
      const report: VisualReport = {
        backendKey: key,
        three: await threeVersion(),
        detailRecipeVersions: { ...DETAIL_RECIPE_VERSIONS },
        cases,
      };
      await Deno.mkdir(VISUAL_OUT_DIR, { recursive: true });
      await Deno.writeTextFile(
        new URL("report.json", VISUAL_OUT_DIR),
        `${JSON.stringify(report, null, 2)}\n`,
      );
      console.log(formatReportSummary(report));
      await recordNewCases(key, cases);
    }
    // M24 §7.4: TOYART_VISUAL_COMPARE=report records failing cases without failing the run.
    const failures = gatingFailures(cases);
    assertEquals(
      failures.map((item) => `${item.id}: ${item.failure}`),
      [],
      "failing QA-04 cases (see apps/sandbox/e2e/out/visual/)",
    );
    assertEquals(cases.length, selectedCases.length - skipped);
    assertEquals(measuredKeys.size, 1, `every case measures one backend key: ${[...measuredKeys]}`);
    // Non-tautology of checklist item 6: without its outline the Diorama gear is not readable.
    // (Checked by the run that selects that case.)
    const gearOff = cases.find((item) => item.id === "negctl-gear-outline-off");
    if (selectedCases.some((item) => item.id === "negctl-gear-outline-off")) {
      const gearProbe = gearOff?.probes.find((probe) => probe.name === "gearReadable");
      assertEquals(
        gearProbe?.pass,
        false,
        `gearReadable without the gear outline: ${gearProbe?.detail}`,
      );
    }
  },
});
