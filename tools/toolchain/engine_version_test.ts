/**
 * The generated engine version (M17 §4.1): `<VersionPrefix>` parsing, the rendered module, write
 * and `--check` against a temporary root, and the committed file being current.
 *
 * Needs --allow-read --allow-write.
 *
 * @module
 */

import { assert, assertEquals, assertFalse, assertThrows } from "@std/assert";
import {
  ENGINE_VERSION_OUTPUT,
  readVersionPrefix,
  renderEngineVersionModule,
  syncEngineVersion,
} from "./engine_version.ts";
import { ENGINE_VERSION } from "../../packages/engine/src/engine_version.g.ts";

Deno.test("readVersionPrefix reads the one VersionPrefix", () => {
  const props = "<Project><PropertyGroup>\n  <VersionPrefix> 1.2.3 </VersionPrefix>\n" +
    "</PropertyGroup></Project>";
  assertEquals(readVersionPrefix(props), "1.2.3");
});

Deno.test("readVersionPrefix rejects a missing or repeated VersionPrefix", () => {
  assertThrows(() => readVersionPrefix("<Project />"));
  assertThrows(() =>
    readVersionPrefix("<VersionPrefix>1.0.0</VersionPrefix><VersionPrefix>2.0.0</VersionPrefix>")
  );
});

Deno.test("the rendered module has one doc comment and one export", () => {
  const text = renderEngineVersionModule("0.4.0");
  assert(text.includes('export const ENGINE_VERSION = "0.4.0";\n'));
  assertEquals(text.match(/\/\*\*/g)?.length, 1);
  assertEquals(text.match(/export /g)?.length, 1);
});

Deno.test("syncEngineVersion writes the file and --check reports a stale one", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const root = new URL(`file:///${dir.replaceAll("\\", "/").replace(/^\//, "")}/`);
    await Deno.writeTextFile(
      new URL("Directory.Build.props", root),
      "<Project><PropertyGroup><VersionPrefix>9.8.7</VersionPrefix></PropertyGroup></Project>",
    );
    await Deno.mkdir(new URL("packages/engine/src/", root), { recursive: true });

    assert(await syncEngineVersion({ check: true, root }), "missing file is stale");
    assert(await syncEngineVersion({ root }), "first write");
    assertFalse(await syncEngineVersion({ check: true, root }), "current after write");
    const written = await Deno.readTextFile(new URL(ENGINE_VERSION_OUTPUT, root));
    assertEquals(written, renderEngineVersionModule("9.8.7"));

    await Deno.writeTextFile(new URL(ENGINE_VERSION_OUTPUT, root), "// edited\n");
    assert(await syncEngineVersion({ check: true, root }), "edited file is stale");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("the committed engine_version.g.ts is current", async () => {
  assertFalse(await syncEngineVersion({ check: true }));
  const props = await Deno.readTextFile(new URL("../../Directory.Build.props", import.meta.url));
  assertEquals(ENGINE_VERSION, readVersionPrefix(props));
});
