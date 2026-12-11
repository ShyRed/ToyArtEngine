/**
 * Menu Owners (M20 contract §5) with a real slot 0 and fake Inputs for the other Local Players:
 * openOn opens for the first Player in slot order and makes them the owner, menus answer only to
 * the owner, every other joined Input (also one that joins while the Screen is open) is `blocked`
 * and released on close, `push(..., { player })` names the owner, and with one Player everything
 * stays on slot 0 as in M05.
 *
 * @module
 */

import { assertEquals, assertStrictEquals } from "@std/assert";
import type { LoadProgress } from "@toyart/assets";
import type { UiGlyphsInternal } from "../glyphs/ui_glyphs.ts";
import type { FakeUiDocument, FakeUiElement } from "../testing/fake_dom.ts";
import { FakePlayerInput, installFakeDriver } from "../testing/fake_local_players.ts";
import { type UiRuntime, uiRuntimeInternal } from "../ui_runtime.ts";
import { uiModulesLoaded } from "../testing/ui_test_kit.ts";
import { defineScreen } from "./define_screen.ts";
import { buttonList, createScreenTestUi, focusedId, pressFor } from "./screen_test_support.ts";

/** The runtime's Menu Input (the one every part reads). */
function menuInputOf(ui: UiRuntime) {
  return (ui.glyphs as UiGlyphsInternal).menuInput;
}

const owners: number[] = [];
const pauseScreen = defineScreen({
  name: "pause",
  doc: "Test pause menu.",
  mount: (host) => {
    owners.push(host.player);
    buttonList(host, ["resume", "quit"]);
  },
});

/** Clicks recorded on the test button `id`. */
function clicks(document: FakeUiDocument, id: string) {
  const button = document.querySelectorAll(`#${id}`)[0] as FakeUiElement | undefined;
  return Number(button?.getAttribute("data-clicks") ?? "0");
}

/** Presses `action` on a fake Player for one Frame. */
function fakePress(
  test: { game: { step(n: number): void } },
  input: FakePlayerInput,
  action: string,
) {
  input.down.add(action);
  test.game.step(1);
  input.down.delete(action);
  test.game.step(1);
}

Deno.test("openOn: the first Player in slot order with the press opens the Screen and owns it", () => {
  const test = createScreenTestUi();
  try {
    const driver = installFakeDriver(test.game.world);
    const second = new FakePlayerInput();
    driver.add(1, second);
    test.ui.screens.openOn("pause", pauseScreen, { touchButton: false });
    owners.length = 0;
    fakePress(test, second, "pause");
    assertEquals(test.ui.screens.names, ["pause"]);
    assertEquals(test.ui.screens.owner, 1);
    assertEquals(owners, [1]);
    assertEquals(second.contexts.top, "menu", "the context goes on the owner's Input");
    assertEquals(test.game.input.contexts.top, "blocked", "slot 0 is blocked");
    assertEquals(test.ui.lastActivation, "gamepad", "the owner's Active Device");
    assertStrictEquals(menuInputOf(test.ui).current, second);
  } finally {
    test.game.stop();
  }
});

Deno.test("a menu answers only to its owner; closing releases every Player", () => {
  const test = createScreenTestUi();
  try {
    const driver = installFakeDriver(test.game.world);
    const second = new FakePlayerInput();
    driver.add(1, second);
    test.ui.screens.push(pauseScreen, undefined, { player: 1 });
    test.game.step(1);
    assertEquals(focusedId(test.document), "resume");
    pressFor(test, "menuConfirm"); // slot 0 (injection ignores contexts): not the owner
    assertEquals(clicks(test.document, "resume"), 0, "slot 0 does not confirm");
    pressFor(test, "menuDown");
    assertEquals(focusedId(test.document), "resume", "slot 0 does not navigate");
    fakePress(test, second, "menuDown");
    assertEquals(focusedId(test.document), "quit");
    fakePress(test, second, "menuConfirm");
    assertEquals(clicks(test.document, "quit"), 1, "the owner confirms");
    test.ui.screens.pop();
    assertEquals(test.game.input.contexts.stack, ["gameplay"]);
    assertEquals(second.contexts.stack, ["gameplay"]);
    assertEquals(test.ui.screens.owner, 0);
  } finally {
    test.game.stop();
  }
});

Deno.test("Players who join while a blocking Screen is open are blocked; a Player who leaves is forgotten", () => {
  const test = createScreenTestUi();
  try {
    const driver = installFakeDriver(test.game.world);
    const handle = test.ui.screens.push(pauseScreen, undefined);
    assertEquals(handle.player, 0, "default owner: slot 0 on an empty stack");
    const second = new FakePlayerInput();
    const third = new FakePlayerInput();
    driver.add(1, second);
    driver.add(2, third);
    test.game.step(1);
    assertEquals(second.contexts.top, "blocked");
    assertEquals(third.contexts.top, "blocked");
    assertEquals(test.game.input.contexts.top, "menu");
    driver.remove(2);
    test.game.step(1);
    test.ui.screens.pop();
    assertEquals(second.contexts.stack, ["gameplay"]);
    assertEquals(third.contexts.releases, 0, "the departed Player's Input is not touched");
    assertEquals(test.game.input.contexts.stack, ["gameplay"]);
  } finally {
    test.game.stop();
  }
});

Deno.test("the Menu Owner leaves with the Screen open: slot 0 takes it, navigates and closes it", () => {
  const test = createScreenTestUi();
  try {
    const driver = installFakeDriver(test.game.world);
    const second = new FakePlayerInput();
    driver.add(1, second);
    const handle = test.ui.screens.push(pauseScreen, undefined, { player: 1 });
    test.game.step(1);
    assertEquals(test.game.input.contexts.top, "blocked");
    driver.remove(1);
    test.game.step(2);
    assertEquals(test.ui.screens.owner, 0);
    assertEquals(handle.player, 0);
    assertEquals(test.game.input.contexts.stack, ["gameplay", "menu"]);
    assertEquals(second.contexts.releases, 0, "the departed owner's Input is not touched");
    pressFor(test, "menuDown");
    assertEquals(focusedId(test.document), "quit");
    pressFor(test, "menuConfirm");
    assertEquals(clicks(test.document, "quit"), 1);
    pressFor(test, "menuBack");
    assertEquals(test.ui.screens.names, []);
    assertEquals(test.game.input.contexts.stack, ["gameplay"]);
  } finally {
    test.game.stop();
  }
});

Deno.test("a stacked Screen keeps the top's owner; replace keeps the replaced Screen's owner", () => {
  const test = createScreenTestUi();
  try {
    const driver = installFakeDriver(test.game.world);
    const second = new FakePlayerInput();
    driver.add(1, second);
    test.ui.screens.push(pauseScreen, undefined, { player: 1 });
    const stacked = test.ui.screens.push(pauseScreen, undefined);
    assertEquals(stacked.player, 1);
    const replaced = test.ui.screens.replace(pauseScreen, undefined);
    assertEquals(replaced.player, 1);
    test.ui.screens.clear();
    assertEquals(second.contexts.stack, ["gameplay"]);
    assertEquals(test.game.input.contexts.stack, ["gameplay"]);
  } finally {
    test.game.stop();
  }
});

Deno.test("one Player: the Menu Input is slot 0's input Resource and Screens behave as in M05", () => {
  const test = createScreenTestUi();
  try {
    const menu = menuInputOf(test.ui);
    test.ui.screens.openOn("pause", pauseScreen, { touchButton: false });
    owners.length = 0;
    pressFor(test, "pause");
    assertEquals(owners, [0]);
    assertEquals(test.ui.screens.owner, 0);
    assertStrictEquals(menu.current, test.game.input);
    assertEquals(test.game.input.contexts.stack, ["gameplay", "menu"]);
    pressFor(test, "menuDown");
    assertEquals(focusedId(test.document), "quit");
    pressFor(test, "menuConfirm");
    assertEquals(clicks(test.document, "quit"), 1);
    test.ui.screens.pop();
    assertEquals(test.game.input.contexts.stack, ["gameplay"]);
  } finally {
    test.game.stop();
  }
});

Deno.test("openOn: when several Players press in one Frame, the lowest slot opens and owns", () => {
  const test = createScreenTestUi();
  try {
    const driver = installFakeDriver(test.game.world);
    const second = new FakePlayerInput();
    driver.add(1, second);
    test.ui.screens.openOn("pause", pauseScreen, { touchButton: false });
    second.down.add("pause");
    pressFor(test, "pause");
    second.down.delete("pause");
    assertEquals([test.ui.screens.names, test.ui.screens.owner], [["pause"], 0]);
    assertEquals(second.contexts.top, "blocked");
  } finally {
    test.game.stop();
  }
});

Deno.test("the loading screen blocks every joined Player, also one who joins while it shows", async () => {
  const test = createScreenTestUi();
  try {
    const driver = installFakeDriver(test.game.world);
    const second = new FakePlayerInput();
    const third = new FakePlayerInput();
    driver.add(1, second);
    let loading: LoadProgress | null = {
      loadedItems: 0,
      totalItems: 1,
      loadedBytes: 0,
      totalBytes: 1,
      fraction: 0,
    };
    uiRuntimeInternal(test.ui).setLoadingSource(() => loading);
    await uiModulesLoaded(test.ui); // the default loading view loads on demand (M22 §2.3)
    for (let i = 0; i < 25; i++) test.game.advance(0.01);
    assertEquals([test.game.input.contexts.top, second.contexts.top], ["blocked", "blocked"]);
    driver.add(2, third);
    test.game.advance(0.01);
    assertEquals(third.contexts.top, "blocked");
    loading = null;
    for (let i = 0; i < 40; i++) test.game.advance(0.01);
    assertEquals(test.game.input.contexts.stack, ["gameplay"]);
    assertEquals([second.contexts.stack, third.contexts.stack], [["gameplay"], ["gameplay"]]);
  } finally {
    test.game.stop();
  }
});
