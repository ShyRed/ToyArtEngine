/**
 * Loading tips of the default Screens (UI-22, M22 contract §13.3): `installDefaultScreens` hands
 * the tips (`DefaultScreensOptions.loadingTips`, default `engine.tip.1` to `engine.tip.5`) to the ui loading
 * screen, which shows one at a time and changes it every {@link LOADING_TIP_S} seconds (only
 * between loads with reduced motion). An empty list shows none.
 *
 * Internal module of `@toyart/engine/screens`.
 *
 * @module
 */

import type { UiRuntime, UiRuntimeInternal } from "@toyart/ui";

/** Seconds a loading tip stays before the next one (TUNED). */
export const LOADING_TIP_S = 6;

/** The engine's own tips (String Table keys in the opt-in engine tables). */
export const DEFAULT_LOADING_TIPS: readonly string[] = /* @__PURE__ */ Object.freeze([
  "engine.tip.1",
  "engine.tip.2",
  "engine.tip.3",
  "engine.tip.4",
  "engine.tip.5",
]);

/**
 * Sets the loading tips of `ui`; returns a removal that clears them again. The composed ui runtime
 * carries the seam; a test double without it shows no tips.
 */
export function installLoadingTips(
  ui: UiRuntime,
  tips: readonly string[] = DEFAULT_LOADING_TIPS,
): () => void {
  const seam = ui as UiRuntime & Partial<Pick<UiRuntimeInternal, "setLoadingTips">>;
  if (typeof seam.setLoadingTips !== "function") return () => {};
  seam.setLoadingTips(tips, LOADING_TIP_S);
  let installed = true;
  return () => {
    if (!installed) return;
    installed = false;
    seam.setLoadingTips?.([], LOADING_TIP_S);
  };
}
