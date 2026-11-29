# 0049. Generated JSON Schemas and the engine catalog

- Status: Accepted
- Date: 2026-11-28

## Context

DEV-15 asks for JSON Schemas for Levels, Prefabs, Recipes and Style Presets, so humans and agents get
validation and completion when editing JSON by hand. DEV-14 asks for `deno task catalog`, a
machine-readable list of every registered Component, System, Behavior, Generator, event and Action,
so AI agents can discover the API without reading the code. ADR 0039 put the one generated schema of
M03 next to the presets (`packages/style/presets/style-preset.schema.json`, written by
`tools/style_schema.ts`). M04 adds many more document formats, one schema per Component, and per-app
Components that only exist in that app's Plugins, so a single file next to a package no longer fits.

## Decision

- **`schemas/` at the repository root holds every generated engine file:** the document schemas
  (`level`, `prefab`, `asset-manifest`, `asset-sidecar`, `animation-graph`, `world-dump`,
  `style-preset`), one `components/<name>.schema.json` per engine Component, the engine catalog
  `engine-catalog.json`, and the hand-written test vectors under `schemas/fixtures/`
  (`chunk-keys.json`, `document-binary.json`).
- **Per-project schemas.** Every Project gets self-contained `<contentDir>/schemas/level.schema.json`
  and `prefab.schema.json` that include its own Components (Component schemas inlined under `$defs`,
  no `$ref` leaving the file), so they stay valid outside the repository. Level and Prefab files point
  their `$schema` there.
- **Generated from the registry.** `tools/schemas.ts` builds the schemas from the same core `Fields`
  that validate documents (core `fieldsJsonSchema`, generalized from `tools/style_schema.ts`, which is
  removed). `tools/catalog.ts` writes the catalog through `buildEngineCatalog` (an `engineCatalog`
  document: Plugins, Components with flags, version and schema, Systems with phase and order,
  Resources, events, Behaviors, Generators, default Actions, document formats, asset types and error
  codes); `catalog --project <dir>` prints a project's catalog.
- **Run by `deno task codegen`, checked by `codegen:check`** (in CI), committed, so agents read them
  without running anything. Schema tests validate every committed document with `ajv` (tools and
  tests only).
- This supersedes ADR 0039's file location only (the Style Preset schema moves to
  `schemas/style-preset.schema.json`); the rest of ADR 0039 stands. Recipe schemas wait for M11.

## Consequences

Positive:

- One place for every generated engine file; editors complete hand-written Levels and Prefabs with
  the app's own Components.
- Document validation and the schemas come from the same `Fields`, so they cannot disagree, and CI
  fails when a committed schema is stale.
- Agents get the whole engine surface from one committed JSON file.

Negative:

- Every Component or format change regenerates committed files, which makes diffs larger.
- The JSON Schemas describe the document shape but not every runtime rule (cross-document references,
  Prefab resolution); `loadDocument` and `assets:check` stay the authority.

## Alternatives considered

- **Schemas next to each package.** Per-app Components would need a second location anyway, and
  tools would have to search several folders.
- **Schemas generated on demand, not committed.** Editors and agents could not use them without
  running a task first, and stale schemas would go unnoticed.
- **Hand-written schemas.** Would drift from the `Fields` that actually validate documents.
