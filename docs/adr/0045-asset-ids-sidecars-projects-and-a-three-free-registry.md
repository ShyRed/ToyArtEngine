# 0045. Asset IDs, sidecars, projects and a three-free registry

- Status: Accepted
- Date: 2026-11-28

## Context

AST-01 asks for Asset IDs that survive renames and moves (`asset("mesh.toy-car")`), AST-02 for a
manifest with hashes and dependencies, AST-10 for reference-counted lifetimes and AST-16 for a
dependency graph. Headless tests and tools must run every M04 data path (Levels, Prefabs, the
animator) without three.js, while browsers load glTF with Meshopt, Draco and KTX2 decoders that must
stay out of the entry chunk. Each app in the engine repo also needs one place that says where its
content lives and which Plugins give the content meaning, read alike by the Game, the importer, the
schema and catalog tools and the tests; before M04 each consumer had its own list.

## Decision

- **Asset IDs** are `<prefix>.<kebab-name>` with a prefix fixed per asset type: `mesh.`, `texture.`,
  `level.`, `prefab.`, `anim.` (Animation Graph) and `data.` (other registered documents). `asset(id)`
  validates the form (TAE7002). No Component, document or engine API takes a file path or URL.
- **Data Documents self-identify** (`"id"` inside the file), so moving or editing a JSON file never
  changes its ID.
- **Binary Assets get their ID once.** On first import the importer derives it from the file name
  (`char-windup-toy.glb` → `mesh.char-windup-toy`) and writes it into an auto-created, committed
  **Asset Sidecar** `<file>.asset.json` (`assetSidecar` v1, also holding import settings). From then
  on the sidecar is the source of truth, so the ID survives a rename combined with a content edit; a
  source renamed without its sidecar is re-paired by unchanged SHA-256, otherwise the orphan sidecar
  is TAE7107.
- **Deliberate renames keep old IDs resolvable:** documents list them in `formerIds`, sidecars in
  `aliases`; the manifest maps them to the current ID (TAE7013 deprecation warning) until
  `deno task assets:import --migrate` rewrites the references.
- **One canonical Asset Manifest per content folder** (`assets.manifest.json`, generated, sorted by
  ID): type, file, `sha256-` hash, size, `deps`, `links`, aliases, import settings, source and meta.
  `deps` come from the schema walk (every `format: "assetId"` string field, `$prefab`, `base`, graph
  `model`); **Asset Links** (portal targets, `dependency: false`) are checked but never preloaded.
  Mesh meta carries bounds, triangles, bone names, clip durations and morph names, which is all
  headless animation needs.
- **One Project Definition per app.** `defineProject({ name, projectUrl, contentDir, plugins,
  levelScripts, input, startLevel })` in `<app>/toyart.project.ts` is read by `createGame({ project })`,
  `deno task assets:import`, `deno task schemas`/`catalog` and the headless tests. "Project" keeps its
  CONTEXT.md meaning, declared client-side until M06's server storage.
- **`@toyart/assets` imports only core.** The Resource `assets` hands out ref-counted handles
  (`acquire`/`release`, disposal at the end of the Frame), preloads with progress, documents,
  `dependencies` and `usages`, budgets and change events. Data Documents load through a built-in
  loader; types without a registered loader resolve to their manifest entry (headless: metadata
  only).
- **Render registers the `mesh` and `texture` loaders** after renderer init, through dynamic imports
  of `GLTFLoader`, `MeshoptDecoder`, `DRACOLoader` and `KTX2Loader`. Draco uses three's glTF-only
  decoder through `setDecoderPath(DRACO_GLTF_CONFIG)`, which Vite emits as a lazy hashed asset; no
  option, no `?url` import and no app file is needed.

## Consequences

Positive:

- Renames, moves and content edits never break references; references are readable words.
- Headless Games load Levels, Prefabs and animators from the same files as browsers, without three.js.
- Bundling, preloading and "find usages" (M08) read one graph from the manifest.
- Game Developers write one project file instead of keeping several lists in sync.

Negative:

- Every binary source has a committed sidecar next to it, and renaming a source means renaming both
  files (or relying on the hash re-pairing).
- The manifest must be regenerated (`deno task assets:import`) after adding a binary Asset; documents
  are scanned live in dev, but `assets:check` fails CI until the manifest is committed.
- Asset types are a closed prefix list; a new kind of Asset needs an engine change (or the `data.`
  prefix).

## Alternatives considered

- **Prefix-less IDs derived from file names, documents included.** Renaming and editing a file at
  once would change its ID and break references.
- **Sidecars named `*.meta`.** Git-ignored by the Visual Studio template.
- **Preloading every data Asset at `start()`.** Does not scale to Open World Chunk documents (M13).
- **The full Draco decoder, or a `dracoDecoderPath` option with app-side `?url` imports.** About
  93 kB more wasm, or permanent API plus a file every Game must copy.
