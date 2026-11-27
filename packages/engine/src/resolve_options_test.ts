/**
 * Browser option resolution (§8.3) and owner decision 1 (§8.5): `window.__toyart`, `?debug` and
 * `?automation` only in dev builds or builds with `VITE_TOYART_AUTOMATION=true`.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { setLogLevel } from "@toyart/core";
import { buildFlagsFromEnv } from "./build_flags.ts";
import { type BuildFlags, resolveBrowserOptions } from "./resolve_options.ts";

const production: BuildFlags = { isDevBuild: false, devToolsAllowed: false };
const automationBuild: BuildFlags = { isDevBuild: false, devToolsAllowed: true };
const dev: BuildFlags = { isDevBuild: true, devToolsAllowed: true };
const options = { container: "#game" } as const;
const search = "?automation=1&debug=1";

/** Resolution logs ignored URL options; keep the process-wide level as tests expect it. */
function resolve(flags: BuildFlags, query: string | undefined, extra = {}) {
  try {
    return resolveBrowserOptions({ ...options, ...extra }, flags, query);
  } finally {
    setLogLevel("*", "info");
  }
}

Deno.test("a production build ignores ?automation and ?debug: no automation, no debug", () => {
  for (const query of [undefined, "", search]) {
    const resolved = resolve(production, query);
    assertEquals(
      [resolved.automation, resolved.debug, resolved.common.simulation.validate],
      [false, false, false],
      `query ${query}`,
    );
  }
});

Deno.test("a production build still honors explicit options", () => {
  const resolved = resolve(production, search, { debug: true });
  assertEquals([resolved.debug, resolved.automation], [true, true]);
  assertEquals(resolve(production, search, { automation: true }).debug, false);
});

Deno.test("an automation build honors the URL options; dev builds default them on", () => {
  assertEquals(resolve(automationBuild, "").automation, false);
  const fromUrl = resolve(automationBuild, search);
  assertEquals([fromUrl.automation, fromUrl.debug], [true, true]);
  const devDefault = resolve(dev, "");
  assertEquals([devDefault.automation, devDefault.debug], [true, true]);
  assertEquals(resolve(dev, "?debug=0").automation, false, "automation follows debug");
});

Deno.test("build flags from Vite's env: DEV false and no flag is production", () => {
  assertEquals(buildFlagsFromEnv({ DEV: false }), production);
  assertEquals(buildFlagsFromEnv({ DEV: false, VITE_TOYART_AUTOMATION: "true" }), automationBuild);
  assertEquals(buildFlagsFromEnv({ DEV: false, VITE_TOYART_AUTOMATION: "1" }), production);
  assertEquals(buildFlagsFromEnv({ DEV: true }), dev);
  assertEquals(buildFlagsFromEnv(undefined), dev, "outside Vite counts as a dev build");
});
