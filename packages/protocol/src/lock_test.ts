/**
 * The lock rules for Game items (M10 contract §4.2): appending is allowed, a removed, retagged or
 * retyped Game Action, event or Entity message at the same version fails with TAE8201, and a lock
 * from before M10 (no Game item keys) reads as empty.
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { buildModel } from "./model.ts";
import { breakingChanges, lockOf, type ProtocolLock, resolveLock } from "./lock.ts";
import * as testSchema from "../testdata/test_game_schema.ts";

const base = lockOf(buildModel(testSchema, "game"), "hash");

function assertBreaking(next: ProtocolLock, pattern: RegExp): void {
  const error = assertThrows(() => resolveLock(base, next));
  if (!isToyArtError(error, "TAE8201")) throw error;
  assert(pattern.test(error.message), error.message);
}

Deno.test("lock: appended Game items and fields are compatible", () => {
  const next: ProtocolLock = {
    ...base,
    gameActions: [
      ...base.gameActions!.map((a) => ({
        ...a,
        request: [...a.request, { name: "extra", type: "bool" }],
      })),
      { tag: 10050, name: "Later", request: [], result: [] },
    ],
    gameEvents: [...base.gameEvents!, { tag: 10300, name: "LaterEvent", fields: [] }],
  };
  assertEquals(breakingChanges(base, next), []);
});

Deno.test("lock: removed, retagged or retyped Game items fail with TAE8201", () => {
  assertBreaking(
    { ...base, gameActions: base.gameActions!.slice(1) },
    /Game Action CollectMarble was removed/,
  );
  assertBreaking(
    { ...base, gameEvents: base.gameEvents!.map((e) => ({ ...e, tag: e.tag + 1 })) },
    /Game event MarbleCollected changed its tag/,
  );
  assertBreaking(
    {
      ...base,
      entityMessages: base.entityMessages!.map((m) => ({
        ...m,
        fields: m.fields.map((f) => ({ ...f, type: "float64" })),
      })),
    },
    /Entity message Bump: field "x" changed its type/,
  );
  assertBreaking(
    {
      ...base,
      gameActions: base.gameActions!.map((a) => ({ ...a, result: a.result.slice(1) })),
    },
    /Game Action CollectMarble result: field 0 "itemId" was renamed or reordered/,
  );
});

Deno.test("lock: a lock written before M10 has no Game items", () => {
  const old: ProtocolLock = {
    protocolVersion: 1,
    schemaHash: "x",
    messages: [],
    structs: [],
    enums: [],
  };
  assertEquals(breakingChanges(old, base), []);
});
