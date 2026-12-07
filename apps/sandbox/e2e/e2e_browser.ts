/**
 * The browser of the cross-browser e2e tests (QA-12; M18 contract §17): `launchE2eBrowser`
 * launches the Playwright browser `TOYART_E2E_BROWSER` names (`chromium` by default, `firefox`,
 * `webkit`), with the pinned SwiftShader flags on Chromium only. `TOYART_E2E_FORCE_WEBGL2=1` makes
 * {@link withRenderer} add `renderer=webgl2` to every page query (the `webgl2` CI shard).
 *
 * Only `crossbrowser.e2e.ts` honours the variables; every other spec keeps Chromium. Not a test
 * file itself (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import { type Browser, chromium, firefox, webkit } from "playwright";
import {
  type E2eBrowserName,
  e2eBrowserName,
  forceWebgl2,
  launchOptionsFor,
} from "./e2e_browser_options.ts";

export { withRenderer } from "./e2e_browser_options.ts";
export type { E2eBrowserName } from "./e2e_browser_options.ts";

/** The browser of this run (`TOYART_E2E_BROWSER`). */
export function currentE2eBrowser(): E2eBrowserName {
  return e2eBrowserName(Deno.env.get("TOYART_E2E_BROWSER"));
}

/** Whether this run forces WebGL2 (`TOYART_E2E_FORCE_WEBGL2=1`). */
export function webgl2Forced(): boolean {
  return forceWebgl2(Deno.env.get("TOYART_E2E_FORCE_WEBGL2"));
}

/** Launches the browser `TOYART_E2E_BROWSER` names (§17). */
export function launchE2eBrowser(
  options: { readonly args?: readonly string[] } = {},
): Promise<Browser> {
  const name = currentE2eBrowser();
  const type = name === "firefox" ? firefox : name === "webkit" ? webkit : chromium;
  return type.launch(launchOptionsFor(name, options.args));
}
