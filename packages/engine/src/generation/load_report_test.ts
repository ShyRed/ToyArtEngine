import { assertEquals } from "@std/assert";
import { loadCacheLabel } from "./load_report.ts";

Deno.test("a load is warm when at least 80 % of cache lookups hit", () => {
  assertEquals(loadCacheLabel(8, 2, false), "warm");
  assertEquals(loadCacheLabel(7, 3, false), "cold");
  assertEquals(loadCacheLabel(0, 0, false), "cold");
  assertEquals(loadCacheLabel(10, 0, true), "off");
});
