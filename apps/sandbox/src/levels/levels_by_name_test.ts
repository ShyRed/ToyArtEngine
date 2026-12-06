/**
 * `sandboxLevelSource`: code Levels and Level documents by name; a valid `level.*` Asset ID passes
 * through; a malformed or non-Level ID is unknown (main.ts falls back to "hello").
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import "../sandbox_input.ts"; // the sandbox Action names
import "../sandbox_plugins.ts"; // the sandbox Component types the Levels spawn
import { sandboxLevels, sandboxLevelSource } from "./levels_by_name.ts";

Deno.test("sandboxLevelSource: names, valid level Asset IDs, and nothing else", () => {
  assertEquals(sandboxLevelSource("hello"), sandboxLevels.hello);
  assertEquals(sandboxLevelSource("assetsDemo"), "level.assets-demo");
  assertEquals(sandboxLevelSource("openWorld"), "level.open-world");
  assertEquals(sandboxLevelSource("soundGarden"), "level.sound-garden");
  assertEquals(sandboxLevelSource("musicBox"), "level.music-box");
  assertEquals(sandboxLevelSource("level.dev-only"), "level.dev-only");
  for (const name of ["level.Foo Bar", "level.", "prefab.gear", "nowhere"]) {
    assertEquals(sandboxLevelSource(name), undefined, name);
  }
});
