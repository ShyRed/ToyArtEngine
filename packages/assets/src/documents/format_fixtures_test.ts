/**
 * QA-09, TS half (M06 §16.2): every document format the engine registers (the `documentFormats` of
 * `schemas/engine-catalog.json`) has a fixture for each past `formatVersion`, so a migration can
 * never ship without the old-shape document its test migrates (CONTRIBUTING.md "Changing persisted
 * data"). Fixtures are the JSON documents under any `packages/<name>/testdata/` folder; the package
 * that owns the format tests that its fixtures load and migrate (for example
 * `packages/world/src/level/level_v1_to_v2_test.ts`).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";

/** One `documentFormats` entry of the engine catalog. */
interface CatalogFormat {
  readonly type: string;
  readonly formatVersion: number;
  readonly migrations: readonly string[];
}

const repoRoot = new URL("../../../../", import.meta.url);
const catalog = JSON.parse(
  await Deno.readTextFile(new URL("schemas/engine-catalog.json", repoRoot)),
) as { readonly documentFormats: readonly CatalogFormat[] };

/** Every JSON file below `folder`, recursively. */
async function jsonFilesBelow(folder: URL): Promise<URL[]> {
  const files: URL[] = [];
  for await (const entry of Deno.readDir(folder)) {
    const url = new URL(entry.isDirectory ? `${entry.name}/` : entry.name, folder);
    if (entry.isDirectory) files.push(...await jsonFilesBelow(url));
    else if (entry.isFile && entry.name.endsWith(".json")) files.push(url);
  }
  return files;
}

/** "type@formatVersion" of every fixture document under `packages/<name>/testdata/`. */
async function fixtureVersions(): Promise<Map<string, string>> {
  const versions = new Map<string, string>();
  const packages = new URL("packages/", repoRoot);
  for await (const entry of Deno.readDir(packages)) {
    if (!entry.isDirectory) continue;
    const testdata = new URL(`${entry.name}/testdata/`, packages);
    try {
      if (!(await Deno.stat(testdata)).isDirectory) continue;
    } catch {
      continue;
    }
    for (const file of await jsonFilesBelow(testdata)) {
      let document: unknown;
      try {
        document = JSON.parse(await Deno.readTextFile(file));
      } catch {
        continue; // Not a document (or deliberately broken input of another test).
      }
      if (typeof document !== "object" || document === null || Array.isArray(document)) continue;
      const { type, formatVersion } = document as Record<string, unknown>;
      if (typeof type === "string" && Number.isInteger(formatVersion)) {
        versions.set(`${type}@${formatVersion}`, file.href.slice(repoRoot.href.length));
      }
    }
  }
  return versions;
}

const fixtures = await fixtureVersions();

Deno.test("the engine catalog lists the registered document formats", () => {
  const types = catalog.documentFormats.map((format) => format.type);
  for (const type of ["level", "prefab", "animationGraph", "assetSidecar", "assetManifest"]) {
    assert(types.includes(type), `the catalog lacks the "${type}" format`);
  }
});

Deno.test("every registered document format has a fixture for each past formatVersion", () => {
  const missing: string[] = [];
  for (const format of catalog.documentFormats) {
    for (let version = 1; version < format.formatVersion; version++) {
      if (!fixtures.has(`${format.type}@${version}`)) {
        missing.push(`${format.type} formatVersion ${version} (current ${format.formatVersion})`);
      }
    }
  }
  assertEquals(
    missing,
    [],
    "add a document in the old shape under packages/<name>/testdata/ and a test that migrates it",
  );
});

Deno.test("each migration step has a past version to start from", () => {
  for (const format of catalog.documentFormats) {
    assertEquals(
      format.migrations.length,
      format.formatVersion - 1,
      `"${format.type}" at formatVersion ${format.formatVersion} needs one migration per past version`,
    );
  }
});

Deno.test("the fixture scan finds the Level v1 fixture", () => {
  assertEquals(fixtures.get("level@1"), "packages/world/testdata/level-v1.level.json");
});
