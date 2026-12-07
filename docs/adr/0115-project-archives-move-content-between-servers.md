# 0115. Project Archives move content between servers through the normal stores

- Status: Accepted
- Date: 2026-12-07

## Context

SRV-33 asks to export a Project (content, Assets, manifest) as a folder or zip and import it into
another server. That moves content from development to production and serves as a backup. Project
documents live in files mode (the Content Folder) or in database mode (base files plus stored
revisions, M06 §10). Uploaded Asset bytes live in the blob store. The exit criterion: an exported
and imported Project opens identically in the editor.

## Decision

- **A Project Archive is a zip whose layout is a folder:**
  - `toyart-project.json`: the format version, the Project id, the engine version, the time, and
    every document and blob with its SHA-256;
  - `documents/<assetId>.json`: the canonical text of each document's current revision;
  - `assets.json`: the Asset records that the editor's uploads made;
  - `blobs/<sha256>`: the Asset bytes.
- **Export reads and import writes through the same stores as the HTTP API.** Documents go through
  `IDocumentStore`, and Asset records and blobs through the Asset store. So each storage mode
  behaves as it does for an editor save: files mode writes the Content Folder, and database mode
  adds revisions authored by the importing admin.
- **Import validates the whole archive before it writes anything.** That covers the manifest, the
  paths, the hashes, the size limits, and every document through the M06 document normalization.
- **Two import modes.** Merge mode (the default) creates and updates documents. Replace mode also
  deletes documents that the archive does not contain. In both modes, a document whose canonical
  text is unchanged is left alone: no new revision.
- **Both endpoints are admin routes, and both are audited.**

## Consequences

Positive:

- One format moves content between storage modes and servers, and the zip unpacks into a readable
  folder.
- History is not copied, so an archive holds exactly what the editor shows.

Negative:

- Revision history stays on the source server. Backups (ADR 0113) are the way to keep it.
- A large Project is uploaded in one request, so the size limit (`ToyArt:Admin:MaxImportBytes`)
  must fit the Project.

## Alternatives considered

- **Copying the database file.** That also copies Accounts and Game World state, which makes it a
  backup, not a content move.
- **Exporting revision history.** Revisions get new numbers on the target anyway, and a content
  move rarely needs history.
