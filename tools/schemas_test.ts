/**
 * The generated JSON Schemas (DEV-15, M04 §9.1, §9.2, ADR 0049): the committed files are current
 * and canonical (`codegen:check`), every engine Component has an authored-form schema, project
 * schemas are self-contained (no `$ref` leaves the file) and include the project's Components, and
 * the committed files compile with ajv (2020-12) and accept the committed Style Presets, sidecars,
 * manifests and world fixtures while rejecting broken documents (R5 `componentVersions`, R6 manifest
 * `file`, unknown Components).
 *
 * @module
 */

import { assert, assertEquals, assertFalse } from "@std/assert";
import { Ajv2020 } from "ajv/dist/2020.js";
import { formatDocument } from "@toyart/assets";
import { createGame } from "@toyart/engine";
import { findProjects } from "./assets/projects.ts";
import {
  GENERATED_COMMENT,
  generateSchemaFiles,
  projectSchemaFiles,
  repositoryPath,
  syncGeneratedFiles,
} from "./schemas.ts";

const root = new URL("../", import.meta.url);
const files = await generateSchemaFiles(root);
const engineRegistry = createGame({ headless: true }).registry;

/** The committed schema at a repository path, parsed. */
async function committed(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await Deno.readTextFile(new URL(path, root)));
}

/** Every `$ref` value inside a schema. */
function refsOf(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((item) => refsOf(item, out));
  else if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      if (key === "$ref" && typeof item === "string") out.push(item);
      else refsOf(item, out);
    }
  }
  return out;
}

/** JSON files under a folder (recursive) whose name matches `pattern`. */
async function jsonFiles(dir: URL, pattern: RegExp): Promise<URL[]> {
  const out: URL[] = [];
  try {
    for await (const entry of Deno.readDir(dir)) {
      const url = new URL(entry.name + (entry.isDirectory ? "/" : ""), dir);
      if (entry.isDirectory) out.push(...await jsonFiles(url, pattern));
      else if (pattern.test(entry.name)) out.push(url);
    }
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  return out.sort((a, b) => (a.href < b.href ? -1 : 1));
}

/** An ajv instance holding every committed engine schema (Component schemas by `$id`). */
async function engineAjv() {
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  for (const url of await jsonFiles(new URL("schemas/components/", root), /\.schema\.json$/)) {
    ajv.addSchema(JSON.parse(await Deno.readTextFile(url)));
  }
  return ajv;
}

Deno.test("the committed schemas are current and canonical (codegen:check)", async () => {
  const report = await syncGeneratedFiles(files, { check: true, root });
  assertEquals(report.stale.map((url) => repositoryPath(url, root)), []);
  assertEquals(report.leftover.map((url) => repositoryPath(url, root)), []);
  for (const file of files) {
    assertEquals(formatDocument(JSON.parse(file.text)), file.text, file.url.href);
    assertEquals(JSON.parse(file.text).$comment, GENERATED_COMMENT);
  }
  const paths = files.map((file) => repositoryPath(file.url, root));
  for (
    const name of [
      "level",
      "prefab",
      "world-dump",
      "asset-manifest",
      "asset-sidecar",
      "animation-graph",
      "style-preset",
      "string-table",
      "glyph-set",
      "settings",
    ]
  ) assert(paths.includes(`schemas/${name}.schema.json`), name);
});

Deno.test("every engine Component has an authored-form schema without runtime fields", async () => {
  for (const component of engineRegistry.components()) {
    const schema = await committed(`schemas/components/${component.name}.schema.json`);
    assertEquals(schema.$id, `components/${component.name}.schema.json`);
    const properties = schema.properties as Record<string, unknown>;
    for (const [name, def] of Object.entries(component.fields)) {
      assertEquals(
        Object.hasOwn(properties, name),
        def.runtime !== true,
        `${component.name}.${name}`,
      );
    }
    assertFalse(Array.isArray(schema.required) && schema.required.length > 0, component.name);
  }
});

Deno.test("project schemas are self-contained and include the project's Components", async () => {
  const projects = await findProjects({ root });
  assertEquals(projects.map((project) => project.definition.name), [
    "demo",
    "examples",
    "sandbox",
    "toygame",
    "toygame",
    "toygame",
    "toygame",
  ]);
  for (const project of projects) {
    for (const file of projectSchemaFiles(project)) {
      const schema = JSON.parse(file.text);
      const outside = refsOf(schema).filter((ref) => !ref.startsWith("#"));
      assertEquals(outside, [], file.url.href);
      new Ajv2020({ strict: false }).compile(schema);
    }
  }
  const demo = await committed("apps/demo/content/schemas/level.schema.json");
  const defs = demo.$defs as Record<string, unknown>;
  assert(Object.hasOwn(defs, "component.gear"), "the demo's gear Component is inlined");
  assert(Object.hasOwn(defs, "component.transform"), "engine Components are inlined");
});

Deno.test("recipe.schema.json is written for the engine and every Project and checks Recipes (M11 §14.3)", async () => {
  for (const project of await findProjects({ root })) {
    const names = projectSchemaFiles(project).map((file) => file.url.href.split("/").pop());
    assert(names.includes("recipe.schema.json"), project.definition.name);
  }
  const ajv = await engineAjv();
  const validate = ajv.compile(await committed("schemas/recipe.schema.json"));
  const preset = {
    type: "recipe",
    formatVersion: 1,
    name: "tree.tall-pine",
    doc: "A tall fir.",
    tags: ["tree"],
    generator: "plant",
    generatorVersion: 1,
    extends: "tree.cone-fir",
    seed: null,
    params: { height: [5, 6.5] },
    steps: [],
  };
  assert(validate(preset), JSON.stringify(validate.errors));
  assert(validate({ ...preset, id: "recipe.tree-tall-pine" }), JSON.stringify(validate.errors));
  assertFalse(validate({ ...preset, name: "Tall Pine" }));
  assertFalse(validate({ ...preset, style: {} }));
  const { steps: _, ...withoutSteps } = preset;
  assertFalse(validate(withoutSteps));
});

Deno.test("committed Style Presets, sidecars and manifests are valid for their committed schemas", async () => {
  const ajv = await engineAjv();
  const check = async (schemaPath: string, documents: readonly URL[]) => {
    const validate = ajv.compile(await committed(schemaPath));
    assert(documents.length > 0, schemaPath);
    for (const url of documents) {
      const document = JSON.parse(await Deno.readTextFile(url));
      assert(validate(document), `${url.pathname}: ${JSON.stringify(validate.errors)}`);
    }
  };
  await check(
    "schemas/style-preset.schema.json",
    await jsonFiles(new URL("packages/style/presets/", root), /\.style\.json$/),
  );
  await check(
    "schemas/asset-sidecar.schema.json",
    await jsonFiles(new URL("apps/", root), /\.asset\.json$/),
  );
  await check(
    "schemas/asset-manifest.schema.json",
    await jsonFiles(new URL("apps/", root), /^assets\.manifest\.json$/),
  );
});

Deno.test("the committed Level and Prefab schemas resolve Component $refs and accept the world fixtures", async () => {
  const ajv = await engineAjv();
  const level = ajv.compile(await committed("schemas/level.schema.json"));
  const prefab = ajv.compile(await committed("schemas/prefab.schema.json"));
  const migrated: Record<string, unknown> = JSON.parse(
    await Deno.readTextFile(
      new URL("packages/world/testdata/level-v1-migrated.level.json", root),
    ),
  );
  assert(level(migrated), JSON.stringify(level.errors));
  const prefabs = await jsonFiles(new URL("packages/world/testdata/prefabs/", root), /\.json$/);
  assert(prefabs.length > 0);
  for (const url of prefabs) {
    const document = JSON.parse(await Deno.readTextFile(url));
    assert(prefab(document), `${url.pathname}: ${JSON.stringify(prefab.errors)}`);
  }
  const { componentVersions: _, ...withoutVersions } = migrated;
  assertFalse(level(withoutVersions), "componentVersions is required (R5)");
  const unknownComponent = {
    ...migrated,
    entities: [{ id: "x", notAComponent: {} }],
  };
  assertFalse(level(unknownComponent), "unknown Component keys are rejected");
});

Deno.test("the manifest schema rejects files outside the content root (R6)", async () => {
  const ajv = await engineAjv();
  const validate = ajv.compile(await committed("schemas/asset-manifest.schema.json"));
  const manifest = (file: string) => ({
    type: "assetManifest",
    formatVersion: 4,
    importer: 1,
    assets: {
      "level.a": { type: "level", file, hash: `sha256-${"0".repeat(64)}`, size: 1, deps: [] },
    },
  });
  assert(validate(manifest("levels/a.level.json")), JSON.stringify(validate.errors));
  assertFalse(validate(manifest("../a.level.json")));
  assertFalse(validate(manifest("/etc/a.level.json")));
  assertFalse(validate({ ...manifest("a.json"), assets: { "not an id": {} } }));
});

Deno.test("syncGeneratedFiles: --check reports stale and leftover files; a write fixes both", async () => {
  const temp = await Deno.makeTempDir();
  try {
    const tempRoot = new URL(`file:///${temp.replaceAll("\\", "/").replace(/^\//, "")}/`);
    await Deno.mkdir(new URL("schemas/components/", tempRoot), { recursive: true });
    const leftover = new URL("schemas/components/gone.schema.json", tempRoot);
    await Deno.writeTextFile(leftover, "{}\n");
    await Deno.writeTextFile(new URL("schemas/fixtures.json", tempRoot), "{}\n");
    const generated = [
      { url: new URL("schemas/a.schema.json", tempRoot), text: "{}\n" },
      { url: new URL("schemas/components/b.schema.json", tempRoot), text: "{}\n" },
    ];
    const checked = await syncGeneratedFiles(generated, { check: true, root: tempRoot });
    assertEquals(checked.stale.length, 2);
    assertEquals(checked.leftover.map((url) => url.href), [leftover.href]);
    const written = await syncGeneratedFiles(generated, { check: false, root: tempRoot });
    assertEquals(written.stale.length, 2);
    const again = await syncGeneratedFiles(generated, { check: true, root: tempRoot });
    assertEquals([again.stale, again.leftover], [[], []]);
    assertEquals(await Deno.readTextFile(new URL("schemas/fixtures.json", tempRoot)), "{}\n");
  } finally {
    await Deno.remove(temp, { recursive: true });
  }
});
