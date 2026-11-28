/**
 * Playwright e2e test of the platformer course in Chromium (WebGL2 with SwiftShader; M02 contract
 * §15.5, invariant P8, PHY-17, PHY-20). Run by `deno task e2e`; not matched by the `deno test` globs.
 *
 * 1. open `?level=platformerCourse&automation=1&paused=1&debug=1` (no Tick runs before the test
 *    steps; `debug=1` turns debug drawing on, without which the physics debug view draws nothing);
 * 2. replay `recordings/platformer-course.input.json` through `__toyart.input.replay` and
 *    `__toyart.step(recording.ticks)`;
 * 3. the State Hash equals the recording's headless `expect.stateHash` and the player's end
 *    position is within 1e-4 m of `expect.position`;
 * 4. three captures one Tick apart, the last with the physics debug view on: the debug view must
 *    change many more pixels than one Tick of motion does (its lines reached the canvas), no
 *    logged errors;
 * 5. `resume()`, then 10 s of Frame deltas: mean fps, p99 and max Frame time are logged (report
 *    only, not asserted under SwiftShader).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { chromium } from "playwright";
import { type InputRecording, parseInputRecording } from "@toyart/engine"; // also brings Window.__toyart
import { baseUrl, waitUntilReady } from "./hello_scenario.ts";

/** Shape of `transform.position` as JSON. */
interface PositionJson {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** How long the Frame-time report samples, in milliseconds. */
const REPORT_MS = 10_000;

/** The debug view must change at least this many more pixels of a 640 × 360 capture than one Tick of motion. */
const MIN_DEBUG_PIXELS = 500;

async function loadRecording(): Promise<InputRecording> {
  const url = new URL("../recordings/platformer-course.input.json", import.meta.url);
  return parseInputRecording(JSON.parse(await Deno.readTextFile(url)));
}

function frameReport(deltas: readonly number[]): string {
  const sorted = [...deltas].sort((a, b) => a - b);
  const mean = deltas.reduce((sum, value) => sum + value, 0) / deltas.length;
  const p99 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
  return `platformer course in Chromium (SwiftShader): ${(1000 / mean).toFixed(1)} fps mean, ` +
    `Frame time p99 ${p99.toFixed(1)} ms, max ${sorted[sorted.length - 1].toFixed(1)} ms ` +
    `over ${deltas.length} Frames`;
}

Deno.test({
  name: "the platformer recording replays in Chromium to the headless State Hash and end position",
  // Playwright keeps its connection and timers alive between calls.
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const recording = await loadRecording();
    const expected = recording.expect!;
    const browser = await chromium.launch({
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      const consoleErrors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") consoleErrors.push(m.text());
      });
      page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
      await page.goto(
        `${baseUrl}/?level=platformerCourse&renderer=webgl2&automation=1&paused=1&debug=1`,
      );
      await waitUntilReady(page, consoleErrors);

      const replay = await page.evaluate((recording) => {
        // deno-lint-ignore no-window
        const t = window.__toyart!;
        const before = t.state();
        t.input.replay(recording);
        t.step(recording.ticks);
        const [player] = t.find({ name: "player" });
        return {
          tickBefore: before.tick,
          state: t.state(),
          stateHash: t.stateHash(),
          position: (t.get(player, "transform") as { position: PositionJson }).position,
        };
      }, recording);
      assertEquals(replay.tickBefore, 0, "?paused=1 runs no Tick before the replay");
      assertEquals(replay.state.tick, recording.ticks);
      assertEquals(replay.stateHash, expected.stateHash, "browser and headless State Hash");
      const [x, y, z] = expected.position;
      const offsets = [replay.position.x - x, replay.position.y - y, replay.position.z - z];
      assert(
        offsets.every((offset) => Math.abs(offset) <= expected.tolerance),
        `end position ${JSON.stringify(replay.position)} vs ${JSON.stringify(expected.position)}`,
      );

      const view = await page.evaluate(async () => {
        // deno-lint-ignore no-window
        const t = window.__toyart!;
        const pixelsOf = async (dataUrl: string): Promise<Uint8ClampedArray> => {
          const image = new Image();
          image.src = dataUrl;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext("2d")!;
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height).data;
        };
        /** Pixels whose color differs clearly between two captures. */
        const changed = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
          let count = 0;
          for (let i = 0; i < a.length; i += 4) {
            const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) +
              Math.abs(a[i + 2] - b[i + 2]);
            if (d > 48) count++;
          }
          return count;
        };
        const shot = async () => await t.capture({ width: 640, height: 360 });
        // The debug view draws in a Tick System: one Tick per capture (paused Game). The first
        // capture after the replay is discarded (the camera settles on its first rendered Frames).
        t.step(1);
        await shot();
        t.step(1);
        const first = await shot();
        t.step(1);
        const second = await shot();
        const debugOn = t.physicsDebug(true);
        t.step(1);
        const third = await shot();
        t.step(1);
        const fourth = await shot();
        const [a, b, c, d] = await Promise.all(
          [first, second, third, fourth].map((x) => pixelsOf(x.dataUrl)),
        );
        return {
          debugOn,
          stats: third.stats,
          motionPixels: Math.max(changed(a, b), changed(c, d)),
          debugPixels: changed(b, c),
          errors: t.errors(),
        };
      });
      assertEquals(view.debugOn, true);
      assert(
        view.stats.distinctColors > 16 && view.stats.lumaStdDev > 2,
        `blank capture: ${JSON.stringify(view.stats)}`,
      );
      const report =
        `one Tick of motion changes at most ${view.motionPixels} pixels, turning the debug view on ` +
        `${view.debugPixels}`;
      assert(
        view.debugPixels - view.motionPixels >= MIN_DEBUG_PIXELS,
        `debug view lines not on the canvas: ${report}`,
      );
      console.log(`physics debug view: ${report}`);
      assertEquals(view.errors.filter((e) => e.level === "error"), []);

      const deltas = await page.evaluate((reportMs) => {
        // deno-lint-ignore no-window
        window.__toyart!.resume();
        return new Promise<number[]>((resolve) => {
          const collected: number[] = [];
          let last = performance.now();
          const end = last + reportMs;
          const frame = (now: number) => {
            collected.push(now - last);
            last = now;
            if (now < end) requestAnimationFrame(frame);
            else resolve(collected);
          };
          requestAnimationFrame(frame);
        });
      }, REPORT_MS);
      console.log(frameReport(deltas));
      const errors = await page.evaluate(() =>
        // deno-lint-ignore no-window
        window.__toyart!.errors().filter((e) => e.level === "error")
      );
      assertEquals(errors, []);
      assertEquals(consoleErrors, []);
    } finally {
      await browser.close();
    }
  },
});
