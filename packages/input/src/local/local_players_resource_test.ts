/**
 * The eager `localPlayers` Resource without a driver (M20 §3.4): slot 0 only, join and leave
 * refused with TAE3020, Frame-phase checks with TAE3019; with a driver it forwards.
 *
 * @module
 */

import { assertEquals, assertStrictEquals, assertThrows } from "@std/assert";
import { createSimulation, definePlugin, defineSystem, isToyArtError } from "@toyart/core";
import { createInputPlugin } from "../input_plugin.ts";
import { getGameInput } from "../input_state.ts";
import type { LocalPlayer, LocalPlayerDriver } from "./local_player_types.ts";
import { localPlayersRuntime } from "./local_players_resource.ts";

function headless(extra: Parameters<typeof definePlugin>[0][] = []) {
  return createSimulation({
    plugins: [createInputPlugin({ devices: "none" }), ...extra.map(definePlugin)],
  });
}

function assertCode(fn: () => unknown, code: string): void {
  const error = assertThrows(fn);
  assertEquals(isToyArtError(error) ? error.code : String(error), code);
}

Deno.test("localPlayers without a driver is slot 0 with the input Resource", () => {
  const { world } = headless();
  const local = world.resource("localPlayers");
  const input = getGameInput(world);
  assertEquals(local.max, 1);
  assertEquals(local.count, 1);
  assertEquals(local.joining, false);
  assertEquals(local.version, 0);
  assertEquals(local.players.length, 1);
  const [slot0] = local.players;
  assertEquals(slot0.slot, 0);
  assertEquals(slot0.device, { kind: "any" });
  assertEquals(slot0.state, "active");
  assertEquals(slot0.joinTick, 0);
  assertStrictEquals(slot0.input, input);
  assertStrictEquals(local.input(0), input);
  assertStrictEquals(local.player(0), slot0);
  assertEquals(local.input(1), null);
  assertEquals(local.player(3), null);
});

Deno.test("join and leave fail with TAE3020 while local co-op is off", () => {
  const local = headless().world.resource("localPlayers");
  assertCode(() => local.join({ kind: "gamepad", pad: 0 }), "TAE3020");
  assertCode(() => local.leave(1), "TAE3020");
});

Deno.test("joining, join and leave inside a Tick phase fail with TAE3019", () => {
  const codes: string[] = [];
  const simulation = headless([{
    name: "tickChanges",
    systems: {
      change: defineSystem({
        phase: "tick",
        run(world) {
          const local = world.resource("localPlayers");
          for (
            const change of [
              () => (local.joining = true),
              () => local.join({ kind: "none" }),
              () => local.leave(1),
            ]
          ) {
            try {
              change();
            } catch (error) {
              codes.push(isToyArtError(error) ? error.code : String(error));
            }
          }
        },
      }),
    },
  }]);
  simulation.step(1);
  assertEquals(codes, ["TAE3019", "TAE3019", "TAE3019"]);
});

Deno.test("an installed driver gets polled, latched and forwarded to", () => {
  const simulation = headless();
  const local = localPlayersRuntime(simulation.world);
  const calls: string[] = [];
  const extra: LocalPlayer = {
    slot: 1,
    input: getGameInput(simulation.world),
    device: { kind: "none" },
    state: "active",
    joinTick: 3,
  };
  const driver: LocalPlayerDriver = {
    players: [...local.players, extra],
    pollFrame: () => calls.push("poll"),
    latchTick: () => calls.push("latch"),
    join: () => (calls.push("join"), extra),
    leave: () => calls.push("leave"),
    dispose: () => calls.push("dispose"),
  };
  local.installDriver(driver, { max: 2, joining: true });
  assertEquals([local.max, local.joining, local.version, local.count], [2, true, 1, 2]);
  assertStrictEquals(local.player(1), extra);
  assertStrictEquals(local.join({ kind: "none" }), extra);
  local.leave(1);
  simulation.step(1);
  assertEquals(calls.slice(0, 2), ["join", "leave"]);
  assertEquals(calls.includes("poll") && calls.includes("latch"), true);
  local.markChanged();
  assertEquals(local.version, 2);
});
