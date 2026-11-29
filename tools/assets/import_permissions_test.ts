/**
 * Every importer module loads under exactly the `assets:import` permissions (M04 §0.1, §17.7,
 * ADR 0046): a probe that imports every module under `tools/assets/` (vendored transforms and toy
 * generator included) plus `meshoptimizer`, `ktx2-encoder` and `draco3dgltf`, initializes the WASM
 * encoders and encodes one KTX2, run with `--allow-read --allow-write --allow-env` and no
 * `--allow-ffi`, exits 0. A native dependency (such as `sharp`) would fail at import.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { REPOSITORY_ROOT } from "./projects.ts";

/** Every non-test TypeScript module under tools/assets/ (repository-relative), sorted. */
async function importerModules(): Promise<string[]> {
  const modules: string[] = [];
  async function walk(prefix: string) {
    for await (const entry of Deno.readDir(new URL(prefix, REPOSITORY_ROOT))) {
      const path = `${prefix}${entry.name}`;
      if (entry.isDirectory) await walk(`${path}/`);
      else if (path.endsWith(".ts") && !path.endsWith("_test.ts")) modules.push(path);
    }
  }
  await walk("tools/assets/");
  return modules.sort();
}

Deno.test("every importer module loads without --allow-ffi under the assets:import permissions", async () => {
  const modules = await importerModules();
  assert(modules.includes("tools/assets/vendor/gltf_transform/meshopt.ts"));
  assert(modules.includes("tools/assets/toys/generate_toys.ts"));
  const lines = modules.map((path) => `import "${new URL(path, REPOSITORY_ROOT).href}";`);
  const probe = [
    ...lines,
    'import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";',
    'import "ktx2-encoder";',
    'import "draco3dgltf";',
    `import { dracoDecoderModule, dracoEncoderModule } from "${
      new URL("tools/assets/draco_modules.ts", REPOSITORY_ROOT).href
    }";`,
    `import { encodeKtx2 } from "${
      new URL("tools/assets/import_texture.ts", REPOSITORY_ROOT).href
    }";`,
    `import { encodePng } from "${new URL("tools/visual/png_encode.ts", REPOSITORY_ROOT).href}";`,
    "await MeshoptEncoder.ready;",
    "await MeshoptDecoder.ready;",
    "await dracoDecoderModule();",
    "await dracoEncoderModule();",
    "const png = await encodePng({ width: 4, height: 4, rgba: new Uint8Array(64).fill(200) });",
    'const ktx2 = await encodeKtx2(png, "probe.png", "color", true);',
    'console.log("probe ok", ktx2.length > 0);',
  ].join("\n");
  const dir = await Deno.makeTempDir({ prefix: "toyart-permissions-" });
  try {
    const file = `${dir}/probe.ts`;
    await Deno.writeTextFile(file, probe);
    const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
      args: [
        "run",
        "--allow-read",
        "--allow-write",
        "--allow-env",
        "--config",
        new URL("deno.json", REPOSITORY_ROOT).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
        file,
      ],
      cwd: new URL(".", REPOSITORY_ROOT).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
      stdout: "piped",
      stderr: "piped",
    }).output();
    const out = new TextDecoder().decode(stdout);
    assertEquals(code, 0, new TextDecoder().decode(stderr));
    assert(out.includes("probe ok true"), out);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
