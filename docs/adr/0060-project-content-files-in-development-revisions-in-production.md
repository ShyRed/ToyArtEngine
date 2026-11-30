# 0060. Project content: files in Development, revisions in Production

- Status: Accepted
- Date: 2026-11-30

## Context

SRV-14 asks for Project storage with revisions, optimistic concurrency and history; SRV-31 says
that in Development edits must land in the Game's `content/` folder as plain files (so they are
committed with git), while in Production the shipped content is a read-only base and edits are
stored in SQLite as newer revisions. The editor (M08) and tools should not care which store is
behind the API. Files written by the server must stay canonical (M04, ADR 0042) or
`deno task assets:check` fails, and the server does not know a Game's TS Components.

## Decision

- **One HTTP API, two stores.** Project Documents (Asset IDs with the prefixes `level.`, `prefab.`,
  `anim.`, `data.`) and uploads are read and written through `/api/projects/{projectId}/…`.
  **Files mode** (default in Development) reads and writes `content/` (documents at
  `levels/<name>.level.json` and the like, uploads in `source/uploads/` with an Asset Sidecar);
  **database mode** (default otherwise) appends revisions to SQLite over the base files.
- **Revisions are opaque tokens:** the SHA-256 of the file in files mode and for base files,
  `r<n>` for stored revisions. Writes require `If-Match` (update, delete) or `If-None-Match: *`
  (create); a stale token is 409.
- **The server canonicalizes in C#:** envelope, normalization and limit checks, then canonical
  JSON byte-identical to `formatDocument` and canonical MessagePack for content hashes, pinned by
  shared fixtures. Component bodies are validated by the client and `assets:check`, not by the
  server.

## Consequences

Positive:

- Development edits are reviewable git diffs; Production keeps history without touching shipped
  files.
- One client code path for the editor regardless of environment.
- A second, independent implementation of canonical JSON and MessagePack hardens both.

Negative:

- Files mode has no server-side history (git is the history) and no file watcher; the server
  rescans when an id is not found.
- A Production edit to a base document is invisible to the next build until exported back into
  `content/` (an export tool is later work).
- Component-level errors in a saved document surface when the Game loads it, not at save time.

## Alternatives considered

- **SQLite in every environment.** Development edits would not land in git.
- **Files in every environment.** Shipped binaries would rewrite their own content folder and lose
  history.
- **Validating Component bodies on the server.** Needs a C# copy of every Game's Components.
