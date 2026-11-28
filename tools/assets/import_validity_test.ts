/**
 * The importer never writes a manifest that it or the runtime rejects (M04 §11.2): a source or
 * document path the manifest cannot list is TAE7109, a sidecar alias that equals another Asset's ID
 * is an import error, and in both cases nothing is written. Mesh rule warnings reach the report
 * (TAE7110, §11.4), and the CLI exits 1 with TAE7010 for an FBX source (exit criterion 4).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { readFileOrNull } from "./content_files.ts";
import { importProject } from "./import_project.ts";
import { REPOSITORY_ROOT } from "./projects.ts";
import { createFixtureProject, removeFixture } from "./test_fixtures.ts";
import { toyGlb } from "./toys/generate_toys.ts";
import { toyCrateModel } from "./toys/prop_models.ts";
import { windupToyModel } from "./toys/windup_toy_model.ts";

const OPTIONS = { check: false, migrate: false, schemasRoot: REPOSITORY_ROOT };

/** The platform path of a file: URL. */
function filePath(url: URL): string {
  const path = decodeURIComponent(url.pathname);
  return Deno.build.os === "windows" ? path.slice(1) : path;
}

/** A sidecar text for `asset` with optional extra JSON members. */
function sidecar(asset: string, extra = ""): string {
  return `{\n  "type": "assetSidecar",\n  "formatVersion": 1,\n  "asset": "${asset}"${extra}\n}\n`;
}

Deno.test("an upper-case or spaced Asset path is TAE7109 with a kebab suggestion; nothing is written", async () => {
  const fixture = await createFixtureProject({
    "source/Toy Crate.glb": await toyGlb(toyCrateModel("crate")),
    "prefabs/Gear.prefab.json":
      '{ "type": "prefab", "formatVersion": 1, "id": "prefab.gear", "componentVersions": {}, "entities": [{ "id": "root" }] }',
  });
  try {
    const report = await importProject(fixture.project, OPTIONS);
    const named = report.errors.filter((e) => isToyArtError(e, "TAE7109"));
    assertEquals(named.map((e) => e.fix).sort(), [
      'Rename it to "prefabs/gear.prefab.json" (and its sidecar with it).',
      'Rename it to "source/toy-crate.glb" (and its sidecar with it).',
    ]);
    assertEquals(await readFileOrNull(new URL("assets.manifest.json", fixture.contentRoot)), null);
  } finally {
    await removeFixture(fixture);
  }
});

Deno.test("a sidecar alias equal to another Asset's ID is an import error; nothing is written", async () => {
  const fixture = await createFixtureProject({
    "source/a.glb": await toyGlb(toyCrateModel("a")),
    "source/a.glb.asset.json": sidecar("mesh.a", ',\n  "aliases": ["mesh.b"]'),
    "source/b.glb": await toyGlb(toyCrateModel("b")),
  });
  try {
    const report = await importProject(fixture.project, OPTIONS);
    assert(report.errors.length > 0, "the clashing alias must fail the import");
    assertEquals(await readFileOrNull(new URL("assets.manifest.json", fixture.contentRoot)), null);
  } finally {
    await removeFixture(fixture);
  }
});

Deno.test("a removed sidecar alias leaves the manifest; import and check then agree", async () => {
  const fixture = await createFixtureProject({
    "source/a.glb": await toyGlb(toyCrateModel("a")),
    "source/a.glb.asset.json": sidecar("mesh.a", ',\n  "aliases": ["mesh.old-a"]'),
  });
  try {
    const first = await importProject(fixture.project, OPTIONS);
    assertEquals(first.manifest.assets["mesh.a"].aliases, ["mesh.old-a"]);
    await Deno.writeTextFile(
      new URL("source/a.glb.asset.json", fixture.contentRoot),
      sidecar("mesh.a"),
    );
    const second = await importProject(fixture.project, OPTIONS);
    assertEquals(second.errors, []);
    assertEquals(second.manifest.assets["mesh.a"].aliases, undefined);
    assertEquals(second.changed, ["assets.manifest.json"]);
    const check = await importProject(fixture.project, { ...OPTIONS, check: true });
    assertEquals(check.changed, []);
  } finally {
    await removeFixture(fixture);
  }
});

Deno.test("an over-budget kit mesh imports with a TAE7110 warning naming the budget", async () => {
  const fixture = await createFixtureProject({
    "source/kit-toy.glb": await toyGlb(windupToyModel("toy", true)),
    "source/kit-toy.glb.asset.json": sidecar(
      "mesh.kit-toy",
      ',\n  "import": { "compression": "keep" }',
    ),
  });
  try {
    const report = await importProject(fixture.project, OPTIONS);
    assertEquals(report.errors, []);
    const warning = report.warnings.find((w) => isToyArtError(w, "TAE7110"));
    assert(warning !== undefined, report.warnings.map((w) => w.message).join("\n"));
    assert(warning.message.includes("budget of 3000"), warning.message);
  } finally {
    await removeFixture(fixture);
  }
});

Deno.test("the CLI exits 1 with TAE7010 on stderr for an FBX source", async () => {
  const fixture = await createFixtureProject({ "source/hero.fbx": new Uint8Array([1, 2, 3]) });
  try {
    // A dependency-free Project Definition (frozen, name and projectUrl), as defineProject returns.
    await Deno.writeTextFile(
      new URL("toyart.project.ts", fixture.dir),
      'export const project = Object.freeze({ name: "fixture", projectUrl: import.meta.url });\n',
    );
    const output = await new Deno.Command(Deno.execPath(), {
      args: [
        "run",
        "--allow-read",
        "--allow-write",
        "--allow-env",
        filePath(new URL("import.ts", import.meta.url)),
        "--project",
        filePath(fixture.dir),
      ],
      stdout: "piped",
      stderr: "piped",
    }).output();
    const stderr = new TextDecoder().decode(output.stderr);
    assertEquals(output.code, 1, stderr);
    assert(stderr.includes("TAE7010"), stderr);
  } finally {
    await removeFixture(fixture);
  }
});
