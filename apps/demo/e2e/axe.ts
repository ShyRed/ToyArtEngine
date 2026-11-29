/**
 * axe-core accessibility check for the demo's Playwright test (M05 contract §19.2, exit criterion 7):
 * injects axe-core 4.14.0 (imported as text, tests only, never in a bundle) into the page and runs
 * it on one part of the page. The demo imports nothing from the sandbox (`demo_imports_test.ts`), so
 * it carries its own copy of this small helper.
 *
 * @module
 */

import axeSource from "axe-core/axe.min.js" with { type: "text" };
import type { Page } from "playwright";

/** One axe rule result, reduced to what a failing assertion should print. */
export interface AxeRuleResult {
  readonly id: string;
  readonly impact: string | null;
  readonly help: string;
  /** CSS selectors of the offending nodes. */
  readonly targets: readonly string[];
  /**
   * The targets that are not SVG `<text>` inside a `<toy-glyph>` (keycap labels, whose contrast
   * axe cannot decide; M05 contract §19.2 exit 7 note).
   */
  readonly targetsOutsideGlyphs: readonly string[];
  /** Why axe flagged them (distinct check messages). */
  readonly why: readonly string[];
}

/** What {@link runAxe} reports. */
export interface AxeReport {
  readonly violations: readonly AxeRuleResult[];
  /** Rules axe could not decide (e.g. contrast over an image). */
  readonly incomplete: readonly AxeRuleResult[];
}

/** Options of {@link runAxe}. */
export interface AxeOptions {
  /** CSS selector of the part of the page to check. */
  readonly include: string;
  /** axe rule tags to run (e.g. "wcag2aa", "best-practice"). */
  readonly tags: readonly string[];
}

/** Runs axe-core on `options.include` in `page`. */
export async function runAxe(page: Page, options: AxeOptions): Promise<AxeReport> {
  const loaded = await page.evaluate(() => "axe" in globalThis);
  if (!loaded) await page.addScriptTag({ content: axeSource });
  return await page.evaluate(async ({ include, tags }) => {
    type Result = {
      id: string;
      impact?: string | null;
      help: string;
      nodes: {
        target: unknown[];
        any: { message: string }[];
        all: { message: string }[];
        element?: Element;
      }[];
    };
    type Axe = {
      run(
        context: unknown,
        options: unknown,
      ): Promise<{ violations: Result[]; incomplete: Result[] }>;
    };
    const axe = (globalThis as unknown as { axe: Axe }).axe;
    const result = await axe.run({ include: [include] }, {
      runOnly: { type: "tag", values: tags },
      elementRef: true,
    });
    const reduce = (entry: Result) => ({
      id: entry.id,
      impact: entry.impact ?? null,
      help: entry.help,
      targets: entry.nodes.map((node) => node.target.join(" ")),
      targetsOutsideGlyphs: entry.nodes.filter((node) =>
        !(node.element?.localName === "text" && node.element.closest("toy-glyph") !== null)
      ).map((node) => node.target.join(" ")),
      why: [
        ...new Set(
          entry.nodes.flatMap((node) => [...node.any, ...node.all].map((check) => check.message)),
        ),
      ],
    });
    return { violations: result.violations.map(reduce), incomplete: result.incomplete.map(reduce) };
  }, { include: options.include, tags: [...options.tags] });
}
