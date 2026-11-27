/**
 * The debug overlay's rows (DEV-08, §8.4 of the M01 contract). The DOM part is covered by
 * `apps/sandbox/e2e/hello.e2e.ts`, which reads `[data-toyart-overlay-backend]`.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { backendLabel, overlayRows, type OverlaySnapshot } from "./debug_overlay.ts";

const snapshot: OverlaySnapshot = {
  fps: 59.6,
  frameMs: 16.78,
  ticksLastFrame: 1,
  droppedTicks: 0,
  backend: "webgl2",
  entities: 9,
  drawCalls: 14,
  triangles: 10725,
  heapMb: 10.06,
};

Deno.test("the overlay shows the §8.4 values in order", () => {
  assertEquals(overlayRows(snapshot), [
    { key: "fps", label: "FPS", value: "60" },
    { key: "frame-ms", label: "Frame", value: "16.8 ms" },
    { key: "ticks", label: "Ticks", value: "1" },
    { key: "dropped", label: "Dropped", value: "0" },
    { key: "backend", label: "Backend", value: "WebGL2" },
    { key: "entities", label: "Entities", value: "9" },
    { key: "draw-calls", label: "Draw calls", value: "14" },
    { key: "triangles", label: "Triangles", value: "10725" },
    { key: "heap", label: "JS heap", value: "10.1 MB" },
  ]);
});

Deno.test("the heap row exists only where performance.memory does", () => {
  const rows = overlayRows({ ...snapshot, heapMb: null });
  assertEquals(rows.map((row) => row.key).includes("heap"), false);
});

Deno.test("backend labels", () => {
  assertEquals(backendLabel("webgpu"), "WebGPU");
  assertEquals(backendLabel("webgl2"), "WebGL2");
  assertEquals(backendLabel("none"), "none");
});
