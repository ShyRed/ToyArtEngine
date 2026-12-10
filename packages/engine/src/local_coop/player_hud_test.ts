/**
 * HUD panels per Local Player (M20 contract §10.2, §15.1) on the fake document: one Player keeps
 * the single-Player HUD (no panel mounted); with two joined, each panel is mounted in its slot's
 * corner Overlay Slot with a `P<n>` number badge; a leave unmounts it again. `hud()` checks its
 * slot and needs a ui document.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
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

setLogLevel("physics", "error");

const level = coopLevel("hud", [slotCharacter(0, -2), slotCharacter(1, 2)]);

Deno.test("HUD panels mount in the corner slots while two Players are joined", async () => {
  const pads: FakePad[] = [fakePad(), fakePad()];
  const game = createGame({
    headless: true,
    level,
    ui: { document: new FakeUiDocument() },
    localPlayers: { max: 2 },
    devices: { getGamepads: () => pads },
  });
  await game.start();
  await game.loadAutomation();
  try {
    const first = game.localPlayers.hud(0) as unknown as { parentElement: unknown };
    const second = game.localPlayers.hud(1);
    game.step(2);
    assertEquals(first.parentElement ?? null, null, "one Player: no panel mounted");

    pads[0].stick(0.9, 0);
    game.step(1);
    pads[0].stick(0, 0);
    tap(game, pads[1], SOUTH);
    game.step(1);
    const slotOf = (panel: unknown) =>
      (panel as { closest(selector: string): { getAttribute(name: string): string | null } | null })
        .closest("[data-toy-slot]")?.getAttribute("data-toy-slot") ?? null;
    assertEquals(slotOf(first), "top-left");
    assertEquals(slotOf(second), "top-right");
    assertEquals(second.getAttribute("data-player"), "2");
    assertEquals(second.querySelector(".toy-player-number")?.textContent, "P2");

    game.localPlayers.leave(1);
    game.step(1);
    assertEquals(slotOf(second), null, "unmounted after the leave");
    assertEquals(slotOf(first), null, "back to one Player: no panels");
  } finally {
    game.stop();
  }
});

Deno.test("hud() throws a RangeError for a bad slot and a TypeError without a document", async () => {
  const game = createGame({ headless: true, level, localPlayers: { max: 2 } });
  await game.start();
  await game.loadAutomation();
  try {
    assertThrows(() => game.localPlayers.hud(4), RangeError);
    assertThrows(() => game.localPlayers.hud(0), TypeError);
  } finally {
    game.stop();
  }
});

Deno.test("hud, character, leave and haptics take playerInput.slot as it is (a number)", async () => {
  const pads: FakePad[] = [fakePad(), fakePad()];
  const game = createGame({
    headless: true,
    level,
    ui: { document: new FakeUiDocument() },
    localPlayers: { max: 2 },
    devices: { getGamepads: () => pads },
  });
  await game.start();
  await game.loadAutomation();
  try {
    pads[0].stick(0.9, 0);
    game.step(1);
    pads[0].stick(0, 0);
    tap(game, pads[1], SOUTH);
    const [p2] = game.automation!.find({ name: "p2" });
    const slot: number = game.world.get(p2 as never)!.playerInput!.slot; // no cast needed below
    assertEquals(game.localPlayers.hud(slot).getAttribute("data-player"), "2");
    assertEquals(game.localPlayers.character(slot), p2);
    game.haptics.play("tick", { slot });
    assertEquals(game.haptics.lastPlay?.slot, 1);
    assertThrows(() => game.haptics.play("tick", { slot: 4 }), Error, "TAE3008");
    assertThrows(() => game.localPlayers.leave(7), Error, "TAE3020");
    game.localPlayers.leave(slot);
    assertEquals(game.localPlayers.count, 1);
  } finally {
    game.stop();
  }
});
