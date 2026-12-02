import { assertEquals } from "@std/assert";
import { createData } from "@toyart/core";
import { CriticalInputComponent } from "./critical_input_component.ts";

Deno.test("criticalInput is a runtime-only version 1 Component with chunk and revision", () => {
  assertEquals(CriticalInputComponent.name, "criticalInput");
  assertEquals(CriticalInputComponent.version, 1);
  assertEquals(CriticalInputComponent.authored, false);
  assertEquals(CriticalInputComponent.persist, false);
  assertEquals(createData(CriticalInputComponent.fields), { chunkX: 0, chunkZ: 0, revision: 0 });
});
