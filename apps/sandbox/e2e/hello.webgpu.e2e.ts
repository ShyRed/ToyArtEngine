/**
 * The `hello.e2e.ts` scenario on `?renderer=webgpu`; skipped unless `TOYART_E2E_WEBGPU=1` (manual or
 * GPU runners, §14.4 of the M01 contract). M03 (§15.9, §16.3): afterwards a 2 s Diorama → Storybook
 * transition, one `step(1)` and one rendered Frame per Tick, builds no node, creates no pipeline and
 * keeps the live program count on real WebGPU; no TAE2013.
 *
 * `TOYART_E2E_CHANNEL` picks an installed browser channel (for example `msedge`) where Playwright's
 * own Chromium build has no WebGPU adapter.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { runHelloScenario } from "./hello_scenario.ts";
import { loggedCodes, recompileCounters, stepAndRender } from "./sandbox_page.ts";

Deno.test({
  name: "the move Axis drives the toy for 60 Ticks and capture is non-blank (WebGPU)",
  ignore: Deno.env.get("TOYART_E2E_WEBGPU") !== "1",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await runHelloScenario("webgpu", {
      channel: Deno.env.get("TOYART_E2E_CHANNEL"),
      args: ["--enable-unsafe-webgpu"],
    }, async (page) => {
      await stepAndRender(page, 10); // the scenario's captures may leave warm-up work behind
      const before = await recompileCounters(page);
      // deno-lint-ignore no-window
      await page.evaluate(() => window.__toyart!.setStyle("storybook", { durationS: 2 }));
      await stepAndRender(page, 120);
      const after = await recompileCounters(page);
      assertEquals(after.nodeBuilds - before.nodeBuilds, 0, "node builds during the transition");
      assertEquals(after.pipelinesCreated - before.pipelinesCreated, 0, "pipelines created");
      assertEquals(after.programs, before.programs, "live programs");
      assertEquals((await loggedCodes(page)).filter((code) => code === "TAE2013"), []);
    });
  },
});
