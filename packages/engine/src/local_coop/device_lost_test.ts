/**
 * The lost-device policy (M20 contract §4.4, §15.1): an unplugged pad makes its Player `deviceLost`
 * with neutral intent for its Character; under `"pausePlayer"` that Player's HUD panel shows the
 * reconnect prompt until a button on a pad restores it, and under `"pauseGame"` the Game holds its
 * Ticks (`coop.deviceLost`) behind the modal `coop.reconnect` Screen, released on restore.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, setLogLevel } from "../../mod.ts";
import { FakeUiDocument } from "../../../ui/src/testing/fake_dom.ts";
import {
  coopLevel,
  type FakePad,
  fakePad,
  slotCharacter,
  SOUTH,
  tap,
} from "./local_coop_test_kit.ts";
import type { DeviceLostPolicy } from "./local_players_options.ts";

setLogLevel("physics", "error");

const level = coopLevel("deviceLost", [slotCharacter(0, -2), slotCharacter(1, 2)]);

/** A started two-Player Game with the fake document; pad 1 joined Player 2. */
async function twoPlayers(deviceLost: DeviceLostPolicy) {
  const pads: FakePad[] = [fakePad(), fakePad()];
  const document = new FakeUiDocument();
  const game = createGame({
    headless: true,
    level,
    ui: { document },
    localPlayers: { max: 2, deviceLost },
    devices: { getGamepads: () => pads },
  });
  await game.start();
  await game.loadAutomation();
  pads[0].stick(0.9, 0);
  game.step(1);
  pads[0].stick(0, 0);
  tap(game, pads[1], SOUTH);
  game.step(5);
  assertEquals(game.localPlayers.count, 2);
  return { game, pads, document };
}

Deno.test("pausePlayer: a lost pad gives neutral intent and the HUD reconnect prompt", async () => {
  const { game, pads, document } = await twoPlayers("pausePlayer");
  try {
    const [p2] = game.automation!.find({ name: "p2" });
    pads[1].stick(1, 0);
    game.step(2);
    assertEquals(game.world.get(p2 as never)!.characterIntent!.move.x, 1);

    pads[1].connected = false;
    game.step(2);
    assertEquals(game.localPlayers.player(1)?.state, "deviceLost");
    assertEquals(game.world.get(p2 as never)!.characterIntent!.move, { x: 0, y: 0 });
    const prompts = document.querySelectorAll(".toy-player-prompt");
    assertEquals(prompts.length, 1, "one reconnect prompt");
    assertEquals(prompts[0].closest(".toy-player-hud")?.getAttribute("data-player"), "2");
    assert(
      !game.world.resource("time").holds.includes("coop.deviceLost"),
      "pausePlayer never holds",
    );

    // Reconnected and a button pressed on it: restored, prompt gone.
    pads[1].stick(0, 0);
    pads[1].connected = true;
    tap(game, pads[1], SOUTH);
    game.step(1);
    assertEquals(game.localPlayers.player(1)?.state, "active");
    assertEquals(document.querySelectorAll(".toy-player-prompt").length, 0);
  } finally {
    game.stop();
  }
});

Deno.test("pauseGame: a lost pad holds Ticks behind the reconnect Screen until restored", async () => {
  const { game, pads } = await twoPlayers("pauseGame");
  try {
    pads[1].connected = false;
    game.step(2);
    const time = game.world.resource("time");
    assert(time.holds.includes("coop.deviceLost"), `held: ${time.holds.join()}`);
    assertEquals(game.ui.screens.top, "coop.reconnect");

    pads[1].connected = true;
    tap(game, pads[1], SOUTH);
    game.step(1);
    assertEquals(game.localPlayers.player(1)?.state, "active");
    assert(!time.holds.includes("coop.deviceLost"));
    assertEquals(game.ui.screens.isOpen("coop.reconnect"), false);
  } finally {
    game.stop();
  }
});

Deno.test("pauseGame: leaving from the reconnect Screen releases the hold", async () => {
  const { game, pads } = await twoPlayers("pauseGame");
  try {
    pads[1].connected = false;
    game.step(2);
    game.localPlayers.leave(1);
    game.step(1);
    assertEquals(game.localPlayers.count, 1);
    assert(!game.world.resource("time").holds.includes("coop.deviceLost"));
    assertEquals(game.ui.screens.isOpen("coop.reconnect"), false);
  } finally {
    game.stop();
  }
});

Deno.test("pauseGame: slot 0's lost pad gives the Screen to Player 2 and no Leave button", async () => {
  const { game, pads, document } = await twoPlayers("pauseGame");
  try {
    pads[0].connected = false;
    game.step(2);
    assertEquals(game.localPlayers.player(0)?.state, "deviceLost");
    assertEquals(game.ui.screens.top, "coop.reconnect");
    assertEquals(game.ui.screens.owner, 1, "the Menu Owner is a Player who still has a pad");
    assertEquals(
      document.querySelectorAll('[data-toy-action="leave"]').length,
      0,
      "Player 1 cannot leave, so the Screen offers no Leave",
    );

    pads[0].connected = true;
    tap(game, pads[0], SOUTH);
    game.step(1);
    assertEquals(game.localPlayers.player(0)?.state, "active");
    assertEquals(game.ui.screens.isOpen("coop.reconnect"), false);
  } finally {
    game.stop();
  }
});

Deno.test("pauseGame: Player 2's lost pad keeps the Leave button, owned by Player 1", async () => {
  const { game, pads, document } = await twoPlayers("pauseGame");
  try {
    pads[1].connected = false;
    game.step(2);
    assertEquals(game.ui.screens.owner, 0);
    const leave = document.querySelectorAll('[data-toy-action="leave"]');
    assertEquals(leave.length, 1);
    leave[0].click();
    game.step(1);
    assertEquals(game.localPlayers.count, 1);
    assertEquals(game.ui.screens.isOpen("coop.reconnect"), false);
  } finally {
    game.stop();
  }
});
