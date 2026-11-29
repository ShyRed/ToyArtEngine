# 0042. Data Documents, canonical JSON and migrations

- Status: Accepted
- Date: 2026-11-28

## Context

M04 starts persisting data: Levels, Prefabs, the Asset Manifest, Animation Graphs and World dumps.
The editor (M08), the server's Project storage (M06), Saves (M10) and Open World Chunks (M13) read
and write the same data later, humans and agents edit it by hand, and git diffs it. ADR 0006 asked
for "a `version` field" on data assets but fixed neither the envelope, the text layout, the binary
form nor how old data upgrades. Once anything is persisted, every Component schema change risks
silently dropping or misreading fields. The MessagePack probes also showed traps: typed arrays lose
their type, `-0` becomes `0`, lone surrogates turn into U+FFFD, a `__proto__` key makes the decoder
throw, and unsafe integers decode imprecisely without an error.

## Decision

- **One envelope for every persisted JSON value (a Data Document):** `type` (camelCase format
  name), `formatVersion` (integer ≥ 1), an optional `$schema` (kept, ignored) and `id` (Asset ID)
  for documents that are Assets. Formats are declared with `defineDocumentFormat` in
  `@toyart/assets` and registered in `assets.formats`; the body is described by the same core
  `Fields` that describe Components. Style Presets keep their `version: 1` field and stay
  code-imported (ADR 0039).
- **One data model, two encodings.** Documents hold JSON values only. `normalizeDocumentValue`
  drops `undefined` keys and rejects non-finite numbers, lone surrogates, unsafe integers and the keys
  `__proto__`, `constructor` and `prototype` (TAE7208) under `DocumentLimits` (size, depth, counts;
  TAE7210) before anything recursive runs. **Canonical JSON** (`formatDocument`) is the text form:
  fixed head keys, then keys by UTF-16 code unit (context-free, no registry needed), then exactly
  `JSON.stringify(v, null, 2)` plus a newline. **Canonical MessagePack** is the same value in a fully
  specified encoding with committed vectors (`schemas/fixtures/document-binary.json`).
- **Ordered migrations on load, before validation.** Document migrations per format and Component
  migrations per Component version (`ComponentOptions.version`, `migrations`) are pure functions on
  JSON values that declare the leaf paths they move or remove. Every document lists a **required,
  complete** `componentVersions` map; a missing entry is TAE7201, never "assume version 1". Component
  migrations run per document layer (full mode for complete entries, patch mode for instance,
  override and variant patches) before any Prefab merge.
- **No silent data loss.** A path-based leaf diff (`checkNoDroppedLeaves`, core) requires every leaf
  path of a step's input to exist in its output, to be the source of a declared move whose target
  exists, or to lie under a declared removal (TAE7204). Tests, tools and dev builds run it.
- **Defaults are data.** Authored documents omit fields equal to their default, so changing a
  default needs a Component version bump whose migration writes the old default (`defaults`).
- **Newer versions fail loudly:** a `formatVersion` or Component version newer than the engine
  knows is TAE7202/TAE7207, never a best-effort load. `deno task assets:import --migrate` rewrites
  files to the current versions.
- **`-0` and non-finite numbers.** Authored documents turn `-0` into `0`; the `save` and `dump`
  purposes keep it by listing its paths in `negativeZero`. Only `dump`-purpose World dumps spell
  non-finite numbers as the strings `"NaN"`, `"Infinity"`, `"-Infinity"` (listed in `nonFinite`).
- This supersedes ADR 0006's "`version` field" wording; the rest of ADR 0006 stands.

## Consequences

Positive:

- Every persisted value validates, migrates, diffs and round-trips through one code path; JSON and
  MessagePack decode to deep-equal values, so M09 and M10 can pick the binary form without a second
  model.
- A migration that forgets a field fails a test instead of corrupting data.
- Committed files are stable byte for byte: loading and saving an unchanged Level reproduces it.

Negative:

- Every Component or format change needs a version bump, a migration and a fixture.
- Documents cannot hold typed arrays, Maps, Dates or binary blobs; large binary data stays in Assets.
- Canonical key order is alphabetical after the head keys, not schema order, so files read a little
  less naturally than hand-written JSON.

## Alternatives considered

- **Canonical key order from the Component schema.** Needs a registry inside the writer, and a
  code-only field reorder would churn every committed Level.
- **"An absent `componentVersions` entry means version 1."** Once a Component reaches version 2, a
  current-shape document without the entry would be migrated again and silently corrupted.
- **Migrating the merged Prefab and Level result with one version map.** Old-default filling would
  turn an inheriting patch into an explicit override.
- **Integer-keyed MessagePack.** Left to M10 Saves on top of this model.
