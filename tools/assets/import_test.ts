/**
 * The import pipeline end to end (AST-08, exit criterion 5, D13, M04 §11.2): a fixture Project with
 * one generated skinned GLB and one 64×64 PNG and no sidecars imports to Meshopt and KTX2, creates
 * both sidecars, hashes every output, and a second run changes no byte; `--check` reports changes
 * without writing; FBX is TAE7010 (exit criterion 4); the committed Projects are up to date.
 *
 * @module
 */

import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { read as readKtx2 } from "ktx-parse";
import { encodePng } from "../visual/png_encode.ts";
import { readFileOrNull, sha256 } from "./content_files.ts";
import { parseImportArgs, runImport } from "./import.ts";
import { importProject } from "./import_project.ts";
import { REPOSITORY_ROOT } from "./projects.ts";
import { createFixtureProject, folderDigest, glbJson, removeFixture } from "./test_fixtures.ts";
import { toyGlb } from "./toys/generate_toys.ts";
import { feltDotsImage } from "./toys/toy_textures.ts";
import { windupToyModel } from "./toys/windup_toy_model.ts";

/**
 * SHA-256 of the importer's output for the generated sandbox toy (pins the vendored gltf-transform
 * transforms; recorded byte-identical to @gltf-transform/functions 4.5.1 when they were ported).
 */
const PINNED_TOY_OUTPUT = "sha256-25ecafaded6318d935f266425e4bd52c93050b32fb46bdcaf12376590f38673c";

const OPTIONS = { check: false, migrate: false, schemasRoot: REPOSITORY_ROOT };

async function fixtureFiles() {
  return {
    "source/char-windup-toy.glb": await toyGlb(windupToyModel("char-windup-toy", false)),
    "source/fixture-dots.png": await encodePng(feltDotsImage(64)),
  };
}

Deno.test("first import converts, creates sidecars and hashes; a second run changes no byte", async () => {
  const fixture = await createFixtureProject(await fixtureFiles());
  try {
    const first = await importProject(fixture.project, OPTIONS);
    assertEquals(first.errors.map((e) => e.message), []);
    const root = fixture.contentRoot;
    const sidecar = await Deno.readTextFile(new URL("source/char-windup-toy.glb.asset.json", root));
    assert(sidecar.includes('"asset": "mesh.char-windup-toy"'), sidecar);
    const pngSidecar = await Deno.readTextFile(new URL("source/fixture-dots.png.asset.json", root));
    assert(pngSidecar.includes('"asset": "texture.fixture-dots"'), pngSidecar);

    const manifest = first.manifest;
    assertEquals(Object.keys(manifest.assets), ["mesh.char-windup-toy", "texture.fixture-dots"]);
    for (const entry of Object.values(manifest.assets)) {
      const bytes = await Deno.readFile(new URL(entry.file, root));
      assertEquals(entry.hash, await sha256(bytes), entry.file);
      assertEquals(entry.size, bytes.length, entry.file);
    }

    const ktx2 = readKtx2(await Deno.readFile(new URL("imported/texture.fixture-dots.ktx2", root)));
    assertEquals(ktx2.vkFormat, 0);
    assertEquals(ktx2.supercompressionScheme, 1); // BasisLZ (ETC1S)
    assertEquals(ktx2.dataFormatDescriptor[0].transferFunction, 2); // sRGB
    assertEquals(ktx2.levels.length, 7);
    assertEquals(manifest.assets["texture.fixture-dots"].meta, {
      width: 64,
      height: 64,
      colorSpace: "srgb",
      mipmaps: true,
      format: "ktx2-etc1s",
    });

    const glb = await Deno.readFile(new URL("imported/mesh.char-windup-toy.glb", root));
    const used = glbJson(glb).extensionsUsed as string[];
    assert(used.includes("EXT_meshopt_compression"), used.join());
    assert(used.includes("KHR_mesh_quantization"), used.join());
    assertEquals(await sha256(glb), PINNED_TOY_OUTPUT);

    const before = await folderDigest(root);
    const second = await importProject(fixture.project, OPTIONS);
    assertEquals(second.changed, []);
    assertEquals(await folderDigest(root), before);
  } finally {
    await removeFixture(fixture);
  }
});

Deno.test("check re-encodes in memory, reports every change and writes nothing", async () => {
  const fixture = await createFixtureProject(await fixtureFiles());
  try {
    const firstCheck = await importProject(fixture.project, { ...OPTIONS, check: true });
    assert(firstCheck.changed.includes("source/char-windup-toy.glb.asset.json"));
    assert(firstCheck.changed.includes("assets.manifest.json"));
    assertEquals(await readFileOrNull(new URL("assets.manifest.json", fixture.contentRoot)), null);

    await importProject(fixture.project, OPTIONS);
    assertEquals((await importProject(fixture.project, { ...OPTIONS, check: true })).changed, []);

    await Deno.writeFile(
      new URL("source/fixture-dots.png", fixture.contentRoot),
      await encodePng(feltDotsImage(32)),
    );
    const before = await folderDigest(fixture.contentRoot);
    const changed = await importProject(fixture.project, { ...OPTIONS, check: true });
    assertEquals(changed.changed, ["imported/texture.fixture-dots.ktx2", "assets.manifest.json"]);
    assertEquals(await folderDigest(fixture.contentRoot), before);
  } finally {
    await removeFixture(fixture);
  }
});

Deno.test("an FBX source fails with TAE7010 and conversion steps, and nothing is written", async () => {
  const fixture = await createFixtureProject({ "source/hero.fbx": new Uint8Array([1, 2, 3]) });
  try {
    const report = await importProject(fixture.project, OPTIONS);
    const error = report.errors.find((e) => isToyArtError(e, "TAE7010"));
    assert(error !== undefined, report.errors.map((e) => e.message).join("\n"));
    assert(error.what.includes("source/hero.fbx"), error.what);
    assert(error.fix.includes("glTF"), error.fix);
    assertEquals(await readFileOrNull(new URL("assets.manifest.json", fixture.contentRoot)), null);
  } finally {
    await removeFixture(fixture);
  }
});

Deno.test("unknown files are skipped with TAE7106 warnings", async () => {
  const fixture = await createFixtureProject({
    "notes.txt": "hello",
    "tune.xm": new Uint8Array([0]),
  });
  try {
    const report = await importProject(fixture.project, OPTIONS);
    assertEquals(report.errors, []);
    assertEquals(report.warnings.map((w) => w.code), ["TAE7106", "TAE7106"]);
    assert(report.warnings[0].what.includes("notes.txt"), report.warnings[0].what);
  } finally {
    await removeFixture(fixture);
  }
});

Deno.test("the command line parses --check, --migrate and --project", () => {
  assertEquals(parseImportArgs([]), { check: false, migrate: false });
  assertEquals(parseImportArgs(["--check", "--project", "apps/demo"]), {
    check: true,
    migrate: false,
    project: "apps/demo",
  });
  assertEquals(parseImportArgs(["--migrate", "--project=apps/sandbox"]).project, "apps/sandbox");
});

Deno.test("assets:check: the committed Projects are up to date (no change, no error)", async () => {
  const run = await runImport({ check: true, migrate: false });
  assertEquals(run.errors.map((e) => e.message), []);
  const names = run.reports.map((report) => report.project);
  assertEquals(names, ["demo", "examples", "sandbox", "toygame", "toygame", "toygame", "toygame"]);
  for (const report of run.reports) assertEquals(report.changed, [], report.project);
  assertNotEquals(Object.keys(run.reports[2].manifest.assets).length, 0);
});
