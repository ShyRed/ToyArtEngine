/**
 * The M20 integration seam between input and ui (contract §3–§5): the real Local Player driver
 * (`@toyart/input/local`) over fake gamepads feeds the ui Menu Input. A Start press on Player 2's
 * pad opens the pause Screen for Player 2, slot 0 is `blocked`, a Player who joins by pad while
 * the Screen is open is `blocked` too, and closing releases every Player.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { GamepadLike } from "@toyart/input";
import { installLocalPlayerDriver } from "@toyart/input/local";
import { defineScreen } from "./define_screen.ts";
import { buttonList, createScreenTestUi } from "./screen_test_support.ts";

/** Index of the South face button and of Start in the standard mapping. */
const SOUTH = 0;
const START = 9;

/** A connected standard-mapping pad whose buttons the test sets. */
function fakePad(): GamepadLike & { set(button: number, pressed: boolean): void } {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  return {
    connected: true,
    mapping: "standard",
    vibrationActuator: null,
    axes: [0, 0, 0, 0],
    buttons,
    set(button: number, pressed: boolean) {
      buttons[button] = { pressed, value: pressed ? 1 : 0 };
    },
  };
}

const pauseScreen = defineScreen({
  name: "pause",
  doc: "Test pause menu.",
  mount: (host) => {
    buttonList(host, ["resume"]);
  },
});

Deno.test("the real driver's Players reach the Menu Owner routing and blocking", () => {
  const test = createScreenTestUi();
  try {
    const world = test.game.world;
    const pads = [fakePad(), fakePad(), fakePad()];
    const driver = installLocalPlayerDriver(world, {
      max: 4,
      joining: true,
      keyboardSplit: true,
      devices: { getGamepads: () => pads },
    });
    const local = world.resource("localPlayers");
    local.join({ kind: "gamepad", pad: 1 });
    test.game.step(1);
    test.ui.screens.openOn("pause", pauseScreen, { touchButton: false });

    pads[1]!.set(START, true);
    test.game.step(1);
    pads[1]!.set(START, false);
    test.game.step(1);
    assertEquals(test.ui.screens.names, ["pause"]);
    assertEquals(test.ui.screens.owner, 1, "Player 2's press makes Player 2 the Menu Owner");
    assertEquals(local.input(1)!.contexts.top, "menu");
    assertEquals(local.input(0)!.contexts.top, "blocked", "slot 0 is blocked");

    pads[2]!.set(SOUTH, true);
    test.game.step(1);
    pads[2]!.set(SOUTH, false);
    test.game.step(1);
    assertEquals(local.players.map((player) => player.slot), [0, 1, 2], "pad 2 joins slot 2");
    assertEquals(local.input(2)!.contexts.top, "blocked", "a late joiner is blocked");

    test.ui.screens.pop();
    test.game.step(1);
    assertEquals(test.ui.screens.names, []);
    for (const slot of [0, 1, 2]) {
      assertEquals(local.input(slot)!.contexts.top === "blocked", false, `slot ${slot} released`);
      assertEquals(local.input(slot)!.contexts.top === "menu", false, `slot ${slot} left the menu`);
    }
    driver.dispose();
  } finally {
    test.game.stop();
  }
});
