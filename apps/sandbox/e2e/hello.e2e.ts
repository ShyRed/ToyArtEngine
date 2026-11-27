/**
 * Playwright e2e test of the sandbox through `window.__toyart` on WebGL2 with SwiftShader (§12.6,
 * §14.4 of the M01 contract). Run by `deno task e2e`; not matched by the `deno test` globs.
 *
 * Exit criteria: the `move` Axis injected for 60 Ticks changes the toy's transform, the capture is a
 * non-blank PNG (`__toyart.capture` stats and the `game.renderer.capture()` Blob), the debug overlay
 * shows the backend, and `?renderer=webgl2` works.
 *
 * @module
 */

import { runHelloScenario } from "./hello_scenario.ts";

Deno.test({
  name: "the move Axis drives the toy for 60 Ticks and capture is non-blank (WebGL2)",
  // Playwright keeps its connection and timers alive between calls.
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await runHelloScenario("webgl2", {
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });
  },
});
