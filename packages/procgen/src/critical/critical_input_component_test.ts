/**
 * `criticalInput` (M12 §12.3, version 2 in M13 §8.3): runtime only; a version 1 value (the fixture
 * below) migrates with no dropped leaves and reads `detail: "full"`, the version 1 behaviour.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createData, migrateComponentData, type ValidationProblem } from "@toyart/core";
import { CriticalInputComponent } from "./critical_input_component.ts";

/** A stored version 1 value. */
const V1_FIXTURE = { chunkX: -3, chunkZ: 7, revision: 2 };

Deno.test("criticalInput is a runtime-only version 2 Component with chunk, revision, lod and detail", () => {
  assertEquals(CriticalInputComponent.name, "criticalInput");
  assertEquals(CriticalInputComponent.version, 2);
  assertEquals(CriticalInputComponent.authored, false);
  assertEquals(CriticalInputComponent.persist, false);
  assertEquals(createData(CriticalInputComponent.fields), {
    chunkX: 0,
    chunkZ: 0,
    revision: 0,
    lod: 0,
    detail: "full",
  });
});

Deno.test("criticalInput v1 migrates to v2 without dropping a leaf", () => {
  const problems: ValidationProblem[] = [];
  const migrated = migrateComponentData(
    CriticalInputComponent,
    structuredClone(V1_FIXTURE),
    1,
    "patch",
    problems,
    "",
    { checkLeaves: true },
  );
  assertEquals(problems, []);
  assertEquals(migrated, V1_FIXTURE);
  assertEquals({ ...createData(CriticalInputComponent.fields), ...migrated }.detail, "full");
  assertEquals({ ...createData(CriticalInputComponent.fields), ...migrated }.lod, 0);
});
