import { assertEquals } from "@std/assert";
import { coreInfo } from "./mod.ts";

Deno.test("coreInfo describes @toyart/core with no dependencies", () => {
  assertEquals(coreInfo.name, "@toyart/core");
  assertEquals(coreInfo.version, "0.0.0");
  assertEquals(coreInfo.dependsOn, []);
});
