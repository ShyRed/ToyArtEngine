/**
 * The `hello.e2e.ts` scenario on `?renderer=webgpu`; skipped unless `TOYART_E2E_WEBGPU=1` (manual or
 * GPU runners, §14.4 of the M01 contract).
 *
 * `TOYART_E2E_CHANNEL` picks an installed browser channel (for example `msedge`) where Playwright's
 * own Chromium build has no WebGPU adapter.
 *
 * @module
 */

import { runHelloScenario } from "./hello_scenario.ts";

Deno.test({
  name: "the move Axis drives the toy for 60 Ticks and capture is non-blank (WebGPU)",
  ignore: Deno.env.get("TOYART_E2E_WEBGPU") !== "1",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await runHelloScenario("webgpu", {
      channel: Deno.env.get("TOYART_E2E_CHANNEL"),
      args: ["--enable-unsafe-webgpu"],
    });
  },
});
