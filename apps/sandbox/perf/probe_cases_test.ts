/**
 * Probe case selection of `deno task probe:fps`: the default is the M03 reference case, `--case`
 * picks one or more by name, `all` picks every case, and an unknown name lists the known ones.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { PROBE_CASES, selectProbeCases } from "./probe_cases.ts";

Deno.test("no --case selects the reference case", () => {
  assertEquals(selectProbeCases([]).map((c) => c.name), ["reference-diorama"]);
});

Deno.test("--case selects by name, also as --case=name, and all selects every case", () => {
  assertEquals(selectProbeCases(["--case", "procgen-grass"]).map((c) => c.name), [
    "procgen-grass",
  ]);
  assertEquals(selectProbeCases(["--case=procgen-grass"]).map((c) => c.name), ["procgen-grass"]);
  assertEquals(selectProbeCases(["--case", "all"]), [...PROBE_CASES]);
});

Deno.test("the procgen-grass case opens the grass Level on high and waits for generation", () => {
  const [grass] = selectProbeCases(["--case", "procgen-grass"]);
  assertEquals(grass.recordGeneratedInstances, true);
  assertEquals(new URLSearchParams(grass.query).get("level"), "level.procgen-grass");
  assertEquals(new URLSearchParams(grass.query).get("quality"), "high");
});

Deno.test("an unknown case throws with the known names", () => {
  assertThrows(() => selectProbeCases(["--case", "nope"]), Error, "procgen-grass");
});

Deno.test("M21 §18.3: every Look Target Level is a high WebGPU case that waits for generation", () => {
  const names = ["look-meadow", "look-glade", "look-village", "look-desert"];
  for (const name of names) {
    const [probe] = selectProbeCases(["--case", name]);
    const query = new URLSearchParams(probe.query);
    assertEquals(query.get("quality"), "high");
    assertEquals(query.get("renderer"), "webgpu");
    assertEquals(query.get("level"), probe.lookLevel);
    assertEquals(probe.recordGeneratedInstances, true);
  }
  assertEquals(
    PROBE_CASES.filter((probe) => probe.lookLevel !== undefined).map((p) => p.name),
    names,
  );
});
