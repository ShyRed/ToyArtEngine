/**
 * M10 contract §12.1: payload codecs check the schema's limits both ways and fail with TAE8114
 * naming the field; the built-in descriptors carry their engine tags; `GameActionError` is TAE8112
 * with the server's code, key and parameters.
 */

import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import {
  ChangeLevel,
  InventoryChanged,
  InventoryDiscard,
  InventoryMove,
  Saved,
  SaveNow,
} from "../generated/protocol.g.ts";
import { decodePayload, encodePayload } from "./descriptors.ts";
import { GameActionError, gameErrorInfoOf } from "./game_errors.ts";
import { protocolRuntime } from "../../mod.ts";

Deno.test("the built-in descriptors carry the engine tags", () => {
  assertEquals(
    [ChangeLevel, SaveNow, InventoryMove, InventoryDiscard].map((a) => [a.kind, a.tag, a.name]),
    [
      ["gameAction", 100, "ChangeLevel"],
      ["gameAction", 101, "SaveNow"],
      ["gameAction", 110, "InventoryMove"],
      ["gameAction", 111, "InventoryDiscard"],
    ],
  );
  assertEquals([Saved.tag, InventoryChanged.tag], [150, 151]);
});

Deno.test("payloads round-trip through their codecs", () => {
  const bytes = encodePayload(ChangeLevel.request, { level: "level.next", reason: "restart" });
  assertEquals(decodePayload(ChangeLevel.request, bytes, "ChangeLevelRequest"), {
    level: "level.next",
    reason: "restart",
  });
  const slots = [{ itemId: "marble", count: 3 }, { itemId: "", count: 0 }];
  const event = encodePayload(InventoryChanged.payload, { revision: 4, slots });
  assertEquals(decodePayload(InventoryChanged.payload, event, "InventoryChangedEvent"), {
    revision: 4,
    slots,
  });
});

Deno.test("limit breaches are TAE8114 with the field path, on encode and decode", () => {
  const encode = assertThrows(() =>
    encodePayload(InventoryMove.request, { fromSlot: 2000, toSlot: 0, count: 1 })
  );
  assertEquals(isToyArtError(encode, "TAE8114"), true);
  assertEquals((encode as { details: { path: string } }).details.path, "fromSlot");

  const trailing = assertThrows(() =>
    decodePayload(SaveNow.request, Uint8Array.of(0x90, 0x00), "SaveNowRequest")
  );
  assertEquals(isToyArtError(trailing, "TAE8114"), true);

  // InventoryDiscard{ slot: "x" }: a string where an integer belongs.
  const wrong = assertThrows(() =>
    decodePayload(InventoryDiscard.request, Uint8Array.of(0x92, 0xa1, 0x78, 0x01), "x")
  );
  assertEquals((wrong as { details: { path: string } }).details.path, "slot");
});

Deno.test("GameActionError is TAE8112 with the server's code, key and parameters", () => {
  const info = gameErrorInfoOf({
    code: "TOY1001",
    key: "game.errors.notInReach",
    params: [{ name: "distance", value: "3" }],
  });
  const error = new GameActionError("CollectMarble", info);
  assertEquals([error.code, error.action, error.gameError.params.distance], [
    "TAE8112",
    "CollectMarble",
    "3",
  ]);
  assertEquals(isToyArtError(error, "TAE8112"), true);
  assertEquals(error.details.code, "TOY1001");
});

Deno.test("protocolRuntime.parseRow turns codec errors into row problems", () => {
  const problems: { path: string; message: string }[] = [];
  const row = protocolRuntime.parseRow(
    { n: "x" },
    "rows[2]",
    problems,
    (json) => protocolRuntime.jsonObject(json),
    (value) => {
      try {
        protocolRuntime.checkInt((value as { n: unknown }).n, 0, 9);
      } catch (error) {
        throw protocolRuntime.withPathSegment(error, "n");
      }
    },
  );
  assertEquals(row, null);
  assertEquals(problems.map((p) => p.path), ["rows[2].n"]);
});
