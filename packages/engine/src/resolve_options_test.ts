/**
 * Browser option resolution (§8.3) and owner decision 1 (§8.5): `window.__toyart`, `?debug` and
 * `?automation` only in dev builds or builds with `VITE_TOYART_AUTOMATION=true`; M03 `?quality`
 * and `?style` (§12.2).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs, setLogLevel } from "@toyart/core";
import { dioramaPreset } from "@toyart/style";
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

Deno.test("?quality overrides the quality option; auto turns the step-down monitor on (M03 §12.2)", () => {
  assertEquals(resolve(production, undefined).autoQuality, true, "the default is auto");
  const fixed = resolve(production, "?quality=medium", { quality: "high" });
  assertEquals([fixed.quality, fixed.autoQuality], ["medium", false]);
  const auto = resolve(production, "?quality=auto", { quality: "low" });
  assertEquals(
    [auto.quality, auto.autoQuality],
    ["high", true],
    "no coarse pointer outside browsers",
  );
  assertEquals(resolve(production, undefined, { quality: "low" }).autoQuality, false);
});

Deno.test("?style overrides the style option; unknown Style Preset ids log TAE9004 and are ignored", () => {
  assertEquals(resolve(production, "?style=diorama:0.7,storybook:0.3").style, {
    blend: { diorama: 0.7, storybook: 0.3 },
  });
  assertEquals(resolve(production, undefined).style, undefined);
  const logs = captureLogs();
  try {
    assertEquals(resolve(production, "?style=nightLook").style, undefined);
    assertEquals(logs.records.filter((r) => r.code === "TAE9004").length, 1);
  } finally {
    logs.dispose();
  }
  const custom = { ...structuredClone(dioramaPreset), id: "nightLook" };
  assertEquals(resolve(production, "?style=nightLook", { stylePresets: [custom] }).style, {
    blend: { nightLook: 1 },
  });
});

Deno.test("the Luminance Guard reads back unless an automation build says ?luminanceGuard=0", () => {
  assertEquals(resolve(production, "?luminanceGuard=0").luminanceGuard, true);
  assertEquals(resolve(automationBuild, "").luminanceGuard, true);
  assertEquals(resolve(automationBuild, "?luminanceGuard=0").luminanceGuard, false);
  assertEquals(resolve(dev, "?luminanceGuard=0").luminanceGuard, false);
});
