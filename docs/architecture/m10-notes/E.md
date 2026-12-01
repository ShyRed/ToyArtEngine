# M10 implementation notes: stream E

Documentation written against [m10-runtime-api.md](../m10-runtime-api.md) and stream A's notes
([A.md](A.md)) while the code is built in parallel. The integrator checks these against the merged
code and folds them into the contract.

## Files written

`docs/game-protocol.md` (new guide), `docs/multiplayer.md`, `docs/README.md`,
`docs/architecture/overview.md`, `docs/adr/README.md` (rows 0072–0076), `docs/features.md`,
`CONTEXT.md`, `server/src/ToyArtEngine.Server/README.md`, `packages/protocol/README.md` (stream A
wrote it; E appended a "Using it in a Game" section).

## Deviations and decisions

- Implementation note (E): `docs/features.md` has no status column; earlier milestones appended an
  "Mnn: …" sentence to the description and wrote "part deferred (Mnn)" where a part waits. The 19
  M10 rows follow that style; the per-milestone status table lives on the roadmap page, which this
  stream must not edit (integrator: mark the 19 IDs done there).
- Implementation note (E): rows outside the 19 still describe M10 as future work and need the
  integrator's sentence once the code lands: NET-08 ("Ownership Transfer and client-spawned
  Entities: M10"), SRV-29 ("Saves: part deferred (M10)") and SRV-34 ("persisting them comes with
  Saves (M10)"; M10 persists blobs of `persist: true` Networked Entities and Edit ops).
- Implementation note (E): the guide's client example imports `GameActionError` from
  `@toyart/engine`, because Game code imports only the engine. Today only `@toyart/net` exports it;
  D1 should re-export `GameActionError`, `GameErrorInfo`, `ownershipOf` and the built-in
  descriptors (`ChangeLevel`, `SaveNow`, `InventoryMove`, `InventoryDiscard`, `Saved`,
  `InventoryChanged`) from `@toyart/engine`, or the guide must change.
- Implementation note (E): per-Room handler lifetime. The contract says "a Game may register them
  scoped to the Room by lifetime `Scoped`". Stream A's `AddGameActionHandler` calls
  `TryAddSingleton<THandler>()`, so the guide documents registering the type first with
  `builder.Services.AddScoped<THandler>()`. B2 must resolve handlers from one DI scope per Room for
  this to hold.
- Implementation note (E): the guide states that `IRoomHooks` methods run on the Room thread under
  the same rules as Rule Handlers (the contract does not say where they run). B2 should confirm or
  the sentence changes.
- Implementation note (E): `game.actions.localize` is documented as formatting the key with the
  parameters, falling back to the engine's English text for `engine.*` keys and to the code
  otherwise (contract §13.2). Game error parameters are strings, used as ICU-style `{name}`
  placeholders in String Tables.
- Implementation note (E): the server README drops the M09 sentence "On host stop every client gets
  `Disconnect serverShutdown` (best effort within 2 s)" in favour of the M10 graceful-shutdown
  section (§10.7), and the error range now reads TAE8501–TAE8941.
- Implementation note (E): the overview's server diagram replaces the planned "Game Worlds (M10,
  M13)" and "Rules (M10)" nodes with the modules M10 ships (`World/` Level catalog, `Gameplay/`,
  `Persistence/`) plus a dashed "Open Worlds (M13)"; stream B1's `Content/` folder
  (`ProjectContentReader`) is described as "the Project content" and not drawn separately because
  it did not exist yet in this worktree. Add a `Content/` row to the README's module table when it
  lands.
- Implementation note (E): `@toyart/protocol` appears in the overview's package diagram as a
  tooling package importing only `core` (the layering test's rule).
- Implementation note (E): the guide's Testing section says no Rule Handler test kit ships to Games
  in M10 (`RoomTestKit` lives in `server/tests/`; QA-16 `RoomFixture` comes later) and points to
  `TemplateRuleHandlerTests` (D2). The fake realtime server of `@toyart/net` is not exported, so it
  is not offered to Games.
- Implementation note (E): `CONTEXT.md` adds the 14 terms of §17.4 (Networked Entity, Delegate,
  Held, Entity message, Game protocol, Game tag, Data table, Server-visible Component, Game World
  id, Edit op, Player save, Host, Level change, Invite link), widens Edit Layer to Levels, names
  the Player Character in Interest Management, and adds a "Host" line to the flagged ambiguities
  (the Owner entry already avoids "host").

## Left for other streams (not E's files)

- `packages/net/README.md` and `packages/world/README.md` (spatial index), the template's
  `README.md`/`AGENTS.md`, `AGENTS.md` status and map, the root `README.md` status and the M10
  roadmap page (contract §17.3) were excluded from this stream's task.
- `docs/errors.md` is stream A's; every code the guides link (TAE8112–TAE8118, TAE8201, TAE8202,
  TAE8917–TAE8941) has an anchor there.
