/**
 * Keeps the toyart-game template client in step with the engine's toolchain (M07 §5, §6.2):
 * its `tools/` files are byte copies of `tools/toolchain/`, and its committed `deno.json` already
 * holds exactly the Managed Imports Client Sync would write, so a fresh Game's first build does
 * not rewrite it.
 */

import { assertEquals } from "@std/assert";
import { applyManagedImports, type PackageImportMap } from "./client_sync.ts";
import { IMPORT_MAP_OUTPUT, REPOSITORY_ROOT, TEMPLATE_CLIENT } from "./client_import_map.ts";

/** The toolchain files a Game carries in `client/tools/` (doctor and what it imports). */
const COPIED_TOOL_FILES = ["doctor.ts", "versions.ts", "toolchain_errors.ts"] as const;

function readRepositoryText(path: string): Promise<string> {
  return Deno.readTextFile(new URL(path, REPOSITORY_ROOT));
}

for (const file of COPIED_TOOL_FILES) {
  Deno.test(`template client tools/${file} is a copy of tools/toolchain/${file}`, async () => {
    const engine = await readRepositoryText(`tools/toolchain/${file}`);
    const template = await readRepositoryText(`${TEMPLATE_CLIENT}tools/${file}`);
    assertEquals(
      template,
      engine,
      `copy tools/toolchain/${file} to ${TEMPLATE_CLIENT}tools/${file}`,
    );
  });
}

Deno.test("template client deno.json holds exactly the Managed Imports of import-map.json", async () => {
  const importMap = JSON.parse(await readRepositoryText(IMPORT_MAP_OUTPUT)) as PackageImportMap;
  const denoJson = await readRepositoryText(`${TEMPLATE_CLIENT}deno.json`);
  assertEquals(denoJson, applyManagedImports(denoJson, importMap));
});
