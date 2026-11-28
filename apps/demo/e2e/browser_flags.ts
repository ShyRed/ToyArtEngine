/**
 * The pinned Chromium flags of the demo's e2e test (M03 contract §16.3, invariant U12): the same
 * list as the sandbox's `SWIFTSHADER_FLAGS` (deterministic WebGL2 on SwiftShader, sRGB output,
 * device scale 1). The demo imports nothing from the sandbox (`demo_imports_test.ts`), so the list is
 * repeated here; the sandbox's `browser_flags_test.ts` checks that both stay equal.
 *
 * @module
 */

/** Chromium flags for deterministic WebGL2 on SwiftShader with sRGB output at device scale 1. */
export const DEMO_SWIFTSHADER_FLAGS: readonly string[] = [
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--force-color-profile=srgb",
  "--force-device-scale-factor=1",
];
