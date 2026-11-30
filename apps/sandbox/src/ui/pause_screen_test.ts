/**
 * Exit criterion 2 headless (M05 contract §19.2, invariant I5): the sandbox pause Screen on the fake
 * document (`ui: { document }`, so the Overlay is attached) driven by a fake keyboard through the
 * real keyboard adapter. Holding Space and pressing Escape pushes the pause Screen and the `menu`
 * Binding Context, holds Ticks and releases `jump`; Enter on Resume closes it, and no later Tick sees
 * a `jump` press. Also: the menu's items, Choice Steppers instead of a native `select` (I12), the
 * German strings, and the Language and UI Theme steppers' effects.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  createGame,
  definePlugin,
  defineResource,
  defineSystem,
  type HeadlessGame,
  type ResourceData,
  setLogLevel,
} from "@toyart/engine";
import { attachDevices } from "@toyart/input";
import {
  FakeUiDocument,
  type FakeUiElement,
} from "../../../../packages/ui/src/testing/fake_dom.ts";
import { FakeCanvas, FakeEventTarget } from "../../../../packages/input/src/testing/fakes.ts";
import { sandboxLevels } from "../levels/levels_by_name.ts";
import { createSandboxUiPlugin } from "./sandbox_ui_plugin.ts";
import { sandboxProject } from "../../toyart.project.ts";

setLogLevel("physics", "error");

/** Counts Tick-view `jump` presses (what gameplay would see). */
const JumpPresses = defineResource("testJumpPresses", {
  doc: "Tick-view jump presses since the Game started.",
  create: () => ({ count: 0 }),
});

declare module "@toyart/engine" {
  interface ResourceTypes {
    testJumpPresses: ResourceData<typeof JumpPresses>;
  }
}

const countJumps = definePlugin({
  name: "testJumpCounter",
  resources: [JumpPresses],
  systems: {
    count: defineSystem({
      doc: "Counts Tick-view jump presses.",
      run(world) {
        if (world.resource("input").pressed("jump")) world.resource("testJumpPresses").count += 1;
      },
    }),
  },
});

/** A started headless sandbox Game with the UI Plugin, a fake document and a fake keyboard. */
async function startPausable(): Promise<{
  game: HeadlessGame;
  document: FakeUiDocument;
  keyboard: FakeEventTarget;
  stop: () => void;
}> {
  const document = new FakeUiDocument();
  const game = createGame({
    headless: true,
    project: sandboxProject,
    level: sandboxLevels.hello,
    plugins: [createSandboxUiPlugin(), countJumps],
    ui: { document },
  });
  await game.start();
  const keyboard = new FakeEventTarget();
  const detach = attachDevices(game.world, {
    keyboard,
    pointer: new FakeCanvas(),
    overlay: null,
    getGamepads: () => [],
    isTouchDevice: false,
  });
  return {
    game,
    document,
    keyboard,
    stop: () => {
      detach();
      game.stop();
    },
  };
}

/** The pause Screen root, or null. */
function pauseRoot(document: FakeUiDocument): FakeUiElement | null {
  return document.querySelectorAll('[data-toy-screen="pause"]')[0] ?? null;
}

Deno.test("Escape with Space held opens pause, pushes menu, holds Ticks and releases jump; Enter on Resume closes it", async () => {
  const { game, document, keyboard, stop } = await startPausable();
  try {
    keyboard.dispatch("keydown", { code: "Space" });
    game.step(1);
    assert(game.input.held("jump"), "Space holds jump");
    keyboard.dispatch("keydown", { code: "Escape" });
    game.step(1);
    assertEquals(game.ui.screens.names, ["pause"]);
    assertEquals(game.input.contexts.stack, ["gameplay", "menu"]);
    // ui.navigation pushed the Screen after this Frame's poll, so the next Frame view carries the
    // single released edge.
    game.step(1);
    assert(game.input.released("jump"), "the switch releases jump once");
    assertEquals(game.input.held("jump"), false);
    assert(game.time.holds.includes("ui.screen:pause"));
    assert(pauseRoot(document) !== null, "the Screen is attached on the fake document");
    assertEquals(document.activeElement?.getAttribute("data-toy-text"), "menu.resume");

    keyboard.dispatch("keyup", { code: "Space" });
    keyboard.dispatch("keyup", { code: "Escape" });
    game.step(1);
    const before = game.world.resource("testJumpPresses").count;
    keyboard.dispatch("keydown", { code: "Enter" });
    game.step(1);
    keyboard.dispatch("keyup", { code: "Enter" });
    assertEquals(game.ui.screens.names, []);
    assertEquals(game.input.contexts.stack, ["gameplay"]);
    assertEquals(game.time.holds.includes("ui.screen:pause"), false);
    game.step(10);
    assertEquals(game.world.resource("testJumpPresses").count, before, "no jump after Resume");
  } finally {
    stop();
  }
});

Deno.test("a Space still held after Resume drives no jump until it goes up and down again", async () => {
  const { game, keyboard, stop } = await startPausable();
  try {
    keyboard.dispatch("keydown", { code: "Escape" });
    game.step(1);
    keyboard.dispatch("keyup", { code: "Escape" });
    keyboard.dispatch("keydown", { code: "Space" }); // pressed inside the menu: no menu Action
    game.step(1);
    game.ui.screens.pop();
    const before = game.world.resource("testJumpPresses").count;
    game.step(5);
    assertEquals(game.world.resource("testJumpPresses").count, before, "suppressed until up");
    keyboard.dispatch("keyup", { code: "Space" });
    game.step(1);
    keyboard.dispatch("keydown", { code: "Space" });
    game.step(1);
    assertEquals(game.world.resource("testJumpPresses").count, before + 1);
  } finally {
    stop();
  }
});

Deno.test("the pause menu: heading, six items in one focus group, Choice Steppers, no native select", async () => {
  const { game, document, keyboard, stop } = await startPausable();
  try {
    keyboard.dispatch("keydown", { code: "Escape" });
    game.step(1);
    const root = pauseRoot(document)!;
    assertEquals(root.getAttribute("role"), "dialog");
    assertEquals(root.querySelector("h1")?.textContent, "Paused");
    const items = root.querySelectorAll("li");
    assertEquals(items.length, 6);
    const keys = items.map((item) =>
      (item.querySelector("[data-toy-text]") ?? item).getAttribute("data-toy-text")
    );
    assertEquals(keys, [
      "menu.resume",
      "menu.controls",
      "menu.language",
      "menu.theme",
      "sandbox.account.title",
      "menu.restart",
    ]);
    assertEquals(root.querySelectorAll('[role="slider"]').length, 2);
    assertEquals(root.querySelectorAll("select").length, 0);
    assertEquals(root.querySelectorAll(".toy-hint--keyboard toy-glyph").length, 2);
    assertEquals(root.querySelectorAll(".toy-hint--gamepad toy-glyph").length, 2);
  } finally {
    stop();
  }
});

Deno.test("German strings re-render the open menu; the steppers set the locale and the UI Theme", async () => {
  const { game, document, keyboard, stop } = await startPausable();
  try {
    keyboard.dispatch("keydown", { code: "Escape" });
    game.step(1);
    keyboard.dispatch("keyup", { code: "Escape" });
    const root = pauseRoot(document)!;
    const resume = root.querySelector('[data-toy-text="menu.resume"]')!;
    assertEquals(resume.textContent, "Resume");
    game.ui.localization.setLocale("de");
    game.step(1);
    assertEquals(resume.textContent, "Weiter");

    // ArrowDown twice to the Language stepper, ArrowLeft: Deutsch -> English.
    for (const code of ["ArrowDown", "ArrowDown", "ArrowLeft"]) {
      keyboard.dispatch("keydown", { code });
      game.step(1);
      keyboard.dispatch("keyup", { code });
      game.step(1);
    }
    assertEquals(game.ui.localization.locale, "en");
    keyboard.dispatch("keydown", { code: "ArrowLeft" });
    game.step(1);
    keyboard.dispatch("keyup", { code: "ArrowLeft" });
    assertEquals(game.ui.localization.followsBrowser, true, "System follows the browser");

    keyboard.dispatch("keydown", { code: "ArrowDown" });
    game.step(1);
    keyboard.dispatch("keyup", { code: "ArrowDown" });
    keyboard.dispatch("keydown", { code: "ArrowRight" });
    game.step(1);
    keyboard.dispatch("keyup", { code: "ArrowRight" });
    assertEquals(game.settings.value.theme, "diorama");
  } finally {
    stop();
  }
});

Deno.test("the HUD shows gears and hearts derived from sandboxProgress", async () => {
  const { game, document, stop } = await startPausable();
  try {
    const progress = game.world.resource("sandboxProgress");
    progress.gears = 2;
    progress.splashes = 1;
    game.step(1);
    const counter = document.querySelectorAll('[data-toy-hud="gears"] .toy-counter__value')[0];
    assertEquals(counter.textContent, "2 gears");
    const hearts = document.querySelectorAll('[data-toy-hud="hearts"]')[0];
    assertEquals(hearts.getAttribute("aria-label"), "2 of 3 hearts");
    progress.splashes = 7;
    game.step(1);
    assertEquals(hearts.getAttribute("aria-label"), "0 of 3 hearts", "never below zero");
  } finally {
    stop();
  }
});

Deno.test("coinStress on adds a gear every Tick until coinStress off", async () => {
  const { game, stop } = await startPausable();
  try {
    const progress = game.world.resource("sandboxProgress");
    assertEquals((await game.commands.run("coinStress on")).ok, true);
    const start = progress.gears;
    game.step(3);
    assertEquals(progress.gears, start + 3);
    assertEquals((await game.commands.run("coinStress off")).output, "coinStress off");
    game.step(3);
    assertEquals(progress.gears, start + 3);
  } finally {
    stop();
  }
});
