/**
 * `LevelControl.progress` (UI-14, M05 contract §12.5): null while idle, the preload progress of
 * the pending Level while phase === "loading" (zeros before the first report, then the same
 * reports `onProgress` receives), and null again once the Level is live.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { defineLevel, type HeadlessGame, type LoadProgress } from "@toyart/engine";
import { levelGame, yardLevel } from "./level_test_support.ts";

const codeA = defineLevel({ name: "codeA", entities: [{ name: { value: "a" }, transform: {} }] });

/** Runs Frames like the browser loop (1/60 s each), yielding to the event loop between Frames. */
async function runFrame(game: HeadlessGame): Promise<void> {
  game.advance(1 / 60);
  await new Promise((resolve) => setTimeout(resolve, 2));
}

Deno.test("progress is null while idle, reports the preload while loading, and null when live", async () => {
  const { game, content } = await levelGame([yardLevel()], { level: codeA });
  content.delayMs = 15;
  try {
    const level = game.world.resource("level");
    assertEquals(level.phase, "idle");
    assertEquals(level.progress, null);

    const reported: LoadProgress[] = [];
    const seen: Readonly<LoadProgress>[] = [];
    level.request("level.yard", { onProgress: (progress) => reported.push(progress) });
    for (let i = 0; i < 300 && level.current !== "yard"; i++) {
      if (level.phase === "loading") {
        const progress = level.progress;
        assert(progress !== null, "progress is set while loading");
        assert(progress.fraction >= 0 && progress.fraction <= 1);
        seen.push(progress);
      } else {
        assertEquals(level.progress, null, `phase ${level.phase} has no progress`);
      }
      await runFrame(game);
    }
    assertEquals(level.current, "yard");
    assert(seen.length > 0, "the request went through the loading phase");
    assertEquals(seen[0].fraction, 0, "zeros before the first report");
    assert(reported.length > 0, "onProgress still receives every report");
    const fromReports = seen.filter((progress) => progress.loadedItems > 0);
    for (const progress of fromReports) assert(reported.includes(progress as LoadProgress));
    for (let i = 1; i < seen.length; i++) assert(seen[i].fraction >= seen[i - 1].fraction);
    assertEquals(level.phase, "idle");
    assertEquals(level.progress, null);
  } finally {
    game.stop();
  }
});

Deno.test("a cut to an already loaded Level never reports progress", async () => {
  const { game } = await levelGame([yardLevel()], { level: codeA });
  try {
    await game.loadLevel("level.yard");
    const level = game.world.resource("level");
    level.request("level.yard");
    assertEquals(level.phase, "idle");
    assertEquals(level.progress, null);
  } finally {
    game.stop();
  }
});
