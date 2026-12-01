/**
 * Package info and layering (M10 contract §2): `@toyart/protocol` and its codegen import only
 * `@toyart/core`, so a Game can run the codegen from `.toyart/engine/protocol/` without the rest of
 * the engine.
 */

import { assert, assertEquals } from "@std/assert";
import { protocolInfo } from "./mod.ts";

Deno.test("protocolInfo describes @toyart/protocol depending on core only", () => {
  assertEquals(protocolInfo.name, "@toyart/protocol");
  assertEquals(protocolInfo.dependsOn, ["@toyart/core"]);
});

const packagesDir = new URL("../", import.meta.url).href;

for (const module of ["mod.ts", "codegen.ts", "game_codegen.ts"]) {
  Deno.test(`${module} reaches only @toyart/core and @toyart/protocol`, async () => {
    const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
      args: ["info", "--json", new URL(module, import.meta.url).href],
      stdout: "piped",
      stderr: "piped",
    }).output();
    assertEquals(code, 0, new TextDecoder().decode(stderr));
    const info = JSON.parse(new TextDecoder().decode(stdout)) as {
      modules: { specifier: string }[];
    };
    for (const { specifier } of info.modules) {
      if (!specifier.startsWith(packagesDir)) {
        assert(!specifier.startsWith("file:"), `${module} reaches ${specifier}`);
        continue;
      }
      const pkg = specifier.slice(packagesDir.length).split("/")[0];
      assert(pkg === "core" || pkg === "protocol", `${module} reaches ${specifier}`);
    }
  });
}
