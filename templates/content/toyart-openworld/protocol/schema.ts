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
 * Picking up wood and building need no Game Action of the Game's own: the engine's built-in
 * `PickUp`, `BuildPlace`, `BuildRemove` and `EditKitPiece` do it, checked by the server.
 *
 * @module
 */

import { dataTable, gameAction, struct, t } from "@toyart/protocol";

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

/** Ring the meadow bell: the first ring brings spring to the whole Game World. */
export const RingBell = gameAction(
  10001,
  "RingBell",
  "Ring the bell within reach of the Player Character; the first ring starts the spring transformation.",
  {
    request: {},
    // started: false when spring had already come (the transformation's Flag was set).
    result: { started: "bool" },
    errors: {
      notInReach: { code: "TOY1001", key: "game.errors.bellTooFar" },
    },
  },
);
