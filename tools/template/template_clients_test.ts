/**
 * `template_clients.ts`: the argument, the client folders of the templates and the `deno`
 * arguments per client (each template client is its own program, checked with
 * `templates/check.deno.json`).
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import {
  parseTemplateClientCommand,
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
