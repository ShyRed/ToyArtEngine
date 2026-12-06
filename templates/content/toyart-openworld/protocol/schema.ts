/**
 * The Game protocol of ToyGame (M10 contract §4, §14.1): the Game Actions, events, Entity messages
 * and data tables the client and the server share. It is the single source of truth: after an
 * edit, run `deno task codegen` in `client/`, which writes
 *
 * - `client/src/generated/game_protocol.g.ts` (TS types and descriptors for `game.actions`),
 * - `Server/Generated/GameProtocol.g.cs` (C# records and descriptors for the Rule Handlers),
 * - `protocol/protocol.lock.json` (the shipped layout: a breaking change at the same
 *   `protocolVersion` fails with TAE8201).
 *
 * Never edit the generated files. Tags are 10000 and up, unique across actions, events and Entity
 * messages, and never reused; append fields only (or raise `protocolVersion`).
 *
 * @module
 */

import { dataTable, entityMessage, gameAction, gameEvent, struct, t } from "@toyart/protocol";

/**
 * The Game protocol's version: raise it for a change the lock refuses. The server does not compare
 * it with the client's at runtime; the client and the server ship together, so reload open tabs
 * after a breaking release.
 */
export const protocolVersion = 1;

/** One item a Player can carry: a row of the `items` data table. */
export const ItemDef = struct("ItemDef", "One item a Player can carry.", {
  id: t.string(64),
  nameKey: t.string(128),
  maxStack: t.int32({ min: 1, max: 999 }),
});

/** The item definitions: `content/tables/items.table.json` (Asset ID `table.items`). */
export const items = dataTable("items", "The items Players can carry.", ItemDef, { key: "id" });

/** Collect a marble lying in the Level (or one a Player dropped) by its Stable ID. */
export const CollectMarble = gameAction(
  10001,
  "CollectMarble",
  "Collect a marble within reach of the Player Character.",
  {
    request: { stableId: t.string(128) },
    result: { itemId: t.string(64), count: t.int32({ min: 0 }) },
    errors: {
      notInReach: { code: "TOY1001", key: "game.errors.notInReach" },
      gone: { code: "TOY1002", key: "game.errors.alreadyCollected" },
    },
  },
);

/** Drop one carried marble at the Player Character's feet. */
export const DropMarble = gameAction(
  10002,
  "DropMarble",
  "Drop one carried marble at the Player Character's feet.",
  {
    request: {},
    result: { stableId: t.string(128) },
    errors: { empty: { code: "TOY1003", key: "game.errors.noMarbles" } },
  },
);

/** A push on a car or a box someone else owns (velocity change in metres per second). */
export const Bump = entityMessage(10100, "Bump", "Push a toy car or box.", {
  x: "float32",
  z: "float32",
});

/** Somebody in the Room collected a marble. */
export const MarbleCollected = gameEvent(10200, "MarbleCollected", "A Player collected a marble.", {
  playerName: t.string(64),
  total: t.int32(),
});
