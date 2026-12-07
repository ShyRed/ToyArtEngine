# 0109. `walkable@1` finds earlier steps by Critical Data type

- Status: Accepted
- Date: 2026-12-07
- Amends: [0105](0105-walkable-data-is-critical-and-pathfinding-runs-on-clients.md) (how
  `walkable@1` finds its inputs)

## Context

ADR 0105 says `walkable@1` finds the earlier terrain, layout and placements steps "by generator
name". The Critical Generator context carries the outputs of earlier steps keyed by step id, not by
generator name, and the ADR 0082 determinism scan bans iterating `Earlier` directly. Building
`walkable@1` (M16 contract §10.1, implementation note C2) therefore looked its inputs up another
way, and the Accepted ADR no longer describes the code.

## Decision

- `walkable@1` finds its inputs by the Critical Data type they hold: every earlier output that is
  `TerrainData`, `LayoutData` or `PlacementData`, in ordinal step id order (the internal
  `CriticalGenerationContext.EarlierOfType`).
- Every matching output must allow a cell for it to be walkable. With no matching output every cell
  is walkable.
- The generator's name and the step id do not matter: a Game's own Critical Generator that emits
  `TerrainData` is read like `terrain@1`, and one named `terrain` that emits another type is not.

## Consequences

Positive:

- Recipes may use any step ids, and Game Generators that produce the built-in Critical Data types
  feed Walkable Data without registering under a built-in name.
- The lookup stays deterministic (ordinal step id order) and passes the ADR 0082 scan.

Negative:

- Two steps of the same type (two layouts, say) both constrain the grid; a Recipe cannot point
  `walkable@1` at one of them. A `walkable@2` with explicit inputs would be needed for that.

## Alternatives considered

- **Lookup by generator name.** What ADR 0105 described; the context does not carry generator
  names, and adding them would change the generation context of every Critical Generator.
- **Explicit input step ids in the `walkable` step's params.** Clearer for multi-layout Recipes,
  but a Generator Version change for every Recipe; deferred until a Recipe needs it.
