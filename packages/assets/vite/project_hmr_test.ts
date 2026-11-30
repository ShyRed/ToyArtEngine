/**
 * The Project Definition hot update (M08 §18): only the Game module that calls `defineProject({`
 * gets the HMR footer, in the dev server only; the footer hands the new definition to
 * `globalThis.__toyartHot`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  isProjectDefinitionModule,
  PROJECT_HMR_FOOTER,
  toyartProjectHmrPlugin,
  transformProjectModule,
} from "./project_hmr.ts";

const PROJECT = `import { defineProject } from "@toyart/engine";
export const sandboxProject = defineProject({ name: "sandbox", projectUrl: import.meta.url });
`;

Deno.test("the module calling defineProject({ gets the footer; others are left alone", () => {
  assertEquals(
    transformProjectModule(PROJECT, "/game/toyart.project.ts"),
    PROJECT + PROJECT_HMR_FOOTER,
  );
  assertEquals(transformProjectModule("export const x = 1;", "/game/main.ts"), null);
  assertEquals(
    transformProjectModule(
      "/** Call `defineProject({ ... })` in toyart.project.ts. */\nexport const y = 2;",
      "/game/docs.ts",
    ),
    null,
    "a mention in a comment is not a call",
  );
});

Deno.test("engine sources, dependencies, virtual modules and non-scripts are never transformed", () => {
  assert(isProjectDefinitionModule("C:\\game\\toyart.project.ts?v=1", PROJECT));
  assert(!isProjectDefinitionModule("/repo/packages/engine/src/project.ts", PROJECT));
  assert(!isProjectDefinitionModule("/game/node_modules/x/index.js", PROJECT));
  assert(!isProjectDefinitionModule("\0virtual:project", PROJECT));
  assert(!isProjectDefinitionModule("/game/content/levels/a.level.json", PROJECT));
  assert(
    !isProjectDefinitionModule(
      "/game/engine_copy.ts",
      "export function defineProject(definition) { return definition; }",
    ),
  );
});

Deno.test("the footer accepts HMR and calls __toyartHot.projectChanged with the new project", () => {
  let accept: ((next: Record<string, unknown> | undefined) => void) | undefined;
  const hot = { accept: (callback: typeof accept) => (accept = callback) };
  const received: unknown[] = [];
  const target = globalThis as { __toyartHot?: { projectChanged(project: unknown): void } };
  target.__toyartHot = { projectChanged: (project) => received.push(project) };
  try {
    // The footer is plain JS that reads import.meta.hot: run it with a stand-in.
    new Function("importMeta", PROJECT_HMR_FOOTER.replaceAll("import.meta", "importMeta"))({
      hot,
    });
    const project = { name: "sandbox", projectUrl: "file:///game/toyart.project.ts" };
    accept!({ sandboxProject: project, other: 1 });
    accept!({ default: project });
    accept!(undefined);
    assertEquals(received, [project, project]);
  } finally {
    delete target.__toyartHot;
  }
});

Deno.test("the plugin runs only in the dev server, after other transforms", () => {
  const plugin = toyartProjectHmrPlugin();
  assertEquals([plugin.name, plugin.apply, plugin.enforce], [
    "toyart-project-hmr",
    "serve",
    "post",
  ]);
});
