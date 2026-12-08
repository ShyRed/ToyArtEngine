/**
 * `e2e_browser.ts` (M18 §17): `TOYART_E2E_BROWSER` picks chromium, firefox or webkit (chromium by
 * default, anything else throws), the SwiftShader flags go to Chromium only, and
 * `TOYART_E2E_FORCE_WEBGL2=1` rewrites the page query to `renderer=webgl2`.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import {
  e2eBrowserName,
  forceWebgl2,
  headedRun,
  launchOptionsFor,
  noWebglAllowed,
  withRenderer,
} from "./e2e_browser_options.ts";

Deno.test("e2eBrowserName: chromium by default, the three Playwright browsers, nothing else", () => {
  assertEquals(e2eBrowserName(undefined), "chromium");
  assertEquals(e2eBrowserName(""), "chromium");
  assertEquals(e2eBrowserName("firefox"), "firefox");
  assertEquals(e2eBrowserName(" webkit "), "webkit");
  assertThrows(() => e2eBrowserName("safari"), Error, "chromium, firefox, webkit");
});

Deno.test("launchOptionsFor: SwiftShader flags on Chromium only, WebGL forced on Firefox", () => {
  assertEquals(launchOptionsFor("chromium", ["--x"]).args, [...SWIFTSHADER_FLAGS, "--x"]);
  assertEquals(launchOptionsFor("chromium").firefoxUserPrefs, undefined);
  assertEquals(launchOptionsFor("firefox").args, []);
  assertEquals(launchOptionsFor("firefox").firefoxUserPrefs, {
    "webgl.force-enabled": true,
    "gfx.blocklist.all": -1,
  });
  assertEquals(launchOptionsFor("webkit", ["--y"]), { args: ["--y"] });
});

Deno.test("TOYART_E2E_HEADED=1 opens a window; headless otherwise", () => {
  assertEquals(headedRun("1"), true);
  assertEquals(headedRun(undefined), false);
  assertEquals(headedRun("0"), false);
  assertEquals(launchOptionsFor("firefox", [], true).headless, false);
  assertEquals(launchOptionsFor("firefox").headless, undefined);
});

Deno.test("withRenderer forces webgl2 only when asked", () => {
  assertEquals(forceWebgl2("1"), true);
  assertEquals(forceWebgl2(undefined), false);
  assertEquals(forceWebgl2("0"), false);
  assertEquals(withRenderer("level=hello&automation=1", false), "level=hello&automation=1");
  assertEquals(
    withRenderer("level=hello&renderer=webgpu&automation=1", true),
    "level=hello&renderer=webgl2&automation=1",
  );
  assertEquals(withRenderer("level=hello", true), "level=hello&renderer=webgl2");
});

Deno.test("noWebglAllowed: only a browser TOYART_E2E_ALLOW_NO_WEBGL lists, never Chromium", () => {
  assertEquals(noWebglAllowed("firefox", undefined), false, "no variable: TAE2001 fails the run");
  assertEquals(noWebglAllowed("firefox", ""), false);
  assertEquals(noWebglAllowed("firefox", "firefox"), true);
  assertEquals(noWebglAllowed("webkit", "firefox, webkit"), true);
  assertEquals(noWebglAllowed("webkit", "firefox"), false);
  assertEquals(noWebglAllowed("chromium", "chromium"), false);
});
