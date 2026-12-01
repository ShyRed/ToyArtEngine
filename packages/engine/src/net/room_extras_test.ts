/**
 * M10 contract §13.1-§13.3 offline: the Room extras, `game.actions` and `game.tables` reject with
 * TAE8111 (TAE8118 for tables until the loader is wired), except `inviteLink()` (null) and
 * `onEntityMessage` (registers, never called); the inventory is empty.
 */

import { assertEquals, assertRejects, assertThrows } from "@std/assert";
import type { EntityId } from "@toyart/core";
import { isToyArtError } from "@toyart/core";
import { ChangeLevel, GameActionError, InventoryChanged } from "@toyart/net";
import { offlineGameRoom } from "./game_room.ts";
import { offlineGameActions, unavailableGameTables } from "./game_actions.ts";

const entity = 1 as EntityId;

async function assertCode(promise: Promise<unknown>, code: "TAE8111" | "TAE8118"): Promise<void> {
  const error = await assertRejects(() => promise);
  assertEquals(isToyArtError(error, code), true, String(error));
}

Deno.test("offline, the Room extras reject with TAE8111 except inviteLink and onEntityMessage", async () => {
  const room = offlineGameRoom();
  assertEquals([room.worldId, room.hostPlayerId, room.isHost], [null, null, false]);
  assertEquals(room.levelFlow, { phase: "idle", changeId: 0 });
  assertEquals(room.inviteLink(), null);
  assertEquals([room.inventory.slots, room.inventory.revision], [[], 0]);
  assertEquals(room.inventory.count("marble"), 0);
  await assertCode(room.changeLevel("level.next"), "TAE8111");
  await assertCode(room.saveNow(), "TAE8111");
  await assertCode(room.requestOwnership(entity), "TAE8111");
  await assertCode(room.releaseOwnership(entity), "TAE8111");
  await assertCode(room.inventory.move(0, 1, 1), "TAE8111");
  await assertCode(room.inventory.discard(0, 1), "TAE8111");
  assertThrows(() => room.sendEntityMessage(entity, unknownMessage, {}));
  const off = room.onEntityMessage(unknownMessage, () => {
    throw new Error("never called offline");
  });
  off();
});

Deno.test("offline, game.actions calls reject with TAE8111 and localize falls back to the code", async () => {
  const actions = offlineGameActions();
  await assertCode(actions.call(ChangeLevel, { level: "level.next", reason: "change" }), "TAE8111");
  assertEquals(actions.pending, 0);
  actions.onEvent(InventoryChanged, () => {})();
  assertEquals(
    actions.localize({ code: "TOY1001", key: "game.errors.notInReach", params: {} }),
    "TOY1001",
  );
  const error = new GameActionError("ChangeLevel", {
    code: "TAE8932",
    key: "engine.errors.levelChangeRefused",
    params: {},
  });
  assertEquals(actions.localize(error), "TAE8932");
});

Deno.test("game.tables rejects with TAE8118 until the loader is wired", async () => {
  const tables = unavailableGameTables();
  await assertCode(
    tables.get({
      kind: "dataTable",
      name: "items",
      assetId: "table.items",
      key: "id",
      parseRow: () => null,
    }),
    "TAE8118",
  );
});

const unknownMessage = {
  kind: "entityMessage" as const,
  tag: 10100,
  name: "Bump",
  payload: { encode: () => {}, decode: () => ({}) },
};
