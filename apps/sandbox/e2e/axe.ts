/**
 * axe-core in Playwright pages (M05 contract §19.2 exit 7, §19.4): {@link runAxe} injects the
 * pinned `axe-core` 4.14.0 (imported as text; tests only, never in a bundle) and runs it on one
 * part of the page. Used by the sandbox and demo pause-menu checks. Not a test file.
 *
 * @module
 */

import type { Page } from "playwright";
import axeSource from "axe-core/axe.min.js" with { type: "text" };

/** One axe rule result, reduced to what a failure message needs (JSON-safe). */
export interface AxeRuleResult {
  readonly id: string;
  readonly impact: string | null;
  readonly help: string;
  /**
   * CSS selectors of the affected nodes, with axe's failure summary; `glyphText` is true for SVG
   * `<text>` inside a `<toy-glyph>` (keycap labels, whose contrast axe cannot decide, §19.2).
   */
  readonly nodes: readonly {
    readonly target: string;
    readonly summary: string;
    readonly glyphText: boolean;
  }[];
}

/** What {@link runAxe} returns. */
export interface AxeReport {
  readonly violations: readonly AxeRuleResult[];
  /** Checks axe could not decide (for example contrast over the canvas). */
  readonly incomplete: readonly AxeRuleResult[];
}

/** Options of {@link runAxe}. */
export interface AxeOptions {
  /** CSS selector of the part to check, e.g. `[data-toy-slot='modal']`. */
  readonly include: string;
  /** axe rule tags, e.g. ["wcag2a", "wcag2aa", "best-practice"]. */
  readonly tags: readonly string[];
}

/** The rule tags of the pause-menu checks (§19.2 exit 7). */
export const PAUSE_MENU_AXE_TAGS: readonly string[] = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
  "best-practice",
];

/** Injects axe-core once per page and runs it on `options.include`. */
export async function runAxe(page: Page, options: AxeOptions): Promise<AxeReport> {
  const loaded = await page.evaluate(() => "axe" in globalThis);
  if (!loaded) await page.addScriptTag({ content: axeSource });
  return await page.evaluate(async ({ include, tags }) => {
    type AxeNode = { target: unknown[]; failureSummary?: string; element?: Element };
    type AxeResult = { id: string; impact?: string | null; help: string; nodes: AxeNode[] };
    const axe = (globalThis as unknown as {
      axe: {
        run(
          context: unknown,
          options: unknown,
        ): Promise<{ violations: AxeResult[]; incomplete: AxeResult[] }>;
      };
    }).axe;
    const results = await axe.run({ include: [include] }, {
      runOnly: { type: "tag", values: tags },
      resultTypes: ["violations", "incomplete"],
      elementRef: true,
    });
    const reduce = (result: AxeResult) => ({
      id: result.id,
      impact: result.impact ?? null,
      help: result.help,
      nodes: result.nodes.map((node) => ({
        target: node.target.join(" "),
        summary: node.failureSummary ?? "",
        glyphText: node.element?.localName === "text" &&
          node.element.closest("toy-glyph") !== null,
      })),
    });
    return {
      violations: results.violations.map(reduce),
      incomplete: results.incomplete.map(reduce),
    };
  }, { include: options.include, tags: [...options.tags] });
}

/** A readable list of rule results for an assertion message. */
export function describeAxeResults(results: readonly AxeRuleResult[]): string {
  return results.map((result) =>
    `${result.id} (${result.impact ?? "n/a"}): ${result.help}\n` +
    result.nodes.map((node) => `  ${node.target}: ${node.summary}`).join("\n")
  ).join("\n");
}
