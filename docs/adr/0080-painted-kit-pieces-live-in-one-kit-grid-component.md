# 0080. Painted Kit Pieces live in one Kit Grid Component with derived auto-tiling

- Status: Accepted
- Date: 2026-12-02

## Context

EDT-09 paints Kit Pieces with auto-tiling, rotation, height layers and erase, into the Level, on
XZ for top-down and 3D Levels and on XY at a depth layer for side-scrollers. A 20 × 20 garden is
400 cells. Levels are Data Documents with one entry per Entity (ADR 0042), and the editor's undo
model groups a gesture into one step (ADR 0063).

## Decision

- Painted cells are stored in a `kitGrid` Component on one Entity per Kit Set and plane: the Kit
  Set name, plane, cell size, layer height, a seed and a sorted list of integer cells with an
  optional piece override and rotation.
- Auto-tiling is derived: render computes each cell's sides mask from its four neighbours and
  generates one mesh per distinct (piece, sides, opening, variant), instanced across cells.
- A brush stroke is one mergeable command on that Component, so it is one undo step and saves with
  the Level unchanged. Colliders are runtime child Entities derived from the cells.

## Consequences

Positive:

- Compact Level documents and diffs; erase and undo never leave stale neighbours; tiling rules can
  change without migrating Levels.

Negative:

- Individual painted pieces are not Entities: they cannot carry their own Components or be picked
  as Entities (a cell is selected through the brush).
- Edit Layer Kit Piece ops (M13) must express cell edits, not Entity edits.

## Alternatives considered

- **One Entity per piece.** Hundreds of entries per wall and per undo step; tiling stored per piece
  goes stale on every neighbour edit.
- **A separate grid document.** A second save path and merge flow next to the Level.
