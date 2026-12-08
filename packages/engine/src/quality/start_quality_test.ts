/**
 * The start Quality of `quality: "auto"` (PERF-08; M18 contract §8.3): `low` with a coarse pointer
 * or at most 4 GB of device memory, `medium` on WebGL2 with a fine pointer, else `high`; the
 * start() correction only lowers a level that `auto` still rules.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { correctedStartQuality, pickStartQuality, predictBackend } from "./start_quality.ts";

const desktop = { coarsePointer: false, deviceMemoryGb: 16, backend: "webgpu" } as const;

Deno.test("pickStartQuality: coarse pointer or low memory → low; WebGL2 → medium; else high", () => {
  assertEquals(pickStartQuality(desktop), "high");
  assertEquals(pickStartQuality({ ...desktop, deviceMemoryGb: null }), "high", "unknown memory");
  assertEquals(pickStartQuality({ ...desktop, backend: "webgl2" }), "medium");
  assertEquals(pickStartQuality({ ...desktop, coarsePointer: true }), "low");
  assertEquals(pickStartQuality({ ...desktop, deviceMemoryGb: 4 }), "low");
  assertEquals(pickStartQuality({ ...desktop, deviceMemoryGb: 8, backend: "webgl2" }), "medium");
  assertEquals(
    pickStartQuality({ coarsePointer: true, deviceMemoryGb: 8, backend: "webgl2" }),
    "low",
  );
});

Deno.test("predictBackend: WebGL2 only when forced", () => {
  assertEquals(predictBackend("webgl2"), "webgl2");
  assertEquals(predictBackend("auto"), "webgpu");
  assertEquals(predictBackend("webgpu"), "webgpu");
});

Deno.test("correctedStartQuality lowers an auto level that the backend calls for, nothing else", () => {
  const fellBack = { ...desktop, backend: "webgl2" } as const;
  assertEquals(correctedStartQuality(fellBack, "high", "high", true), "medium");
  assertEquals(correctedStartQuality(desktop, "high", "high", true), null, "nothing to lower");
  assertEquals(correctedStartQuality(fellBack, "high", "high", false), null, "a fixed level");
  assertEquals(correctedStartQuality(fellBack, "low", "high", true), null, "a stored level");
  assertEquals(correctedStartQuality(fellBack, "low", "low", true), null, "never upward");
});
