/**
 * The render test fixture (M04 §18.1 D1, used by render's skinning, morph and bind-position tests):
 * `packages/render/testdata/char-windup-toy.meshopt.glb` is the importer's output (default mesh
 * settings) for the raw generated toy `packages/render/testdata/char-windup-toy.glb`, which
 * `deno task assets:generate` writes byte-identical to the sandbox source.
 *
 * Usage: deno run --allow-read --allow-write --allow-env tools/assets/render_fixture.ts [--check]
 *
 * @module
 */

import { importMesh, resolveMeshSettings } from "./import_mesh.ts";
import { REPOSITORY_ROOT, sameBytes } from "./toys/generate_toys.ts";
import { RENDER_FIXTURE_OUTPUT, RENDER_FIXTURE_SOURCE } from "./toys/toy_specs.ts";

/** The fixture bytes the importer makes from the committed raw source under `root`. */
export async function renderFixtureBytes(root: URL = REPOSITORY_ROOT): Promise<Uint8Array> {
  const raw = await Deno.readFile(new URL(RENDER_FIXTURE_SOURCE, root));
  const result = await importMesh(raw, RENDER_FIXTURE_SOURCE, resolveMeshSettings(undefined));
  return result.bytes;
}

if (import.meta.main) {
  const check = Deno.args.includes("--check");
  const url = new URL(RENDER_FIXTURE_OUTPUT, REPOSITORY_ROOT);
  const bytes = await renderFixtureBytes();
  let current: Uint8Array | null = null;
  try {
    current = await Deno.readFile(url);
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  const upToDate = current !== null && sameBytes(current, bytes);
  if (check && !upToDate) {
    console.error(`${RENDER_FIXTURE_OUTPUT} is out of date; run tools/assets/render_fixture.ts.`);
    Deno.exit(1);
  }
  if (!check && !upToDate) await Deno.writeFile(url, bytes);
  console.log(`${RENDER_FIXTURE_OUTPUT}: ${upToDate ? "up to date" : check ? "" : "written"}`);
}
