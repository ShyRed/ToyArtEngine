/**
 * The Generation Pool size from the Capability Report (M23 §9.2): cores − 1 up to 5 cores,
 * cores − 2 from 6, clamped to 1..4, capped by device memory; a missing core count counts as 2.
 */

import { assertEquals } from "@std/assert";
import { generationPoolSize, MAX_GENERATION_WORKERS } from "./generation_pool_size.ts";
import { defaultGenerationPoolSize } from "./generation_pool.ts";

const size = (hardwareConcurrency: number, deviceMemoryGb: number | null = null) =>
  generationPoolSize({ hardwareConcurrency, deviceMemoryGb });

Deno.test("generationPoolSize leaves one core up to 5 cores and two from 6", () => {
  assertEquals(size(1), 1);
  assertEquals(size(2), 1);
  assertEquals(size(3), 2);
  assertEquals(size(4), 3);
  assertEquals(size(5), 4);
  assertEquals(size(6), 4);
  assertEquals(size(16), MAX_GENERATION_WORKERS);
});

Deno.test("generationPoolSize caps the pool by device memory", () => {
  assertEquals(size(8, 8), 4);
  assertEquals(size(8, 4.5), 4);
  assertEquals(size(8, 4), 2);
  assertEquals(size(8, 3), 2);
  assertEquals(size(8, 2), 1);
  assertEquals(size(8, 0.5), 1);
  // The memory cap never raises a smaller core-based size.
  assertEquals(size(2, 4), 1);
});

Deno.test("generationPoolSize counts a missing core count as 2", () => {
  assertEquals(size(0), 1);
  assertEquals(size(Number.NaN), 1);
  assertEquals(size(Number.POSITIVE_INFINITY), 1);
  assertEquals(size(0, 1), 1);
});

Deno.test("defaultGenerationPoolSize delegates with no device memory", () => {
  const cores = navigator.hardwareConcurrency ?? 0;
  assertEquals(defaultGenerationPoolSize(), size(cores, null));
});
