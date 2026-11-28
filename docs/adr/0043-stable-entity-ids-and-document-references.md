# 0043. Stable Entity IDs and document references

- Status: Accepted
- Date: 2026-11-28

## Context

CORE-12 asks for Entity IDs that survive saving, loading and (M09) the network. M01's EntityIds are
in-memory numbers that change on every spawn, so a Level file, a Save, a hot-reload diff or a
replicated Snapshot cannot use them to say "this crate". Documents also need Entity references
(camera follow targets, platform parents) that resolve after load. At the same time the M02 Input
Recordings store State Hashes of the whole World: adding an ID Component to every Entity of the
code Levels would change every hash and force regenerating the recordings, hiding real determinism
regressions. Prefab instances (ADR 0044) and later Open World Chunks (M13) and multi-Level Saves
(M10) need ID shapes that never collide with authored ones.

## Decision

- **Every entity entry of a Level or Prefab document has a required `"id"`:** one kebab segment
  (`[a-z0-9][a-z0-9-]{0,39}`; `id` is already a reserved Component name since ADR 0024). A missing id
  is an error (TAE7301); ids are never generated. A Prefab's first entry is exactly `"root"`.
- **Reserved characters.** `/` joins Prefab instance paths (`crate-1/lid`), so authored ids and
  expanded paths never collide; `:` is reserved for a later document scope prefix
  (`<scope>:<id>`, M10/M13) and rejected in M04. Runtime Stable IDs are at most 512 characters.
- **Document-local ids.** An id is unique within its document and, in M04, within the World (one
  Level is loaded at a time). An id a document no longer uses may be listed in `retiredIds`, so it is
  never reused for another meaning. M10 Saves record `{ level, uid }` pairs.
- **Runtime storage.** Spawning puts the id into the core Component **`uid { value }`**
  (`authored: false`: documents write it as `"id"`). The core Resource **`stableIds`** (`get(uid)`,
  `uidOf(entity)`) indexes it through query hooks, allocation-free; a duplicate is TAE1009.
- **References are strings:** a Stable ID, a **Local Reference** `"~<n>"` (machine-written, for an
  Entity without a `uid`, valid inside one Save or dump), `"/<id>"` inside a Prefab for an absolute
  World Stable ID, or `null`. Spawning resolves them in two passes (spawn with references unset, then
  patch), checking every reference before anything spawns (TAE7206 lists every unresolved path);
  Saves and dumps may also resolve against the live World.
- **Code-spawned Entities get no `uid`.** Entities from `LevelDefinition.entities`, Plugin setup or
  Systems carry no `uid`, `prefabInstance` or `persistence` unless the code adds them, so the M02
  Input Recordings keep their State Hashes.

## Consequences

Positive:

- Levels, Prefabs, hot reload, World dumps, Saves (M10) and replication (M09) name Entities the same
  way, and references survive every round trip.
- Agents and humans read and write references as words (`"follow": "player"`), not numbers.
- The recordings stay a determinism check without regeneration.

Negative:

- Authors must name every entry; a Level with hundreds of props needs hundreds of ids (the editor
  will generate them in M08).
- Two ID spaces exist at runtime (EntityId and Stable ID); code must say which one it takes.
- An Entity spawned by code has no Stable ID unless the code gives it one, so it is not saved by id.

## Alternatives considered

- **Auto-generated Stable IDs for entries without an id.** References and saves would not be stable
  across edits.
- **Numeric Stable IDs (uint).** Unreadable in hand-edited documents and diffs; strings cost nothing
  measurable at document sizes.
- **A `uid` on every Entity, code-spawned ones included.** Changes every recorded State Hash.
- **Reserving the Component names `prefab` and `overrides`.** The `$`-prefixed entry keys of ADR 0044
  cannot collide with any camelCase Component name.
