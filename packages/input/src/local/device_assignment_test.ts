/**
 * Device assignment and the driver's join/leave API (M20 §3.2–§3.4, §4.2, §14): pinning, exclusive
 * devices, TAE3020 refusals, per-slot Inputs from slot 0's options, slots that are not compacted,
 * and `installLocalPlayerDriver` option checks.
 *
 * @module
 */

import { assertEquals, assertNotStrictEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { installLocalPlayerDriver } from "../../local.ts";
import { createLocalPlayersHarness } from "../testing/local_players_harness.ts";
import { DeviceAssignment } from "./device_assignment.ts";
import type { LocalPlayerDevice } from "./local_player_types.ts";

function assertCode(fn: () => unknown, code: string): string {
  const error = assertThrows(fn);
  assertEquals(isToyArtError(error) ? error.code : String(error), code);
  return (error as Error).message;
}

Deno.test("pinnedDevice: slot 0's pad for gamepad, touch for touch, else the keyboard", () => {
  assertEquals(DeviceAssignment.pinnedDevice("gamepad", 2), { kind: "gamepad", pad: 2 });
  assertEquals(DeviceAssignment.pinnedDevice("gamepad", -1), { kind: "keyboard" });
  assertEquals(DeviceAssignment.pinnedDevice("touch", 0), { kind: "touch" });
  assertEquals(DeviceAssignment.pinnedDevice("keyboardMouse", 0), { kind: "keyboard" });
  assertEquals(DeviceAssignment.pinnedDevice("none", 0), { kind: "keyboard" });
});

Deno.test("refusal: owned pads and keyboards, touch and any for extra slots", () => {
  const assignment = new DeviceAssignment();
  const pad0: LocalPlayerDevice = { kind: "gamepad", pad: 0 };
  assignment.set(1, { kind: "gamepad", pad: 1 });
  assignment.set(2, { kind: "keyboard" });
  assertEquals(assignment.padOwner(1), 1);
  assertEquals(assignment.refusal({ kind: "gamepad", pad: 3 }, 3, pad0, true), null);
  assertEquals(assignment.refusal({ kind: "none" }, 3, pad0, true), null);
  assertEquals(typeof assignment.refusal({ kind: "gamepad", pad: 0 }, 3, pad0, true), "string");
  assertEquals(typeof assignment.refusal({ kind: "gamepad", pad: 1 }, 3, pad0, true), "string");
  assertEquals(typeof assignment.refusal({ kind: "gamepad", pad: -1 }, 3, pad0, true), "string");
  assertEquals(typeof assignment.refusal({ kind: "keyboard" }, 3, pad0, true), "string");
  assertEquals(
    assignment.refusal({ kind: "keyboard", preset: "keyboardRightHand" }, 3, pad0, true),
    null,
  );
  assertEquals(
    typeof assignment.refusal({ kind: "keyboard", preset: "keyboardRightHand" }, 3, pad0, false),
    "string",
  );
  assertEquals(typeof assignment.refusal({ kind: "touch" }, 3, pad0, true), "string");
  assertEquals(typeof assignment.refusal({ kind: "any" }, 3, pad0, true), "string");
  // A lost slot keeps its pad.
  assignment.setLost(1);
  assertEquals(assignment.padOwner(1), 1);
  assertEquals(assignment.readsPad(1, 1), false);
});

Deno.test("join(): pins slot 0, gives the slot its own Input built from slot 0's options", () => {
  const t = createLocalPlayersHarness({ max: 4, input: { actions: { interact: ["KeyQ"] } } });
  t.tapPad(0);
  const p2 = t.local.join({ kind: "none" });
  assertEquals(p2.slot, 1);
  assertEquals(t.local.player(0)!.device, { kind: "gamepad", pad: 0 });
  assertNotStrictEquals(p2.input, t.input);
  assertEquals(p2.input.bindings.of("interact"), t.input.bindings.of("interact"));
  // Injection into one Input never reaches the other.
  p2.input.press("interact");
  assertEquals(t.tick(() => [p2.input.held("interact"), t.input.held("interact")]), [true, false]);
  assertEquals(t.local.input(1), p2.input);
  assertEquals(t.local.players.map((p) => p.slot), [0, 1]);
});

Deno.test("TAE3020: full, slot taken, slot 0, device owned, touch for slot >= 1, slot out of range", () => {
  const t = createLocalPlayersHarness({ max: 3 });
  t.tapPad(0);
  t.local.join({ kind: "gamepad", pad: 1 }, 2);
  assertCode(() => t.local.join({ kind: "none" }, 2), "TAE3020");
  assertCode(() => t.local.join({ kind: "none" }, 0), "TAE3020");
  assertCode(() => t.local.join({ kind: "none" }, 3), "TAE3020");
  assertCode(() => t.local.join({ kind: "gamepad", pad: 0 }), "TAE3020");
  assertCode(() => t.local.join({ kind: "gamepad", pad: 1 }), "TAE3020");
  assertCode(() => t.local.join({ kind: "touch" }), "TAE3020");
  assertCode(() => t.local.leave(0), "TAE3020");
  assertCode(() => t.local.leave(1), "TAE3020");
  t.local.join({ kind: "keyboard" });
  const full = assertCode(() => t.local.join({ kind: "none" }), "TAE3020");
  assertEquals(full.includes("every slot is taken"), true);
});

Deno.test("leave(): slots are not compacted; slot 0 returns to any at one Player", () => {
  const t = createLocalPlayersHarness({ max: 4 });
  t.tapPad(0);
  t.local.join({ kind: "none" });
  t.local.join({ kind: "none" });
  const version = t.local.version;
  t.local.leave(1);
  assertEquals(t.local.version, version + 1);
  assertEquals(t.local.players.map((p) => p.slot), [0, 2]);
  assertEquals(t.local.input(1), null);
  assertEquals(t.local.player(0)!.device, { kind: "gamepad", pad: 0 });
  // The next join takes the lowest free slot again.
  assertEquals(t.local.join({ kind: "none" }).slot, 1);
  t.local.leave(1);
  t.local.leave(2);
  assertEquals(t.local.player(0)!.device, { kind: "any" });
  assertEquals(t.events.left.read(), [{ slot: 1 }, { slot: 1 }, { slot: 2 }]);
});

Deno.test("leave() releases the slot's held Actions and stops polling it", () => {
  const t = createLocalPlayersHarness({ max: 2 });
  t.tapPad(0);
  t.tapPad(1);
  const p2 = t.local.input(1)!;
  t.button(1, 0, false);
  t.step(0);
  t.button(1, 0, true);
  assertEquals(t.tick(() => p2.held("jump")), true);
  t.local.leave(1);
  assertEquals(t.local.input(1), null);
  // Pad 1 belongs to nobody now; with joins open its button joins again, not slot 0.
  assertEquals(t.tick(() => t.input.held("jump")), false);
});

Deno.test("installLocalPlayerDriver: TAE3005 for bad options and a second driver; dispose uninstalls", () => {
  const t = createLocalPlayersHarness({ driver: false });
  const install = (options: Record<string, unknown>) => () =>
    installLocalPlayerDriver(t.world, {
      max: 2,
      joining: true,
      keyboardSplit: true,
      devices: {},
      ...options,
    } as never);
  assertCode(install({ max: 1 }), "TAE3005");
  assertCode(install({ max: 5 }), "TAE3005");
  assertCode(install({ joining: "yes" }), "TAE3005");
  assertCode(install({ devices: null }), "TAE3005");
  const driver = install({})();
  assertEquals([t.local.max, t.local.joining], [2, true]);
  assertCode(install({}), "TAE3005");
  t.local.join({ kind: "none" });
  driver.dispose();
  assertEquals([t.local.max, t.local.count], [1, 1]);
  assertCode(() => t.local.join({ kind: "none" }), "TAE3020");
});
