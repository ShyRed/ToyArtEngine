/**
 * Mounting the Touch Controls style sheet (M18 contract §12.5, §2.3): one `<style
 * data-toyart-touch>` on the Overlay root, filled with `TOUCH_CSS` once `touch_css.ts` has loaded.
 * The rules load on demand, so Games that never show Touch Controls do not ship them in the eager
 * bundle even though `mountTouchCss` is a member of `@toyart/ui`.
 *
 * @module
 */

import type { UiRuntime } from "../ui_runtime.ts";

/**
 * Adds the touch rules to the Overlay root once; returns their removal (a no-op when the Overlay
 * is not attached, or when the rules were already there). The element is in place at once; its
 * text arrives when the rules module has loaded ({@link touchCssLoaded}).
 */
export function mountTouchCss(ui: Pick<UiRuntime, "document" | "layer">): () => void {
  const document = ui.document;
  const root = ui.layer("touch")?.parentElement ?? null;
  if (document === null || root === null) return () => {};
  if (root.querySelector("style[data-toyart-touch]") !== null) return () => {};
  const style = document.createElement("style");
  style.setAttribute("data-toyart-touch", "");
  root.append(style);
  void touchCssLoaded().then((css) => void (style.textContent = css));
  return () => style.remove();
}

/** The touch rules (`TOUCH_CSS`), loaded on first use. */
export function touchCssLoaded(): Promise<string> {
  return import("./touch_css.ts").then((module) => module.TOUCH_CSS);
}
