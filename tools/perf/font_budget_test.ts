/**
 * The font budget (M22 contract §4.6): the vendored files are within `limits.fonts` of the
 * committed budget file, the limits are the vendored sizes + 10 % (rounded up), the preload is
 * Nunito Latin only, and a measurement over a limit is a problem.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { DEFAULT_PERF_LIMITS, readBudgets } from "./budgets.ts";
import { compareFonts, measureFonts, VENDORED_FONT_TABLES } from "./font_budget.ts";

Deno.test("the vendored fonts are within limits.fonts of the budget file", async () => {
  const budgets = await readBudgets();
  const result = compareFonts(await measureFonts(), budgets.limits.fonts);
  assertEquals(result.problems, []);
  assertEquals(result.lines.length, 3);
});

Deno.test("the limits are the vendored sizes + 10 %, the preload is Nunito Latin only", async () => {
  const measured = await measureFonts();
  const nunitoLatin = VENDORED_FONT_TABLES.player.find((file) =>
    file.family === "Nunito" && file.subset === "latin"
  )!;
  assertEquals(measured.preloadBytes, (await Deno.stat(new URL(nunitoLatin.url))).size);
  for (const key of ["preloadBytes", "playerLatinBytes", "studioLatinBytes"] as const) {
    assertEquals(DEFAULT_PERF_LIMITS.fonts[key], Math.ceil(measured[key] * 11 / 10), key);
  }
});

Deno.test("a size over its limit is a problem", () => {
  const limits = { preloadBytes: 10, playerLatinBytes: 20, studioLatinBytes: 30 };
  const result = compareFonts(
    { preloadBytes: 10, playerLatinBytes: 21, studioLatinBytes: 1 },
    limits,
  );
  assertEquals(result.problems.length, 1);
  assert(result.problems[0].startsWith("fonts playerLatinBytes: 21 bytes (limit 20)"));
});
