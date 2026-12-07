/**
 * `template_clients.ts`: the argument, the client folders of the templates and the `deno`
 * arguments per client (each template client is its own program, checked with
 * `templates/check.deno.json`).
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import {
  BASE_TEMPLATE_FOLDER,
  parseTemplateClientCommand,
  sharedMainShim,
  templateClientArgs,
  templateClientFolders,
} from "./template_clients.ts";

Deno.test("parseTemplateClientCommand takes check or test and nothing else", () => {
  assertEquals(parseTemplateClientCommand(["check"]), "check");
  assertEquals(parseTemplateClientCommand(["test"]), "test");
  assertThrows(() => parseTemplateClientCommand([]), Error, "usage:");
  assertThrows(() => parseTemplateClientCommand(["lint"]), Error, "expected one of check or test");
  assertThrows(() => parseTemplateClientCommand(["check", "test"]), Error, "usage:");
});

Deno.test("templateClientFolders lists the clients with a Project Definition, sorted", () => {
  assertEquals(
    templateClientFolders([
      { name: "toyart-topdown", hasProject: true },
      { name: "toyart-game", hasProject: true },
      { name: "notes", hasProject: false },
    ]),
    ["templates/content/toyart-game/client/", "templates/content/toyart-topdown/client/"],
  );
});

Deno.test("templateClientArgs checks and tests one client with the template check config", () => {
  const client = "templates/content/toyart-game/client/";
  assertEquals(templateClientArgs("check", client), [
    "check",
    "--config",
    "templates/check.deno.json",
    client,
  ]);
  assertEquals(templateClientArgs("test", client), [
    "test",
    "--allow-read",
    "--config",
    "templates/check.deno.json",
    client,
  ]);
});

Deno.test("templateClientArgs checks extra roots in the same program; test ignores them", () => {
  const client = "templates/content/toyart-topdown/client/";
  const shim = "temp/toyart-topdown.main.ts";
  assertEquals(templateClientArgs("check", client, [shim]), [
    "check",
    "--config",
    "templates/check.deno.json",
    client,
    shim,
  ]);
  assertEquals(templateClientArgs("test", client, [shim]).includes(shim), false);
});

Deno.test("sharedMainShim points every relative import of the base page at the starter", () => {
  const starter = new URL("file:///repo/templates/content/toyart-topdown/client/");
  const shim = sharedMainShim(
    [
      'import { createGame } from "@toyart/engine";',
      'import { gameProject } from "./toyart.project.ts";',
      'import { gameUiPlugin } from "./src/ui/game_ui_plugin.ts";',
      'const lazy = () => import("./src/lazy.ts");',
    ].join("\n"),
    starter,
  );
  assertEquals(shim.split("\n"), [
    'import { createGame } from "@toyart/engine";',
    `import { gameProject } from "${starter.href}toyart.project.ts";`,
    `import { gameUiPlugin } from "${starter.href}src/ui/game_ui_plugin.ts";`,
    `const lazy = () => import("${starter.href}src/lazy.ts");`,
  ]);
});

Deno.test("the shim of the real base page leaves no relative import behind", async () => {
  const main = await Deno.readTextFile(
    new URL(`../../templates/content/${BASE_TEMPLATE_FOLDER}/client/main.ts`, import.meta.url),
  );
  const shim = sharedMainShim(main, new URL("file:///starter/client/"));
  assertEquals([...shim.matchAll(/"\.\.?\/[^"]*"/g)].map((match) => match[0]), []);
});
