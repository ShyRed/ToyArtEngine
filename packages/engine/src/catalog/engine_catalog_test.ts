/**
 * The engine catalog (DEV-14, M04 §9.3): a read-only walk that lists every name the registry lists,
 * sorted and deterministic (two builds are equal), with the document formats, asset types and every
 * error code.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { loadDocument } from "@toyart/assets";
import { createGame, loadGenerators } from "../../mod.ts";
import { buildEngineCatalog, type EngineCatalogDocument } from "./engine_catalog.ts";
import { engineCatalogFormat } from "./engine_catalog_format.ts";
import { ERROR_CATALOGS } from "./error_catalogs.ts";

Deno.test("the catalog lists every name registry() lists, sorted, and is deterministic", () => {
  const game = createGame({ headless: true });
  try {
    const catalog = buildEngineCatalog(game);
    const sorted = (names: readonly string[]) => [...names].sort();
    assertEquals(
      catalog.components.map((c) => c.name),
      sorted(game.registry.components().map((c) => c.name)),
    );
    assertEquals(
      catalog.resources.map((r) => r.name),
      sorted(game.registry.resources().map((r) => r.name)),
    );
    assertEquals(
      catalog.events.map((e) => e.name),
      sorted(game.registry.events().map((e) => e.name)),
    );
    assertEquals(
      catalog.plugins.map((p) => p.name),
      sorted(game.registry.plugins().map((p) => p.name)),
    );
    assertEquals(
      sorted(catalog.systems.map((s) => s.name)),
      sorted(game.registry.systems().map((s) => s.name)),
    );
    assertEquals(JSON.stringify(buildEngineCatalog(game)), JSON.stringify(catalog));
    const animator = catalog.systems.find((system) => system.name === "animation.animator");
    assertEquals(animator?.before, ["animation.feel"]);
    const uid = catalog.components.find((component) => component.name === "uid");
    assertEquals([uid?.authored, uid?.schema], [false, "components/uid.schema.json"]);
  } finally {
    game.stop();
  }
});

Deno.test("the catalog lists the engine document formats, asset types and every error code", async () => {
  const game = createGame({ headless: true });
  try {
    await loadGenerators(game.world); // registers the recipe format (M11 §2)
    const catalog = buildEngineCatalog(game);
    assertEquals(
      catalog.documentFormats.map((format) => format.type),
      [
        "animationGraph",
        "assetManifest",
        "assetSidecar",
        "engineCatalog",
        "glyphSet",
        "level",
        "prefab",
        "recipe",
        "stringTable",
        "stylePreset",
        "table",
        "worldDump",
      ],
    );
    const level = catalog.documentFormats.find((format) => format.type === "level");
    assertEquals([level?.formatVersion, level?.schema], [5, "level.schema.json"]);
    assertEquals(catalog.assetTypes.find((t) => t.type === "animationGraph")?.idPrefix, "anim");
    assertEquals(catalog.assetTypes.find((t) => t.type === "dataTable")?.idPrefix, "table");
    const recipe = catalog.documentFormats.find((format) => format.type === "recipe");
    assertEquals([recipe?.assetType, recipe?.schema], ["recipe", "recipe.schema.json"]);
    assertEquals(catalog.assetTypes.find((t) => t.type === "recipe")?.extensions, [".recipe.json"]);
    const codes = ERROR_CATALOGS.flatMap(({ templates }) =>
      Object.values(templates).map((t) => t.code)
    );
    assertEquals(catalog.errors.length, codes.length);
    assert(catalog.errors.some((entry) => entry.code === "TAE7309" && entry.package === "world"));
    assert(catalog.actions.some((action) => action.name === "move" && action.kind === "axis2"));
  } finally {
    game.stop();
  }
});

Deno.test("the catalog lists Generator output kinds and the shipped Recipes (M11 §14.3)", async () => {
  const game = createGame({ headless: true });
  try {
    await loadGenerators(game.world); // the shipped Generators and Generator Presets (M11 §2)
    const catalog = buildEngineCatalog(game);
    assertEquals(catalog.formatVersion, 2);
    const outline = catalog.generators.find((generator) => generator.name === "cutoutOutline");
    assertEquals(outline?.output, "data");
    assertEquals(
      catalog.recipes.map((recipe) => recipe.name),
      game.world.resource("recipes").list().map((recipe) => recipe.name),
    );
    assertEquals(catalog.recipes.length, 40); // 22 from M11-M13 plus the 18 Nature Recipes (M21 §14.2)
    assert(catalog.recipes.every((recipe) => recipe.origin === "engine"));
  } finally {
    game.stop();
  }
});

Deno.test("a version 1 catalog migrates to version 2: empty recipes, generators output data", async () => {
  const text = await Deno.readTextFile(
    new URL("../../testdata/catalog/engine-catalog-v1.json", import.meta.url),
  );
  const migrated = loadDocument<EngineCatalogDocument>(engineCatalogFormat, text, {
    registry: null,
    checkLeaves: true,
  });
  assertEquals(migrated.formatVersion, 2);
  assertEquals(migrated.recipes, []);
  assertEquals(migrated.generators.map((generator) => generator.output), ["data"]);
});
