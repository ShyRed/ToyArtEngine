/**
 * QA-04 visual regression (M03 contract §13.3, §13.4, §16.1 exit criterion 2, invariants U9 and
 * U12): every case of `apps/sandbox/baselines/manifest.json` (6 reference Level × Quality Preset
 * cases, a 50/50 blend and three negative controls) captured in SwiftShader Chromium and compared
 * with the in-repo OKLab comparator. Run by `deno task e2e` and `deno task visual`.
 *
 * 1. The manifest's Chromium flags and Playwright version must equal `SWIFTSHADER_FLAGS` and the
 *    installed Playwright, else "browser setup changed: regenerate baselines".
 * 2. One Chromium, one page per case at 640 × 360, device scale 1.
 * 3. `/?level=&quality=&renderer=webgl2&automation=1&paused=1&seed=1`, wait until ready.
 * 4. The case's `style` through `__toyart.setStyle` (instant).
 * 5. `step(30)`, then `capturePixels({ deterministic: true })` twice: byte-identical (U6, U12);
 *    then one capture at the art-style reference size (1920×1080) for the readability probes.
 * 6. Baseline from `baselines/<key>/<id>.png` or `baselines/local/<key>/<id>.png`; a missing one
 *    fails only when `TOYART_VISUAL_REQUIRE` lists the key (CI), else it is reported and skipped;
 *    `--local` writes missing local baselines.
 * 7. `match` passes when the comparator, the checklist pixel probes, the program and draw-call
 *    budgets and the guard log (no TAE2013, no errors) hold; a negative control passes only when
 *    the comparator fails against its `against` baseline ("comparator not sensitive" otherwise).
 *    `negctl-gear-outline-off` must also fail `gearReadable`: the probe sees the gear's outline. A
 *    negative control must also stay within its `differsAtMost` bounds and pass its `probesPass`
 *    probes (its difference is the intended change, not a broken frame).
 * 8. With `TOYART_VISUAL_REQUIRE` set (CI), every case must measure one of those backend keys, and
 *    all cases the same key.
 * 9. Artifacts in `apps/sandbox/e2e/out/visual/<key>/<id>/` and `report.json`.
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
import {
  backendKey,
  BROWSER_SETUP_CHANGED,
  browserSetupProblems,
  type CaseCapture,
  evaluateCase,
  installedPlaywrightVersion,
  REPO_ROOT,
  VISUAL_OUT_DIR,
} from "./visual_runner.ts";

const manifest = await readVisualManifest(
  new URL("apps/sandbox/baselines/manifest.json", REPO_ROOT),
);

/** three's version from the root import map ("npm:three@0.187.0"). */
async function threeVersion(): Promise<string> {
  const root = JSON.parse(await Deno.readTextFile(new URL("deno.json", REPO_ROOT)));
  return String(root.imports.three).replace(/^npm:three@/, "");
}

/** Steps 4 and 5 plus the probe inputs, in the page. */
async function captureCase(page: Page, visualCase: VisualCase) {
  const { width, height, ticks } = manifest.capture;
  if (visualCase.style !== undefined) {
    // deno-lint-ignore no-window
    await page.evaluate((style) => window.__toyart!.setStyle(style as never), visualCase.style);
  }
  // deno-lint-ignore no-window
  await page.evaluate((n) => window.__toyart!.step(n), ticks);
  const options = { width, height, deterministic: true };
  const first = await capturePixels(page, options);
  const second = await capturePixels(page, options);
  // deno-lint-ignore no-window
  const render = await page.evaluate(() => window.__toyart!.renderInfo());
  const readability = await capturePixels(page, { ...READABILITY_CAPTURE, deterministic: true });
  const rects = await page.evaluate(({ width, height }) => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    const rect = (name: string) => {
      const [id] = t.find({ name });
      return id === undefined ? null : t.screenRect(id, { width, height });
    };
    return { hero: rect("hero"), gear: rect("gear") };
  }, READABILITY_CAPTURE);
  return { first, second, readability, info: { render, ...rects } };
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
    const browser = await launchSwiftShader();
    const cases: VisualCaseReport[] = [];
    const measuredKeys = new Set<string>();
    let key = "unknown";
    try {
      for (const visualCase of manifest.cases) {
        const { width, height } = manifest.capture;
        const query =
          `level=${visualCase.level}&quality=${visualCase.quality}&renderer=webgl2&automation=1&paused=1&seed=1`;
        const { page, consoleErrors } = await openSandbox(browser, query, { width, height });
        try {
          const { first, second, readability, info } = await captureCase(page, visualCase);
          key = backendKey(info.render.backend, info.render.adapter);
          measuredKeys.add(key);
          const guard = await guardWarnings(page);
          const capture: CaseCapture = {
            actual: first,
            repeatable: sameBytes(first.rgba, second.rgba),
            programs: info.render.programs,
            drawCalls: info.render.drawCalls,
            probes: runChecklistProbes(first, { hero: info.hero, gear: info.gear }, readability),
            badCodes: [
              ...guard,
              ...consoleErrors.map((text) => `console error: ${text}`),
            ],
          };
          cases.push(await evaluateCase(manifest, visualCase, key, capture, { writeLocal }));
        } finally {
          await page.close();
        }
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
    }
    const failures = cases.filter((item) => item.status === "fail");
    assertEquals(
      failures.map((item) => `${item.id}: ${item.failure}`),
      [],
      "failing QA-04 cases (see apps/sandbox/e2e/out/visual/)",
    );
    assertEquals(cases.length, manifest.cases.length);
    assertEquals(measuredKeys.size, 1, `every case measures one backend key: ${[...measuredKeys]}`);
    // Non-tautology of checklist item 6: without its outline the Diorama gear is not readable.
    const gearOff = cases.find((item) => item.id === "negctl-gear-outline-off");
    const gearProbe = gearOff?.probes.find((probe) => probe.name === "gearReadable");
    assertEquals(
      gearProbe?.pass,
      false,
      `gearReadable without the gear outline: ${gearProbe?.detail}`,
    );
  },
});
