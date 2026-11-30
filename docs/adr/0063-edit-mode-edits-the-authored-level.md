# 0063. Edit Mode edits the authored Level; Test Runs restore a snapshot

- Status: Accepted
- Date: 2026-11-30

## Context

ADR 0022 puts the editor inside the running Game: F1 pauses the simulation and the editor edits
the same Component data the Game uses. A running Game's World holds play state on top of the
authored Level: a Player that moved, collected coins that were despawned, Behaviors' runtime
fields. Saving that World as the Level would write play state into content. EDT-02 also asks
that stopping a test run restores the state from before it exactly.

## Decision

- **Edit Mode shows and edits the Edit State**: entering it reloads the current Level from its
  authored document (plus unsaved edits) with the Level Script not run, and holds Ticks. The play
  state at the moment of F1 is discarded.
- **Every edit is an Editor Command** addressed by Stable ID; saving writes
  `levelDocumentFromWorld(world, { base, removeMissing: true })` of the Edit State, so explicit
  deletes are deletes and nothing from play leaks in.
- **Playing from the editor is a Test Run**: dump the Edit State, run the Level Script, release
  the hold. Stopping holds Ticks and restores the dump; the result is compared with
  `equalWorldDumps` in tests. Unsaved edits and undo history survive Test Runs.

## Consequences

Positive:

- Saves contain only authored data; "what you save is what loads".
- Undo, restore and saves have one exact definition each, testable headlessly.

Negative:

- Pressing F1 in the middle of play loses the play state (the Level restarts in Edit Mode).
- State Behaviors create in their own spawn hooks is part of the Edit State; it is saved only
  where it touches authored keys, which Game Developers must know (documented in
  `docs/editor.md`).

## Alternatives considered

- **Edit the live play state** and track which changes are edits: needs per-field provenance and
  still leaks spawned or despawned runtime Entities.
- **A separate edit World** next to the play World: two Worlds, two physics and render states for
  one page, and the "looks different in the editor" problem ADR 0022 avoids.
