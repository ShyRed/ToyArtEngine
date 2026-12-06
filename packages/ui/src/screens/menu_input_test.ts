/**
 * The Menu Input (M20 §5): every read goes to the Menu Owner's Input at the moment of the read,
 * an owner who has not joined falls back to slot 0, the first owner source wins, and with one
 * Player every read is slot 0's.
 *
 * @module
 */

import { assertEquals, assertStrictEquals } from "@std/assert";
import type { LocalPlayer, LocalPlayers, LocalPlayerSlot } from "@toyart/input";
import { FakePlayerInput } from "../testing/fake_local_players.ts";
import { MenuInput } from "./menu_input.ts";
import { contextBelow, PlayerContextHold } from "./player_context_hold.ts";

/** A `localPlayers` view over a mutable list (only what the Menu Input reads). */
function fakeLocalPlayers(players: LocalPlayer[]): LocalPlayers & { version: number } {
  return {
    max: 4,
    get players() {
      return players;
    },
    get count() {
      return players.length;
    },
    player: (slot: number) => players.find((player) => player.slot === slot) ?? null,
    input: (slot: number) => players.find((player) => player.slot === slot)?.input ?? null,
    joining: true,
    join: () => {
      throw new Error("unused");
    },
    leave: () => {},
    version: 0,
  };
}

function player(slot: LocalPlayerSlot, input: FakePlayerInput): LocalPlayer {
  return {
    slot,
    input: input as unknown as LocalPlayer["input"],
    device: { kind: "none" },
    state: "active",
    joinTick: 0,
  };
}

Deno.test("reads follow the Menu Owner; an owner who has not joined reads slot 0", () => {
  const first = new FakePlayerInput();
  first.device = "keyboardMouse";
  const second = new FakePlayerInput();
  const players = [player(0, first), player(1, second)];
  const menu = new MenuInput(first, fakeLocalPlayers(players));
  let owner: LocalPlayerSlot = 0;
  menu.setOwnerSource(() => owner);
  second.down.add("menuConfirm");
  assertEquals([menu.owner, menu.pressed("menuConfirm"), menu.device], [0, false, "keyboardMouse"]);
  owner = 1;
  assertEquals([menu.owner, menu.pressed("menuConfirm"), menu.device], [1, true, "gamepad"]);
  assertStrictEquals(menu.contexts, second.contexts);
  assertStrictEquals(menu.current, second);
  owner = 3;
  assertStrictEquals(menu.current, first, "slot 3 has not joined: slot 0");
  assertStrictEquals(menu.inputOf(2), first);
});

Deno.test("the first owner source wins until it is removed", () => {
  const menu = new MenuInput(new FakePlayerInput(), null);
  const removeFirst = menu.setOwnerSource(() => 2);
  const removeSecond = menu.setOwnerSource(() => 3);
  assertEquals(menu.owner, 2);
  removeSecond();
  assertEquals(menu.owner, 2);
  removeFirst();
  assertEquals(menu.owner, 0);
});

Deno.test("without a localPlayers Resource the Menu Input is slot 0 alone", () => {
  const only = new FakePlayerInput();
  const menu = new MenuInput(only, null);
  assertEquals(menu.players.map((entry) => entry.slot), [0]);
  assertStrictEquals(menu.players[0].input, only);
  assertEquals(menu.playersVersion, 0);
  only.down.add("menuBack");
  assertEquals(menu.pressed("menuBack"), true);
  assertEquals(menu.held("menuBack"), true);
  assertEquals(menu.value("menuBack"), 1);
});

Deno.test("a context hold blocks joiners on sync and forgets Players who left", () => {
  const first = new FakePlayerInput();
  const second = new FakePlayerInput();
  const players = [player(0, first)];
  const local = fakeLocalPlayers(players);
  const menu = new MenuInput(first, local);
  const hold = new PlayerContextHold(menu, 0, "menu", "test", true);
  assertEquals([first.contexts.top, hold.blockedCount], ["menu", 0]);
  players.push(player(1, second));
  hold.sync();
  assertEquals(hold.blockedCount, 0, "unchanged version: nothing to do");
  local.version++;
  hold.sync();
  assertEquals([second.contexts.top, hold.blockedCount], ["blocked", 1]);
  hold.release();
  hold.release();
  assertEquals([first.contexts.stack, second.contexts.stack], [["gameplay"], ["gameplay"]]);
  assertEquals(second.contexts.releases, 1, "idempotent");
});

Deno.test("contextBelow reads the runtime's definition, else block", () => {
  const plain = new FakePlayerInput().contexts;
  assertEquals(contextBelow(plain, "menu"), "block");
  const withDefinitions = Object.assign(new FakePlayerInput().contexts, {
    definition: (name: string) => ({ below: name === "hint" ? "pass" as const : "block" as const }),
  });
  assertEquals(contextBelow(withDefinitions, "hint"), "pass");
  assertEquals(contextBelow(withDefinitions, "menu"), "block");
});

Deno.test("a pass context blocks nobody else", () => {
  const first = new FakePlayerInput();
  const second = new FakePlayerInput();
  const menu = new MenuInput(first, fakeLocalPlayers([player(0, first), player(1, second)]));
  const hold = new PlayerContextHold(menu, 1, "dialog", "test", false);
  assertEquals([second.contexts.top, first.contexts.top, hold.owner], ["dialog", "gameplay", 1]);
  hold.release();
  assertEquals(second.contexts.stack, ["gameplay"]);
});
