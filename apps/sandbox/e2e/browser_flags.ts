/**
 * The pinned Chromium flags of every SwiftShader e2e test (M03 contract §13.3, invariant U12):
 * `hello.e2e.ts`, `platformer.e2e.ts`, `visual.e2e.ts`, `style_transition_*.e2e.ts`,
 * `quality.e2e.ts`, `capture.e2e.ts` and `split_view.e2e.ts` launch with them; the demo e2e test
 * launches with an equal copy (`apps/demo/e2e/browser_flags.ts`, checked by `browser_flags_test.ts`).
 *
 * `apps/sandbox/baselines/manifest.json` records the same list (`browser.flags`); `visual.e2e.ts`
 * fails with "browser setup changed: regenerate baselines" when they differ. Changing a flag is a
 * baseline-format change: the same PR regenerates the baselines (baselines/README.md).
 *
 * @module
 */

/** Chromium flags for deterministic WebGL2 on SwiftShader with sRGB output at device scale 1. */
export const SWIFTSHADER_FLAGS: readonly string[] = [
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--force-color-profile=srgb",
  "--force-device-scale-factor=1",
];
