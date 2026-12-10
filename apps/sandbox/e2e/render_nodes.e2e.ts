/**
 * Every new M21 post or lighting node draws a forced-WebGL2 smoke Frame (M21 contract §20.1): for
 * each entry of `M21_RENDER_NODES` (`render_nodes_list.ts`) the page of its Level is opened (one
 * page per Level, reused by consecutive entries), switched to the entry's Quality
 * (`__toyart.setQuality`) and style (`__toyart.setStyle`), and must show a drawn 640 × 360 capture
 * (not black, not one colour) with no console error, no error code, no TAE2013 and no TAE2023
 * (`nodeProblems` in `look_checks_page.ts`).
 *
 * On SwiftShader the pages are 160 × 90 (`checkViewport`): the captures render at their own size,
 * and the Frames in between stay cheap.
 *
 * This file takes the entries on Levels other than the Look Targets; `look_targets.e2e.ts` checks
 * a Look Target's entries on the page it opens for that Level anyway. CI runs it in the
 * `render-nodes` shard (`TOYART_E2E_FORCE_WEBGL2=1`, SwiftShader); `TOYART_E2E_LEVELS` and
 * `TOYART_E2E_QUALITIES` narrow it (`level_shard.ts`). An entry whose Level file is missing fails
 * the test. A node that cannot run on WebGL2 must have a documented `low` replacement (an
 * Implementation note and `docs/procedural-art.md`); its entry then checks the replacement's
 * Frame.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { Browser } from "playwright";
import { LOOK_LEVELS, requireLevel } from "./look_levels.ts";
import { checkViewport, launchLookBrowser, openWarmLookPage } from "./look_page.ts";
import { nodeProblems } from "./look_checks_page.ts";
import type { AutomationPage } from "./perf_page.ts";
import { M21_RENDER_NODES, type RenderNodeCase } from "./render_nodes_list.ts";
import { inLevelShard, inQualityShard, levelShardFromEnv } from "./level_shard.ts";

/** The page of the current Level, opened at the first entry's Quality. */
interface OpenLevel {
  readonly level: string;
  readonly opened: AutomationPage;
}

/** The open page for `node`'s Level: the current one, or a fresh page (the old one closed). */
async function pageFor(
  browser: Browser,
  current: OpenLevel | null,
  node: RenderNodeCase,
): Promise<OpenLevel> {
  if (current?.level === node.level) return current;
  await current?.opened.close();
  const opened = await openWarmLookPage(browser, node.level, node.quality, {}, checkViewport());
  return { level: node.level, opened };
}

/** The entries this file runs: not on a Look Target Level, in the run's Levels and Qualities. */
function entriesOfRun(): RenderNodeCase[] {
  const shard = levelShardFromEnv();
  const lookLevels = new Set<string>(LOOK_LEVELS.map((level) => level.name));
  return M21_RENDER_NODES.filter((entry) =>
    !lookLevels.has(entry.level) && inLevelShard(shard, entry.level) &&
    inQualityShard(shard, entry.quality)
  );
}

Deno.test({
  name: "M21 §20.1: every new post and lighting node draws a WebGL2 Frame without errors",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn(t) {
    const browser = await launchLookBrowser();
    let current: OpenLevel | null = null;
    try {
      for (const node of entriesOfRun()) {
        const name = `${node.label} (${node.level} at ${node.quality})`;
        await requireLevel(node.level);
        current = await pageFor(browser, current, node);
        const opened = current.opened;
        await t.step(name, async () => {
          assertEquals(await nodeProblems(opened, node), [], `${node.label}: ${node.why}`);
        });
      }
    } finally {
      await current?.opened.close();
      await browser.close();
    }
  },
});
