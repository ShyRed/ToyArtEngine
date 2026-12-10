/**
 * `__toyart.localPlayers` and the co-op console commands (M20 contract §12.4, §15.1) in a
 * headless Game: automation joins injection-only Players, drives their Axes, lists them as JSON
 * and reads the Tick framing; `coop.join`, `coop.list` and `coop.leave` do the same from the dev
 * console (registered behind the dev gate, which is true under Deno).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, setLogLevel } from "../../mod.ts";
import { coopLevel, slotCharacter } from "./local_coop_test_kit.ts";

setLogLevel("physics", "error");

const level = coopLevel("automation", [slotCharacter(0, -3), slotCharacter(1, 3)]);

Deno.test("__toyart.localPlayers joins, drives, lists and leaves Local Players", async () => {
  const game = createGame({ headless: true, level, localPlayers: { max: 3 } });
  await game.start();
  await game.loadAutomation();
  try {
    const coop = game.automation!.localPlayers;
    assertEquals(coop.max, 3);
    const slot = coop.join("none");
    assertEquals(slot, 1);
    game.step(1);
    const p2 = game.localPlayers.character(1)!;
    assertEquals(coop.players()[1], {
      slot: 1,
      device: "none",
      state: "active",
      joinTick: coop.players()[1].joinTick,
      character: String(p2),
    });
    const before = game.world.get(p2)!.transform!.position.x;
    coop.setAxis(1, "move", 1, 0, 20);
    game.step(20);
    assert(
      game.world.get(p2)!.transform!.position.x - before > 1,
      "slot 1's injected Axis moves p2",
    );
    assertEquals(coop.framing(), null, "no Group Camera: no framing");
    coop.leave(1);
    game.step(1);
    assertEquals(coop.players().length, 1);
  } finally {
    game.stop();
  }
});

Deno.test("coop.join, coop.list and coop.leave from the console", async () => {
  const game = createGame({ headless: true, level, localPlayers: { max: 2 } });
  await game.start();
  await game.loadAutomation();
  try {
    const joined = await game.commands.run("coop.join keyboardRight");
    assert(joined.ok, joined.error?.message);
    assertEquals(game.localPlayers.count, 2);
    const listed = await game.commands.run("coop.list");
    assert(listed.output.includes("P2 slot 1 keyboard:keyboardRightHand"), listed.output);
    const bad = await game.commands.run("coop.leave 0");
    assertEquals(bad.ok, false);
    const left = await game.commands.run("coop.leave 1");
    assert(left.ok, left.error?.message);
    assertEquals(game.localPlayers.count, 1);
  } finally {
    game.stop();
  }
});
