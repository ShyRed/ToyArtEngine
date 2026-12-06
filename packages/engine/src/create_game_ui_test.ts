/**
 * createGame's M05 wiring (§16.1, §16.2, §19.3): the ui and settings options (project `ui` merged
 * per field, settings storage and key), the headless and browser schedules (`ui.flush` and
 * `engine.settingsSave` after it; `engine.overlay` before it in browser Games only), stored settings
 * applied before the first Frame, the built-in Console Commands (registered behind the literal dev
 * gate, which is open under Deno), and settings written on stop.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, defineProject, memorySettingsStorage, setLogLevel } from "../mod.ts";
import { resolveUiOptions } from "./resolve_options.ts";

setLogLevel("physics", "error"); // un-started test Games warn TAE6001 on every Tick

/** The schedule rows (phase, index, name) of a printed schedule, in order. */
function rows(printed: string): string[] {
  return printed.split("\n").map((line) => line.trim().split(/\s+/).slice(0, 3).join(" "));
}

Deno.test("headless schedule: ui.navigation after input.poll, ui.flush then engine.settingsSave, no engine.overlay", () => {
  const game = createGame({ headless: true });
  try {
    const schedule = rows(game.printSystems());
    // audio.musicTime (M15 §11.2) runs in phase input before it.
    assert(schedule.includes("input 3 ui.navigation"), schedule.join("\n"));
    assert(schedule.includes("postRender 2 ui.flush"));
    assert(schedule.includes("postRender 3 engine.settingsSave"));
    assert(!schedule.some((row) => row.endsWith("engine.overlay")));
  } finally {
    game.stop();
  }
});

Deno.test("browser schedule: engine.overlay before ui.flush, settings saved after it", () => {
  const game = createGame({ container: "#game" });
  try {
    const schedule = rows(game.printSystems());
    assert(schedule.includes("postRender 2 engine.overlay"), schedule.join("\n"));
    assert(schedule.includes("postRender 3 ui.flush"));
    assert(schedule.includes("postRender 4 engine.settingsSave"));
    assertEquals(game.ui.document, null, "no page document in Deno");
  } finally {
    game.stop();
  }
});

Deno.test("ui options: createGame's fields win over project.ui per field", () => {
  const project = defineProject({
    name: "ui-merge",
    projectUrl: new URL("./", import.meta.url).href,
    ui: { strings: ["data.strings-en"], defaultLocale: "en", locale: "en" },
  });
  const resolved = resolveUiOptions({ project, ui: { locale: "de", glyphs: null } });
  assertEquals(resolved, {
    strings: ["data.strings-en"],
    defaultLocale: "en",
    locale: "de",
    glyphs: null,
  });
});

Deno.test("stored settings apply at createGame, before the first Frame", () => {
  const key = "toyart.game.settings";
  const storage = memorySettingsStorage({
    [key]: JSON.stringify({
      type: "settings",
      formatVersion: 1,
      locale: "de",
      theme: "storybook",
      input: {
        bindings: { jump: ["KeyK", "Gamepad.South"] },
        preset: "default",
        gamepadGlyphs: "numbered",
        hapticsIntensity: 0.5,
      },
      accessibility: { reduceMotion: "on", readableFont: true, cameraShake: 1 },
      game: {},
    }),
  });
  const game = createGame({ headless: true, settings: { storage } });
  try {
    assertEquals(game.settings.key, key);
    assertEquals(game.ui.localization.requested, "de");
    assertEquals(game.ui.theme.source, "storybook");
    assertEquals(game.input.bindings.of("jump")[0], "KeyK");
    assertEquals(game.ui.glyphs.gamepadStyle, "numbered");
    assertEquals(game.haptics.intensity, 0.5);
    assertEquals(game.ui.reduceMotion, true);
    assert(game.style.layers().some((layer) => layer.id === "reduceMotion"));
    assertEquals(game.ui.theme.readableFont, true);
  } finally {
    game.stop();
  }
});

Deno.test("settings: memory storage headless, a custom key, and a change still saved on stop", () => {
  const storage = memorySettingsStorage();
  const game = createGame({ headless: true, settings: { storage, key: "custom.key" } });
  assertEquals(game.settings.key, "custom.key");
  game.input.bindings.rebind("jump", "KeyK");
  assertEquals(storage.get("custom.key"), null, "nothing is written before the Frame ends");
  game.stop(); // no Frame ran: stop writes the pending change
  assertEquals(JSON.parse(storage.get("custom.key")!).input.bindings.jump[0], "KeyK");

  const plain = createGame({ headless: true });
  try {
    assertEquals(plain.settings.persistent, false, "headless Games use memory storage");
    assertEquals(plain.settings.key, "toyart.game.settings");
  } finally {
    plain.stop();
  }
});

Deno.test("the built-in Console Commands are registered (the literal dev gate is open under Deno)", async () => {
  const game = createGame({ headless: true });
  try {
    const names = game.commands.list().map((command) => command.name);
    for (const name of ["help", "spawn", "teleport", "setStyle", "timeScale", "locale", "toast"]) {
      assert(names.includes(name), `${name} in ${names.join(", ")}`);
    }
    const result = await game.commands.run("locale de");
    assertEquals(result.ok, true);
    assertEquals(game.ui.localization.locale, "de");
  } finally {
    game.stop();
  }
});
