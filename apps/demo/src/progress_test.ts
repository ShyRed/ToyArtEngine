/**
 * The progress key of a gear: its Stable ID, or a key that cannot be mistaken for a Local
 * Reference ("~<n>") for a gear spawned by code without one.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { Entity } from "@toyart/engine";
import { gearKey } from "./progress.ts";

Deno.test("gearKey: the Stable ID, else entity:<EntityId> (never the Local Reference spelling)", () => {
  assertEquals(gearKey({ id: 7, uid: { value: "gear-3" } } as unknown as Entity), "gear-3");
  assertEquals(gearKey({ id: 7 } as unknown as Entity), "entity:7");
});
