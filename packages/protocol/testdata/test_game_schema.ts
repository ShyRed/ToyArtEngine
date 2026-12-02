/**
 * A small Game protocol schema for the codegen tests (M10 contract §16.2): every DSL item and every
 * field kind once. `deno task codegen` writes its TS golden file (`generated/game_protocol.g.ts`),
 * its lock, the shared payload fixture `schemas/fixtures/protocol/game-payloads.json` and the C#
 * file the server tests compile (`server/tests/…/Protocol/Generated/TestGameProtocol.g.cs`).
 *
 * @module
 */

import {
  criticalData,
  dataTable,
  entityMessage,
  enumType,
  gameAction,
  gameEvent,
  serverComponent,
  struct,
  t,
} from "@toyart/protocol";

/** The test protocol's version. */
export const protocolVersion = 1;

/** A toy's color. */
export const ToyColor = enumType("ToyColor", "A toy's color.", ["red", "green", "blue"]);

/** A point on the table. */
export const TablePoint = struct("TablePoint", "A point on the table.", {
  x: "float32",
  z: "float64",
});

/** One item definition. */
export const ItemDef = struct("ItemDef", "One item definition.", {
  id: t.string(64),
  nameKey: t.string(128),
  maxStack: t.int32({ min: 1, max: 999 }),
  color: ToyColor,
  icon: t.optional(t.string(32)),
});

/** Collect a marble by Stable ID. */
export const CollectMarble = gameAction(10001, "CollectMarble", "Collect a marble.", {
  request: { stableId: t.string(128), at: t.optional(TablePoint) },
  result: { itemId: t.string(64), count: t.int32({ min: 0 }), total: "int64" },
  errors: {
    notInReach: { code: "TOY1001", key: "game.errors.notInReach" },
    gone: { code: "TOY1002", key: "game.errors.alreadyCollected" },
  },
});

/** Store a blob with tags. */
export const StoreBlob = gameAction(10002, "StoreBlob", "Store a blob with tags.", {
  request: {
    data: t.bytes(64),
    tags: t.array(t.string(16), 4),
    points: t.array(TablePoint, 3),
    seq: t.uint32({ min: 1 }),
    flag: "bool",
  },
  result: {},
});

/** Someone collected a marble. */
export const MarbleCollected = gameEvent(10200, "MarbleCollected", "Someone collected a marble.", {
  playerName: t.string(64),
  total: t.int32(),
  color: ToyColor,
});

/** Push a toy. */
export const Bump = entityMessage(10100, "Bump", "Push a toy.", { x: "float32", z: "float32" });

/** Marbles a Game's own Critical Generator placed on the table (M12 §3.3). */
export const MarbleField = criticalData(10300, "MarbleField", "Marbles placed on the table.", {
  cells: t.bytes(64),
  marbles: t.array(TablePoint, 8),
  label: t.string(32),
});

/** The item definitions. */
export const items = dataTable("items", "The item definitions.", ItemDef, { key: "id" });

/** A toy's wind-up spring. */
export const windUp = serverComponent("windUp", "A toy's wind-up spring.", {
  turns: t.int32({ min: 0, max: 100 }),
  speed: "float32",
  label: t.optional(t.string(32)),
  locked: "bool",
});
