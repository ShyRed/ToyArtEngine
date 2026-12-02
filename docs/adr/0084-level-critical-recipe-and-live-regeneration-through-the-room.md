# 0084. A Level names one critical Recipe; live edits regenerate through the Room

- Status: Accepted
- Date: 2026-12-02

## Context

M11 left the Level's `settings.recipe` reserved for M12 (ADR 0077). A Level is one Chunk
(ADR 0016). EDT-11 and PROC-29 ask that a Critical parameter changed in the editor reach every
connected client within a second, and that Cosmetic parameters preview at once on the editing
client only. The server must stay the only place Critical Generators run.

## Decision

- Level format version 4: `settings.recipe` is `null` or `{ name, seed, overrides }`, naming a
  Project Recipe whose `critical` steps the server runs for the Level's Chunk and whose `cosmetic`
  steps every client runs on top of the result. Overrides use the M11 keys (`<stepId>.<param>`)
  with plain JSON values. The v3 → v4 migration is the identity.
- The server reads the Recipe through the Project content as it reads Levels (M10), runs its
  critical steps in order (each sees the outputs of the earlier ones) before the Room's first Tick
  for that Level, and sends `CriticalData` after `RoomJoined` and `LevelStart`.
- Live regeneration: the editor sends `CriticalParams` (the whole Level Recipe setting) to the
  Room. Only Accounts that may write Project documents are allowed. The Room keeps it as a preview
  that replaces the document's setting, waits until no change arrived for 300 ms, then regenerates
  and pushes a new revision to every member. The preview ends when the Level document changes
  (saved) or the Room changes Level. Cosmetic overrides never leave the client.

## Consequences

Positive:

- One Recipe describes the whole generated Level, critical and cosmetic, in one file the editor
  already knows.
- Live previews need no document save and no file watcher; every tab sees the same result.

Negative:

- A preview lives only in its Room: another Room of the same Level sees it only once it is saved.
- One critical Recipe per Level; several generated areas wait for M13's per-Chunk Recipes.

## Alternatives considered

- **Critical Recipes on Entities (`recipe` Component).** Several areas per Level, but transforms,
  areas crossing Chunk borders and server-side Entity parsing, for little gain in M12.
- **Server file watching of Recipe files.** Development only and slower than a direct message.
