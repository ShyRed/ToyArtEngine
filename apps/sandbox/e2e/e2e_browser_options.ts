/**
 * The pure part of `e2e_browser.ts` (M18 contract §17): which browser `TOYART_E2E_BROWSER` names,
 * whether `TOYART_E2E_FORCE_WEBGL2` forces WebGL2, the launch flags per browser and the page query
 * rewrite. Imports no Playwright code, so unit tests load it without browser permissions.
 *
 * @module
 */

import type { LaunchOptions } from "playwright";
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";

/** The Playwright browsers the e2e tests can run in. */
export const E2E_BROWSERS = ["chromium", "firefox", "webkit"] as const;

/** One of {@link E2E_BROWSERS}. */
export type E2eBrowserName = typeof E2E_BROWSERS[number];

/** The browser `TOYART_E2E_BROWSER` names (`value`); `chromium` when unset or empty. */
export function e2eBrowserName(value: string | undefined): E2eBrowserName {
  const name = (value ?? "").trim() || "chromium";
  if (!(E2E_BROWSERS as readonly string[]).includes(name)) {
    throw new Error(
      `TOYART_E2E_BROWSER="${name}" is not one of ${E2E_BROWSERS.join(", ")}`,
    );
  }
  return name as E2eBrowserName;
}

/** True when `TOYART_E2E_FORCE_WEBGL2` (`value`) is "1". */
export function forceWebgl2(value: string | undefined): boolean {
  return value === "1";
}

/**
 * Whether `TOYART_E2E_ALLOW_NO_WEBGL` (`value`, comma-separated browser names) lets `name` show
 * TAE2001 instead of running the cross-browser cases (M18 §0.1). Never for Chromium, whose
 * SwiftShader always offers WebGL2; without the variable a browser without WebGL2 fails the run.
 */
export function noWebglAllowed(name: E2eBrowserName, value: string | undefined): boolean {
  if (name === "chromium") return false;
  return (value ?? "").split(",").map((entry) => entry.trim()).includes(name);
}

/**
 * Firefox preferences of the e2e runs. A CI runner has no GPU, and Firefox blocklists WebGL2 on
 * its software GL ("AllowWebgl2:false restricts context creation on this system"), so every page
 * would show TAE2001. `webgl.force-enabled` alone did not lift it on the runner, so
 * `gfx.blocklist.all: -1` also allows every blocklisted graphics feature (WebGL2 among them), as
 * `--enable-unsafe-swiftshader` does for Chromium. Headless Firefox then still found no native
 * GL ("tryNativeGL", also with EGL forced), so the `firefox` CI shard runs it headed on a virtual
 * X display ({@link headedRun}, `xvfb-run`), where Mesa's llvmpipe serves GLX.
 */
export const FIREFOX_E2E_PREFS: Readonly<Record<string, boolean | number>> = {
  "webgl.force-enabled": true,
  "gfx.blocklist.all": -1,
};

/** True when `TOYART_E2E_HEADED` (`value`) is "1": the browser opens a window (under `xvfb-run` in CI). */
export function headedRun(value: string | undefined): boolean {
  return value === "1";
}

/** Launch options of `name`: the SwiftShader flags on Chromium, the WebGL prefs on Firefox, plus `args`. */
export function launchOptionsFor(
  name: E2eBrowserName,
  args: readonly string[] = [],
  headed = false,
): LaunchOptions {
  const window = headed ? { headless: false } : {};
  if (name === "chromium") return { args: [...SWIFTSHADER_FLAGS, ...args], ...window };
  if (name === "firefox") {
    return { args: [...args], firefoxUserPrefs: { ...FIREFOX_E2E_PREFS }, ...window };
  }
  return { args: [...args], ...window };
}

/** `query` with `renderer=webgl2` when `forced`, replacing any renderer it names. */
export function withRenderer(query: string, forced: boolean): string {
  if (!forced) return query;
  const params = new URLSearchParams(query);
  params.set("renderer", "webgl2");
  return params.toString();
}
