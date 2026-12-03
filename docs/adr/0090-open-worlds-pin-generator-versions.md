# 0090. Open Worlds pin Generator Versions; upgrades are explicit

- Status: Accepted
- Date: 2026-12-03

## Context

An Open World lives for months; its Chunks are generated on demand and edited by Players. M12 Recipes
name a Generator Version per step, and the cache drops rows of versions the server no longer has.
Bumping a Generator must never change existing Chunks silently (PROC-32), and Recipe edits must not
reach a running Open World by accident (SRV-32).

## Decision

- **Registry by version.** The server can register several versions of one Critical Generator
  (`terrain@1` and `terrain@2`); the cache keeps rows of every registered version.
- **World pins.** The first time an Open World generates anything, the server records each critical
  step's Generator Version in `world_generator_pins`. Every Chunk of that Game World uses the pinned
  versions, even after the Recipe names a newer one.
- **Chunk pins and upgrades.** `POST /api/worlds/{worldId}/upgrade` (Project editors and admins) and
  `IOpenWorlds.UpgradeAsync` move selected Chunks (or all) to the Recipe's current versions: they
  record `chunk_generator_pins`, regenerate, bump the Chunk revision, reapply the Edit Layer
  (terrain deltas included) and push the new revision to subscribers.
- **Missing version.** A pinned version that is no longer registered fails that Chunk with a clear
  error; it never falls back to another version.
- **Content revision.** A Room pins the Level and Recipe it started with until it restarts or
  changes Level; new Rooms read the latest. Open Worlds take Recipe changes only through Live
  Preview (PROC-29) or an upgrade.
- Rooms on single-Chunk Levels keep M12 behaviour: the Recipe's versions are used as written.

## Consequences

Positive:

- Generator authors can ship `@2` without changing live worlds.
- Upgrades are deliberate and per Chunk.

Negative:

- Servers must keep old Generator Versions registered while any world pins them.
- Upgraded and non-upgraded neighbours may show a seam; the operator chooses the area.

## Alternatives considered

- **Always the newest version.** Live worlds would change under Players.
- **Bake every generated Chunk into the Edit Layer.** Large storage, and Generator fixes would never
  reach old worlds.
