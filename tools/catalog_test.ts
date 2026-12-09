/**
 * The engine catalog tool (DEV-14, M04 §9.3): the committed `schemas/engine-catalog.json` is current,
 * canonical and a valid `engineCatalog` document listing every name the registry lists, each
 * Component pointing at a committed schema; `--project <dir>` prints the project catalog (project
 * Components, Level Scripts, manifest Assets and Recipes) and writes nothing. M11 exit criterion 6:
 * a Recipe file added to a Project (no code) appears in its catalog.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { formatDocument, loadDocument } from "@toyart/assets";
import { createGame, defineProject, projectContentUrl } from "@toyart/engine";
import { SHIPPED_RECIPES } from "@toyart/procgen/generators";
import { findProjects } from "./assets/projects.ts";
import { ENGINE_CATALOG_OUTPUT, engineCatalogText, projectCatalog } from "./catalog.ts";

const root = new URL("../", import.meta.url);
const catalogUrl = new URL(ENGINE_CATALOG_OUTPUT, root);

Deno.test("the committed engine catalog is current, canonical and loads as an engineCatalog document", async () => {
  const text = (await Deno.readTextFile(catalogUrl)).replaceAll("\r\n", "\n");
  assertEquals(text, engineCatalogText());
  assertEquals(formatDocument(JSON.parse(text)), text);
  const game = createGame({ headless: true });
  try {
    const catalog = loadDocument(game.assets.formats.get("engineCatalog"), text, {
      registry: game.registry,
    }) as unknown as {
      components: { name: string; schema: string }[];
      systems: { name: string }[];
      resources: { name: string }[];
    };
    assertEquals(
      catalog.components.map((component) => component.name),
      game.registry.components().map((component) => component.name).sort(),
    );
    assertEquals(
      catalog.systems.map((system) => system.name).sort(),
      game.registry.systems().map((system) => system.name).sort(),
    );
    assertEquals(
      catalog.resources.map((resource) => resource.name),
      game.registry.resources().map((resource) => resource.name).sort(),
    );
    for (const component of catalog.components) {
      const stat = await Deno.stat(new URL(`schemas/${component.schema}`, root));
      assert(stat.isFile, component.schema);
    }
  } finally {
    game.stop();
  }
});

Deno.test("projectCatalog adds the project's Components, Level Scripts and manifest Assets", async () => {
  const [demo] = await findProjects({ root, project: new URL("apps/demo/", root).pathname });
  const catalog = await projectCatalog(demo);
  assert(catalog.components.some((component) => component.name === "gear"));
  assertEquals(catalog.levelScripts, [...catalog.levelScripts].sort());
  assert(
    catalog.assets.some((entry) => entry.id === "mesh.char-windup-mouse" && entry.type === "mesh"),
  );
  assertEquals(
    catalog.assets.map((entry) => entry.id),
    catalog.assets.map((entry) => entry.id).sort(),
  );
});

Deno.test("catalog --project prints the project catalog and writes nothing", async () => {
  const before = await Deno.stat(catalogUrl);
  const output = await new Deno.Command(Deno.execPath(), {
    args: ["run", "--allow-read", "tools/catalog.ts", "--project", "apps/demo"],
    cwd: root,
    stdout: "piped",
    stderr: "piped",
  }).output();
  const stderr = new TextDecoder().decode(output.stderr);
  assert(output.success, stderr);
  const printed = JSON.parse(new TextDecoder().decode(output.stdout));
  assertEquals([printed.type, printed.formatVersion], ["engineCatalog", 2]);
  assert(Array.isArray(printed.levelScripts));
  assert(printed.assets.some((entry: { id: string }) => entry.id === "mesh.char-windup-player"));
  assert(printed.components.some((component: { name: string }) => component.name === "gear"));
  const after = await Deno.stat(catalogUrl);
  assertEquals(after.mtime?.getTime(), before.mtime?.getTime());
});

/** The M11 exit-criterion Recipe: a Generator Preset extending a shipped one, no code. */
const TALL_PINE = {
  type: "recipe",
  formatVersion: 1,
  id: "recipe.tree-tall-pine",
  name: "tree.tall-pine",
  doc: "A tall, narrow fir.",
  tags: ["tree"],
  generator: "plant",
  generatorVersion: 2,
  extends: "tree.cone-fir",
  seed: null,
  params: { height: [5, 6.5] },
  steps: [],
};

Deno.test("exit criterion 6: a Project's tree.tall-pine.recipe.json appears in the project catalog", async () => {
  // A minimal Project in a temp folder: a Project Definition and one Recipe file in content/.
  const folder = await Deno.makeTempDir({ prefix: "toyart-catalog-" });
  try {
    const projectUrl = new URL(`file:///${folder.replaceAll("\\", "/").replace(/^\//, "")}/`);
    const definition = defineProject({
      name: "recipe-probe",
      projectUrl: new URL("toyart.project.ts", projectUrl).href,
    });
    const contentRoot = projectContentUrl(definition);
    await Deno.mkdir(new URL("recipes/", contentRoot), { recursive: true });
    await Deno.writeTextFile(
      new URL("recipes/tree.tall-pine.recipe.json", contentRoot),
      formatDocument(TALL_PINE as never),
    );
    const catalog = await projectCatalog({
      definition,
      moduleUrl: new URL("toyart.project.ts", projectUrl),
      contentRoot,
    });
    const row = catalog.recipes.find((recipe) => recipe.name === "tree.tall-pine");
    assertEquals(row, {
      name: "tree.tall-pine",
      doc: "A tall, narrow fir.",
      tags: ["tree"],
      generator: "plant",
      generatorVersion: 2,
      steps: 0,
      origin: "project",
    });
    // Shipped Generator Presets are listed next to it, sorted by name.
    assertEquals(catalog.recipes.length, SHIPPED_RECIPES.length + 1);
    assertEquals(
      catalog.recipes.map((recipe) => recipe.name),
      catalog.recipes.map((recipe) => recipe.name).sort(),
    );
  } finally {
    await Deno.remove(folder, { recursive: true });
  }
});
