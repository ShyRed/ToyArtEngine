/**
 * The sandbox's opener of the default settings and touch layout Screens: it installs the default
 * Screens once, without a pause, main menu, Room browser or account Screen, and opens the named one.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame } from "@toyart/engine";
import { FakeUiDocument } from "../../../../packages/ui/src/testing/fake_dom.ts";
import { sandboxLevels } from "../levels/levels_by_name.ts";
import { sandboxProject } from "../../toyart.project.ts";
import { createDefaultScreenOpener } from "./default_screens_opener.ts";

Deno.test("openDefaultScreen opens the default settings Screen and installs nothing else", async () => {
  const document = new FakeUiDocument();
  const game = createGame({
    headless: true,
    project: sandboxProject,
    level: sandboxLevels.hello,
    ui: { document },
  });
  await game.start();
  try {
    const open = createDefaultScreenOpener(game);
    await open("engine.menu.settings");
    game.step(1);
    assertEquals(game.ui.screens.names, ["engine.menu.settings"]);
    assert(
      document.querySelectorAll('[data-toy-screen="engine.menu.settings"]').length === 1,
      "the settings Screen is attached",
    );
    await open("engine.menu.settings");
    game.step(1);
    assertEquals(game.ui.screens.top, "engine.menu.settings", "a second call installs nothing new");
  } finally {
    game.stop();
  }
});
