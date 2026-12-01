/**
 * The engine catalog (DEV-14, M04 §9.3): a read-only walk that lists every name the registry lists,
 * sorted and deterministic (two builds are equal), with the document formats, asset types and every
 * error code.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame } from "../../mod.ts";
import { buildEngineCatalog } from "./engine_catalog.ts";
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

Deno.test("the catalog lists the engine document formats, asset types and every error code", () => {
  const game = createGame({ headless: true });
  try {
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
        "stringTable",
        "stylePreset",
        "table",
        "worldDump",
      ],
    );
    const level = catalog.documentFormats.find((format) => format.type === "level");
    assertEquals([level?.formatVersion, level?.schema], [3, "level.schema.json"]);
    assertEquals(catalog.assetTypes.find((t) => t.type === "animationGraph")?.idPrefix, "anim");
    assertEquals(catalog.assetTypes.find((t) => t.type === "dataTable")?.idPrefix, "table");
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
