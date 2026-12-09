/**
 * Every new M21 post or lighting node draws a forced-WebGL2 smoke Frame (M21 contract §20.1): for
 * each entry of `M21_RENDER_NODES` (`render_nodes_list.ts`) the page of its Level is opened (one
 * page per Level, reused by consecutive entries), switched to the entry's Quality
 * (`__toyart.setQuality`) and style (`__toyart.setStyle`), and must show a drawn 640 × 360 capture
 * (not black, not one colour) with no console error, no error code, no TAE2013 and no TAE2023.
 *
 * Runs in the `render-nodes-*` CI shards (`TOYART_E2E_FORCE_WEBGL2=1`, SwiftShader), each taking
 * the entries of its Levels (`TOYART_E2E_LEVELS`, `level_shard.ts`): the Glade's cold switch to
 * `high` alone takes minutes there. An entry whose Level
 * does not exist yet (the Look Target Levels and the Toy Figure crowd, added after the M21
 * integration) is an ignored step with a note. A node that cannot run on WebGL2 must have a
 * documented `low` replacement (an Implementation note and `docs/procedural-art.md`); its entry
 * then checks the replacement's Frame.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { Browser } from "playwright";
import { base64ToBytes } from "../../../tools/visual/rgba_image.ts";
import { undrawnProblem } from "./look_checks.ts";
import { levelAvailable, missingLevelNote } from "./look_levels.ts";
import { failingLogged, launchLookBrowser, openLookPage, whenGenerated } from "./look_page.ts";
import { type AutomationPage, unexpectedErrors, waitFrames } from "./perf_page.ts";
import { M21_RENDER_NODES, type RenderNodeCase } from "./render_nodes_list.ts";
import { inLevelShard, levelShardFromEnv } from "./level_shard.ts";

/** The page of the current Level, opened at the first entry's Quality. */
interface OpenLevel {
  readonly level: string;
  readonly opened: AutomationPage;
}

/** Switches the page to the entry's Quality and style and returns its problems. */
async function nodeProblems(opened: AutomationPage, node: RenderNodeCase): Promise<string[]> {
  const page = opened.page;
  await page.evaluate(async ({ quality, style }) => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    if (t.renderInfo().quality !== quality) await t.setQuality(quality as never);
    if (style !== undefined) t.setStyle(style as never);
  }, { quality: node.quality, style: node.style });
  await whenGenerated(page);
  await waitFrames(page, 3);
  const raw = await page.evaluate(() =>
    // deno-lint-ignore no-window
    window.__toyart!.capturePixels({ width: 640, height: 360, deterministic: true })
  );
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

/** The open page for `node`'s Level: the current one, or a fresh page (the old one closed). */
async function pageFor(
  browser: Browser,
  current: OpenLevel | null,
  node: RenderNodeCase,
): Promise<OpenLevel> {
  if (current?.level === node.level) return current;
  await current?.opened.close();
  return { level: node.level, opened: await openLookPage(browser, node.level, node.quality) };
}

Deno.test({
  name: "M21 §20.1: every new post and lighting node draws a WebGL2 Frame without errors",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn(t) {
    const shard = levelShardFromEnv();
    const browser = await launchLookBrowser();
    let current: OpenLevel | null = null;
    try {
      for (const node of M21_RENDER_NODES.filter((entry) => inLevelShard(shard, entry.level))) {
        const name = `${node.label} (${node.level} at ${node.quality})`;
        if (!await levelAvailable(node.level)) {
          console.log(missingLevelNote(node.level, `render node ${node.label}`));
          await t.step({ name, ignore: true, fn: () => {} });
          continue;
        }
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
