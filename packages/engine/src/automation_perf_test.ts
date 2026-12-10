/**
 * `__toyart.perf()` and `__toyart.systems()` while profiling (DEV-10; M18 contract §5.1, §5.2):
 * perf() enables the profiler and reports its window; systems() keeps its table and adds a
 * `meanMs` column only while profiling; loseDevice() calls the renderer's hook when it has one;
 * `?profile` parses strictly.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, defineLevel } from "../mod.ts";
import { createPerfAutomation, withMeanMs } from "./automation_perf.ts";
import type { AutomationHost } from "./automation.ts";
import type { GameProfiler } from "./profiling/game_profiler.ts";
import { parseUrlOptions } from "./url_options.ts";

const level = defineLevel({ name: "automationPerfTest" });

Deno.test("perf() reports the profiler's window; systems() gains meanMs while profiling", async () => {
  const game = createGame({ headless: true, level });
  await game.start();
  await game.loadAutomation();
  try {
    const plain = game.automation!.systems();
    assert(!plain.includes("meanMs"));
    assertEquals(game.automation!.perf().report.frames, 0, "the first call enables profiling");
    game.step(3);
    const perf = game.automation!.perf();
    assertEquals(perf.report.frames, 1, "one step() call is one Frame");
    assert(perf.report.systems.length > 0);
    assertEquals(perf.textureMb, 0);
    const timed = game.automation!.systems();
    const lines = timed.trimEnd().split("\n");
    assert(lines[0].endsWith("meanMs"), lines[0]);
    assert(lines.slice(1).every((line) => /\d+\.\d{3}$/.test(line)), timed);
    game.profiler.disable();
    assertEquals(game.automation!.systems(), plain);
  } finally {
    game.stop();
  }
});

Deno.test("withMeanMs leaves rows of Systems the report does not name unchanged", () => {
  const profiler = {
    enabled: true,
    report: () => ({ systems: [{ name: "a.one", meanMs: 1.23456 }] }),
  } as unknown as GameProfiler;
  const table = "phase  #  system  plugin\ntick   0  a.one   a\ntick   1  b.two   b\n";
  assertEquals(
    withMeanMs(table, profiler),
    "phase  #  system  plugin  meanMs\ntick   0  a.one   a  1.235\ntick   1  b.two   b\n",
  );
});

Deno.test("loseDevice() calls the renderer's simulated-loss engine seam", async () => {
  const game = createGame({ headless: true, level });
  try {
    const renderer = {
      engineSeams: {
        simulateDeviceLoss: () => Promise.resolve({ restored: true, ms: 42, extra: 1 }),
      },
    };
    const host = {
      game,
      renderer,
      assertUsable: () => {},
    } as unknown as AutomationHost;
    assertEquals(await createPerfAutomation(host).loseDevice(), { restored: true, ms: 42 });
  } finally {
    game.stop();
  }
});

Deno.test("?profile=1, marks and 0; anything else is ignored", () => {
  const parse = (search: string) => parseUrlOptions(search, { allowDevTools: false }).profile;
  assertEquals(parse("?profile=1"), true);
  assertEquals(parse("?profile=marks"), "marks");
  assertEquals(parse("?profile=0"), false);
  assertEquals(parse("?profile=yes"), undefined);
  assertEquals(parse(""), undefined);
});
