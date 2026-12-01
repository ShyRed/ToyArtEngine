# @toyart/protocol

The protocol DSL and the Game codegen (NET-24, AST-17). The engine's own `protocol/schema.ts` and
every Game's `protocol/schema.ts` declare their wire types with these builders; the engine codegen
(`protocol/codegen.ts`, `deno task codegen`) and the Game codegen (this package's `codegen.ts`,
CLI `game_codegen.ts`) write the TS and C# code, the lock and the fixtures. Binding contract:
[docs/architecture/m10-runtime-api.md §4](../../docs/architecture/m10-runtime-api.md); the engine
protocol rules are in [m09-runtime-api.md §3](../../docs/architecture/m09-runtime-api.md).

Status: M10. Imports only `@toyart/core`. Shipped to Games by `ToyArtEngine.Client` as
`.toyart/engine/protocol/`.

## What a Game schema declares

| Builder                                        | Becomes                                                                       |
| ---------------------------------------------- | ----------------------------------------------------------------------------- |
| `enumType(name, doc, values)`                  | a string union in TS, a C# enum, an integer on the wire                       |
| `struct(name, doc, fields)`                    | a TS interface plus `<Name>Codec`, a C# `sealed partial record`               |
| `gameAction(tag, name, doc, { request, … })`   | `<Name>Request`/`<Name>Result`, a `GameActionDescriptor`, `<Name>Errors`      |
| `gameEvent(tag, name, doc, fields)`            | `<Name>Event` and a `GameEventDescriptor`                                     |
| `entityMessage(tag, name, doc, fields)`        | `<Name>Message` and an `EntityMessageDescriptor`                              |
| `dataTable(name, doc, row, { key, assetId? })` | `<name>Table` (TS) / `<Name>Table` (C#) reading `content/tables/*.table.json` |
| `serverComponent(name, doc, fields)`           | C# `<Name>ComponentData` and `<Name>Component` reading the client's blob      |

Rules (TAE8202 lists every broken one): Game tags are 10000–2147483647 and unique across actions,
events and Entity messages; `message(...)` is engine-only; a table's key is a string field of its
row; server-visible Component fields are bools, integers, floats, strings or optionals of those.
Appending is the only change allowed at the same `protocolVersion` (the lock, TAE8201).

## Example

```ts
// protocol/schema.ts of a Game
import { dataTable, entityMessage, gameAction, gameEvent, struct, t } from "@toyart/protocol";

export const protocolVersion = 1;

export const ItemDef = struct("ItemDef", "One item.", {
  id: t.string(64),
  nameKey: t.string(128),
  maxStack: t.int32({ min: 1, max: 999 }),
});
export const items = dataTable("items", "Every item.", ItemDef, { key: "id" });

export const CollectMarble = gameAction(10001, "CollectMarble", "Pick up a marble.", {
  request: { stableId: t.string(128) },
  result: { itemId: t.string(64), count: t.int32({ min: 0 }) },
  errors: { notInReach: { code: "TOY1001", key: "game.errors.notInReach" } },
});
export const Bump = entityMessage(10100, "Bump", "Push a toy.", { x: "float32", z: "float32" });
export const MarbleCollected = gameEvent(10200, "MarbleCollected", "Someone got one.", {
  playerName: t.string(64),
  total: t.int32(),
});
```

```sh
deno run --allow-read --allow-write .toyart/engine/protocol/game_codegen.ts \
  --schema ../protocol/schema.ts --ts src/generated --cs ../Server/Generated \
  --namespace ToyGame.Server.Generated --lock ../protocol/protocol.lock.json [--check]
```

The generated `game_protocol.g.ts` imports only `@toyart/net`; `GameProtocol.g.cs` uses explicit
`MessagePackWriter`/`MessagePackReader` and `Utf8JsonReader` methods (no reflection, Native AOT
safe) and the `ToyArtEngine.Server.Gameplay` descriptor types.

## Layout

- `mod.ts`: the DSL (types and builders).
- `codegen.ts`: `generateGameProtocol`, `renderGameProtocol`, `buildGameModel`.
- `game_codegen.ts`: the CLI.
- `src/model.ts`, `src/lock.ts`: the resolved model and the lock, shared with the engine codegen.
- `src/ts_records.ts`, `src/ts_game_codegen.ts`: TS output; `src/cs_*.ts`: C# output.
- `testdata/`: the test Game schema, its golden TS output and lock (not shipped).

## Using it in a Game

How a Game calls its actions, writes Rule Handlers in C#, ships data tables
(`content/tables/<kebab-name>.table.json`, Asset kind `dataTable`) and reads server-visible
Components is in the guide [docs/game-protocol.md](../../docs/game-protocol.md). Error codes:
[TAE8201](../../docs/errors.md#tae8201) (breaking change at the same `protocolVersion`) and
[TAE8202](../../docs/errors.md#tae8202) (invalid Game schema).
