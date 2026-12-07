/**
 * Level "flashTest" (M18 §13.7): registered outside Vite (Deno counts as a dev build), loads
 * headless without warnings, and its dark cover leaves and re-enters the view ten times per
 * second.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/engine";
import { startSandboxGame } from "../../recordings/make_recordings.ts";
import { FLASH_TEST_HZ } from "./flash_test_level.ts";
import { FLASH_TEST_IN_BUILD, sandboxLevels, sandboxLevelSource } from "./levels_by_name.ts";

Deno.test("flashTest is a sandbox Level outside a plain production build", () => {
  assert(FLASH_TEST_IN_BUILD, "Deno has no import.meta.env: a dev build");
  assertEquals(sandboxLevelSource("flashTest"), sandboxLevels.flashTest);
  assertEquals(sandboxLevels.flashTest.name, "flashTest");
});

Deno.test("flashTest loads and slides its cover out of the view 10 times per second", async () => {
  const logs = captureLogs();
  try {
    const game = await startSandboxGame("flashTest");
    const cover = game.world.findByName("darkCover")!;
    const offsets: number[] = [];
    // One second at 60 Ticks per second.
    for (let tick = 0; tick < 60; tick++) {
      game.step(1);
      offsets.push(cover.mesh!.offset.position.x);
    }
    const away = offsets.map((x) => x > 100);
    const departures = away.filter((on, i) => on && (i === 0 || !away[i - 1])).length;
    assert(Math.abs(departures - FLASH_TEST_HZ) <= 1, `${departures} departures in 1 s`);
    assertEquals(game.world.query({ with: ["particleEmitter"] }).entities.length, 2);
    game.stop();
    assertEquals(logs.records.filter((r) => r.level === "warn" || r.level === "error"), []);
  } finally {
    logs.dispose();
  }
});
