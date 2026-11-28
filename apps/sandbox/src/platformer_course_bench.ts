/**
 * PERF-05 bench of the platformer course (M02 contract §15.1, §15.4; report only, `deno task
 * bench`): the course with 200 toy blocks and the Player, `step(1)` over 600 Ticks with the bin
 * woken by `explode` (again every 150 Ticks, so the pile keeps moving). Logs the mean, p99 and max
 * `step(1)` time and the heap growth (`Deno.memoryUsage().heapUsed`) over the run; target mean
 * ≤ 4 ms (PERF-01). A p99 above twice the mean points at garbage-collection pressure (Rapier's JS
 * glue allocates per call, §0.1).
 *
 * @module
 */

import { explode, type HeadlessGame } from "@toyart/engine";
import { startSandboxGame } from "../recordings/make_recordings.ts";
import { COURSE } from "./levels/platformer_course.ts";

const TICKS = 600;
const REWAKE_EVERY = 150;
const BIN_CENTER = { x: (COURSE.binFrom + COURSE.binTo) / 2, y: 0.3, z: 0 };

function wakeBin(game: HeadlessGame): void {
  explode(game.world, BIN_CENTER, { radius: 8, impulse: 3 });
}

/** Sorted copy's value at quantile `q` (0..1). */
function quantile(sorted: readonly number[], q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

const reportGame = await startSandboxGame("platformerCourse");
const loopGame = await startSandboxGame("platformerCourse");
wakeBin(loopGame);

Deno.bench({
  name: "platformer course, 200 toy blocks: 600 × step(1) with the bin woken (report)",
  n: 1,
  warmup: 0,
  fn() {
    const durations: number[] = [];
    const heapBefore = Deno.memoryUsage().heapUsed;
    for (let tick = 0; tick < TICKS; tick++) {
      if (tick % REWAKE_EVERY === 0) wakeBin(reportGame);
      const start = performance.now();
      reportGame.step(1);
      durations.push(performance.now() - start);
    }
    const heapGrowth = Deno.memoryUsage().heapUsed - heapBefore;
    const sorted = [...durations].sort((a, b) => a - b);
    const mean = durations.reduce((sum, value) => sum + value, 0) / durations.length;
    console.log(
      `platformer course step(1): mean ${mean.toFixed(3)} ms, p99 ${
        quantile(sorted, 0.99).toFixed(3)
      } ms, ` +
        `max ${sorted[sorted.length - 1].toFixed(3)} ms (budget 4 ms); heap ${
          heapGrowth >= 0 ? "+" : ""
        }${
          (heapGrowth / 1024).toFixed(0)
        } KiB over ${TICKS} Ticks; awake bodies at the end: ${reportGame.physics.stats.awakeBodies}`,
    );
  },
});

Deno.bench({
  name: "platformer course, 200 toy blocks: step(1)",
  n: TICKS,
  warmup: 30,
  fn() {
    if (loopGame.time.tick % REWAKE_EVERY === 0) wakeBin(loopGame);
    loopGame.step(1);
  },
});
