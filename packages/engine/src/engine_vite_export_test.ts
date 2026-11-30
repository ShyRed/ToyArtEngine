/**
 * M04 §2, §14.4: `@toyart/engine/vite` re-exports the content plugin of `@toyart/assets/vite` for
 * `vite.config.ts` files, and the browser module `@toyart/engine` (`mod.ts`) does not, so Vite never
 * reaches a Game's bundle.
 *
 * @module
 */

import { assertEquals, assertStrictEquals } from "@std/assert";
import * as engine from "../mod.ts";
import * as engineVite from "../vite.ts";
import { toyartContentPlugin, toyartNoGameServerPlugin } from "@toyart/assets/vite";

Deno.test("@toyart/engine/vite re-exports the two Vite plugins; mod.ts does not", async () => {
  assertStrictEquals(engineVite.toyartContentPlugin, toyartContentPlugin);
  assertStrictEquals(engineVite.toyartNoGameServerPlugin, toyartNoGameServerPlugin);
  assertEquals(Object.keys(engineVite).sort(), ["toyartContentPlugin", "toyartNoGameServerPlugin"]);
  assertEquals("toyartContentPlugin" in engine, false);
  assertEquals("toyartNoGameServerPlugin" in engine, false);
  const config = JSON.parse(await Deno.readTextFile(new URL("../deno.json", import.meta.url)));
  assertEquals(config.exports["./vite"], "./vite.ts");
});
