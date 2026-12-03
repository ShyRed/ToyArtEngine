/**
 * Generated JSON Schemas agree with `loadDocument` (DEV-15, M04 §9.1, §9.2): the Level, Prefab and
 * worldDump schemas compile with ajv (2020-12) in both forms (Component schemas referenced, and
 * inlined under `$defs` for project schemas); every world fixture and every committed `*.level.json`
 * and `*.prefab.json` under `apps/*\/content/` is valid for both or for neither (against its
 * project's registry); invalid documents are rejected by both. A committed document at an older
 * format version is migrated before ajv sees it (the schema describes the current version only).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { Ajv2020 } from "ajv/dist/2020.js";
import { type DocumentFormat, loadDocument, migrateDocument } from "@toyart/assets";
import { createGame, type RegistryView } from "@toyart/engine";
import { levelFormat } from "../level/level_format.ts";
import { prefabFormat } from "../prefabs/prefab_format.ts";
import { prefabFixtures, testdataUrl } from "../test_support.ts";
import { dumpWorld, worldDumpFormat } from "../entities/world_dump.ts";
import {
  componentJsonSchema,
  levelJsonSchema,
  prefabJsonSchema,
  worldDumpJsonSchema,
} from "./document_schemas.ts";

/** A validator per schema kind for `registry`, Components referenced or inlined. */
function validators(registry: RegistryView, inline: boolean) {
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  const base = inline ? "#/$defs/" : "components/";
  if (!inline) {
    for (const component of registry.components()) {
      if (component.authored && component.name !== "uid") {
        ajv.addSchema(componentJsonSchema(component));
      }
    }
  }
  return {
    level: ajv.compile(levelJsonSchema(registry, base)),
    prefab: ajv.compile(prefabJsonSchema(registry, base)),
    worldDump: ajv.compile(worldDumpJsonSchema(registry, base)),
  };
}

/** True when `loadDocument` accepts the value. */
function loads(format: DocumentFormat<unknown>, value: unknown, registry: RegistryView): boolean {
  try {
    loadDocument(format, value, { registry });
    return true;
  } catch {
    return false;
  }
}

/** The value migrated to the format's current version (unchanged when it cannot be migrated). */
function currentVersion(format: DocumentFormat<unknown>, value: unknown): unknown {
  try {
    return migrateDocument(format, value).body;
  } catch {
    return value;
  }
}

/** Every `*.level.json` / `*.prefab.json` under a directory (recursive), as [path, value]. */
async function documentsUnder(dir: URL): Promise<[string, unknown][]> {
  const out: [string, unknown][] = [];
  try {
    for await (const entry of Deno.readDir(dir)) {
      const url = new URL(entry.name + (entry.isDirectory ? "/" : ""), dir);
      if (entry.isDirectory) out.push(...await documentsUnder(url));
      else if (/\.(level|prefab)\.json$/.test(entry.name)) {
        out.push([url.pathname, JSON.parse(await Deno.readTextFile(url))]);
      }
    }
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  return out;
}

const engineRegistry = createGame({ headless: true }).world.registry;

Deno.test("the world fixtures are valid for ajv (both forms) and loadDocument", async () => {
  const migrated = JSON.parse(await Deno.readTextFile(testdataUrl("level-v1-migrated.level.json")));
  for (const inline of [false, true]) {
    const validate = validators(engineRegistry, inline);
    assert(validate.level(migrated), JSON.stringify(validate.level.errors));
    for (const prefab of await prefabFixtures()) {
      assert(validate.prefab(prefab), `${prefab.id}: ${JSON.stringify(validate.prefab.errors)}`);
      assert(loads(prefabFormat, prefab, engineRegistry));
    }
  }
  assert(loads(levelFormat, migrated, engineRegistry));
});

Deno.test("committed app Levels and Prefabs: ajv and loadDocument agree (project registries)", async () => {
  const disagreements: string[] = [];
  for (const app of ["sandbox", "demo"]) {
    const root = new URL(`../../../../apps/${app}/`, import.meta.url);
    const documents = await documentsUnder(new URL("content/", root));
    if (documents.length === 0) continue;
    const { [`${app}Project`]: project } = await import(new URL("toyart.project.ts", root).href);
    const registry = createGame({ headless: true, project }).world.registry;
    const validate = validators(registry, true);
    for (const [path, value] of documents) {
      const isLevel = path.endsWith(".level.json");
      const current = currentVersion(isLevel ? levelFormat : prefabFormat, value);
      const schemaOk = isLevel ? validate.level(current) : validate.prefab(current);
      const loadOk = loads(isLevel ? levelFormat : prefabFormat, value, registry);
      if (schemaOk !== loadOk) {
        disagreements.push(`${path}: ajv ${schemaOk}, loadDocument ${loadOk}`);
      }
    }
  }
  assertEquals(disagreements, []);
});

Deno.test("invalid documents are rejected by both", () => {
  const validate = validators(engineRegistry, true);
  const cases: unknown[] = [
    {
      type: "level",
      formatVersion: 5,
      id: "level.x",
      name: "x",
      componentVersions: {},
      entities: [{ id: "a", $children: [] }],
    },
    {
      type: "level",
      formatVersion: 5,
      id: "level.x",
      name: "x",
      componentVersions: { mesh: 1 },
      entities: [{ id: "A B", mesh: {} }],
    },
    {
      type: "level",
      formatVersion: 5,
      id: "level.x",
      name: "x",
      componentVersions: { mesh: 1 },
      entities: [{ id: "a", mesh: { shape: "blob" } }],
    },
    { type: "level", formatVersion: 5, id: "level.x", name: "x", entities: [] },
    {
      type: "level",
      formatVersion: 5,
      id: "level.x",
      name: "x",
      componentVersions: {},
      entities: [],
      extra: 1,
    },
  ];
  for (const value of cases) {
    assertEquals(validate.level(value), false, JSON.stringify(value));
    assertEquals(loads(levelFormat, value, engineRegistry), false, JSON.stringify(value));
  }
  const instancePatch = {
    type: "level",
    formatVersion: 5,
    id: "level.x",
    name: "x",
    componentVersions: { model: 1 },
    entities: [{ id: "a", $prefab: "prefab.p", model: { texture: null } }],
  };
  assert(validate.level(instancePatch), JSON.stringify(validate.level.errors));
  assert(loads(levelFormat, instancePatch, engineRegistry));
});

Deno.test("a World dump (non-finite strings included) is valid for its schema and loadDocument", async () => {
  const game = createGame({ headless: true });
  await game.start();
  try {
    const entity = game.world.spawn({ uid: { value: "a" }, transform: {}, squash: {} });
    entity.transform.position.x = Number.NaN;
    const dump = JSON.parse(JSON.stringify(dumpWorld(game.world)));
    const validate = validators(game.world.registry, true);
    assert(validate.worldDump(dump), JSON.stringify(validate.worldDump.errors));
    assert(loads(worldDumpFormat, dump, game.world.registry));
  } finally {
    game.stop();
  }
});
