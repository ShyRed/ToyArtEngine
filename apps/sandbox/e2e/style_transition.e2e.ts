/**
 * Exit criterion 3, zero shader recompiles (M03 contract §15.9, §16.1, invariants U1 and U3): on
 * `referenceDiorama` at `high` in SwiftShader WebGL2, 2 s transitions Diorama → Storybook,
 * Storybook → Diorama (Storybook hides the `characters`/`interactive` hulls, Diorama shows them)
 * and 50/50 → Storybook, with one `step(1)` and one rendered Frame per Tick, change neither
 * `nodeBuilds` nor `pipelinesCreated` nor `programs`; the guard log stays empty and the programs
 * stay within the manifest budget.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { StyleSpec } from "@toyart/engine";
import { readVisualManifest } from "../../../tools/visual/visual_manifest.ts";
import {
  launchSwiftShader,
  loggedCodes,
  openSandbox,
  recompileCounters,
  stepAndRender,
} from "./sandbox_page.ts";

const manifest = await readVisualManifest(new URL("../baselines/manifest.json", import.meta.url));

/** 2 s at 60 Ticks per second. */
const TRANSITION_TICKS = 120;
/** Frames rendered after the load and the instant start style, before measuring. */
const WARM_UP_FRAMES = 10;

/** The three transitions of exit criterion 3. */
const SCENARIOS: readonly {
  readonly name: string;
  readonly from: StyleSpec;
  readonly to: StyleSpec;
}[] = [
  { name: "Diorama → Storybook", from: "diorama", to: "storybook" },
  { name: "Storybook → Diorama", from: "storybook", to: "diorama" },
  { name: "50/50 → Storybook", from: { blend: { diorama: 0.5, storybook: 0.5 } }, to: "storybook" },
];

for (const scenario of SCENARIOS) {
  Deno.test({
    name: `a 2 s ${scenario.name} transition builds no node, pipeline or program`,
    sanitizeOps: false,
    sanitizeResources: false,
    async fn() {
      const browser = await launchSwiftShader();
      try {
        const { page, consoleErrors } = await openSandbox(
          browser,
          "level=referenceDiorama&quality=high&renderer=webgl2&automation=1&paused=1",
          { width: 960, height: 540 },
        );
        // deno-lint-ignore no-window
        await page.evaluate((spec) => window.__toyart!.setStyle(spec as never), scenario.from);
        await stepAndRender(page, WARM_UP_FRAMES);
        const before = await recompileCounters(page);
        await page.evaluate(
          // deno-lint-ignore no-window
          (spec) => window.__toyart!.setStyle(spec as never, { durationS: 2 }),
          scenario.to,
        );
        // deno-lint-ignore no-window
        const started = await page.evaluate(() => window.__toyart!.style().transitioning);
        await stepAndRender(page, TRANSITION_TICKS);
        const after = await recompileCounters(page);
        // deno-lint-ignore no-window
        const ended = await page.evaluate(() => window.__toyart!.style().transitioning);
        assertEquals([started, ended], [true, false], "the transition runs for 120 Ticks");
        assertEquals(after.nodeBuilds - before.nodeBuilds, 0, "node builds during the transition");
        assertEquals(after.pipelinesCreated - before.pipelinesCreated, 0, "pipelines created");
        assertEquals(after.programs, before.programs, "live programs");
        assert(
          after.programs <= manifest.programBudget.high,
          `programs ${after.programs} > budget ${manifest.programBudget.high}`,
        );
        assertEquals((await loggedCodes(page)).filter((code) => code === "TAE2013"), []);
        assertEquals(consoleErrors, []);
      } finally {
        await browser.close();
      }
    },
  });
}
