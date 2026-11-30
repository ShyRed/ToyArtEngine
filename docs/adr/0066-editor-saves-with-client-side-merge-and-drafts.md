# 0066. Editor saves: revision checks, client-side three-way merge, local Drafts

- Status: Accepted
- Date: 2026-11-30

## Context

EDT-13 saves Levels and Prefabs to project storage with revision checks and, on a conflict, shows
a diff and lets the editor merge or overwrite; drafts autosave. The M06 documents API is a
revision store: `If-Match` / `If-None-Match`, 409 with the current revision on a stale write,
opaque revision tokens, no merge (ADR 0060). Only the client knows the Component schemas and the
document's structure (entries by Stable ID, Component paths).

## Decision

- **The server stays a revision store.** The editor sends `If-Match` with the revision it loaded;
  a 409 opens the conflict dialog.
- **Diff and merge are client-side, structural and three-way**: `diffDocuments` and
  `mergeDocuments(base, ours, theirs)` in `@toyart/world`, matching entries by id and values by
  Component path. Non-overlapping changes merge automatically; overlapping ones are listed for a
  per-path choice. Overwrite re-sends with the current revision.
- **Drafts are local**: the unsaved Edit State's document text is stored in `localStorage` every
  30 s and on `pagehide`, offered on the next enter, deleted on a successful save. Drafts never
  reach the server.

## Consequences

Positive:

- Two people editing different Entities of one Level merge without losing work.
- No server change; the same flow works in files mode (Development) and database mode.

Negative:

- Merges happen in the browser; a merge between two tabs of one person and a third writer is
  still a manual choice per conflict.
- Drafts are per browser and device.

## Alternatives considered

- **Server-side merge**: the server would need the Component schemas and the document rules.
- **Last write wins**: silently loses work.
- **Server-stored drafts**: extra storage and permissions for little gain in a single-editor
  workflow; revisit with collaborative editing (EDT-23).
