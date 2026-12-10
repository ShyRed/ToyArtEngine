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
export const PINNED_SWIFTSHADER_FLAGS: readonly string[] = [
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--force-color-profile=srgb",
  "--force-device-scale-factor=1",
];

/** The software renderers an e2e run can ask for with `TOYART_E2E_RENDERER` (ADR 0130). */
export const E2E_RENDERERS = ["swiftshader", "llvmpipe"] as const;

/** One of {@link E2E_RENDERERS}. */
export type E2eRenderer = typeof E2E_RENDERERS[number];

/** The renderer `TOYART_E2E_RENDERER` (`value`) names; `swiftshader` when unset or empty. */
export function e2eRenderer(value: string | undefined): E2eRenderer {
  const name = (value ?? "").trim() || "swiftshader";
  if (!(E2E_RENDERERS as readonly string[]).includes(name)) {
    throw new Error(`TOYART_E2E_RENDERER="${name}" is not one of ${E2E_RENDERERS.join(", ")}`);
  }
  return name as E2eRenderer;
}

/**
 * The llvmpipe trial (ADR 0130): ANGLE on Mesa's EGL, whose software rasterizer llvmpipe runs on
 * every core, instead of SwiftShader. Same colour profile and scale as the pinned flags; the pixels
 * differ, so the trial shard runs no QA-04 cases.
 */
export const LLVMPIPE_FLAGS: readonly string[] = [
  "--use-angle=gl-egl",
  "--ignore-gpu-blocklist",
  "--force-color-profile=srgb",
  "--force-device-scale-factor=1",
];

/**
 * The Chromium flags every SwiftShader e2e test launches with: {@link PINNED_SWIFTSHADER_FLAGS},
 * or {@link LLVMPIPE_FLAGS} in the llvmpipe trial shard (`TOYART_E2E_RENDERER=llvmpipe`). The
 * name stays until the trial decides between them (M24).
 */
export const SWIFTSHADER_FLAGS: readonly string[] =
  e2eRenderer(Deno.env.get("TOYART_E2E_RENDERER")) === "llvmpipe"
    ? LLVMPIPE_FLAGS
    : PINNED_SWIFTSHADER_FLAGS;
