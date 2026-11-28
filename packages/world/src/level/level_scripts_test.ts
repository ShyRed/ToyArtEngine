/**
 * Level Scripts (M04 §6.4): register by camelCase name (TAE7303 for duplicates), look up with
 * did-you-mean (TAE7303), and registration at creation from the project and createGame options.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, ToyArtError } from "@toyart/core";
import { createGame, defineProject } from "@toyart/engine";
import { createLevelScripts } from "./level_scripts.ts";

const noop = () => {};

Deno.test("register, has, get and names; duplicates and unknown names are TAE7303", () => {
  const scripts = createLevelScripts();
  scripts.register("tabletop", noop);
  scripts.register("shelfOne", noop);
  assert(scripts.has("tabletop"));
  assertEquals(scripts.names(), ["shelfOne", "tabletop"]);
  assertEquals(scripts.get("tabletop"), noop);
  const duplicate = assertThrows(() => scripts.register("tabletop", noop), ToyArtError);
  assert(isToyArtError(duplicate, "TAE7303"));
  const unknown = assertThrows(() => scripts.get("tabltop"), ToyArtError);
  assert(isToyArtError(unknown, "TAE7303"));
  assert(unknown.message.includes("tabletop"), unknown.message);
});

Deno.test("createGame registers the project's Level Scripts, then options.levelScripts", () => {
  const project = defineProject({
    name: "scripts-test",
    projectUrl: "file:///project/toyart.project.ts",
    levelScripts: { tabletop: noop },
  });
  const game = createGame({ headless: true, project, levelScripts: { shelfOne: noop } });
  assertEquals(game.world.resource("levelScripts").names(), ["shelfOne", "tabletop"]);
  game.stop();
  const clash = assertThrows(
    () => createGame({ headless: true, project, levelScripts: { tabletop: noop } }),
    ToyArtError,
  );
  assert(isToyArtError(clash, "TAE7303"));
});
