# 0044. Prefab instances, overrides, variants and nesting

- Status: Accepted
- Date: 2026-11-28

## Context

WLD-03 asks for reusable Prefabs with nested Prefabs, per-instance overrides, variants (a Prefab
based on another) and spawn by name. The M08 editor will edit Prefabs and save Levels back, so an
instance must save as "instance plus what differs", not as a flattened copy that loses the link to
its Prefab. Prefab data is persisted (ADR 0042) and Component schemas change over time, so a Level
written against an old Prefab must keep loading. Entity entries are flat like `SpawnData` (M01),
where every key is a Component name, so any extra entry key must never collide with a Component.

## Decision

- **Prefab documents** (`prefab` v1, Asset IDs `prefab.*`): `entities[0]` is the root (`"id": "root"`,
  possibly itself an instance); every other entry reaches the root through `parent`.
- **Reserved `$` keys.** An instance is an entity entry with `"$prefab": "<Asset ID>"`; its own
  Component keys patch the instanced root, `"$overrides": { "<child path>": { ... } }` patches children
  by path, and a Component value `null` removes that Component (on an optional field, `null` unsets
  the field). `$children` is reserved for a later nesting syntax (rejected in M04, TAE7201) and every
  other `$` key is invalid. Component names are camelCase, so no Component name is taken.
- **Variants.** A Prefab with `"base"` patches the base's entries matched by `id`; an added entity
  says so with `"$add": true`. A patch entry whose id the base lacks, or an `$add` entry whose id the
  base has, is an error, so a later base edit never silently turns an addition into a patch. Variants
  cannot delete entities in M04.
- **Nesting** of instances inside Prefabs, at most 8 levels; cycles are TAE7403, and an expansion
  limit (`DocumentLimits.maxExpandedEntities`, TAE7409) stops a small document from expanding into
  millions of Entities.
- **Fixed precedence**, low to high: base → variant chain → enclosing Prefab's overrides → Level
  instance. Every layer is migrated with its own `componentVersions` before merging (ADR 0042).
- **Renames.** A Prefab's `renamed` map keeps old child paths in `$overrides` and Saves working.
- **Identity and provenance.** Instance children get the Stable IDs `<instanceId>/<childPath>`
  (ADR 0043), and every spawned Entity gets `prefabInstance { prefab, path }` (`authored: false`), so
  a Level saves back as instance plus diff. Saving merges the live World onto the loaded document
  (`levelDocumentFromWorld(world, { base })`), keeping every patch key an instance had.
- **Missing Prefabs** spawn a placeholder Entity (TAE7308) instead of failing the Level, and saving
  writes the original entry back unchanged.
- **Spawn by name** at runtime: `spawnPrefab(world, "prefab.gear", options)`.

## Consequences

Positive:

- Prefabs, variants, nested instances and Levels flatten to the same entity list, so Levels, hot
  reload, Saves and later Open World Chunks share one spawn path.
- Load then save reproduces a Level file byte for byte, including instances, which the editor needs.
- A broken or missing Prefab shows up as a visible placeholder and an error, not a Level that fails
  to load.

Negative:

- Resolution has a fixed order and several error cases authors must learn (`$add`, child paths,
  `renamed`).
- Variants cannot remove entities until a later format version adds `removed`.
- Patch keys are pinned on save even when they equal the Prefab's value, so an instance never starts
  inheriting a later Prefab change to a field it once patched.

## Alternatives considered

- **Reserved Component names `prefab` and `overrides`.** Would take two names from Game Developers;
  the `$` keys cannot collide.
- **A separate `components: {}` object per entry.** Breaks the flat `SpawnData` shape of M01.
- **Saving Levels as flattened entities.** Loses the instance link, so Prefab edits never reach
  placed instances.
- **Failing the whole Level on a missing Prefab.** One broken file would stop every Level that uses
  it, including in the editor where it must be fixed.
