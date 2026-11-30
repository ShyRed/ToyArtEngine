/**
 * M04 §2, §14.4, M07 §7.1: `@toyart/engine/vite` re-exports `toyartVite` and the Vite plugins of
 * `@toyart/assets/vite` for `vite.config.ts` files, and the browser module `@toyart/engine`
 * (`mod.ts`) does not, so Vite never reaches a Game's bundle.
 *
 * @module
 */

import { assertEquals, assertStrictEquals } from "@std/assert";
import * as engine from "../mod.ts";
import * as engineVite from "../vite.ts";
import { toyartContentPlugin, toyartNoGameServerPlugin, toyartVite } from "@toyart/assets/vite";

Deno.test("@toyart/engine/vite re-exports toyartVite and the two Vite plugins; mod.ts does not", async () => {
  assertStrictEquals(engineVite.toyartContentPlugin, toyartContentPlugin);
  assertStrictEquals(engineVite.toyartNoGameServerPlugin, toyartNoGameServerPlugin);
  assertStrictEquals(engineVite.toyartVite, toyartVite);
  assertEquals(Object.keys(engineVite).sort(), [
    "toyartContentPlugin",
    "toyartNoGameServerPlugin",
    "toyartVite",
  ]);
  for (const name of ["toyartContentPlugin", "toyartNoGameServerPlugin", "toyartVite"]) {
    assertEquals(name in engine, false, name);
  }
  const config = JSON.parse(await Deno.readTextFile(new URL("../deno.json", import.meta.url)));
  assertEquals(config.exports["./vite"], "./vite.ts");
});
