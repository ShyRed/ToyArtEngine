/**
 * loadRapier (M02 contract §4.11, ADR 0028): one cached promise per process; the module is the
 * compat build, initialized, and every Game gets its own World.
 */

import { assert, assertEquals, assertStrictEquals } from "@std/assert";
import { loadRapier } from "./load_rapier.ts";

Deno.test("loadRapier resolves the initialized 0.21 module once per process", async () => {
  const first = loadRapier();
  const second = loadRapier();
  assertStrictEquals(first, second, "the same cached promise");
  const rapier = await first;
  assertEquals(rapier.version(), "0.21.0");
  const a = new rapier.World({ x: 0, y: -9.81, z: 0 });
  const b = new rapier.World({ x: 0, y: -9.81, z: 0 });
  assert(a !== b);
  a.free();
  b.free();
});

Deno.test("the dynamic import is the only Rapier specifier of this file", async () => {
  const source = await Deno.readTextFile(new URL("./load_rapier.ts", import.meta.url));
  const quoted = source.match(/["']@dimforge\/rapier3d-compat[^"']*["']/g) ?? [];
  assertEquals(quoted.length, 1);
  // Built from parts so this test file holds no quoted Rapier specifier itself (§15.3 scan).
  const specifier = ["@dimforge", "rapier3d-compat"].join("/");
  assert(source.includes(`import("${specifier}")`));
});
