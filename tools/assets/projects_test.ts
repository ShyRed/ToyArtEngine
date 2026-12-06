/**
 * Project discovery (M04 §11.1): every app's toyart.project.ts sorted by name, one folder with
 * `--project`, TAE9012 for a folder without a module or with zero or several definitions.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { isToyArtError, ToyArtError } from "@toyart/core";
import {
  directoryUrl,
  findProjects,
  loadProjectModule,
  projectArgument,
  projectLabel,
  REPOSITORY_ROOT,
} from "./projects.ts";

Deno.test("findProjects returns the apps' and the templates' Projects sorted by name", async () => {
  const projects = await findProjects();
  assertEquals(projects.map((p) => p.definition.name), [
    "demo",
    "examples",
    "sandbox",
    "toygame",
    "toygame",
    "toygame",
    "toygame",
  ]);
  assertEquals(
    projects[2].contentRoot.href,
    new URL("apps/sandbox/content/", REPOSITORY_ROOT).href,
  );
});

Deno.test("--project selects one folder", async () => {
  const folder = new URL("apps/demo/", REPOSITORY_ROOT);
  const projects = await findProjects({
    project: decodeURIComponent(folder.pathname).replace(/^\/([A-Za-z]:)/, "$1"),
  });
  assertEquals(projects.map((p) => p.definition.name), ["demo"]);
});

Deno.test("projectArgument and directoryUrl", () => {
  assertEquals(projectArgument(["--check", "--project", "apps/demo"]), "apps/demo");
  assertEquals(projectArgument(["--project=apps/sandbox"]), "apps/sandbox");
  assertEquals(projectArgument(["--check"]), undefined);
  assertEquals(directoryUrl("C:\\games\\toy").href, "file:///C:/games/toy/");
  assertEquals(directoryUrl("/srv/toy/").href, "file:///srv/toy/");
  assert(directoryUrl("apps/demo").href.endsWith("/apps/demo/"));
});

Deno.test("a folder without a project module, or with zero or two definitions, is TAE9012", async () => {
  const dir = directoryUrl(await Deno.makeTempDir({ prefix: "toyart-projects-" }));
  try {
    const missing = await assertRejects(
      () =>
        findProjects({ project: decodeURIComponent(dir.pathname).replace(/^\/([A-Za-z]:)/, "$1") }),
      ToyArtError,
    );
    assert(isToyArtError(missing, "TAE9012"));
    const engine = new URL("packages/engine/mod.ts", REPOSITORY_ROOT).href;
    for (
      const [file, body] of [
        ["none.ts", "export const value = 1;\n"],
        [
          "two.ts",
          `import { defineProject } from "${engine}";\nexport const a = defineProject({ name: "a", projectUrl: import.meta.url });\nexport const b = defineProject({ name: "b", projectUrl: import.meta.url });\n`,
        ],
      ]
    ) {
      await Deno.writeTextFile(new URL(file, dir), body);
      const error = await assertRejects(() => loadProjectModule(new URL(file, dir)), ToyArtError);
      assert(isToyArtError(error, "TAE9012"), file);
      assert(error.what.includes("exactly one ProjectDefinition"), error.what);
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("every template client is a Project named toygame, labelled by its template folder", async () => {
  const templates = (await findProjects()).filter((p) => p.definition.name === "toygame");
  assertEquals(templates.map(projectLabel), [
    "toygame (toyart-game)",
    "toygame (toyart-openworld)",
    "toygame (toyart-sidescroller)",
    "toygame (toyart-topdown)",
  ]);
  const [sandbox] = (await findProjects()).filter((p) => p.definition.name === "sandbox");
  assertEquals(projectLabel(sandbox), "sandbox");
});
