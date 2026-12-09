/**
 * M21 §16 (QA-21): every shader time input reads the render clock. A source scan of
 * `packages/render/src/backend/` (tests excluded):
 *
 * - the shared `toyart_tickTime` uniform is written only by `StyleUniforms.setTickTime`, and that
 *   is called only by `frame_work.ts` with the render clock's time (`clock.advance(...)`);
 * - wall-clock reads (`performance.now`, `Date.now`, `new Date`) appear only in the files listed
 *   in {@link CPU_TIMING_FILES}, which time CPU work and never write a uniform.
 *
 * `no_wall_clock_test.ts` keeps TSL's own time nodes out (U6).
 *
 * @module
 */

import { assertEquals } from "@std/assert";

/** Files that read the wall clock for CPU timing only (frame work, apply budgets), with why. */
const CPU_TIMING_FILES: Readonly<Record<string, string>> = {
  "bakes/create_bakes.ts": "Texture Bake time (`renderer.bakes.stats.totalMs`)",
  "browser_render_backend.ts": "frame work timing for Adaptive Quality and the profiler",
  "environment/environment_light.ts": "CPU time of a regeneration (stats.lastRegenerationMs)",
  "generated/apply_queue.ts": "the per-Frame apply budget of generated content",
  "generated/generated_content.ts": "apply budgets and debouncing",
  "generated/generated_drawables.ts": "apply budgets and debouncing",
  "gpu_test_harness.ts": "GPU test timeouts (test support, never in a Game)",
  "impostors/impostor_gpu_test_kit.ts": "the GPU tests' frame callback (test support)",
  "impostors/impostor_renderer.ts": "Impostor bake time (renderer.impostors.stats.bakedMs)",
};

const WALL_CLOCK = /\bperformance\.now\s*\(|\bDate\.now\s*\(|\bnew Date\s*\(/;
const TICK_TIME_WRITE = /\btickTime\.value\s*=[^=]/;
const SET_TICK_TIME_CALL = /\.setTickTime\s*\(([^\n]*)/g;

async function sourceFiles(dir: URL, base = ""): Promise<[string, URL][]> {
  const files: [string, URL][] = [];
  for await (const entry of Deno.readDir(dir)) {
    const url = new URL(entry.name + (entry.isDirectory ? "/" : ""), dir);
    const name = base + entry.name;
    if (entry.isDirectory) files.push(...await sourceFiles(url, `${name}/`));
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith("_test.ts")) {
      files.push([name, url]);
    }
  }
  return files;
}

/** Source without comments (line and block). */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

Deno.test("render time: one writer of toyart_tickTime, fed by the render clock", async () => {
  const writers: string[] = [];
  const callers: string[] = [];
  for (const [name, url] of await sourceFiles(new URL("./", import.meta.url))) {
    const text = code(await Deno.readTextFile(url));
    if (TICK_TIME_WRITE.test(text)) writers.push(name);
    for (const match of text.matchAll(SET_TICK_TIME_CALL)) callers.push(`${name}: ${match[1]}`);
  }
  assertEquals(writers, ["style_uniforms.ts"]);
  assertEquals(callers.length, 1);
  assertEquals(callers[0].startsWith("frame_work.ts: clock.advance("), true, callers[0]);
});

Deno.test("render time: the wall clock is read only for CPU timing", async () => {
  const readers: string[] = [];
  for (const [name, url] of await sourceFiles(new URL("./", import.meta.url))) {
    if (WALL_CLOCK.test(code(await Deno.readTextFile(url)))) readers.push(name);
  }
  assertEquals(readers.sort(), Object.keys(CPU_TIMING_FILES).sort());
});

Deno.test("render time: the scan catches a wall-clock uniform write", () => {
  assertEquals(WALL_CLOCK.test("u.value = performance.now() / 1000;"), true);
  assertEquals(WALL_CLOCK.test("const t = Date.now();"), true);
  assertEquals(TICK_TIME_WRITE.test("shared.tickTime.value = now;"), true);
  assertEquals(TICK_TIME_WRITE.test("if (shared.tickTime.value === now) return;"), false);
});
