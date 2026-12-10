/**
 * QA-04 visual regression (M03 contract §13.3, §13.4, §16.1 exit criterion 2, invariants U9 and
 * U12): every case of `apps/sandbox/baselines/manifest.json` (6 reference Level × Quality Preset
 * cases, a 50/50 blend and three negative controls) captured in SwiftShader Chromium and compared
 * with the in-repo OKLab comparator. Run by `deno task e2e` and `deno task visual`.
 *
 * 1. The manifest's Chromium flags and Playwright version must equal `SWIFTSHADER_FLAGS` and the
 *    installed Playwright, else "browser setup changed: regenerate baselines".
 * 2. One Chromium and one browser context per run (shard; `sharedCacheContext`, M24 §7.3), one page
 *    per case, device scale 1. The
 *    shared context keeps the IndexedDB Generation Cache warm, so only the first case of a Level
 *    and Quality pays a cold open (M21: a cold Look Target open at `high` takes minutes in
 *    SwiftShader); a case that waits for generation gets the Look Target ready limit. The page's canvas is tiny (160 × 90): captures
 *    render into their own 640 × 360 target, so a small canvas only makes the page's regular Frames
 *    between captures cheap.
 * 3. `/?level=&quality=&renderer=webgl2&automation=1&paused=1&seed=1&ui=0` (no sandbox UI, M05 §16.6),
 *    wait until ready.
 * 4. The case's `style` through `__toyart.setStyle` (instant).
 * 5. `step(30)`, settle (`settlePage`, M24 §3.5), then inside `measureUnchanged` (work pending
 *    or landing during the captures fails the case with TAE9052; no second settle, §3.5 note
 *    (CI)) `capturePixels({ deterministic: true })` twice: byte-identical (U6, U12); then, when
 *    the case checks a readability probe, one capture at the art-style reference size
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
 * "generation"` settles before stepping with the Look Target ready limit (step 5 settles after it:
 * the paused page's first Ticks request the Toy Figures); a `viewpoint` moves the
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
 * M22 (§19.1, §19.3): a case with a `ui` object captures a UI state (a default Screen, the HUD,
 * the dialogue box, the editor shell) as a page screenshot in its own browser context
 * (`visual_ui_capture.ts`), held to the overflow probe (TAE9731, `ui_overflow_probe.ts`) instead
 * of the checklist probes. A missing baseline is a new case like any other (ADR 0130).
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import type { Browser, Page } from "playwright";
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
import { runsFakeQueueTest, shardVisualCases } from "./visual_shards.ts";
import { captureUiCase } from "./visual_ui_capture.ts";
import { measureSettled, measureUnchanged, settlePage } from "./settle_page.ts";
import { sharedCacheContext } from "./shared_cache_context.ts";
import { registerFakeWorkQueue } from "./fake_work_queue.ts";
import {
  backendKey,
  BROWSER_SETUP_CHANGED,
  browserSetupProblems,
  type CaseCapture,
  evaluateCase,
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

/** M21 §17.2: settle (M24 §3.5), then move the hero to the case's viewpoint marker. */
async function prepareCase(page: Page, visualCase: VisualCase): Promise<void> {
  if (visualCase.waitFor === "generation") {
    await settlePage(page, { timeoutMs: caseReadyTimeoutMs(visualCase) });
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
  // The paused page's first Ticks request the Toy Figures (system `engine.toyFigures`): settle
  // again, or a slow runner captures before and after a figure lands (U12).
  await settlePage(page, { timeoutMs: caseReadyTimeoutMs(visualCase) });
  const options = { width, height, deterministic: true };
  const stepped = performance.now();
  let captured = stepped;
  // The page just settled: the captures run between two pendingWork() snapshots, and work
  // pending or landing during them fails the case (TAE9052).
  const { first, second, render, readability } = await measureUnchanged(
    page,
    `visual ${visualCase.id}`,
    async () => {
      const first = await capturePixels(page, options);
      const second = await capturePixels(page, options);
      // deno-lint-ignore no-window
      const render = await page.evaluate(() => window.__toyart!.renderInfo());
      captured = performance.now();
      const readability = needsReadabilityCapture(visualCase)
        ? await capturePixels(page, { ...READABILITY_CAPTURE, deterministic: true })
        : null;
      return { first, second, render, readability };
    },
  );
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

/**
 * M22 §19.1: one UI case, a page screenshot of a UI state (`visual_ui_capture.ts`) held to the
 * overflow probe (TAE9731, §19.3) and the guard log, then compared like every `match` case.
 */
async function runUiCase(
  browser: Browser,
  visualCase: VisualCase,
  writeLocal: boolean,
): Promise<{ key: string; entry: VisualCaseReport }> {
  const started = performance.now();
  const captured = await captureUiCase(browser, manifest, visualCase);
  try {
    console.log(
      `visual timing ${visualCase.id}: ${
        JSON.stringify({
          totalMs: Math.round(performance.now() - started),
          ...captured.stepsMs,
        })
      }`,
    );
    const key = backendKey(captured.render.backend, captured.render.adapter);
    const guard = await guardWarnings(captured.page, ["TAE2013", "TAE2023"]);
    const capture: CaseCapture = {
      actual: captured.first,
      repeatable: sameBytes(captured.first.rgba, captured.second.rgba),
      programs: captured.render.programs,
      drawCalls: captured.render.drawCalls,
      probes: [captured.probe],
      badCodes: [...guard, ...captured.consoleErrors.map((text) => `console error: ${text}`)],
    };
    const entry = await evaluateCase(manifest, visualCase, key, capture, { writeLocal });
    if (!capture.repeatable) {
      await writePng(
        new URL(`${key}/${visualCase.id}/second.png`, VISUAL_OUT_DIR),
        captured.second,
      );
    }
    return { key, entry };
  } finally {
    await captured.context.close();
  }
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
    // Pages share IndexedDB (the Generation Cache) but never Local Settings (M24 §7.3).
    const context = await sharedCacheContext(browser);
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
        if (visualCase.ui !== undefined) {
          const report = await runUiCase(browser, visualCase, writeLocal);
          key = report.key;
          measuredKeys.add(key);
          cases.push(report.entry);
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
    const failures = cases.filter((item) => item.status === "fail");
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

/** The error code and message of a rejection (a ToyArtError from `settle_page.ts`). */
function codeAndMessage(error: unknown): { code: string | undefined; message: string } {
  return {
    code: (error as { code?: string }).code,
    message: error instanceof Error ? error.message : String(error),
  };
}

Deno.test({
  name: "QA-24: a fake Work Queue fails settle and a capture by name (M24 §11.1)",
  // Run once: unsharded, or by the last visual shard only (the first holds the slowest case).
  ignore: !runsFakeQueueTest(parseVisualShard(Deno.env.get("TOYART_VISUAL_SHARD"))),
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const reference = manifest.cases.find((c) =>
      c.pending === undefined && c.waitFor === undefined
    );
    assert(reference !== undefined, "a reference case without generation waits");
    const browser = await launchSwiftShader();
    try {
      const { page } = await openSandbox(browser, caseQuery(manifest, reference), PAGE_VIEWPORT);
      const fake = await registerFakeWorkQueue(page, "e2e-fake");
      await fake.start();
      const stuck = codeAndMessage(
        await assertRejects(() => settlePage(page, { timeoutMs: 1_000 })),
      );
      assertEquals(stuck.code, "TAE9051", stuck.message);
      assert(stuck.message.includes("e2e-fake 1"), stuck.message);
      await fake.finish();
      await settlePage(page);
      const capture = { width: 64, height: 36, deterministic: true };
      const landed = codeAndMessage(
        await assertRejects(() =>
          measureUnchanged(page, "fake capture", async () => {
            await fake.start();
            await fake.finish();
            return await capturePixels(page, capture);
          })
        ),
      );
      assertEquals(landed.code, "TAE9052", landed.message);
      assert(landed.message.includes("e2e-fake"), landed.message);
      await fake.unregister();
      await measureSettled(page, "clean capture", () => capturePixels(page, capture));
    } finally {
      await browser.close();
    }
  },
});
