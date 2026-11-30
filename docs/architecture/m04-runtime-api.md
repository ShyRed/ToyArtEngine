# M04 runtime API contract

- Status: accepted for implementation; **binding for M04** (milestone [M04 Assets, Levels and Animation](../roadmap/m04-assets-levels-animation.md)). Where it disagrees with the M01, M02 or M03 contract, this document wins.
- Date: 2026-11-28
- Toolchain: Deno 2.9.5 (TypeScript 6.0.3), three.js 0.187.0, `@dimforge/rapier3d-compat` 0.21.0, `@msgpack/msgpack` 3.1.3, Playwright 1.63.0, Vite 8.3.8, .NET SDK 11.0.100. New pinned npm packages: `@gltf-transform/core|extensions` 4.5.1 (`@gltf-transform/functions` is **not** a dependency: the five geometry transforms used are vendored, §11.3), `meshoptimizer` 1.3.0, `ktx2-encoder` 0.6.0, `ktx-parse` 1.1.0, `draco3dgltf` 1.5.9, `ajv` 8.20.0 (tools and tests only; never imported by `packages/`).

Several engineers implement M04 against this document **in parallel**. It fixes every new exported
name, signature, document format, semantic rule, error code and test location in M04. The M01, M02
and M03 contracts ([m01](m01-runtime-api.md), [m02](m02-runtime-api.md), [m03](m03-runtime-api.md))
stay binding for everything this document does not change; where they disagree, this document wins
for M04, and §19 lists the doc fixes that ship in the same change. Terms follow
[CONTEXT.md](../../CONTEXT.md) exactly; the terms M04 adds are listed in §19.2.

Approach in one paragraph: **the document is the product.** Everything M04 persists (Levels,
Prefabs, the Asset Manifest, Animation Graphs, World dumps) is a **Data Document**: a plain JSON
value with a fixed envelope (`type`, `formatVersion`, optional `$schema`, `id` for Assets) whose body
is described by the same core `Fields` schemas that already drive Components. One schema walk
gives validation, default filling, the canonical JSON writer, the MessagePack codec (the same data
model, byte-deterministic), the generated JSON Schemas under `schemas/`, the dependency graph (every
string field marked `format: "assetId"` is a dependency) and the engine catalog. Entities inside
documents are identified by **Stable IDs** written as `"id"` and referenced by those strings; at
runtime the ID lives in the core `uid` Component and an index Resource. Prefab instances, overrides,
variants and nesting are pure document transforms that flatten to the same Entity list a Level holds,
so a Level, a Prefab, a hot-reload diff, a Save (M10) and a future Open World Chunk (M13) share one
code path. Migrations are ordered pure functions on documents (per format) and on Component data (per
Component version) that declare the leaf paths they move or remove, and a path-based leaf diff proves
no migration drops data silently. The Asset registry sits on top with the smallest API that meets the
exit criteria: three-free, ref-counted handles, loaders plugged in by type, one `defineProject` object
per app shared by the Game, the importer, the catalog and headless tests. Level switches by Asset ID
hold Ticks (core `TimeControl.hold`) while assets load, so the switch Tick never depends on load time.
Skeletal animation is Tick-evaluated data: the authored `animator` Component names a graph, and the
derived visual `animatorPose` Component carries the pose rows that render samples with an
allocation-free, engine-owned pose sampler.

How to read the signatures (same rules as M01–M03):

- Code blocks are the **public contract**. Implementations may add private helpers but must not
  add, rename or change public exports without updating this document.
- "Inside a phase" / "outside a phase" mean what M01 §3 says. "Tick `T`" is `ctx.time.tick`.
- MUST, MUST NOT and "throws/logs TAEnnnn" are binding, and each one has a test (§17).
- Numbers marked **VERIFIED** were measured by the M04 research probes (scratch `m04/probes/`,
  `m04/viteapp/` and `m04/dracocheck/`, outside the repo) on the reference machine (Windows 11, RTX
  5090, Deno 2.9.5 real WebGPU, Vite 8.3.8, Playwright 1.63 with SwiftShader WebGL2). §0.1
  summarizes them. Anything not marked VERIFIED is a design rule that its stream proves with the
  test named next to it.
- Numbers marked **TUNED** are chosen here where `docs/art-style/` gives no value; they live in
  data (graph or prefab JSON) and may change without a contract change.
- JSON examples are complete and valid against the generated schemas unless they say "excerpt".
  They are laid out for reading (small objects on one line, keys in a readable order); committed
  files use the canonical layout of §3.3, which `formatDocument` writes.

## Contents

0. Decisions at a glance (0.1 probe results the design rests on, 0.2 considered and not adopted)
1. Invariants
2. Packages and file layout
3. The document model: envelope, canonical JSON, MessagePack, migrations (`@toyart/assets/documents`)
4. Core additions: Component serialization flags, versions, Stable IDs, the document codec, Tick holds
5. Entity documents, references, serialization purposes and the World dump (`@toyart/world`)
6. Levels: the Level document, loading, scripts, Spawn Points, portals, saving, hot apply
7. Prefabs: instances, overrides, variants, nesting, spawn by name
8. Chunk Keys and Levels as one Chunk
9. JSON Schemas and the engine catalog (`schemas/`)
10. The Asset registry: Asset IDs, sidecars, the manifest, handles, ref counting, progress, placeholders
11. Projects, import tooling and the procedural toy generator
12. Render additions: `model`, glTF render state, skinned and morph meshes, textures, placeholders
13. Animation additions: `animator`, `animatorPose`, Animation Graphs, blending, events, morphs, stepping
14. Engine wiring, projects, options, automation, `toyart` console, exports; sandbox and demo content
15. Errors
16. Usage examples
17. Tests: feature and exit-criterion tables, perf, bundle, allocation, Playwright and CI
18. Implementation streams for parallel work
19. Doc, ADR and config changes shipped with M04; risks
20. Deferred to later milestones

---

## 0. Decisions at a glance

| Topic                                     | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Data Documents                            | One envelope for every persisted JSON value: **`type`** (camelCase format name), **`formatVersion`** (integer ≥ 1, the format's version), optional **`$schema`** (preserved, ignored), and **`id`** (Asset ID) for documents that are Assets. Formats are declared with `defineDocumentFormat({ type, formatVersion, fields, migrations, ... })` in `@toyart/assets` and registered in the Resource `assets` (`assets.formats`). M04 ships `level` (v2), `prefab` (v1), `assetManifest` (v1), `assetSidecar` (v1), `animationGraph` (v1), `worldDump` (v1), `engineCatalog` (v1). ADR 0042 (supersedes ADR 0006's "`version` field" wording; Style Presets keep their `version: 1` field and stay code-imported, ADR 0039).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| One data model, two encodings             | Documents use the JSON data model only: objects, arrays, well-formed strings, finite numbers (safe integers when integral), booleans, `null`. `undefined` keys are dropped; non-finite numbers, lone surrogates, unsafe integers and the keys `__proto__`, `constructor`, `prototype` are TAE7208 errors (D16), and `DocumentLimits` bound size, depth and counts before anything recursive runs. `-0` becomes `0` in authored documents; `save` and `dump` keep it by listing its paths in `negativeZero` (like `nonFinite`). **JSON is canonical** (`formatDocument`: context-free key order, then exactly `JSON.stringify(v, null, 2)` + `"\n"`). **MessagePack is the same value** in a fully specified canonical encoding (§3.3 R2, vectors in `schemas/fixtures/document-binary.json`), so `decodeDocumentBinary(encodeDocumentBinary(d))` deep-equals `JSON.parse(formatDocument(d))` for every valid document (VERIFIED round trip on 200 Entities, −32 % size). Integer-keyed binary Saves are M10's choice on top of this.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Migrations                                | Two levels, both ordered pure functions on JSON values: **document migrations** (`DocumentMigration { from, doc, moves?, removes?, migrate }`, per format) and **Component migrations** (`ComponentMigration { from, doc, moves?, removes?, defaults?, migrate(data, { mode }) }`, `ComponentDefinition.version`, recorded per document in a **required, complete** `componentVersions` map: every Component a document uses has an entry, version 1 included; a missing entry is TAE7201, never "assume 1"). Migrations run on load, before validation, **per document layer before any Prefab merge** (`mode: "full"` for complete entries, `"patch"` for instance, override and variant patches; old defaults are filled declaratively in full mode only). Renames have alias seams: `ComponentOptions.formerNames`, Prefab `renamed`, Asset `formerIds`/`aliases`. A **path-based leaf diff** (`checkNoDroppedLeaves`, core; dev, tests, tools) collects the leaf paths of each step's input (array indices collapsed to `[]`) and requires each one to exist in the output, to be covered by a declared move whose target exists, or to lie under a declared removal (TAE7204). A surviving `0` or `true` elsewhere can therefore never mask a dropped field. A newer `formatVersion` or Component version than the engine knows is TAE7202/TAE7207, never a best-effort load. `deno task assets:import --migrate` rewrites files to the current versions. |
| Level formatVersion                       | **The Level format is at version 2.** Version 1 is defined as the M01–M03 `LevelDefinition` data shape in JSON (`name, doc, perspective, style, styleTransition, entities` as SpawnData). The 1 → 2 migration moves Level-wide values into `settings`, adds `id`, `chunk`, entity `id`s and a complete `componentVersions` (1 for every Component present). The fixture `packages/world/testdata/level-v1.level.json` migrates with zero dropped leaves (exit criterion 2).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Stable IDs (CORE-12)                      | Every Entity entry in a Level or Prefab document has a required **`"id"`**: one kebab segment (`[a-z0-9][a-z0-9-]{0,39}`; `id` is already a reserved Component name since ADR 0024). `/` is reserved for Prefab instance paths (`crate-1/lid`), so authored ids and expanded paths never collide; `:` is reserved for a future document scope (M13 Chunks, M10 multi-Level Saves). Runtime Stable IDs are ≤ 512 chars. Ids are document-local; a removed id may be listed in `retiredIds` so it is never reused. Spawning puts it into the core Component **`uid { value }`**; the core Resource **`stableIds`** (`get(uid)`, `uidOf(entity)`) indexes it through query hooks; a duplicate is TAE1009. Entity references in documents are strings: a Stable ID, a **local id** `"~<n>"` (machine-written only, for Entities without a `uid`, valid inside one document), or `null`. Code-defined Levels (`LevelDefinition.entities`) keep spawning without `uid`, so **no M02 Input Recording hash changes**. ADR 0043.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Serialization flags                       | Core `ComponentOptions` gains **`version`**, **`migrations`**, **`authored`** (default true; false = runtime-derived, never in Level/Prefab documents) and **`persist`** (default true; false = not in Saves). `FieldBase` gains **`runtime`** (field omitted from authored documents; `field.tick()` is runtime by default, authored data never holds absolute Ticks). String fields gain **`format: "assetId" \| "stableId"`**, `assetType` and `dependency` (builders `field.assetId(type)`; `dependency: false` marks a link such as a portal target, which is checked but never preloaded), so no new field kind enters the closed `FieldDef` union. In patch contexts `null` on an `optional` field means "unset". Three serialization purposes: `authored` (documents, compact: fields equal to the default are omitted), `save`, `dump` (all fields). Changing a field default therefore requires a Component version bump whose migration writes the old default (rule R4).                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Entity flags (WLD-15)                     | World Component **`persistence { save, replicate, editorOnly }`** (defaults true, true, false). `editorOnly` Entities stay in the document but are not spawned at runtime; `save: false` Entities are skipped by the `save` purpose; `replicate` is reserved for M09 (carried, not read).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Prefabs (WLD-03)                          | `prefab` documents (v1): `entities[0]` is the root (`"id": "root"`, possibly itself an instance); every other entry reaches the root through `parent`. Reserved entry keys start with `$`, so they can never collide with a Component name (camelCase): **Instance** = an entity entry with `"$prefab": "<Asset ID>"`; its own component keys patch the root, `"$overrides": { "<child path>": { ... } }` patch children, a component value `null` removes that Component; `$children` is reserved (rejected in M04, TAE7201) and every other `$` key is invalid. **Variant** = a Prefab with `"base"`: its entries patch base entries matched by `id`; an added entity says so with `"$add": true` (a patch entry whose id the base lacks, or an `$add` entry whose id the base has, is an error). **Nesting** = instances inside Prefabs, ≤ 8 levels, cycles TAE7403. Precedence (low → high): base → variant chain → enclosing Prefab's overrides → Level instance; every layer is migrated with its own `componentVersions` before merging. Instance children get Stable IDs `<instanceId>/<childPath>`; a missing or failed Prefab spawns a placeholder Entity instead of failing the Level. Spawn by name: `spawnPrefab(world, "prefab.gear", options)`. ADR 0044.                                                                                                                                                                                        |
| Levels (WLD-01/02/14)                     | `level` documents (v2) hold `settings` (Perspective, style, transition, reserved `recipe`), `chunk`, `script` (a registered **Level Script** name), `componentVersions` and `entities`. `game.loadLevel` and `level.request` accept a `LevelDefinition` (code), a `LevelDocument` or an **Asset ID**; by Asset ID the engine preloads every transitive dependency, then switches at a Tick boundary (Ticks hold through `TimeControl.hold` while assets load, so replays stay deterministic). Spawn Points (`spawnPoint { name }`) place every Entity carrying the marker Component **`atSpawnPoint`** (world never reads an input Component); **`levelPortal`** Components (`level` Asset ID link or `codeLevel` name) request a Level with a cut or a Tick-counted fade when an `atSpawnPoint` Entity enters their sensor. `defineLevel`/`LevelDefinition` move to `@toyart/world` with the same signature.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Tick holds (D10)                          | Core **`TimeControl.hold(reason): () => void`** and `holds: readonly string[]`. Holds stack, are separate from `pause()`, stop Tick accumulation while Frames keep running, clear the accumulator on the last release (no catch-up burst), and `step()` ignores them. LevelControl holds from the end of the fade-out until the switch whenever the requested Level is not resolved yet. Headless `game.step()` throws TAE7305 at a held Level boundary; the new `game.stepAsync(n)` awaits the load and runs exactly `n` Ticks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Level save and hot apply                  | `levelDocumentFromWorld(world, { base, removeMissing? })` **merges the live World onto `base`**: base entries without a live Entity (editor-only, failed Prefab, despawned by gameplay) are kept verbatim unless `removeMissing`; instance entries keep every patch key they had (rewritten with the live value even when it equals the Prefab's) plus new diffs; so load → save reproduces the file's canonical form. Hot reload re-resolves the changed document and applies the **document diff by Stable ID** at a Tick boundary: changed Components are replaced, new IDs spawn, vanished IDs despawn, untouched Components keep their runtime state, and Entities with `atSpawnPoint` always keep their runtime `transform` (their authored position is only the fallback when no Spawn Point exists).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Chunk Keys (WLD-08/12)                    | `ChunkKey { x, z }` integers, `CHUNK_SIZE_M = 64`, `chunkKeyOf(p) = (⌊x/64⌋, ⌊z/64⌋)` with `-0 → 0` (exact for every finite float64, since division by 64 is exact). Playable range \|x\|, \|z\| < 2^25 Chunks (±2.1e9 m, TAE7501 outside). `chunkKeyId` packs a key into one safe integer, `(x + 2^25)·2^26 + (z + 2^25)`, shared with C#. Chunk Content positions are absolute World Positions. ADR 0048.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| JSON Schemas (DEV-15)                     | Generated from the registry by `tools/schemas.ts` (run by `deno task codegen`, checked by `codegen:check`) into **`schemas/`**: `level`, `prefab`, `asset-manifest`, `asset-sidecar`, `animation-graph`, `world-dump`, `style-preset` (moved from `packages/style/presets/`), one `components/<name>.schema.json` per engine Component, `engine-catalog.json`, and the hand-written vectors `fixtures/chunk-keys.json` and `fixtures/document-binary.json`. Every project gets self-contained `<contentDir>/schemas/{level,prefab}.schema.json` that include its own Components (Component schemas inlined under `$defs`, so they stay valid outside the repo). Core gains `fieldsJsonSchema` (generalized from `tools/style_schema.ts`, with `vec2/vec3/quat/entity/tick` rules). Recipe schema waits for M11. ADR 0049.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Engine catalog (DEV-14)                   | `deno task catalog` writes **`schemas/engine-catalog.json`** (an `engineCatalog` document): Plugins, Components (flags, version, schema), Systems (phase, order), Resources, events, Behaviors, Generators, default Actions, document formats, asset types, error codes. Committed and checked by `codegen:check`, so agents read it without running anything.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Asset IDs (AST-01)                        | `<prefix>.<kebab-name>`, prefix fixed per asset type: `mesh.`, `texture.`, `level.`, `prefab.`, `anim.` (Animation Graph), `data.` (other registered documents). Data Documents **self-identify** (`"id"` inside the file), so moving or editing a JSON file never changes its ID. Binary Assets get their ID **once**: on first import the importer derives it from the file name (`char-windup-toy.glb` → `mesh.char-windup-toy`) and writes it into an auto-created, committed sidecar **`<file>.asset.json`** (`assetSidecar` v1, which also holds import settings). From then on the sidecar is the source of truth, so the ID survives a rename combined with a content edit (rename both files); a source renamed without its sidecar is re-paired by unchanged SHA-256, otherwise the orphan sidecar is TAE7107. A deliberate rename keeps the old ID resolvable: documents list it in `formerIds`, sidecars in `aliases`; the manifest maps aliases to the current ID (TAE7013 deprecation warning) until `--migrate` rewrites the references. `asset(id)` validates the format (TAE7002). ADR 0045.                                                                                                                                                                                                                                                                                                                                                   |
| Asset Manifest (AST-02/16)                | One `assets.manifest.json` per content root, generated by `deno task assets:import`, sorted by ID: per Asset `type, file, hash ("sha256-<hex>"), size, deps, links, aliases, import, source, meta`. `deps` comes from the schema walk (every `assetId` string with `dependency` not false, every `$prefab` key, every Prefab `base`, every graph `model`); `links` holds the non-preloaded references (portal targets). So `assets.dependencies(id, { transitive: true })` and `assets.usages(id)` answer bundling, preloading and "find usages". Mesh `meta` carries bounds, triangles, bone names, **clip durations** and morph names, which is all headless animation needs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Asset registry (AST-01/03/04/07/10/12/13) | `@toyart/assets` imports only core (three-free; layering test). Resource **`assets`**: `acquire(id) → AssetHandle` (ref counted; `release()`), `preload(ids, { onProgress }) → AssetGroup`, `document(id)`, `dependencies`, `usages`, `registerLoader`, `stats` (bytes per category, budget warnings TAE7008), `onChange` (hot reload). Data Documents load through a built-in loader (parse → migrate → validate → deep-freeze). Types without a registered loader resolve to their manifest entry (headless: metadata only). **Render registers the `mesh` and `texture` loaders** (lazy `GLTFLoader` + `MeshoptDecoder` + `DRACOLoader` + `KTX2Loader` with `detectSupport` after renderer init). Draco uses three's glTF-only decoder through `setDecoderPath(DRACO_GLTF_CONFIG)` (exported by three 0.187's `DRACOLoader.js`, built with `new URL(…, import.meta.url)`, so Vite emits it as a lazy hashed asset; 192.4 kB wasm, fetched only when a Draco GLB loads). No option, no app wiring, no `?url` import anywhere.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Missing assets (AST-13/14)                | A `model` whose Asset is unknown or failed renders the **checker toy block** (rounded box, `placeholder` toy graph kind: 0.25 m checker of `cream` and `hazard`) at the manifest bounds (0.6 m cube when unknown) and logs **TAE7004** once per Entity naming the Asset ID, the Entity id and its Stable ID. While an Asset is still `loading` nothing is drawn but the blob shadow, sized from the manifest bounds, so ground contact is right before the mesh arrives (`renderInfo().models.loading`). FBX, OBJ, DAE, 3DS, BLEND, MAX, STL, PLY and USD are rejected at import and at registration with TAE7010 and step-by-step glTF conversion text. The beep waits for audio (M14).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Import pipeline (AST-08)                  | **WASM through Deno, no native binaries** (ADR 0046): `@gltf-transform/core` and `@gltf-transform/extensions` 4.5.1 + `meshoptimizer` 1.3.0 (`dedup → prune → meshopt`; `meshopt` runs `reorder` and `quantize` itself; the five transforms are **vendored** under `tools/assets/vendor/gltf_transform/` with MIT attribution, because `@gltf-transform/functions` imports `ndarray-pixels`, whose Deno/Node build imports the native `sharp` at module load and fails without `--allow-ffi`), `ktx2-encoder` 0.6.0 (ETC1S q128 + mips for color, UASTC + zstd for normal/data, per-slot color space, encoder stdout silenced), `draco3dgltf` for Draco sources, SHA-256 via `crypto.subtle`. Every importer module loads under the exact task permissions (`--allow-read --allow-write --allow-env`, no `--allow-ffi`; `import_permissions_test.ts`). Outputs are committed under `content/imported/`; a second run changes no byte (exit criterion 5, `--check` in CI). Asset-authoring rules are enforced (bones, influences, clip names, interpolation, materials). Thumbnails and audio loudness are deferred (§20).                                                                                                                                                                                                                                                                                                                                       |
| Procedural toys                           | The skinned wind-up toys are **generated by an in-repo deterministic script** (`tools/assets/toys/`, `deno task assets:generate`) into committed source GLBs (`content/source/*.glb`), then imported like any artist file: lathe-profile body, kebab bone names (`root`, `hips`, `head`, `key`, `foot-l`, `foot-r`, mouse extras `ear-l/r`, `tail-1/2`), clips at 30 fps in the asset-authoring names, morph targets `squash` and `eyes-closed`, materials tagged `extras.toyart.family`/`color`. No third-party assets.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| glTF render state (REN-28)                | New visual render Component **`model { asset, texture?, family?, color?, offset, castShadow, receiveShadow, layer }`** (`mesh` keeps its M02 schema). One `SkeletonUtils.clone` per Entity; imported materials become toy materials keyed by the importer's family and color (manifest `meta.materials`), plus an optional base-color map (`solidTextured` kind, key part `map`). Every model geometry carries `outlineNormal` and **`toyBindPosition`** (bind-pose position in meters, computed at the rest pose through the skin for skinned meshes, mapped into the model's unit box) so detail patterns and gradients do not swim on skinned or quantized meshes (VERIFIED: `positionLocal`, which the M03 graphs read, is skinned and swims; `positionGeometry` is in quantized units). Morph attributes, which the importer quantizes into interleaved normalized `Int16Array`s that three 0.187's WebGPU morph path ignores, are de-interleaved once per Asset by the loader (VERIFIED: morphing then works). Hulls of skinned meshes are `SkinnedMesh`es bound to the same skeleton and morph arrays, offset along the skinned smooth normal (VERIFIED 0 gaps under 90° head rotation). `addOutlineNormals` reads through `getX/Y/Z` (fixes interleaved/normalized attributes).                                                                                                                                                                         |
| Animator (ANI-04)                         | Two visual Components. **`animator { graph, speed, steppingFps, holdTransform, params }`** is purely authored (no runtime fields). **`animatorPose`** is derived (`authored: false`, `persist: false`, added and removed with `animator` by a query hook, like `feelPose`) and holds the live state: `params`, `layers`, `poses`, `morphs`, blink and step Ticks. The `authored` purpose reads `animator` and the render snapshot reads `animatorPose`, one well-defined Component each. System **`animation.animator`** (postTick, after `animation.tweens`, before `animation.feel`) advances state machines, blend weights and normalized phase per Tick from manifest clip durations only (headless, deterministic, allocation-free); it writes a flat list of **pose rows** `{ clip, time, weight, layer }` into `animatorPose.poses`. Render's **`render.skinning`** (preRender) samples the GLB's tracks with an engine-owned, allocation-free sampler (LINEAR/STEP; cubic splines rejected at import) and interpolates row times by the Frame alpha. No `AnimationMixer` (VERIFIED: 215–680 B per update). ADR 0047.                                                                                                                                                                                                                                                                                                                                    |
| Animation Graphs (ANI-05/06/13)           | `animationGraph` documents (`anim.*`): `params` (sourced from Component values on the same Entity, e.g. `characterState.velocity` measured `lengthXZ`, or set by code; numbers, booleans, triggers), `layers` (override or additive, bone `mask`, `weight`), states (`clip` or `blend1d`/`blend2d`; 2D weights are **freeform-cartesian gradient bands**; any blend point may set **`nativeSpeed`**, so it plays at `speed / nativeSpeed` clamped to 0.5–1.6, which limits foot sliding in the idle/walk/run blend), ordered `transitions` (`when` conditions, `atEnd`, `fadeS`; `from: "*"` matches every state but the target, so it suits trigger conditions only), clip `events` (time in s → typed event **`animationEvent`**, from the dominant clip of a state), procedural `blink` on a morph target. Crossfades use core's `easeInOutSine`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Stop-motion (ANI-08)                      | `AnimationFeel.steppingFps` (additive, 0 in both shipped presets) and `animator.steppingFps` (0 = follow the preset). A stepped Entity's pose rows and its `feelPose` snapshot change only when `⌊tickTime · fps⌋` changes, and render does not interpolate them; its `transform` **keeps interpolating** (so camera follow never judders) unless the opt-in `animator.holdTransform` is true. Stepping is visual only: simulation and the State Hash are unchanged. The demo's wind-up mice run "on twos" (12 fps).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Feel interplay                            | `animation.feel` **skips the `toyLocomotion` layer** on every Entity that has an `animator` and logs TAE5011 once per Entity, so a hop can never double the walk cycle. `squash`, `lean`, `jiggle`, `idleMotion` and `followThrough` compose on the model root as for `mesh`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Hot reload (AST-09)                       | Vite plugin **`toyartContentPlugin({ root })`** (`@toyart/assets/vite`, never in a browser bundle) serves `/content/**`, merges live-scanned documents into the dev manifest (documents need no import run in dev), watches the content root and sends one custom HMR event **`toyart:content-changed`** (VERIFIED 3–11 ms, no page reload). Documents are re-applied by Stable ID (above); meshes and textures reload in place (handle `version` bump, render swaps objects). Target: on screen < 1 s after the save (exit criterion 6, e2e).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Console and dumps (DEV-09/16)             | `window.toyart` is the same object as `window.__toyart` (same dev/automation gating; stripped from production and checked by `check:bundle`). Additive automation members: `inspect(entityOrUid)`, `query(...components)`, `dumpWorld(options?)`, `assets()`, `loadLevel(levelId)`, `level()`, `lastHotReload()`. `game.dumpWorld()` returns a `worldDump` document. In the `dump` purpose only, non-finite numbers are written as the strings `"NaN"`, `"Infinity"`, `"-Infinity"` (listed in `nonFinite`) instead of throwing TAE7208, so a bug report captures the broken state; `authored` and `save` keep the error.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Projects                                  | Each app hosts one Project and declares it in one **`toyart.project.ts`** exporting a **Project Definition**: `defineProject({ name, projectUrl, contentDir, plugins, levelScripts, input, startLevel })`. `createGame({ project })`, `deno task assets:import`, `deno task schemas`/`catalog` and the headless tests all read that one object (it replaces a tool-side list of content roots). "Project" keeps its CONTEXT.md meaning (the editable content of a Game), widened to content declared client-side before M06's server storage.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Layering                                  | `assets → core`; `world → core, assets, style` (physics and render reached by Resource name, as `level.ts` does today); `animation → core, style, assets`; `render → core, style, procgen, assets`. Engine's static graph stays free of three.js, Rapier and the import tooling.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Errors                                    | TAE7000–7899 split by second digit: **70xx** registry and loading, **71xx** import tool, **72xx** documents, codec and migrations, **73xx** Levels, **74xx** Prefabs, **75xx** Chunk Keys. Core TAE1009–1011 (TAE1004/1005 texts widened), animation TAE5006–5012, render TAE2015, engine TAE9011–9012; engine TAE9007 and TAE9010 are retired in favor of world TAE7309/TAE7310 (LevelControl moves to world). §15.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| CI                                        | One new e2e shard **`assets`** (`assets.e2e.ts`: Vite dev server, 480×270, `low`, skinned + Draco + KTX2 + placeholder + lease-leak reload + hot reload; ≈ 85 s). `rest` skips `assets`; `demo.e2e.ts` stays in `rest` with two cheap added assertions. No new visual baseline. The `deno` job adds `assets:check` and `assets:generate --check` (≈ 15 s). Every CI job gets `timeout-minutes: 10`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Not adopted                               | §0.2 lists every alternative considered and why it is out, so nobody re-opens it in M04.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

### 0.1 Probe results the design rests on

| Finding (VERIFIED)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Consequence in this contract                                                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@gltf-transform/functions` 4.5.1 imports `ndarray-pixels` at module top; its Node/Deno build (5.2.0) imports `sharp` at module top. Under `--allow-read --allow-write --allow-env` (and `deno task test`) the import throws ("Requires ffi access"); earlier probes ran with `-A` and hid it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | The five geometry transforms are vendored without `ndarray-pixels` (§11.3); `@gltf-transform/functions` is not a dependency; `import_permissions_test.ts` loads every importer module under the task permissions (§17.7).      |
| `GLTFLoader` (imports `three`) and `three/webgpu` share the same core classes; no Vite alias needed, bundle bytes identical.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Render imports addons through one dynamic `load_gltf_addons.ts` (§12.2).                                                                                                                                                       |
| Headless `GLTFLoader.parseAsync` + `MeshoptDecoder` works in Deno (5–7 ms); `DRACOLoader`/`KTX2Loader` need classic Workers, which Deno lacks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Headless tests use Meshopt GLBs; Draco and KTX2 are covered by the `assets` e2e shard (§17.4). Headless never needs glTF at all for animation (manifest meta).                                                                 |
| Vite rewrites the loaders' `new URL(...wasm)` defaults into hashed lazy assets. Draco's default is the full decoder (285.7 kB wasm); three 0.187's `DRACOLoader.js` also exports `DRACO_GLTF_CONFIG`, a `{ js, wasm }` pair for the glTF-only decoder built with `new URL(…, import.meta.url)`. With `setDecoderPath(DRACO_GLTF_CONFIG)` behind two dynamic imports, Vite 8.3.8 dev and build + preview fetched only the glTF wrapper and `draco_decoder-*.wasm` (192.42 kB), no page reload; the default KTX2 transcoder URL also worked in both modes.                                                                                                                                                                                                                                                                                        | `load_gltf_addons.ts` calls `setDecoderPath(DRACO_GLTF_CONFIG)`; no option, no `?url` import, no app file (§12.2); `check:bundle` counts reachable chunks, not files present in `dist/` (§17.5).                               |
| Lazy chunk sizes: GLTFLoader 13.7 kB gz, KTX2Loader 24.3 kB gz, DRACOLoader 3.0 kB gz, meshopt decoder 7.3 kB gz, Basis transcoder wasm 249 kB gz.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | None of them is in the entry chunk; they load on the first `mesh`/`texture` acquire (§17.5).                                                                                                                                   |
| `KTX2Loader.detectSupport(renderer)` after `init()`; SwiftShader WebGL2 transcodes UASTC → ASTC, ETC1S → ETC2; Edge WebGPU → BC7. Color space comes from the KTX2 DFD.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Render's texture loader is registered after renderer init; the manifest's `meta.colorSpace` must agree with the DFD (import test).                                                                                             |
| Node materials skin and morph in `setupPosition`; the toy uber-material, `MeshToonNodeMaterial` and custom `positionNode`/`vertexNode` follow bones. `positionLocal` (what the M03 graphs read, `toy_material.ts`) is skinned in the fragment stage; `positionGeometry` is in quantized units after `quantize()`. Morphing is VERIFIED on **raw** GLBs only: after the importer recipe, morph attributes are interleaved normalized `Int16Array`s (Meshopt `level: "medium"` quantizes morph targets too) and three 0.187's WebGPU morph path ignores them (2802 px coverage at squash 0 and 1, plain `Mesh` too); copying them into non-interleaved attributes of the same type and `normalized` flag restores morphing (2802 → 2604 px). A hull sharing un-converted morph arrays deforms while its source does not (158 gap px at squash 1). | Toy materials work on skinned meshes unchanged; detail and gradient read `toyBindPosition` (§12.4); the `mesh` loader de-interleaves every morph attribute once per Asset and hulls share the converted arrays (§12.2, §12.5). |
| Hull variants: plain `Mesh` hull = wrong; `SkinnedMesh` hull with unskinned `outlineNormal` = 4 gaps at 90° head rotation; `SkinnedMesh` hull whose `normal` is the smooth normal (skinned through `normalLocal`) = 0 gaps.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Skinned hull recipe of §12.5.                                                                                                                                                                                                  |
| `addOutlineNormals` reads `.array` directly: wrong for interleaved stride-4/11 and normalized Int16 attributes produced by Meshopt/quantize.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Fixed to `getX/Y/Z` in M04 (stream E), with a test on a quantized fixture.                                                                                                                                                     |
| `AnimationMixer.update` allocates ≈ 215 B (1 action) to ≈ 680 B (3 blended) per update; `syncWith` copies absolute time, not phase.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Engine-owned sampler and normalized phase sync (§13.4, §12.6).                                                                                                                                                                 |
| gltf-transform + meshoptimizer output is byte-identical across processes (Windows only so far; Linux unproven, §19.3); `quantize()` keeps skins by folding dequantization into the **inverse bind matrices** (the skinned node stays identity, so `getX/Y/Z` + node transform gives quantized-volume units, not meters); `meshopt()` already runs `reorder({ target: "size" })` and `quantize()` with the defaults 14/10/12/8, so an explicit reorder + quantize before it quantizes twice (36,900 B, 0.128 mm bind error) where `dedup, prune, meshopt` gives 36,480 B, 0.085 mm. Toy: 55,136 B raw → 19,516 B Meshopt; Draco 28,844 B and no animation compression.                                                                                                                                                                           | Importer recipe of §11.3 (no explicit reorder/quantize); Meshopt is the only emitted compression; `toyBindPosition` goes through the skin (§12.4).                                                                             |
| `ktx2-encoder` 0.6.0 works in Deno with our `decodePng`; deterministic across processes; prints encoder logs to stdout on every call. ETC1S 256² 160 ms; first call 363 ms (WASM init).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Importer silences stdout, decodes PNG with `tools/visual/png_decode.ts` (8-bit RGB/RGBA, non-interlaced; others are TAE7102 with a fix).                                                                                       |
| MessagePack (`@msgpack/msgpack` 3.1.3): `sortKeys` gives byte determinism; `-0 → 0`; `undefined → null` unless `ignoreUndefined`; typed arrays lose their type; NaN round-trips but JSON cannot carry it; lone surrogates in longer strings become U+FFFD while JSON keeps them; a `__proto__` key makes `decode` throw; `2^60` decodes to an imprecise number without error.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | §3.3 normalization rules (well-formed strings, banned keys, safe integers, D16); documents never hold typed arrays, Maps or Dates.                                                                                             |
| Vite 8 `server.watcher` + `server.ws.send({ type: "custom" })` + `handleHotUpdate → []`: 3–11 ms write-to-callback, one event per atomic save, no page reload; Windows paths arrive with backslashes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `toyartContentPlugin` (§10.9).                                                                                                                                                                                                 |
| `ajv` 8.20.0 `dist/2020` compiles the style-preset schema in 84 ms in Deno.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Schema tests validate every committed document with ajv (§17).                                                                                                                                                                 |
| `@gltf-transform/core` and `@gltf-transform/extensions` 4.5.1 import neither `ndarray-pixels` nor `sharp` (grep of their `dist/`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | The vendored transforms import only these two packages; a scan test forbids `@gltf-transform/functions`, `ndarray-pixels` and `sharp` under `tools/` and `packages/` (§17.7); `sharp` leaves `deno.lock`.                      |

### 0.2 Considered and not adopted

Recorded so nobody re-opens these in M04. "Later" items have their seam in §20.

| Alternative                                                                                    | Why it is out                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| gltfpack WASM as the primary mesh encoder                                                      | The asset-authoring brief recommends gltf-transform because gltfpack renames nodes and morph-weight channels; `-ke` (keep extras) is unverified; gltfpack moves dequantization into node transforms and resamples animations; and describing its output would need a custom GLB reader for files we did not inspect. |
| Gameplay Systems reading `animationEvent`                                                      | Events come from the visual, unhashed animator, whose output depends on stepping and (ANI-15) animation LOD. Gameplay reading them would break ADR 0040/U5 and let replays diverge without the State Hash noticing. Gameplay timing uses Tick timers.                                                                |
| Switching a Level "at the next Tick boundary after the preload resolves" without holding Ticks | The switch Tick would depend on network and decode timing, which breaks Input Recording determinism (D10). Ticks hold instead (§4.6, §6.6).                                                                                                                                                                          |
| `packChunkKey = (x + 2^26)·2^27 + (z + 2^26)` with limit 2^26                                  | The result reaches 2^54, beyond `Number.MAX_SAFE_INTEGER`. The 2^25 / 2^26 packing of §8 stays.                                                                                                                                                                                                                      |
| String `chunkKeyId` `"x,z"` as the Map key; `chunkNeighborhood` returning new arrays           | Both allocate on what becomes a hot path in M13. The packed safe integer and the `out` parameters stay; `chunkKeyToString` exists for logs and documents only.                                                                                                                                                       |
| Prefix-less Asset IDs derived from file names, data documents included                         | Renaming and editing a Level or Prefab file at once would change its ID and break references, and the scheme diverges from the `asset("mesh.toy-car")` form of features.md. Data Documents carry their own ID.                                                                                                       |
| Preloading every data asset at `start()`                                                       | Does not scale to Open World Chunk documents (M13). Documents load by dependency closure, with the Tick hold.                                                                                                                                                                                                        |
| Treating three's `KeyframeTrack.createInterpolant()` as allocation-free                        | Not verified. The engine-owned LINEAR/STEP sampler stays; cubic splines are rejected at import.                                                                                                                                                                                                                      |
| Never quantizing `POSITION`                                                                    | Size and decode impact are unmeasured, and `toyBindPosition` (§12.4) already cancels quantized units. A later change may make it a TUNED importer setting after measuring.                                                                                                                                           |
| `fast-png@8.0.0` for palette, grey and 16-bit PNGs                                             | Untested here. The verified `tools/visual/png_decode.ts` stays; other PNG variants fail with TAE7102 and a re-export fix.                                                                                                                                                                                            |
| Loading glTF base-color maps without drawing them                                              | Costs GPU memory and load time for no output. Maps are drawn (`solidTextured` kind, §12.3).                                                                                                                                                                                                                          |
| Image Paper Cutouts with alpha tracing, `aoVertex`, bone springs, a `stopMotion` Style Layer   | Not in M04's Scope table; they add streams and risk. Deferred (§20).                                                                                                                                                                                                                                                 |
| A new visual baseline case `assetsDemo-low`                                                    | Adds time to the visual shards and creates baselines that churn while the skinned look settles. The `assets` shard's functional checks plus the program budget suffice in M04.                                                                                                                                       |
| The full Draco decoder; a public `dracoDecoderPath` option with app-side `?url` imports        | The full decoder is about 93 kB more wasm. An option plus a file every Game copies is permanent API for something render can do alone with three's `DRACO_GLTF_CONFIG` (§0.1).                                                                                                                                       |
| `@gltf-transform/functions` as a dependency (with `--allow-ffi`, or a texture-function scan)   | Its module graph loads the native `sharp` at import time (§0.1); `--allow-ffi` would widen `deno task test` and break ADR 0046's "no native binaries". The five geometry transforms are vendored instead.                                                                                                            |
| A separate `components: {}` object per entity entry                                            | The flat SpawnData shape stays (M01).                                                                                                                                                                                                                                                                                |
| Auto-generated Stable IDs for Level entities without `id`                                      | Ids are required instead (TAE7301), so references and saves are stable.                                                                                                                                                                                                                                              |
| `AnimationMixer` per Entity; parsing glTF animations headless                                  | `AnimationMixer` allocates 215–680 B per update (VERIFIED); the manifest carries clip metadata for headless animation.                                                                                                                                                                                               |
| Draco output from the importer                                                                 | Meshopt is smaller and compresses animation (VERIFIED). Draco sources are decoded and re-encoded with Meshopt, or kept with `compression: "keep"`.                                                                                                                                                                   |
| `sharp` or native `basisu`/`gltfpack` binaries                                                 | Native, platform-specific binaries (ADR 0046).                                                                                                                                                                                                                                                                       |
| JPG/WebP decoding in the importer                                                              | Pass-through with a warning (TAE7106); conversion is later work (§20).                                                                                                                                                                                                                                               |
| Integer-keyed MessagePack documents; per-field `replicate` flags                               | M10 and M09 decide them on top of §3.3.                                                                                                                                                                                                                                                                              |
| "Absent `componentVersions` entry = version 1"                                                 | Once a Component reaches version 2, a current-shape document without the entry would be migrated again and silently corrupted. The map is required and complete instead (§4.1 R5).                                                                                                                                   |
| Migrating the merged Prefab/Level result with one version map                                  | Each layer has its own `componentVersions`; old-default filling must not turn an inheriting patch into an explicit override. Layers migrate separately, before merging (§4.1, §7.2).                                                                                                                                 |
| Canonical key order from the Component schema                                                  | Needs a registry inside `formatDocument`, and a code-only field reorder would churn every committed Level. Keys sort by UTF-16 code unit after fixed head keys (§3.3).                                                                                                                                               |
| `hashWorld` treating `-0` as `0`                                                               | A State Hash change for every Game plus an ADR, and `-0` still changes `atan2`/`1/x` after a load. `save`/`dump` keep `-0` through `negativeZero` instead (§3.3).                                                                                                                                                    |
| A C# test of the document MessagePack vectors in M04                                           | No C# code reads documents before M06. The committed vectors are the cross-language contract; M06's C# reader must pass them (§20).                                                                                                                                                                                  |
| Sidecars named `*.meta`                                                                        | Git-ignored by the Visual Studio template; the name is `<file>.asset.json`.                                                                                                                                                                                                                                          |
| Reserved Component names `prefab` and `overrides`                                              | Entry keys `$prefab` and `$overrides` cannot collide with any Component name, so no Component name is taken.                                                                                                                                                                                                         |

---

## 1. Invariants

M01's invariants 1–9, M02's P1–P10 and M03's U1–U12 still hold. M04 adds these, each enforced by
the test in brackets (§17).

- **D1. One data model.** Every Data Document is a JSON value (no `undefined`, typed arrays, Maps,
  Dates, `-0`, unsafe integers, lone surrogates or non-finite numbers after normalization; a
  `worldDump` written with the `dump` purpose spells non-finite numbers as the strings `"NaN"`,
  `"Infinity"`, `"-Infinity"`, and `save`/`dump` record the paths of `-0` values in `negativeZero`,
  §5.5). JSON and MessagePack encodings of a document decode to deep-equal values, and the
  MessagePack bytes match the committed vectors. [`assets/src/documents/binary_document_test.ts`
  (property test over every committed document and 200 generated Entities, `document-binary.json`
  vectors); `world/src/entities/serialization_purposes_test.ts`]
- **D2. Documents are validated before they are used.** Loading a document runs envelope check →
  migrations → schema validation (reporting every problem at once, ADR 0027) → deep-freeze; nothing
  half-valid reaches the World. Unknown keys are errors (TAE7201), never silently ignored, except
  `$schema`. [`assets/src/documents/document_format_test.ts`; `world/src/level/level_format_test.ts`]
- **D3. Migrations never drop data silently.** Every leaf path of a migration step's input (array
  indices collapsed to `[]`) exists in its output, is covered by one of the step's declared `moves`
  whose target path exists in the output, or lies under one of its declared `removes`; the check runs
  in tests, tools and dev builds (`checkLeaves` option). [`core/src/ecs/leaf_paths_test.ts`;
  `assets/src/documents/migrate_document_test.ts`; `world/src/level/level_v1_to_v2_test.ts` (exit
  criterion 2)]
- **D4. Canonical writing is stable.** `formatDocument(parse(formatDocument(d))) === formatDocument(d)`
  byte for byte, and saving a loaded Level reproduces its file's canonical form when nothing changed
  (editor-only, despawned and failed-Prefab entries and pinned instance patches included, §6.8).
  [`assets/src/documents/canonical_json_test.ts`; `world/src/level/save_level_test.ts`]
- **D5. Stable IDs are unique and never reused for another meaning.** At most one live Entity per
  Stable ID (TAE1009); authored ids are single segments, so they never collide with instance paths;
  an id listed in a document's `retiredIds` cannot name an entry again (TAE7201); a document's
  references resolve inside that document plus the live World (absolute IDs; Saves and dumps) or
  fail with TAE7206 listing every unresolved path. [`core/src/ecs/stable_ids_test.ts`;
  `world/src/entities/spawn_entity_documents_test.ts`; `world/src/level/level_format_test.ts`]
- **D6. Code Levels hash as before.** Entities spawned from `LevelDefinition.entities`, Plugin setup
  or Systems get no `uid`, `prefabInstance` or `persistence` unless the code adds them; the M02 Input
  Recordings pass without regeneration. [`apps/sandbox/src/replay_test.ts` unchanged]
- **D7. Authored documents never hold runtime state.** The `authored` purpose omits Components with
  `authored: false`, fields with `runtime: true` (every `tick` field) and the `uid` Component (written
  as `id`). [`world/src/entities/serialization_purposes_test.ts`; a registry scan test asserts every
  built-in Component's flags match the table in §4.4]
- **D8. Assets are referenced by Asset ID only.** No Component, document or engine API takes a file
  path or URL for an Asset; the manifest is the only place file names appear.
  [`assets/src/asset_id_test.ts`; schema scan (`engine/src/asset_fields_scan_test.ts`): every field whose doc mentions an Asset uses
  `field.assetId` (a link that must not be preloaded, such as `levelPortal.level`, says
  `dependency: false`; `levelPortal.codeLevel` names a code Level and its doc says so without the
  word "Asset"); `tools/assets/import_documents_test.ts`]
- **D9. The registry is three-free.** `@toyart/assets` imports only core; three.js loaders are
  registered by render through dynamic imports; headless Games run every M04 data path (Levels,
  Prefabs, animator, dumps) without three.js. [`engine/src/layering_test.ts`;
  `apps/sandbox/src/assets_demo_test.ts` (headless)]
- **D10. Level switches are Tick-deterministic.** A Level switch happens at a Tick boundary whose Tick
  number does not depend on asset load time: from the end of the fade-out until the switch, Ticks are
  held through `TimeControl.hold` (browser loop) or `game.step()` refuses to run (TAE7305; use
  `game.stepAsync`). [`core/src/loop/time_hold_test.ts`; `world/src/level/level_control_test.ts`;
  `engine/src/level_by_id_test.ts` (the switch Tick is equal with a 0 ms and a 300 ms artificial
  load delay)]
- **D11. Animation is Tick data; render only samples.** `animatorPose` (live params, states, phases,
  weights, pose rows, procedural morph weights) and `animationEvent` change only in
  `animation.animator` (postTick) from Component data and Tick time; render reads `animatorPose` and
  never writes Component data. `animator` itself holds authored data only. No gameplay Tick System
  reads `animator`, `animatorPose` or `animationEvent` (visual, U5). Stop-motion stepping changes only
  what render shows. [`animation/src/animator/animator_system_test.ts` (two Games, same inputs →
  equal `hashWorld(world, { components: ["animator", "animatorPose"] })` per Tick);
  `engine/src/visual_reads_test.ts` (extended list)]
- **D12. Placeholders are visible and loud.** A `model` whose Asset cannot be drawn always renders the
  checker toy block and logs TAE7004 once per Entity with the Asset ID and the Entity; a `model`
  whose Asset is still loading draws its blob shadow from the manifest bounds.
  [`render/src/backend/models/model_sync_test.ts`; `assets.e2e.ts` (exit criterion 4)]
- **D13. Imports are reproducible.** Running `deno task assets:import` twice changes no byte (the
  first run also writes the sidecars, the second writes nothing); `--check` re-encodes in memory and
  fails on any difference; it also resolves every Level and Prefab of the project, so a broken
  cross-document reference fails CI, not the running Game. [`tools/assets/import_test.ts` (exit
  criterion 5); `tools/assets/import_documents_test.ts`; CI `assets:check` on Linux]
- **D14. Hot paths allocate nothing.** `animation.animator`, `render.skinning` pose sampling,
  `stableIds.get`, `chunkKeyOf(p, out)` and `chunkNeighborhood(c, r, out)` allocate nothing per
  Tick/Frame in steady state. [`deno task test:alloc` gates, §17.6]
- **D15. Production builds carry no dev content machinery.** No hot channel, no `window.toyart`, no
  importer, no `source/` content in `dist/`; every file the shipped manifest lists exists in `dist/`
  with its SHA-256. [`apps/sandbox/check_production_bundle.ts` additions, §17.5]
- **D16. Untrusted documents cannot reach prototypes or exhaust memory.** `normalizeDocumentValue`
  runs before any migration, merge or lookup and rejects the object keys `__proto__`,
  `constructor` and `prototype` anywhere (record keys, `$overrides` paths, manifest `assets` keys,
  graph `params`/`states` included; TAE7208 with the path). Every lookup by a name taken from data
  uses `Object.hasOwn`, never `in` or bare indexing; core `mergeObject`, `mergeFieldValue` and
  `createFieldValue` are fixed the same way, and core names (Components, Resources, events,
  fields) reject those three words (TAE1004). `DocumentLimits` (§3.3) are checked before parsing
  recursion and during Prefab expansion. [`core/src/ecs/proto_safety_test.ts` and
  `world/src/level/hostile_documents_test.ts`, both of which also spawn
  `deno run --unstable-unsafe-proto` (browser `__proto__` semantics) on a probe and assert
  `Object.prototype` is unchanged after loading a hostile Level that targets every record field
  and `settings.style.overrides.materials`; `assets/src/documents/document_limits_test.ts`;
  `assets.e2e.ts` step 5]

---
## 2. Packages and file layout

```text
core  <-  style  <-  render  ->  procgen -> core
  ^          ^         |
  ^   <-  assets  <----+          (assets -> core only; three-free)
  ^   <-  animation -> core, style, assets
  ^   <-  world     -> core, assets, style   (physics, render, perspective by Resource name)
  ^   <-  input, physics (as before)
engine -> core, style, input, assets, animation, physics, render, procgen, world  (editor: dynamic import only)
tools/ -> any package's mod.ts, apps/*/toyart.project.ts; npm encoders and tools/assets/vendor/ (never imported by packages)
apps/sandbox, apps/demo -> @toyart/engine only; vite.config.ts imports @toyart/engine/vite
                           (public subpath re-exporting toyartContentPlugin); sandbox tests (only)
                           may import fileAssetSource from @toyart/assets
```

`@toyart/engine` gains the public subpath export **`@toyart/engine/vite`**
(`packages/engine/vite.ts`: `export { toyartContentPlugin } from "@toyart/assets/vite"; export
type { ToyartContentPluginOptions } from "@toyart/assets/vite";`). It is imported only by
`vite.config.ts` files and never reaches a browser bundle. `apps/demo/src/demo_imports_test.ts`
adds `"@toyart/engine/vite"` to `ALLOWED` (still public engine API), and docs/demo-game.md's rule
reads "`@toyart/engine` and its public subpaths".

`ALLOWED_PACKAGE_IMPORTS` changes: `assets: ["core"]`, `world: ["core", "assets", "style"]`,
`animation: ["core", "style", "assets"]`, `render: ["core", "style", "procgen", "assets"]`. New scan
rules: no file under `packages/` imports `@gltf-transform/*`, `meshoptimizer`, `ktx2-encoder`,
`draco3dgltf` or `ajv`; only `packages/render/src/backend/assets/load_gltf_addons.ts` imports
`three/addons/loaders/*` and `three/addons/libs/meshopt_decoder.module.js`; no file under
`packages/` or `apps/` has an import specifier containing `?`; only `packages/assets/vite/`
imports `vite` types (and only `packages/engine/vite.ts` re-exports it); no file under `tools/` or
`packages/` imports `@gltf-transform/functions`, `ndarray-pixels` or `sharp`.
docs/architecture/overview.md's `world --> render, physics` edges become "by Resource name" (§19).

Every package keeps `mod.ts` as re-exports plus its `*Info` and `*Errors`. Files that M04 touches and
that are near the ~300-line rule are split **first by stream 0 without behaviour change**:
`engine/src/level.ts` and `level_control.ts` move to `packages/world/src/level/` (engine keeps no
shim; `@toyart/engine` re-exports from `@toyart/world`). Their engine-range codes cannot move with
them (world may not import engine, and codes are never renumbered): **TAE9007** (Level request
replaced) and **TAE9010** (Level request before start) are marked "retired in M04" in
docs/errors.md, pointing to the world codes **TAE7309** and **TAE7310** that replace them with the
same level and text (§15). `render/src/backend/render_sync.ts` (305 →
`render_sync.ts` + `mesh_sync.ts`, so `model_sync.ts` is a sibling), `engine/src/automation.ts`
(DEV-06 exception kept; M04 members go to `automation_world.ts`).

### `packages/core/` (additions, §4)

```text
src/ecs/component.ts              ComponentOptions/Definition: version, migrations, authored, persist, formerNames
src/ecs/names.ts                  rejects "__proto__", "constructor", "prototype" (TAE1004, D16)
src/ecs/merge_field_values.ts     Object.hasOwn lookups (D16); null on an optional field in patch mode = unset (§4.2)
src/ecs/component_migration.ts    ComponentMigration, migrateComponentData, checkComponentMigrations (TAE1011)
src/ecs/leaf_paths.ts             MigrationPaths, leafPaths, checkNoDroppedLeaves (path-based leaf diff, D3)
src/ecs/schema.ts                 FieldBase.runtime; StringField.format/assetType; field.assetId, field.stableId
src/ecs/builtin_components.ts     + Uid ("uid")
src/loop/time.ts                  TimeControl.hold, TimeControl.holds (§4.6)
src/loop/simulation.ts            holds stop accumulation; last release clears the accumulator; step guard seam
src/ecs/stable_ids.ts             StableIds Resource "stableIds", STABLE_ID_PATTERN, isStableId, isLocalRef
src/ecs/document_codec.ts         encodeComponentData, decodeComponentData, DocumentPurpose
src/ecs/json_schema.ts            fieldsJsonSchema (moved from tools/style_schema.ts, + vec/quat/entity/tick)
src/ecs/hierarchy_system.ts       + applyHierarchy(world) (the core.hierarchy body, callable outside phases)
src/schedule/registry.ts          RegisteredComponent gains version, migrations, authored, persist
src/core_plugin.ts                registers uid + stableIds
src/errors/core_errors.ts         TAE1009, TAE1010, TAE1011
```

### `packages/assets/` (stub becomes real)

```text
deno.json                         exports { ".": "./mod.ts", "./vite": "./vite/content_plugin.ts" }
mod.ts
src/package_info.ts
src/asset_id.ts                   AssetId, AssetType, ASSET_TYPES, ASSET_ID_PREFIX, asset, isAssetId, assetTypeOf, assetIdFromFile
src/unsupported_formats.ts        UNSUPPORTED_FORMATS (extension -> conversion steps), checkSupportedFile (TAE7010)
src/documents/document_format.ts  DocumentFormat, DocumentMigration, defineDocumentFormat
src/documents/format_registry.ts  DocumentFormatRegistry
src/documents/envelope.ts         readEnvelope, DocumentEnvelope
src/documents/normalize.ts        normalizeDocumentValue (-0, undefined, non-finite, lone surrogates, unsafe integers, banned keys -> TAE7208)
src/documents/document_limits.ts  DocumentLimits, DEFAULT_DOCUMENT_LIMITS (TAE7210)
src/documents/migrate_document.ts migrateDocument (runs core checkNoDroppedLeaves per step)
src/documents/canonical_json.ts   formatDocument, compareDocumentKeys
src/documents/binary_document.ts  encodeDocumentBinary, decodeDocumentBinary (@msgpack/msgpack, canonical rules of R2)
src/documents/load_document.ts    loadDocument (envelope -> migrate -> validate -> freeze)
src/manifest/manifest_format.ts   assetManifestFormat, AssetManifestDocument, AssetManifestEntry, MeshMeta, TextureMeta
src/manifest/manifest_view.ts     AssetManifestView (lookup, did-you-mean, deps, usages)
src/manifest/sidecar_format.ts    assetSidecarFormat, AssetSidecarDocument, sidecarFileOf
src/registry/asset_registry.ts    createAssetRegistry, AssetRegistry
src/registry/asset_handle.ts      AssetHandle, AssetGroup
src/registry/asset_loader.ts      AssetLoader, AssetLoadContext, AssetLoadResult
src/registry/document_loader.ts   built-in loader for level/prefab/animationGraph/data
src/registry/progress.ts          LoadProgress, ProgressTracker
src/registry/budgets.ts           AssetBudgets, DEFAULT_ASSET_BUDGETS (TAE7008)
src/registry/disposal.ts          release-to-zero disposal queue
src/sources/asset_source.ts       AssetSource, httpAssetSource
src/sources/file_source.ts        fileAssetSource (Deno only; never in a browser bundle path)
src/dev/content_changes.ts        ContentChange, CONTENT_CHANGED_EVENT, connectContentChanges (import.meta.hot)
src/assets_plugin.ts              createAssetsPlugin(options)
src/assets_errors.ts              TAE7001–7013 and the import-tool codes TAE7101–7108 (tools raise them through assetsErrors)
vite/content_plugin.ts            toyartContentPlugin (Vite side)
vite/live_manifest.ts             merge committed manifest + live-scanned documents (dev)
```

### `packages/world/` (stub becomes real)

```text
mod.ts
src/package_info.ts
src/level/level_definition.ts     LevelDefinition, LevelContext, defineLevel (moved, same signature; + id)
src/level/level_document.ts       LevelDocument, LevelSettings types
src/level/level_format.ts         levelFormat (v2) incl. its migration list
src/level/level_v1_to_v2.ts       the 1 -> 2 migration
src/level/resolve_level.ts        resolveLevel: document -> ResolvedLevel (prefabs expanded, refs checked)
src/level/load_level.ts           loadLevelNow (moved; code and resolved paths)
src/level/level_control.ts        LevelControl Resource "level" (moved; ids, spawn points, transitions)
src/level/level_scripts.ts        LevelScript, LevelScripts Resource "levelScripts"
src/level/spawn_points.ts         findSpawnPoint, placeAtSpawnPoint
src/level/save_level.ts           levelDocumentFromWorld (merge onto base, removeMissing, retiredIds)
src/level/hot_apply.ts            diffResolvedLevels, applyLevelDiff
src/entities/entity_document.ts   EntityDocument, EntityRef, DocumentData, ComponentPatchDocument
src/entities/spawn_entity_documents.ts  two-pass spawn + reference patch
src/entities/serialize_entities.ts serializeEntities (authored | save | dump)
src/entities/migrate_entity_entries.ts  former names, per-layer Component migrations (full/patch), R5 check
src/entities/world_dump.ts        worldDumpFormat, dumpWorld, loadWorldDump
src/prefabs/prefab_document.ts    PrefabDocument type
src/prefabs/prefab_format.ts      prefabFormat (v1)
src/prefabs/resolve_prefab.ts     flatten variants, nesting, overrides -> ResolvedPrefab; mapRenamedPaths; missing-Prefab placeholders; TAE7409
src/prefabs/prefab_library.ts     Resource "prefabs" (resolved cache, keyed by Asset ID + version)
src/prefabs/spawn_prefab.ts       spawnPrefab
src/chunks/chunk_key.ts           ChunkKey math
src/chunks/chunk_neighborhood.ts  chunkNeighborhood, chunkDistance
src/components/spawn_point.ts     SpawnPoint ("spawnPoint")
src/components/at_spawn_point.ts  AtSpawnPoint ("atSpawnPoint", marker)
src/components/level_portal.ts    LevelPortal ("levelPortal")
src/components/prefab_instance.ts PrefabInstance ("prefabInstance", authored: false)
src/components/persistence.ts     Persistence ("persistence")
src/schemas/document_schemas.ts   levelJsonSchema, prefabJsonSchema, worldDumpJsonSchema, componentJsonSchema
src/world_plugin.ts               createWorldPlugin
src/world_errors.ts               TAE7201–7210, 7301–7310, 7401–7409, 7501–7502
testdata/level-v1.level.json      exit-criterion-2 fixture (v1 shape)
testdata/level-v1-migrated.level.json   expected v2 output (canonical)
testdata/prefabs/*.prefab.json    nested/override/variant fixtures (exit criterion 3)
```

### `packages/render/` (additions)

```text
src/components/model.ts               Model ("model", visual)
src/assets/register_render_loaders.ts registerRenderAssetLoaders(assets, renderer)
src/backend/assets/load_gltf_addons.ts  the only dynamic import of GLTFLoader, DRACOLoader (+ DRACO_GLTF_CONFIG), KTX2Loader, MeshoptDecoder, SkeletonUtils
src/backend/assets/mesh_loader.ts     "mesh" AssetLoader -> ModelAsset
src/backend/assets/morph_attributes.ts  deinterleaveMorphAttributes (once per Asset, §12.2)
src/backend/assets/texture_loader.ts  "texture" AssetLoader -> Texture (KTX2, PNG, JPG, WebP)
src/backend/assets/model_asset.ts     ModelAsset (internal)
src/backend/models/model_sync.ts      slots for transform+model Entities; placeholder <-> model swap
src/backend/models/model_instance.ts  SkeletonUtils.clone, toy material swap, hull attach
src/backend/models/bind_position.ts   addBindPositions (toyBindPosition)
src/backend/models/placeholder.ts     checker toy block geometry + material
src/backend/skinning/pose_sampler.ts  allocation-free track sampler (LINEAR, STEP)
src/backend/skinning/pose_blend.ts    weighted override/additive blend into scratch, bone masks
src/backend/skinning/skinning_system.ts  render.skinning body
src/backend/skinning/stepping.ts      stepped snapshot rule (ANI-08)
src/backend/outline/skinned_hulls.ts  SkinnedMesh hulls (normalLocal recipe)
src/backend/outline/smooth_normals.ts fixed: reads through getX/getY/getZ
src/backend/materials/*               + kinds "solidTextured", "placeholder"
src/materials/material_key.ts         MaterialKeyParts.map
src/backend/three_types_skinning.ts   structural types: SkinnedMesh, Skeleton, Bone, KeyframeTrack, AnimationClip, GLTF
```

### `packages/animation/` (additions)

```text
src/animator/animator_component.ts    Animator ("animator", visual, authored only)
src/animator/animator_pose_component.ts  AnimatorPose ("animatorPose", visual, derived) + add/remove hook
src/animator/animation_event.ts       AnimationEvent ("animationEvent")
src/animator/animation_graph_document.ts  AnimationGraphDocument types
src/animator/animation_graph_format.ts    animationGraphFormat (v1)
src/animator/compile_graph.ts         compileAnimationGraph -> CompiledGraph (TAE5007–5009, 5012)
src/animator/graph_library.ts         Resource "animationGraphs" (compiled cache)
src/animator/param_sources.ts         compiled Component-value readers
src/animator/blend_spaces.ts          blend1dWeights, blend2dWeights (pure)
src/animator/state_machine.ts         stepLayer (pure)
src/animator/clip_events.ts           crossed event detection (pure)
src/animator/blink.ts                 procedural blink schedule (pure, seeded by uid)
src/animator/animator_system.ts       animation.animator
src/animator/animator_api.ts          setAnimatorParam, fireAnimatorTrigger, resetAnimator
src/feel/motion_layers.ts             toyLocomotion layer skipped on Entities with animator (TAE5011 once)
src/feel/feel_pose_component.ts       unchanged schema; render reads the stepped snapshot rule of §13.3
packages/style/src/style_preset_sections/animation.ts  + AnimationFeel.steppingFps (stream F owns this line)
```

### `packages/engine/` (additions)

```text
vite.ts                           public subpath "@toyart/engine/vite": re-exports toyartContentPlugin (deno.json exports "./vite")
src/project.ts                    ProjectDefinition, defineProject, projectContentUrl (TAE9012)
src/resolve_options.ts            plugin order + assets, world; options project (plugins, levelScripts, input merge), assets, levelScripts, startLevel
src/game.ts / game_handle.ts      game.assets, game.dumpWorld, game.stepAsync, loadLevel widened, step() TAE7305 guard
src/glue/level_portals.ts         engine.levelPortals (triggerEntered -> level.request)
src/glue/level_fade.ts            browser overlay fade driven by level.transition (DOM slot)
src/glue/animator_lint.ts         spawn-time warning TAE5010 (TAE5011 is logged by animation.feel)
src/automation_world.ts           inspect, query, dumpWorld, assets, loadLevel, lastHotReload
src/toyart_global.ts              window.toyart alias install
src/catalog/engine_catalog.ts     buildEngineCatalog
src/serialization_roundtrip_test.ts   exit criterion 2 (every built-in Component)
```

### `tools/`, `schemas/`, C#, apps

```text
tools/schemas.ts (+_test)         replaces tools/style_schema.ts; writes schemas/** and app schemas
tools/catalog.ts (+_test)         writes schemas/engine-catalog.json
tools/assets/import.ts            CLI (assets:import, assets:check, --migrate, --project)
tools/assets/projects.ts          findProjects(): imports apps/*/toyart.project.ts (or --project) and returns their ProjectDefinitions
tools/assets/sidecars.ts          read, create and re-pair <file>.asset.json sidecars (TAE7107)
tools/assets/import_mesh.ts, mesh_rules.ts, mesh_meta.ts
tools/assets/vendor/gltf_transform/  dedup, prune, reorder, quantize, meshopt (+ helpers) ported from @gltf-transform/functions 4.5.1, MIT, LICENSE + attribution header; imports only @gltf-transform/core|extensions
tools/assets/import_permissions_test.ts  spawns deno with the assets:import permissions (no --allow-ffi) on every importer module
tools/assets/import_texture.ts, texture_rules.ts
tools/assets/import_documents.ts  validate, deps, --migrate rewrite
tools/assets/manifest_writer.ts   canonical manifest, skip-unchanged logic
tools/assets/quiet_stdout.ts      silence encoder console output
tools/assets/toys/generate_toys.ts (CLI), toy_geometry.ts, toy_skeleton.ts, toy_clips.ts, toy_materials.ts, toy_textures.ts, toy_specs.ts
schemas/                          generated (§9); schemas/fixtures/chunk-keys.json, document-binary.json (hand-written test vectors)
server/src/ToyArtEngine.Server/World/ChunkKey.cs
server/tests/ToyArtEngine.Server.Tests/World/ChunkKeyTests.cs   reads schemas/fixtures/chunk-keys.json
server/tests/ToyArtEngine.Server.Tests/ToyArtEngine.Server.Tests.csproj  + item copying schemas/fixtures/chunk-keys.json to the output
apps/sandbox/toyart.project.ts    sandboxProject (§11.1)
apps/demo/toyart.project.ts       demoProject (§11.1)
apps/sandbox/content/**           §14.6
apps/demo/content/**              §14.7
```

Implementation note (review fixes): the layering above binds shipped package sources. Tests,
benches and test support of a package (`*_test.ts`, `*_bench.ts`, `*_benches.ts`, `bench_*.ts`,
`*test_support.ts`, `*_kit.ts`, `*_fixture.ts`) may import `@toyart/engine` (the world tests start
headless Games through `createGame`); `layering_scan_test.ts` fails when any other package file
imports it, and the Client NuGet package leaves those files out.
---

## 3. The document model (`@toyart/assets`, AST-07, WLD-04, WLD-05)

### 3.1 Envelope

```ts
/** The fixed head of every Data Document. */
export interface DocumentEnvelope {
  /** Editor/agent hint; preserved by formatDocument, ignored by loading. */
  readonly $schema?: string;
  /** camelCase format name: "level", "prefab", "assetManifest", "animationGraph", "worldDump", "engineCatalog", or a Game's own. */
  readonly type: string;
  /** Version of the format the body follows; integer >= 1. */
  readonly formatVersion: number;
  /** Asset ID; required when the format is an Asset (DocumentFormat.assetType set), absent otherwise. */
  readonly id?: string;
  /**
   * Asset documents only: IDs this document had before a deliberate rename. The manifest lists them
   * as `aliases`, so old references keep resolving (TAE7013 warning) until `--migrate` rewrites them.
   */
  readonly formerIds?: readonly string[];
}

/** Reads and checks the envelope only (TAE7201 for a missing/invalid type or formatVersion). */
export function readEnvelope(value: unknown, file?: string): DocumentEnvelope;
```

Rules: `type` matches `/^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)?$/` (a Game's formats use a dotted
prefix: `"myGame.dialogue"`); engine types have no dot. `formatVersion` greater than the registered
format's `formatVersion` → **TAE7202** ("written by a newer engine"). A document whose `type` is not
registered → **TAE7012** with did-you-mean over registered types.

### 3.2 Formats

```ts
/** One ordered upgrade step of a document format: body at version `from` -> body at `from + 1`. */
export interface DocumentMigration extends MigrationPaths {
  readonly from: number;
  /** One sentence for logs and the catalog: what changed. */
  readonly doc: string;
  /** Pure: returns a new value; must not mutate its input. Receives and returns the body without $schema. */
  migrate(body: Record<string, unknown>): Record<string, unknown>;
}
// MigrationPaths (core, §3.4): { moves?: Record<oldPath, newPath>; removes?: readonly string[] }

/** A Data Document format. */
export interface DocumentFormat<T = unknown> {
  readonly type: string;
  /** Current version. Migrations must cover 1..formatVersion-1 contiguously (TAE7203 at define time). */
  readonly formatVersion: number;
  readonly doc: string;
  /** Asset type when documents of this format are Assets ("level", "prefab", "animationGraph", "data"). */
  readonly assetType?: AssetType;
  /** File suffix the importer and content plugin recognize: ".level.json". */
  readonly fileSuffix: string;
  /** Schema of the body's fixed fields (core Fields; envelope fields excluded). */
  readonly fields: Fields;
  readonly migrations: readonly DocumentMigration[];
  /**
   * Extra validation beyond `fields` (entity lists, cross-references). Pushes problems; never throws.
   * `ctx.registry` is the Game's registry (Component schemas) when available (null in pure tools).
   */
  validate?(body: Readonly<T>, ctx: DocumentValidationContext, problems: ValidationProblem[]): void;
  /** Asset IDs this document depends on, beyond `assetId`-format string fields found by the schema walk. */
  dependencies?(body: Readonly<T>, ctx: DocumentValidationContext): readonly string[];
  /** JSON Schema of the whole document; default: envelope + fieldsJsonSchema(fields). */
  jsonSchema?(ctx: DocumentSchemaContext): Record<string, unknown>;
}

export interface DocumentValidationContext {
  readonly registry: RegistryView | null;
  readonly file?: string;
}
export interface DocumentSchemaContext {
  readonly registry: RegistryView | null;
  /** Relative path from the schema being written to schemas/components/ ("components/"). */
  readonly componentSchemaBase: string;
}

/** Define a format. Throws TAE7203 when migrations are not contiguous from 1. */
export function defineDocumentFormat<T>(definition: DocumentFormat<T>): DocumentFormat<T>;

/** Registered formats (Resource "assets" `.formats`). */
export interface DocumentFormatRegistry {
  /** TAE7203 for a duplicate type. Engine Plugins register theirs in setup; Games register in a Plugin's setup. */
  register(format: DocumentFormat): void;
  get(type: string): DocumentFormat; // TAE7012
  has(type: string): boolean;
  /** Sorted by type. */
  list(): readonly DocumentFormat[];
}
```

Implementation note (stream 0): core `Fields` cannot express unions, nullable values or
registry-dependent keys, so a format's `fields` describe only the body keys that fit them; every
other top-level body key is owned by the format's `validate`, which also reports that key's
unknown sub-keys (TAE7201). The shipped formats split as follows: `level` (`settings`, `entities`
in `validate`), `prefab` and `worldDump` (`entities`, and `level` for dumps), `animationGraph`
(`params`, `layers`), `engineCatalog` (`events`, `generators`, `documentFormats`). Manifest and
sidecar `import`/`meta` are one object with all-optional keys whose type-specific consistency
`validate` checks. `loadDocument` therefore validates the `fields` keys with `validateData` and
leaves the remaining top-level keys to `validate`.

### 3.3 Normalization, canonical JSON and MessagePack

```ts
export interface NormalizeOptions {
  /**
   * "error" (default): NaN and ±Infinity push TAE7208. "string": they become "NaN", "Infinity",
   * "-Infinity" and their paths are appended to `nonFinitePaths` (only dumpWorld with purpose "dump"
   * passes this, §5.5).
   */
  readonly nonFinite?: "error" | "string";
  readonly nonFinitePaths?: string[];
  /**
   * "zero" (default): -0 becomes 0. "path": -0 becomes 0 and its path is appended to
   * `negativeZeroPaths` (the `save` and `dump` purposes pass this, §5.3), so loading restores -0.
   */
  readonly negativeZero?: "zero" | "path";
  readonly negativeZeroPaths?: string[];
  /** Default DEFAULT_DOCUMENT_LIMITS. */
  readonly limits?: DocumentLimits;
}
/**
 * Returns a normalized deep copy: `-0` -> 0 (see negativeZero), keys with `undefined` dropped,
 * arrays and plain objects only. Iterative (no recursion), so a deep value cannot overflow the
 * stack; depth, key and string limits are checked as it walks (TAE7210). Pushes TAE7208 problems
 * (path) for functions, symbols, bigint, typed arrays, Map, Set, Date, class instances, the object
 * keys "__proto__", "constructor" and "prototype" (D16), strings that are not well formed
 * (`!text.isWellFormed()`, a lone surrogate), integral numbers outside ±(2^53 − 1) and (unless
 * options.nonFinite is "string") NaN and ±Infinity.
 */
export function normalizeDocumentValue(
  value: unknown,
  problems: ValidationProblem[],
  path?: string,
  options?: NormalizeOptions,
): unknown;

/** Hard limits for every document read from bytes, text or another process (D16). */
export interface DocumentLimits {
  /** Text or MessagePack bytes, checked before JSON.parse / decode. Default 8 MiB (manifests 16 MiB). */
  readonly maxBytes: number;
  /** Nesting depth of objects and arrays. Default 64. */
  readonly maxDepth: number;
  /** Entries in one document's `entities`. Default 20 000. */
  readonly maxEntitiesPerDocument: number;
  /** Entities one Level or Prefab expands to, counted during resolvePrefab before allocating (TAE7409). Default 20 000. */
  readonly maxExpandedEntities: number;
  /** UTF-16 length of any string or key. Default 65 536. */
  readonly maxStringLength: number;
  /** Keys of one object and items of one array. Default 10 000. */
  readonly maxKeysPerObject: number;
}
export const DEFAULT_DOCUMENT_LIMITS: DocumentLimits;

/**
 * Canonical JSON text, context-free (no registry, no format): the normalized value with keys
 * ordered by compareDocumentKeys at every level, then exactly `JSON.stringify(ordered, null, 2) + "\n"`
 * (2-space indent, "\n" line ends, every non-empty object and array expanded, numbers as
 * JSON.stringify writes them). Throws TAE7208 for values normalization rejects (a dump's
 * non-finite strings are ordinary strings by then).
 */
export function formatDocument(document: DocumentEnvelope): string;
/**
 * Key order of canonical JSON. Head keys first, in this order: "$schema", "type", "formatVersion",
 * "id" (envelope; inside entity entries "id" then "$prefab", "$add"); "$overrides" always last;
 * every other key sorted by UTF-16 code units (`a < b` on strings, the order Array.prototype.sort
 * uses without a comparator; never localeCompare).
 */
export function compareDocumentKeys(a: string, b: string): number;

/** Canonical MessagePack bytes of the normalized document (rules R2). */
export function encodeDocumentBinary(document: DocumentEnvelope): Uint8Array;
/**
 * Decodes canonical or non-canonical MessagePack (TAE7209 on malformed input, a non-object root,
 * bin/ext/timestamp values, integers outside ±(2^53 − 1) or non-string map keys). Passes
 * maxStrLength, maxArrayLength, maxMapLength from the limits and maxBinLength = maxExtLength = 0,
 * then runs normalizeDocumentValue.
 */
export function decodeDocumentBinary(bytes: Uint8Array, limits?: DocumentLimits): DocumentEnvelope;
```

Rules:

- **R1. Equivalence.** For every document `d` that loads, `decodeDocumentBinary(encodeDocumentBinary(d))`
  deep-equals `JSON.parse(formatDocument(d))`. MessagePack stores integers as integers and other
  numbers as float64 (no `forceFloat32`), so float64 World Positions survive exactly (VERIFIED
  `1e7 + 0.1`, `2^53`). The cases where the two encodings would differ (lone surrogates, a
  `__proto__` key, unsafe integers) are rejected by normalization before either encoder runs.
- **R2. Canonical MessagePack.** The bytes are fully specified, so a second implementation (C# in
  M06, a library upgrade) reproduces them: (1) a number that is a safe integer (integral doubles
  such as `2.0` included; `-0` is already `0`) uses the smallest MessagePack integer encoding
  (positive/negative fixint, then uint8/16/32/64 or int8/16/32/64); (2) every other number is
  float64 (never float32); (3) strings, arrays and maps use the smallest header (fixstr/str8/16/32,
  fixarray/array16/32, fixmap/map16/32); (4) map keys are strings sorted by UTF-16 code units;
  (5) strings are well formed and encoded as UTF-8; (6) no bin, ext or timestamp values; (7)
  `undefined` keys are absent. `@msgpack/msgpack` 3.1.3 with `sortKeys: true`,
  `ignoreUndefined: true`, `forceFloat32: false` produces exactly this after normalization; the
  committed vectors `schemas/fixtures/document-binary.json` (documents, expected hex bytes and
  SHA-256, including 2.0, 2^53 − 1, −2^31, 1e7 + 0.1, a non-BMP key ordered against a BMP key, empty
  containers and 17-key maps) pin it in `binary_document_test.ts`. The SHA-256 of these bytes is the
  document's content hash (M06 storage, M10 Save dedupe); M06's C# reader must pass the same vectors.
- **R3. Hand-authored files.** Files on disk need not be canonical; loading never rewrites them. The
  content files (`*.level.json`, `*.prefab.json`, `*.animgraph.json`, `*.asset.json`,
  `assets.manifest.json`, `schemas/**`, `apps/*/content/schemas/**`) are excluded from `deno fmt` (root `deno.json` `fmt.exclude`) because
  `formatDocument` owns their layout; `deno task assets:import --migrate` writes canonical text.
  `assets:check` fails on a committed engine or app content file that is not canonical (TAE7105),
  so every committed file is in the form saves reproduce (D4).
- **R6. Limits and hostile input.** `loadDocument`, the document loader and `decodeDocumentBinary`
  check `DocumentLimits` first (byte length before parsing, then depth, keys and strings while
  normalizing; TAE7210 with the limit and the path), and `normalizeDocumentValue` runs before any
  migration, merge or lookup (D16). Manifest `file` values must match
  `^(?!/)(?!.*\.\.)[a-z0-9._/-]+$` (schema pattern and a check in `httpAssetSource` and
  `fileAssetSource`, TAE7011), so no manifest can address a file outside its content root.

Implementation note (stream A): (1) Every integral double outside ±(2^53 − 1) is an unsafe integer
under D1, so `2^53` and doubles such as `1e300` are TAE7208, as the normalization rule says; R1's
"VERIFIED `2^53`" refers to the library probe, not to a document value. World Positions stay far
below that bound (±2.1e9 m, §8). (2) Problems that core and `normalizeDocumentValue` push for the
document codes start their `message` with the code (`"TAE7208: ..."`, `"TAE7210: ..."`,
`"TAE7204: ..."`, `"TAE7207: ..."`), because `ValidationProblem` has no code field and core cannot
raise the assets catalog; `formatDocument`, `encodeDocumentBinary` and `decodeDocumentBinary` throw
the code of the first problem with all problems attached. (3) `decodeDocumentBinary` passes
`maxStrLength = 3 · maxStringLength` (the library counts UTF-8 bytes, the limit counts UTF-16
units) and normalization then checks the UTF-16 length; its library length errors become TAE7210,
bin and ext stay TAE7209. It decodes 64-bit integers as bigint first, so `2^53` is TAE7209
instead of an imprecise number.

### 3.4 Loading and migrating

```ts
export interface MigrationResult<T> {
  readonly body: T; // migrated body, envelope fields included, formatVersion = current
  readonly fromVersion: number;
  /** The `doc` line of every step applied, in order (empty when already current). */
  readonly steps: readonly string[];
}

/**
 * Upgrade a raw document to the current format version. Checks the envelope, applies document
 * migrations in order and, when checkLeaves (default true in tests, tools and dev builds), runs
 * checkNoDroppedLeaves after every step with that step's moves/removes. Does not validate the body
 * (loadDocument does).
 */
export function migrateDocument<T>(
  format: DocumentFormat<T>,
  raw: unknown,
  options?: { readonly checkLeaves?: boolean; readonly file?: string },
): MigrationResult<T>;
```

```ts
// packages/core/src/ecs/leaf_paths.ts (exported from @toyart/core; used by document and Component migrations)
/** What a migration step declares about the leaf paths it changes. Paths use "." and "[]": "entities[].mesh.color". */
export interface MigrationPaths {
  /** Old path -> new path. A move of P covers every leaf path that starts with P ("style" covers "style.blend[].weight"). */
  readonly moves?: Readonly<Record<string, string>>;
  /** Paths deleted on purpose; a removal of P covers every leaf path that starts with P. */
  readonly removes?: readonly string[];
}

/**
 * Sorted, de-duplicated leaf paths of a JSON value: one path per string, number, boolean or null
 * leaf, and one per empty object or empty array (so an emptied container still counts). Array
 * indices collapse to "[]"; object keys are written as they are (record keys included:
 * "componentVersions.mover").
 */
export function leafPaths(value: unknown): readonly string[];

/**
 * Path-based leaf diff (invariant D3). For every leaf path p of `before`: OK when p is a leaf path of
 * `after`; OK when a declared move m -> t covers p (p = m or p starts with m + "." or m + "[]") and
 * the moved path t + p.slice(m.length) is a leaf path of `after`; OK when a declared removal covers p.
 * Otherwise pushes one TAE7204 problem { path: p, message: "dropped by <label>" }. Also pushes TAE7204
 * for a declared move whose target is missing from `after` (the declaration is wrong). Values are not
 * compared: a migration may change values, never silently lose a field.
 */
export function checkNoDroppedLeaves(
  before: unknown,
  after: unknown,
  declared: MigrationPaths,
  label: string, // "level 1 -> 2", "component mover 1 -> 2"
  problems: ValidationProblem[],
): void;
```

Limits, stated so tests do not expect more: collapsing indices means a step that shortens an array
without emptying it is not detected; a step that renames record keys (`params.sped` → `params.speed`)
must declare the move. Both are acceptable for M04's formats; the fixtures of §6.2 and §16.4 exercise
a move, a removal and a dropped field (expected TAE7204).

```ts
/**
 * Limits -> normalize -> envelope -> migrate -> fields + format.validate -> deep-freeze. Throws one
 * TAE7201 listing every problem (TAE7208/7210 problems included).
 */
export function loadDocument<T>(
  format: DocumentFormat<T>,
  raw: unknown,
  ctx: DocumentValidationContext & {
    readonly checkLeaves?: boolean;
    readonly limits?: DocumentLimits;
  },
): Readonly<T> & DocumentEnvelope;
```

Normalization runs first because migrations and merges index objects by keys taken from data
(D16). Document migrations receive the normalized body; Component migrations are not run here but
per document layer during resolution (§4.1, §7.2), because only the entity-aware code knows which
entries are complete and which are patches.

Paths in problems use the M01 style: `entities[3].mesh.shape`; for Prefab-expanded entries
`entities[3]<prefab.toy-crate#lid>.mesh.color`. `ToyArtError.details` carries `{ file, type,
formatVersion, assetId }`.

Implementation note (stream A): (1) `loadDocument`'s `raw` may also be the JSON text (UTF-8 size
checked against `maxBytes` before `JSON.parse`; invalid JSON is TAE7201) or MessagePack bytes
(`decodeDocumentBinary`). (2) Top-level body keys that are neither envelope keys nor `fields`
keys belong to the format's `validate` (§3.2 note): when a format has a `validate`, that function
must also report unknown top-level keys (TAE7201); when it has none, `loadDocument` reports them.
(3) The envelope is checked after migration: an Asset format needs an `id` of its asset type, its
`formerIds` are Asset IDs of that type, and a non-Asset format has neither. (4) Migration errors
keep their codes (TAE7202, TAE7204, TAE7205); everything else is the one TAE7201.

### 3.5 The formats M04 ships

| `type`           | `formatVersion` | Asset type / ID prefix                 | File suffix            | Owner     | Section |
| ---------------- | --------------- | -------------------------------------- | ---------------------- | --------- | ------- |
| `level`          | 2               | `level` / `level.`                     | `.level.json`          | world     | §6      |
| `prefab`         | 1               | `prefab` / `prefab.`                   | `.prefab.json`         | world     | §7      |
| `worldDump`      | 1               | —                                      | `.dump.json`           | world     | §5.5    |
| `assetManifest`  | 1               | —                                      | `assets.manifest.json` | assets    | §10.3   |
| `assetSidecar`   | 1               | — (tool-only, never loaded at runtime) | `.asset.json`          | assets    | §10.2a  |
| `animationGraph` | 1               | `animationGraph` / `anim.`             | `.animgraph.json`      | animation | §13.2   |
| `engineCatalog`  | 1               | —                                      | `engine-catalog.json`  | engine    | §9.3    |

A Game's own data assets (input maps, dialogue and string tables arrive in M05) use asset type
`data`, ID prefix `data.`, their own `fileSuffix` and a dotted `type`; the registry loads them through
the same document loader (example §16.8).

---

## 4. Core additions (CORE-02, CORE-12, WLD-04, WLD-05, WLD-15)

### 4.1 Component serialization options

```ts
export interface ComponentOptions<F extends Fields> {
  readonly doc: string;
  readonly fields: F;
  readonly visual?: boolean; // M03
  /** Schema version, integer >= 1. Default 1. Bump it with a migration whenever stored data would change meaning (rule R4). */
  readonly version?: number;
  /**
   * Names this Component had before a rename (camelCase, not registered by anything else; TAE1004).
   * Documents and `componentVersions` keys using an old name are rewritten to the current name
   * before any version migration (the version carries over); the catalog lists them.
   */
  readonly formerNames?: readonly string[];
  /** Upgrade steps from every older version; `from` values 1..version-1, contiguous (TAE1011). */
  readonly migrations?: readonly ComponentMigration[];
  /**
   * Default true. false = runtime-derived state (characterState, feelPose, prefabInstance): never written
   * to Level/Prefab documents and rejected in them (TAE7201); Saves and World dumps keep it unless persist is false.
   */
  readonly authored?: boolean;
  /** Default true. false = never stored in Saves (recomputed on load); World dumps still include it. */
  readonly persist?: boolean;
}

export interface ComponentDefinition<N extends string = string, F extends Fields = Fields> {
  readonly kind: "component";
  readonly name: N;
  readonly doc: string;
  readonly fields: F;
  readonly visual: boolean;
  readonly version: number;
  readonly migrations: readonly ComponentMigration[];
  readonly authored: boolean;
  readonly persist: boolean;
  readonly formerNames: readonly string[];
}

/**
 * "full": the data is a complete entry (Level entries that are not instances, Prefab entries that are
 * not instances or variant patches, `$add` entries, Saves, dumps): a missing field means its default.
 * "patch": the data patches a lower layer (instance entries, `$overrides`, variant patch entries): a
 * missing field means "inherit", so nothing may be filled in.
 */
export type MigrationMode = "full" | "patch";

/**
 * One upgrade step of a Component's stored data (document form: references are strings).
 * `moves`/`removes` (MigrationPaths, §3.4) use field paths relative to the Component data:
 * { moves: { speed: "maxSpeed" } }, { removes: ["legacy", "points[].w"] }.
 */
export interface ComponentMigration extends MigrationPaths {
  readonly from: number;
  readonly doc: string;
  /**
   * Old defaults of this step's input version, by field path ("speed", "ground.maxSpeed"). In "full"
   * mode the engine writes each one where the input lacks it, before calling `migrate`; in "patch"
   * mode it never does. This is how a step that changes a default keeps compact files meaning what
   * they meant (rule R4) without turning inheriting patches into overrides.
   */
  readonly defaults?: Readonly<Record<string, unknown>>;
  /**
   * Pure. Receives the stored object (compact; in "full" mode with `defaults` filled in). Must treat a
   * missing field as "absent" (leave it absent) so the same function serves both modes.
   */
  migrate(
    data: Record<string, unknown>,
    context: { readonly mode: MigrationMode },
  ): Record<string, unknown>;
}

/**
 * Apply `def.migrations` from `fromVersion` to `def.version` (TAE7207 when fromVersion > def.version).
 * With `checkLeaves` (default true in tests, tools and dev builds) runs checkNoDroppedLeaves after each
 * step; leaves added by `defaults` filling count as part of the step's input.
 */
export function migrateComponentData(
  def: ComponentDefinition | RegisteredComponent,
  data: Record<string, unknown>,
  fromVersion: number,
  mode: MigrationMode,
  problems: ValidationProblem[],
  path?: string,
  options?: { readonly checkLeaves?: boolean },
): Record<string, unknown>;
```

`RegisteredComponent` gains `version`, `migrations`, `authored`, `persist`, `formerNames` (copied).
Every existing Component keeps version 1; no built-in Component changes version in M04.

**R4. Defaults are part of the data.** Authored documents omit fields equal to their default (§5.3),
so changing a field's `default` changes the meaning of existing files. Such a change MUST bump the
Component's `version` and add a migration whose `defaults` lists the old default. `migrate` itself
never invents values for missing fields. `core/src/ecs/component_migration_test.ts` shows the
pattern in both modes; the review checklist in `CONTRIBUTING.md` names the rule.

**R5. `componentVersions` is required and complete.** From Level v2, Prefab v1 and worldDump v1 on,
every document that holds entity entries has a `componentVersions` object with an entry for every
Component key it uses (entries, instance patches and `$overrides` included; version 1 included).
A used Component without an entry is TAE7201 "componentVersions lacks \"mover\" (current version 2)";
an entry for a Component the document does not use is allowed (kept by saves). The generated Level,
Prefab and worldDump schemas mark the property required. Writers (`levelDocumentFromWorld`,
`serializeEntities`, `dumpWorld`, `--migrate`) write every used Component with its current version.
"Absent means 1" survives only inside the Level 1 → 2 migration (§6.2), which fills the map with 1
for every Component present.

**Migration order inside one document** (`migrateEntityEntries`, `world/src/entities/`): rename
former Component names → for each entry and each Component key, look up the document's version
(`Object.hasOwn`), choose the mode from the entry kind (above), run `migrateComponentData` → the
document now holds current versions only and its `componentVersions` is rewritten to the current
versions. Resolution (§7.2) merges only migrated layers.

### 4.2 Field flags and Asset ID strings

```ts
interface FieldBase {
  readonly doc?: string;
  /**
   * Runtime state (a spring's velocity, a cached last position): omitted from authored documents and
   * from Level/Prefab JSON Schemas; Saves and dumps keep it. `field.tick()` sets it by default.
   */
  readonly runtime?: boolean;
}

export interface StringField extends FieldBase {
  readonly kind: "string";
  readonly default: string;
  readonly maxLength?: number;
  /** "assetId": an Asset ID (optionally of `assetType`); "stableId": a Stable ID. Drives validation, JSON Schema patterns and the dependency walk. */
  readonly format?: "assetId" | "stableId";
  /** With format "assetId": the required asset type ("mesh", "texture", ...). Empty value "" = none. */
  readonly assetType?: string;
  /**
   * With format "assetId": default true = the referenced Asset is a dependency (preloaded with the
   * document, manifest `deps`). false = a link (manifest `links`): checked to exist by the importer,
   * listed by `usages`, never preloaded (`levelPortal.level`, so a portal does not preload the next
   * Level's whole closure).
   */
  readonly dependency?: boolean;
}

export interface FieldBuilders {
  // ...every M01–M03 builder; each options object additionally accepts `runtime?: boolean`
  /** An Asset ID string (default "", maxLength 96). Validation: "" or a valid Asset ID of `type` (TAE1003 path, TAE7005 text). */
  assetId(
    type?: AssetTypeName,
    options?: { default?: string; doc?: string; runtime?: boolean; dependency?: boolean },
  ): StringField;
  /** A Stable ID string (default "", maxLength 512). */
  stableId(options?: { default?: string; doc?: string }): StringField;
}

/** Core's view of asset types (string names; @toyart/assets owns the list). */
export type AssetTypeName = "mesh" | "texture" | "level" | "prefab" | "animationGraph" | "data";
```

`field.tick()` returns `{ kind: "tick", runtime: true }` unless called with `{ runtime: false }`.
Hashing (`hashWorld`), equality, copy and merge ignore `runtime`, `format`, `assetType` and
`dependency`; no switch over `FieldDef.kind` changes, because no kind is added.

**Clearing an optional field.** In patch contexts (instance entries, `$overrides`, variant patch
entries, `SpawnPrefabOptions.patch`/`overrides`) a field-level `null` on an `optional` field means
"unset": core `mergeData` gains a `{ nullClearsOptional: true }` option that the Prefab resolver and
`spawnPrefab` pass, the generated Level/Prefab schemas allow `null` for optional fields inside
instance patches, and the save diff writes `null` when the resolved Prefab sets the field and the
live Entity does not. `field.optional(field.entity())` is rejected at `defineComponent` (TAE1005),
because `null` already means "no reference" there. Test: `world/src/prefabs/clear_optional_test.ts`
(an instance clears `model.texture`; save → load keeps it cleared).

### 4.3 Stable IDs: `uid` and `stableIds`

```ts
/** "uid": the Entity's Stable ID. Written as "id" in documents; authored: false (the key is not a Component key there). */
export const Uid = defineComponent("uid", {
  doc:
    'The Entity\'s Stable ID: survives saving, loading and (M09) the network; documents write it as "id".',
  fields: { value: field.stableId() },
  authored: false,
});

/**
 * A runtime Stable ID: segments of [a-z0-9][a-z0-9-]{0,39} joined by "/", total <= 512. "root" is not a
 * valid first segment. The first segment is the authored entry id; later segments are Prefab child
 * paths. ":" is reserved for a later document scope prefix ("<scope>:<id>", M10/M13) and rejected in
 * M04, so no authored id can ever collide with a scoped one.
 */
export const STABLE_ID_PATTERN: RegExp; // /^(?!root(\/|$))[a-z0-9][a-z0-9-]{0,39}(\/[a-z0-9][a-z0-9-]{0,39})*$/ (+ length check)
/**
 * An authored entry id in a Level or Prefab document: exactly one segment, never "root", except
 * that a Prefab's entries[0] is exactly "root". Violations are TAE7201 with the path.
 */
export const ENTRY_ID_PATTERN: RegExp; // /^[a-z0-9][a-z0-9-]{0,39}$/
export function isStableId(text: string): boolean;
/** "~" followed by a positive integer: a local reference inside one machine-written document. */
export function isLocalRef(text: string): boolean;

/** Resource "stableIds": the index of live Entities with a `uid`. */
export interface StableIds {
  /** Live Entity with this Stable ID, or undefined. O(1), allocation-free. */
  get(uid: string): EntityId | undefined;
  /** The Stable ID of a live Entity, or undefined. */
  uidOf(entity: EntityId): string | undefined;
  readonly size: number;
}
declare module "./type_maps.ts" {
  interface ComponentTypes {
    uid: ComponentData<typeof Uid>;
  }
  interface ResourceTypes {
    stableIds: StableIds;
  }
}
```

Rules: the index is maintained by query hooks on `uid` (add, replace, remove, despawn). Adding a
`uid` whose value is live on another Entity throws **TAE1009** outside phases and logs it at the
phase-end flush inside phases (the second Entity keeps the Component but is not indexed). A malformed
value is **TAE1010**. `uid` is non-visual: Entities that carry it hash it (D6 keeps code Levels free
of it). Length: entry ids are ≤ 40 characters and nesting is ≤ 8 Prefabs deep (§7.2), so an
expanded uid is at most 9 · 41 − 1 = 368 characters, below the 512 limit; the remaining room is for
the reserved scope prefix. Stable IDs are **document-local**: unique within one World in M04, where
one Level is loaded at a time; M10 Saves record `{ level, uid }` pairs (the dump's `level.id`) and
M13 adds the scope prefix (ADR 0043). No Component name becomes reserved in M04: `id` is reserved since ADR 0024, and the other
entity-entry keys start with `$` (`$prefab`, `$overrides`, reserved `$children`), which the
camelCase Component name rule already excludes.

Implementation note (stream A): replacing a Component (`world.add` on an Entity that already has
it) runs no query hook in core (M01 §3.4 flush rule 5), and core's `world.ts` is unchanged. The
index therefore checks every hit against the live `uid.value` (a stale entry answers `undefined`
and gives way to the next Entity that claims its value, without TAE1009), and `uidOf` reads the
live Component; a replaced value becomes findable by `get` after remove + add. Spawners and hot
apply replace Components through remove + add (§6.9), so documents never hit this. A `uid` whose
value is `""` is TAE1010 like any malformed value.

Implementation note (review fixes): `ENTRY_ID_PATTERN` also excludes `constructor` and `prototype`
(`/^(?!(?:constructor|prototype)$)[a-z0-9][a-z0-9-]{0,39}$/`): child paths become `$overrides` and
`renamed` keys, where normalization bans those keys (TAE7208), so such a child could never be
overridden or saved. The v1 → v2 migration gives a name that folds to one of them `entity-<n>`.

### 4.4 Serialization flags of every built-in Component

Stream 0 sets these flags; `world/src/entities/builtin_flags_test.ts` asserts the table against the
registry of a Game with every engine Plugin. "runtime fields" are the fields marked `runtime: true`
(plus every `tick` field, which is runtime by default and not repeated here). Stream 0 also gives
every runtime field a `doc` starting with "State:" or "Runtime:" (replacing `// state` code
comments), and the test asserts both directions: a field whose doc starts that way is runtime, and
a runtime field's doc starts that way. Fields that only configure a System (`idleMotion.phase`,
`cutoutMotion.phase`: -1 = derive from the Entity, else a fixed phase; never written by a System)
stay authored.

| Component                                                                              | visual | authored                              | persist                     | runtime fields                                                                                  |
| -------------------------------------------------------------------------------------- | ------ | ------------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------- |
| `transform`, `parent`, `name`, `hidden`                                                | no     | yes                                   | yes                         | —                                                                                               |
| `uid`                                                                                  | no     | **no** (written as `id`)              | yes                         | —                                                                                               |
| `mesh`, `camera`, `light`                                                              | no     | yes                                   | yes                         | `camera.trauma`, `camera.zoomPunch`                                                             |
| `readability`, `paperCutout`, `parallaxLayer`, `particleEmitter`, `feltTufts`, `model` | yes    | yes                                   | yes                         | —                                                                                               |
| `rigidBody`, `collider`, `joint`, `characterController`                                | no     | yes                                   | yes                         | —                                                                                               |
| `platformPath`                                                                         | no     | yes                                   | yes                         | `progress`, `direction`                                                                         |
| `characterIntent`, `characterState`                                                    | no     | **no**                                | yes                         | (all; never authored)                                                                           |
| `playerInput`                                                                          | no     | yes                                   | yes                         | —                                                                                               |
| `cameraZone`                                                                           | no     | yes                                   | yes                         | `occupants`                                                                                     |
| `styleOverride`, `styleZone`, `styleAnchor`                                            | yes    | yes                                   | yes                         | —                                                                                               |
| `tweens`                                                                               | no     | yes                                   | yes                         | `list[].elapsed`, `list[].started`, `nextId`                                                    |
| `squash`                                                                               | yes    | yes                                   | yes                         | `kind`, `intensity` (trigger state written by `squash()`), `lastY`, `airStretch`, `airVelocity` |
| `idleMotion`                                                                           | yes    | yes                                   | yes                         | `spinDeg`                                                                                       |
| `cutoutMotion`                                                                         | yes    | yes                                   | yes                         | `action` (trigger state)                                                                        |
| `jiggle`                                                                               | yes    | yes                                   | yes                         | `value`, `velocity`, `lastVelocityY`, `lastY`                                                   |
| `lean`                                                                                 | yes    | yes                                   | yes                         | `angleDeg`, `velocityDeg`, `lastPosition`, `lastVelocity`                                       |
| `followThrough`                                                                        | yes    | yes                                   | yes                         | `angleDeg`, `velocityDeg`, `lastParentPosition`, `lastParentVelocity`                           |
| `toyLocomotion`                                                                        | yes    | yes                                   | yes                         | `phase`, `lastPosition`                                                                         |
| `feelPose`                                                                             | yes    | **no**                                | **no** (derived every Tick) | (all)                                                                                           |
| `animator` (new)                                                                       | yes    | yes                                   | yes                         | — (purely authored)                                                                             |
| `animatorPose` (new)                                                                   | yes    | **no**                                | **no** (derived every Tick) | (all)                                                                                           |
| `spawnPoint`, `atSpawnPoint`, `levelPortal`, `persistence` (new)                       | no     | yes                                   | yes                         | —                                                                                               |
| `prefabInstance` (new)                                                                 | no     | **no** (written as the `$prefab` key) | yes                         | —                                                                                               |

Visual Components serialize like any other: `visual` only changes hashing and who may read them.

Implementation note (stream 0): the "State:"/"Runtime:" doc rule is asserted for Components with
`authored: true` only. Components with `authored: false` (`uid`, `characterIntent`,
`characterState`, `feelPose`, `animatorPose`, `prefabInstance`) never reach authored documents, so
their field docs stay as written (for example `animatorPose.steppedAtTick` keeps the §13.1 text).

### 4.5 The document codec (one schema walk)

```ts
/** Why data is being written: decides which Components and fields are included and whether defaults are omitted. */
export type DocumentPurpose = "authored" | "save" | "dump";

export interface EncodeComponentOptions {
  readonly purpose: DocumentPurpose;
  /** Omit fields equal to their default. Default: true for "authored", false otherwise. */
  readonly compact?: boolean;
  /** Reference string for an Entity field value (EntityId -> Stable ID, "~<n>" or null). */
  refOf(entity: EntityId): string | null;
  /**
   * Purpose "dump" only: when given, non-finite numbers are written as "NaN"/"Infinity"/"-Infinity"
   * and their paths appended here instead of pushing TAE7208 (§5.5). Ignored for other purposes.
   */
  readonly nonFinitePaths?: string[];
  /** Purposes "save" and "dump": paths of -0 values (written as 0) are appended here; loading restores -0. */
  readonly negativeZeroPaths?: string[];
}

/**
 * Component data -> document form: entity fields become reference strings, runtime fields are dropped
 * for "authored", `-0` -> 0 (path recorded when negativeZeroPaths is given), optional fields that are undefined are omitted, compact omits defaults
 * (objects whose every field is default collapse to {} and are then omitted inside a parent object;
 * a whole Component that is all-default is written as {}). Pushes TAE7208 for non-finite numbers
 * (except as described for nonFinitePaths).
 */
export function encodeComponentData(
  def: ComponentDefinition | RegisteredComponent,
  data: unknown,
  options: EncodeComponentOptions,
  problems: ValidationProblem[],
  path?: string,
): Record<string, unknown>;

export interface DecodeComponentOptions {
  readonly purpose: DocumentPurpose;
  /** Called for every non-null reference string; the decoded data holds null there until patched. */
  onRef(fieldPath: readonly (string | number)[], ref: string): void;
}

/**
 * Document form -> full Component data: createData(fields, value) default-fills missing fields,
 * entity fields become null (reported through onRef), unknown keys and runtime fields in an
 * "authored" document are problems (TAE1003 path).
 */
export function decodeComponentData(
  def: ComponentDefinition | RegisteredComponent,
  value: unknown,
  options: DecodeComponentOptions,
  problems: ValidationProblem[],
  path?: string,
): Record<string, unknown>;

/** Writes `entity` at a field path reported by onRef (lists and nested objects included). */
export function setFieldAtPath(
  data: Record<string, unknown>,
  fieldPath: readonly (string | number)[],
  value: EntityId | null,
): void;

/** Adds `deltaTicks` to every `tick` field value >= 0 of full Component data (lists and nested objects included); -1 stays. */
export function rebaseTickFields(
  def: ComponentDefinition | RegisteredComponent,
  data: Record<string, unknown>,
  deltaTicks: number,
): void;

/**
 * JSON Schema 2020-12 of a Fields schema (generalized from tools/style_schema.ts). Rules as there,
 * plus vec2/vec3/quat (objects with required x,y(,z)(,w) numbers, additionalProperties false),
 * entity ({ type: ["string","null"], pattern: Stable ID | local ref }), tick (integer >= -1),
 * string format assetId/stableId (pattern). `authored` excludes runtime fields and makes every
 * field optional (documents are compact); `patch` additionally allows null for optional fields
 * ("unset", §4.2). Object `properties` and every other key are written in canonical key order (§3.3).
 */
export function fieldsJsonSchema(
  fields: Fields,
  options: { readonly doc?: string; readonly authored: boolean; readonly patch?: boolean },
): Record<string, unknown>;
```

Implementation note (stream A): (1) The `entity` pattern accepts every reference form a document
may hold (§5.2): a Stable ID, `"~<n>"`, and inside Prefabs `"root"`, child paths and absolute
`"/<id>"` (`^(/?seg(/seg)*|~[1-9][0-9]*)$`, maxLength 513); the stricter "Stable ID | local ref"
would reject every committed Prefab's `parent.entity: "root"`. (2) Encoding details the rules
leave open: vectors and ranges are written whole (every component) or, in compact mode, omitted
when equal to the default; list items and record entries are never omitted; a present optional
field is always written (`{}` when all-default); a written variant always carries its tag; with
`negativeZeroPaths`, `-0` is never treated as equal to a `0` default. (3) Core `mergeData` gains
the fourth parameter `options?: { nullClearsOptional?: boolean }` (§4.2). (4) `applyHierarchy` is
exported from `@toyart/core` and `sampleData(fields, seed, options?: { entity })` from
`@toyart/core/testing`, so world and engine tests can use them.

### 4.6 Tick holds (`TimeControl.hold`, D10)

```ts
// packages/core/src/loop/time.ts (additive)
export interface TimeControl extends FrameTime {
  // ...M01/M02 members unchanged
  /**
   * Stop Ticks until the returned release() is called; Frames keep running (input, frame phases,
   * render). Holds stack: Ticks resume only when every hold is released. Holds are separate from
   * pause(): a paused Game stays paused after the last release, and resume() does not lift a hold.
   * On the last release the Tick accumulator is cleared, so no catch-up burst follows. step() ignores
   * holds (tests and automation drive Ticks explicitly). Calling release() twice is a no-op.
   * `reason` is a short label for logs and automation ("level:level.shelf-one").
   */
  hold(reason: string): () => void;
  /** Reasons of the active holds, oldest first; [] when none. Allocation-free to read. */
  readonly holds: readonly string[];
}
```

Rules: `FrameTime.alpha` stays at its last value while held (render keeps the last interpolated
pose); `droppedTicks` does not grow while held; `hold` and release may be called inside or outside
phases (the effect starts with the next Frame's accumulation). The Simulation gains one internal seam
for engine: `simulation.setStepGuard(guard: (() => void) | null)`, called before every Tick that
`step()` runs, which may throw (engine uses it for TAE7305, §6.6). `time_hold_test.ts` covers: two
stacked holds, release order, pause + hold, no burst after a 2 s hold (Ticks after release equal the
Ticks of a fresh 1-Frame advance), `step()` while held runs, double release.

Implementation note (review fixes): a hold taken during a catch-up Tick (in a System or an
`afterTick`, as LevelControl does at a switch boundary) also ends the rest of that Frame's catch-up,
like a pause does: the leftover whole Ticks are discarded, not counted as dropped. Otherwise a Level
whose Assets load asynchronously would switch k Ticks later than one already prepared (k = the
leftover catch-up Ticks), and the switch Tick would depend on Frame timing (D10). Accumulation still
starts or stops with the next Frame.

---
## 5. Entity documents, references, purposes and the World dump (`@toyart/world`, WLD-04, CORE-12, DEV-16)

### 5.1 The entity entry

```ts
/** A reference in a document: a Stable ID, "~<n>" (local, machine-written), or "/<id>" (absolute, inside Prefabs). */
export type EntityRef = string;

/** Component data in document form: EntityId -> EntityRef, every field optional (compact). */
export type DocumentData<T> = T extends EntityId ? EntityRef | null
  : T extends readonly (infer I)[] ? DocumentData<I>[]
  : T extends object ? { [K in keyof T]?: DocumentData<T[K]> }
  : T;

/** Patches for one Entity: a Component key -> data to merge, or null to remove that Component (instances only). */
export type ComponentPatchDocument = { readonly [K in ComponentName]?: DocumentData<ComponentTypes[K]> | null };

/** One Entity in a Level, Prefab or dump: flat, like SpawnData, plus reserved keys. */
export type EntityDocument =
  & {
    /**
     * Levels, Prefabs: required entry id, one segment (ENTRY_ID_PATTERN, §4.3). Saves and dumps: the
     * Entity's full Stable ID, or "~<n>" for Entities without a uid.
     */
    readonly id: string;
    /** Makes this entry a Prefab instance (§7): the Prefab's Asset ID. */
    readonly $prefab?: string;
    /** Prefab Variant entries only: this entry adds an entity the base does not have (§7.2). */
    readonly $add?: true;
    /** Instance only: child path ("lid", "gear/arm") -> patches. */
    readonly $overrides?: Readonly<Record<string, ComponentPatchDocument>>;
  }
  & ComponentPatchDocument;
```

Reserved entry keys: `id` (a reserved Component name since ADR 0024), `$prefab`, `$add`,
`$overrides`. `$children` is reserved for a later nesting syntax and rejected in M04 (TAE7201
"reserved entry key"); any other key starting with `$` is TAE7201 "unknown entry key". `$overrides`
without `$prefab` is TAE7408; `$add` outside a variant is TAE7201. A Component value `null` is
valid only on an instance entry, inside `$overrides` or in a Prefab Variant patch entry (TAE7408).
A field value `null` on an `optional` field is valid in the same places and means "unset" (§4.2).

### 5.2 References

| Where | `"player"` | `"/player"` | `"~12"` | `null` |
| --- | --- | --- | --- | --- |
| Level entry (and its instances' patches and `$overrides`) | Stable ID in the Level | same as `"player"` | invalid (TAE7206) | no reference |
| Prefab entry | local id inside this Prefab (`"root"`, `"lid"`) | absolute World Stable ID, resolved when spawned | invalid | no reference |
| World dump / Save | Stable ID in the document, else in the live World (`externalRefs: "live"`) | same as `"player"` | Entity without `uid`, local to this document | no reference |

Resolution (`spawnEntityDocuments`, §5.4) is two-pass: every entry is spawned with its entity fields
set to `null`, then every reference is resolved against (1) the Stable IDs and local ids introduced
by this document, (2) `stableIds.get` in the live World, for absolute IDs, and for every Stable ID
of a `save`/`dump` document when `externalRefs` is `"live"` (the default for those purposes;
`"error"` for `authored`). Unresolved references are collected and thrown as one **TAE7206**
(`problems` with every path) before anything is spawned (the resolver checks first, then spawns).

Writing (`save` and `dump`): a reference to a live Entity that has a `uid` is always written as its
Stable ID, whether or not that Entity is selected or saved (Saves hold part of the World, and the
Level re-spawns the rest with the same Stable IDs). Only references to dead Entities and to
uid-less Entities outside the written set are written as `null` and listed in `droppedRefs` (§5.5).

### 5.3 Purposes

```ts
export interface SerializeEntitiesOptions {
  readonly purpose: DocumentPurpose;
  /** Default: every live Entity in ascending EntityId order. Entities with only skipped Components are still written (id only). */
  readonly select?: readonly EntityId[];
  /** Default: true for "authored", false otherwise. */
  readonly compact?: boolean;
  /** Purpose "dump" only: spell non-finite numbers as strings (§5.5). Default false (TAE7208). */
  readonly nonFiniteAsStrings?: boolean;
}
export interface SerializedEntities {
  readonly entities: readonly EntityDocument[];
  /** Name -> current version for every written Component (complete, rule R5). */
  readonly componentVersions: Readonly<Record<string, number>>;
  /** Dotted paths of references written as null: dead targets, or uid-less targets outside the written set. */
  readonly droppedRefs: readonly string[];
  /** Paths of non-finite numbers written as strings (only with nonFiniteAsStrings). */
  readonly nonFinite: readonly string[];
  /** "save" and "dump": paths of -0 values written as 0 (loading restores -0). Empty for "authored". */
  readonly negativeZero: readonly string[];
}

/** World -> entity entries through the schemas (no Prefab grouping; Levels use levelDocumentFromWorld). */
export function serializeEntities(world: World, options: SerializeEntitiesOptions): SerializedEntities;
```

| Purpose | Components written | Fields written | Entities skipped | Default compact |
| --- | --- | --- | --- | --- |
| `authored` | `authored: true` (never `uid`, `prefabInstance`, `characterState`, `characterIntent`, `feelPose`, `animatorPose`) | non-runtime | none | true |
| `save` | `persist: true` | all | `persistence.save === false` | false |
| `dump` | all | all | none | false |

`id` is the `uid` value when present, else `"~<EntityId>"`. Entries keep the ascending EntityId order.

`-0`: the `authored` purpose writes `0` (authored data describes a starting state, never live
bits). `save` and `dump` write `0` and list the path in `negativeZero`; loading writes `-0` back
before decoding, so a Save or dump reproduces the State Hash of the live World bit for bit
(`hashWorld` distinguishes `0` and `-0`).

Implementation note (review fixes): a record key that is empty or holds `.`, `[`, `]` or `"` is a
quoted step in these paths (`entities[0].scores.scores["a.b"]`), written by core's
`joinDocumentPath` (the encoder and `normalizeDocumentValue` share it) and read by
`parseDocumentPath`, so each path names exactly one value and such keys round-trip bit for bit.

### 5.4 Spawning entity documents

```ts
export interface SpawnEntityDocumentsOptions {
  readonly purpose: DocumentPurpose; // "authored" for Levels/Prefabs, "save"/"dump" for round trips
  /**
   * Component name -> version the entries were written with; complete (rule R5, TAE7201 for a used
   * Component without an entry). Older data is migrated first, in "full" mode (entries passed here
   * are complete; Prefab layers are migrated and merged by resolveLevel/resolvePrefab before this).
   */
  readonly componentVersions: Readonly<Record<string, number>>;
  /** Skip entries with persistence.editorOnly (default true; the M08 editor passes false). */
  readonly skipEditorOnly?: boolean;
  /** Where Stable IDs absent from the document resolve (§5.2). Default "live" for save/dump, "error" for authored. */
  readonly externalRefs?: "live" | "error";
  /** Paths whose 0 is restored to -0 (a Save's or dump's `negativeZero`). */
  readonly negativeZero?: readonly string[];
}

/**
 * Validate every entry (TAE1001 unknown Component with did-you-mean, TAE1003 data with paths,
 * TAE7206 references, TAE1009 duplicate Stable IDs), then spawn in entry order with references
 * patched in a second pass, then applyHierarchy(world). Stable IDs become `uid`; "~<n>" ids do not.
 * Inside a phase the spawns are deferred like world.spawn (pending until the phase-end flush) and
 * applyHierarchy is left to core.hierarchy. Returns the EntityIds in entry order (undefined for skipped entries).
 */
export function spawnEntityDocuments(
  world: World,
  entries: readonly EntityDocument[],
  options: SpawnEntityDocumentsOptions,
): readonly (EntityId | undefined)[];
```

Exit criterion 2 (round trip): for every Component registered by the engine Plugins, a test Entity
with seeded non-default data (and an `entity` field pointing at a second Entity where the schema has
one) goes World → `serializeEntities(dump)` → `JSON.stringify` → `JSON.parse` →
`spawnEntityDocuments` in a fresh Game → `equalsData` per Component, references mapped to the new
EntityIds; and the same through `encodeDocumentBinary`/`decodeDocumentBinary` of a `worldDump`
(`engine/src/serialization_roundtrip_test.ts`, sample data from `core/src/testing/sample_data.ts`
`sampleData(fields, seed)`: every field in range, some number fields `-0`, no non-finite values).
The `save`/`dump` round trips assert equal data **and** equal `hashWorld` (so `-0` survives through
`negativeZero`); the `authored` round trip asserts equality after resetting runtime fields to their
defaults and `-0` to `0`.

### 5.5 The World dump (`worldDump` v1)

```ts
export interface WorldDumpDocument extends DocumentEnvelope {
  readonly type: "worldDump";
  readonly formatVersion: 1;
  readonly tick: number;
  readonly seed: number;
  /** LevelControl.current (name) and currentId at dump time. */
  readonly level: { readonly name: string | null; readonly id: string | null };
  /** "dump" or "save". */
  readonly purpose: "dump" | "save";
  readonly componentVersions: Readonly<Record<string, number>>;
  readonly droppedRefs: readonly string[];
  /** "dump" only: paths ("entities[4].lean.angleDeg") whose non-finite number was written as a string. Empty for "save". */
  readonly nonFinite: readonly string[];
  /** Paths whose value was -0 (written as 0); loadWorldDump restores -0. */
  readonly negativeZero: readonly string[];
  readonly entities: readonly EntityDocument[];
}

export interface DumpWorldOptions {
  readonly select?: readonly EntityId[];
  /** Only these Components (plus id). */
  readonly components?: readonly ComponentName[];
  /** Default "dump". */
  readonly purpose?: "dump" | "save";
}
export function dumpWorld(world: World, options?: DumpWorldOptions): WorldDumpDocument;
/**
 * Spawn a dump into a World (tests, bug repro). Does not despawn existing Entities. Every `tick`
 * field value >= 0 (lists and nested objects included) is rebased by `world tick − dump.tick`, so
 * timers keep their remaining time; -1 ("none") stays -1. Stable IDs absent from the dump resolve
 * in the live World (§5.2).
 */
export function loadWorldDump(world: World, dump: WorldDumpDocument): readonly (EntityId | undefined)[];
```

The same Tick rebasing applies to M10's `save` purpose (the seam: `rebaseTickFields(def, data,
deltaTicks)` in core's codec, used by `loadWorldDump`).

`game.dumpWorld(options)` and `toyart.dumpWorld(options)` return it; `JSON.stringify(dump, null, 2)`
is the bug-report form (DEV-16). A 300-Entity dump stays under 2 ms (bench, §17.5).

Non-finite numbers: with purpose `"dump"`, `dumpWorld` encodes through `normalizeDocumentValue(...,
{ nonFinite: "string" })`, so a NaN position is written as `"NaN"` (likewise `"Infinity"`,
`"-Infinity"`) and its path is listed in `nonFinite`; it never throws for them, because a bug report
must capture the broken state. With purpose `"save"` (and in every Level, Prefab and other document)
non-finite numbers stay TAE7208. `loadWorldDump` turns the strings listed in `nonFinite` back into
numbers before decoding (other strings in number fields are TAE1003), and the `0` values listed in
`negativeZero` back into `-0`. The generated `world-dump.schema.json` allows
`number | "NaN" | "Infinity" | "-Infinity"` for number fields. `world_dump_test.ts` covers both
purposes, the round trip (equal `hashWorld`, `-0` included), Tick rebasing (a tween started 10
Ticks before the dump has 10 elapsed Ticks after loading into a World at another Tick) and a
reference from a selected Entity to an unselected Entity with a `uid` (written as its Stable ID,
resolved on load).

Implementation note (stream B): (1) The two-pass spawn adds a Component in the second pass only
when it has a forward reference (a target later in the batch); every other Component spawns with
its references in place, so query hooks (physics joints) see complete data. (2) Core validation
rejects non-finite numbers, so `loadWorldDump` spawns those fields as 0 and then writes the
non-finite value in place; the format's `validate` checks them as 0. (3) The Tick-rebasing test
uses `squash.startTick`: `tweens` holds no `tick` field (its `elapsed` is in seconds).

Implementation note (review fixes): loading a dump from a later Tick into an earlier World could
rebase a Tick to -1 ("none") or below (an invalid Tick number). `rebaseTickFields` now clamps a
rebased Tick at 0, the earliest Tick, and `loadWorldDump` rebases only the Components the dump
entry wrote (by name or former name), not ones that spawn hooks added.
---

## 6. Levels (WLD-01, WLD-02, WLD-12, WLD-14, WLD-05)

### 6.1 The Level document (`level` v2)

```ts
export interface LevelSettings {
  /** Applied before Entities spawn; absent = keep the Game's current Perspective (M02 rule). */
  readonly perspective?: Perspective;
  /** M03 §12.3, applied after the Perspective; JSON form of StyleSpec (preset id, full preset, or { blend, overrides }). */
  readonly style?: StyleSpec;
  readonly styleTransition?: StyleTransitionOptions;
  /** Recipe Asset ID; reserved until M11: must be absent or null (TAE7304). */
  readonly recipe?: string | null;
}

export interface LevelDocument extends DocumentEnvelope {
  readonly type: "level";
  readonly formatVersion: 2;
  readonly id: string; // "level.<name>"
  /** camelCase; what LevelControl.current, recordings and logs show. */
  readonly name: string;
  readonly doc?: string;
  readonly settings?: LevelSettings;
  /** The Level's Chunk Key (§8); default { x: 0, z: 0 }. */
  readonly chunk?: ChunkKey;
  /** Name of a registered Level Script, run after spawning (like LevelDefinition.setup). */
  readonly script?: string;
  /** Required and complete: every Component key used in `entities` (patches included) -> its version (rule R5). */
  readonly componentVersions: Readonly<Record<string, number>>;
  /** Entry ids removed from this Level; no entry may use them again (TAE7201). Sorted, unique. */
  readonly retiredIds?: readonly string[];
  /** Chunk Content: every entry has an "id"; `transform.position` values are absolute World Positions (§8). */
  readonly entities: readonly EntityDocument[];
}
```

Example (excerpt of `apps/sandbox/content/levels/assets-demo.level.json`; §14.6 lists every entry):

```json
{
  "$schema": "../schemas/level.schema.json",
  "type": "level",
  "formatVersion": 2,
  "id": "level.assets-demo",
  "name": "assetsDemo",
  "doc": "Walk the skinned wind-up toy between Prefab props; import a GLB named prop-new.glb to fill the pedestal.",
  "settings": { "perspective": "full3d", "style": "diorama" },
  "chunk": { "x": 0, "z": 0 },
  "componentVersions": {
    "camera": 1,
    "collider": 1,
    "mesh": 1,
    "model": 1,
    "rigidBody": 1,
    "spawnPoint": 1,
    "transform": 1
  },
  "entities": [
    {
      "id": "floor",
      "transform": { "position": { "x": 0, "y": -0.25, "z": 0 } },
      "mesh": {
        "shape": "roundedBox",
        "size": { "x": 24, "y": 0.5, "z": 16 },
        "color": "felt-grass",
        "family": "felt"
      },
      "collider": { "shape": { "kind": "box", "size": { "x": 24, "y": 0.5, "z": 16 } } },
      "rigidBody": { "kind": "fixed" }
    },
    {
      "id": "player",
      "$prefab": "prefab.windup-toy",
      "transform": { "position": { "x": -6, "y": 0.5, "z": 2 } }
    },
    { "id": "camera", "camera": { "follow": "player", "rig": "auto" } },
    {
      "id": "crate-1",
      "$prefab": "prefab.toy-crate",
      "transform": { "position": { "x": 2, "y": 0, "z": -1 } }
    },
    {
      "id": "crate-red",
      "$prefab": "prefab.toy-crate-red",
      "transform": { "position": { "x": 4, "y": 0, "z": 1 } },
      "$overrides": { "lid": { "mesh": { "color": "collectible" } } }
    },
    {
      "id": "drop-pedestal",
      "transform": { "position": { "x": 0, "y": 0.5, "z": -4 } },
      "model": { "asset": "mesh.prop-new" }
    },
    {
      "id": "spawn-default",
      "transform": { "position": { "x": -6, "y": 0.5, "z": 2 } },
      "spawnPoint": { "name": "default" }
    }
  ]
}
```

Rules: every entry has a unique `id` matching `ENTRY_ID_PATTERN` (TAE7301 for a missing one,
TAE7201 for a multi-segment or `"root"` id or one listed in `retiredIds`, TAE1009 for duplicates, all
with paths). Entries keep their order; Prefab expansions are inserted in place (root, then children
in Prefab order, depth first). `settings`, `chunk`, `script` and `retiredIds` are optional;
`componentVersions` is required (R5). A Spawn Point and the Entities it places use the same
position convention: a Character Controller's `transform.position` is its **capsule center**
(M02), so the 1 m toy's Spawn Point stands 0.5 m above the floor.

### 6.2 Version 1 and the 1 → 2 migration

Version 1 is the JSON form of the M01–M03 `LevelDefinition` (`type: "level"`, `formatVersion: 1`,
`name`, `doc?`, `perspective?`, `style?`, `styleTransition?`, `entities: SpawnData[]` without ids).
`level_v1_to_v2.ts` (doc: "Level-wide values move into settings; ids for the Level and every Entity"):

1. `id` = `"level." + kebab(name)` (`shelfOne` → `level.shelf-one`).
2. `perspective`, `style`, `styleTransition` move into `settings` (only those present).
3. `chunk` = `{ "x": 0, "z": 0 }`; `componentVersions` = 1 for every Component key present in any
   entity (sorted), the one place where "absent means version 1" applies.
4. Each entity gets an id. `kebab(text)` is exact: split camelCase boundaries (`shelfOne` →
   `shelf One`), fold to ASCII by NFKD and dropping non-ASCII code points, lower-case, replace every
   run of `[^a-z0-9]+` with `-`, trim `-` at both ends, cut to 40 characters, trim a trailing `-`
   again. The candidate is `kebab(name.value)` when the entity has a `name` Component; when the
   candidate is empty, is `root` or fails `ENTRY_ID_PATTERN`, it is `entity-<index+1>`. A candidate
   already taken (by an assigned id or by any other entity's pending candidate) gets the first
   free suffix `-2`, `-3`, … (cut so the result stays ≤ 40 characters), checked in a loop against
   every assigned and pending id, in entry order.

Declared paths: `moves: { "perspective": "settings.perspective", "style": "settings.style",
"styleTransition": "settings.styleTransition" }`, no `removes`. The fixture includes the id edge
cases: names `Root`, `🙂`, a 60-character name, `a/b`, and the colliding trio `gear`, `gear`,
`gear-2` (→ `gear`, `gear-3`, `gear-2`). The path-based leaf diff passes with
zero problems on `testdata/level-v1.level.json` (42 entities covering every M02/M03 Component that
appears in sandbox Levels), and the output equals `testdata/level-v1-migrated.level.json` byte for
byte (exit criterion 2). `level_v1_to_v2_test.ts` also runs a deliberately broken copy of the step
that forgets `styleTransition` and expects TAE7204 naming `styleTransition.durationS`, although the
fixture's other entries still contain equal values elsewhere (the case a value-presence check missed).

### 6.3 `LevelDefinition` moves to `@toyart/world` (same signature, additive `id`)

```ts
export interface LevelDefinition {
  readonly name: string;
  readonly doc?: string;
  /** Optional Asset ID, shown as LevelControl.currentId. */
  readonly id?: string;
  readonly entities?: readonly SpawnData[];
  readonly setup?: (world: World, ctx: LevelContext) => void;
  readonly perspective?: Perspective;
  readonly style?: StyleSpec;
  readonly styleTransition?: StyleTransitionOptions;
}
export interface LevelContext {
  readonly random: SeededRandom; // deriveSeed(world.seed, "level", name)
  readonly log: Logger; // category "level"
  /** Spawn Point name of the request (default "default"). */
  readonly spawnPoint: string;
}
export function defineLevel(definition: LevelDefinition): LevelDefinition;

/** Any Level a load or request accepts. */
export type LevelSource = LevelDefinition | LevelDocument | string; // string = Asset ID ("level.tabletop")
```

### 6.4 Level Scripts

```ts
/** Code that runs after a Level's Entities spawn; same signature as LevelDefinition.setup. */
export type LevelScript = (world: World, ctx: LevelContext) => void;

/** Resource "levelScripts". */
export interface LevelScripts {
  /** TAE7303 for a duplicate name. Name: camelCase. */
  register(name: string, script: LevelScript): void;
  has(name: string): boolean;
  get(name: string): LevelScript; // TAE7303 with did-you-mean
  names(): readonly string[];
}
```

`createGame({ levelScripts: { tabletop: removeCollectedGears } })` registers at creation; Plugins may
register in `setup`. A document naming an unknown script fails validation (TAE7303) before the switch.

### 6.5 Loading (`loadLevelNow`, extends M03 §11.4)

Resolve (async, outside the Tick; only for `LevelDocument`/Asset ID sources):

1. Asset ID → `assets.document(id)` (migrated, validated `LevelDocument`).
2. `assets.preload(dependencies(id, { transitive: true }))` with progress (AST-12); failures do not
   abort: each failed Asset is listed in one **TAE7308** warning and renders as a placeholder.
3. `resolveLevel(doc)` migrates every document layer (§4.1), expands Prefab instances (§7), checks
   references, Stable IDs, Component names and data (TAE1001/1003/7206/1009/7303/7304), producing
   `ResolvedLevel { document, entries, scriptName }`.

**A missing or failed Prefab** (unknown ID, failed load, or a Prefab that fails its own
validation) does not fail the Level. Its instance entry spawns one Entity with the entry's id, the
entry's own Component patches decoded as full data (Components that fail validation are dropped
and listed), and `model { asset: "" }` unless the patches carry a renderable, so render draws the
checker toy block (§12.7) with TAE7004 `cause: "prefab.x missing"`. TAE7401 (or the load error) is
logged, and the instance's `$overrides` and every reference to its children (`crate-1/lid`) are
set aside, written as `null`, and listed in the Level's **TAE7308** warning instead of failing with
TAE7407/TAE7206. Its `prefabInstance` is `{ prefab, path: "", unresolved: true }`, and saving
writes the original entry back unchanged (§6.8). The importer treats the same situation as an
error for committed content (§11.2 step 6), so this path exists for dev edits and for M06 server
content.

Switch (synchronous, at a Tick boundary, outside phases; the M03 order with M04 additions marked +):

1. Throw TAE1110 inside a phase; validate (already resolved).
2. Despawn every Entity, `world.flush()`.
3. `physics.reset()`.
4. Perspective, then style (`settings`).
5. Spawn: code `entities` as before (no ids) **+** resolved entries through `spawnEntityDocuments`
   (two-pass references, `applyHierarchy`).
6. `setup` or the named script, with `ctx.spawnPoint`.
7. **+** Spawn Point placement: `placeAtSpawnPoint(world, ctx.spawnPoint)` moves every `atSpawnPoint`
   Entity (§6.7).
8. `physics.settle()`; `LevelControl` notes the load; the browser prewarm runs (M03 §11.4).
9. **+** The previous Level's `AssetGroup` is released (after the new one was acquired, so shared
   Assets never unload).

### 6.6 `LevelControl` (Resource `level`, moved and widened)

```ts
export interface LevelRequestOptions {
  /** Spawn Point to place atSpawnPoint Entities at (default "default"; a missing name keeps authored positions, TAE7306 warning when not "default"). */
  readonly spawnPoint?: string;
  /** Default { kind: "cut" }. */
  readonly transition?: LevelTransition;
  /** Progress of the asset preload (AST-12). */
  readonly onProgress?: (progress: LoadProgress) => void;
}
export type LevelTransition =
  | { readonly kind: "cut" }
  | { readonly kind: "fade"; readonly durationS: number /* out and in, each; default 0.35 */ };

export interface LevelControl {
  readonly current: string | null; // name
  readonly currentId: string | null; // Asset ID when loaded from one (or LevelDefinition.id)
  readonly pending: string | null; // name or Asset ID of the pending request
  /** "idle" | "fadingOut" | "loading" | "fadingIn". */
  readonly phase: LevelPhase;
  /** 0 = fully visible, 1 = fully faded (render's fade overlay reads it; Tick-counted). */
  readonly fade: number;
  /** Resolves after the requested Level is live (rejects with the load error). */
  readonly ready: Promise<void>;
  /** Validates code Levels at once (throws); queues the switch. A second request replaces the first (TAE7309 warning); a request before the Simulation exists throws TAE7310. */
  request(level: LevelSource, options?: LevelRequestOptions): void;
  /** The last loaded document (resolved), or null for code Levels. Hot apply diffs against it. */
  readonly document: Readonly<LevelDocument> | null;
}
export type LevelPhase = "idle" | "fadingOut" | "loading" | "fadingIn";
```

Timing (D10), the same in browser and headless Games:

1. **Request** at Tick `T` (inside a phase: the request is recorded and the resolve of §6.5 starts at
   the phase-end; outside phases: at once). Code Levels skip resolving.
2. **Fade-out** runs `ceil(durationS · tickRate)` Ticks (0 for `cut`); `phase = "fadingOut"`,
   `fade` rises linearly to 1.
3. **Boundary B** (the `simulation.afterTick` after the last fade-out Tick, or the request itself when
   it was made outside phases with a `cut`): if the resolve has finished (or every document is
   already loaded and every dependency is `ready` or `failed`, which lets `resolveLevel` finish
   synchronously), the switch runs here. Otherwise LevelControl calls
   `time.hold("level:<id>")` and sets `phase = "loading"`: the browser loop keeps rendering Frames
   (fade stays 1) without Ticks; when the resolve promise settles, its continuation (outside phases,
   between Frames) runs the switch of §6.5 and then releases the hold. No Tick ran between B and the
   switch, so the switch Tick is `T + fadeOutTicks` whatever the load took.
4. **Fade-in** runs the same number of Ticks; `phase = "fadingIn"`, then `"idle"`; `ready` resolves
   after the switch (it does not wait for the fade-in).

Headless driving: `step()` ignores holds by design (§4.6), so engine installs a step guard that
throws **TAE7305** "Level assets are still loading" before running a Tick while `phase ===
"loading"`; the Ticks already run in that `step()` call stay (the throw happens at a boundary). Use
**`game.stepAsync(ticks)`** (§14.1), which runs exactly `ticks` Ticks and awaits `level.ready`
whenever the phase is `"loading"` at a boundary, so a headless route through a portal produces the
same Ticks as the browser. Replays (`replayRecording`) step through `stepAsync`, so recordings that
cross a portal stay deterministic. `game.loadLevel(level, options)` = request + await `ready`
(outside phases; still synchronous inside the call for code Levels, as in M01, so the M02 recordings
keep their hashes). A failed resolve (TAE7201/7302/7303/…) rejects `ready`, releases the hold and
keeps the current Level (`phase` back to `"idle"`, `fade` to 0 over the fade-in Ticks).

Implementation note (stream B): code Levels keep the M03 boundary (inside a phase: right after the
current Tick; outside phases: after the next Tick that runs), so the M02 Input Recordings and the
M03 Level tests are unchanged; the "request itself" boundary applies to Level documents and Asset
IDs. Resolving first tries a synchronous path (every document loaded, every dependency ready or
failed: no hold), otherwise loads with progress. A document given as a value runs `loadDocument`
first (D16); entries without an `id` there throw TAE7301 directly, while a Level file without ids
fails in the document loader with one TAE7201 whose problems start with "TAE7301:". Spawn Point
placement (step 7) also runs for code Levels; without the marker nothing moves (D6).

`BrowserGameOptions.startLevel` (Asset ID) becomes live: `start()` loads it when `level` is unset;
both set → **TAE9011**. `GameOptionsBase.level` widens to `LevelSource`.

### 6.7 Spawn Points and portals (WLD-14)

```ts
/** "spawnPoint": a named place atSpawnPoint Entities arrive at. Uses the Entity's transform position and rotation. */
export const SpawnPoint = defineComponent("spawnPoint", {
  doc:
    "A named place where atSpawnPoint Entities (the Player) arrive when a Level loads with this Spawn Point.",
  fields: { name: field.string({ default: "default", maxLength: 32 }) },
});

/** "atSpawnPoint": marker for Entities that Spawn Points place and portals send (the Player). */
export const AtSpawnPoint = defineComponent("atSpawnPoint", {
  doc:
    "Marker: a Level load moves this Entity to the requested Spawn Point, a levelPortal sends it on, and hot reload keeps its runtime transform.",
  fields: {},
});

/** "levelPortal": a sensor that sends atSpawnPoint Entities to another Level. Needs a sensor collider (M02). */
export const LevelPortal = defineComponent("levelPortal", {
  doc:
    "Sends an atSpawnPoint Entity (the Player) that enters this sensor to another Level (level or codeLevel; exactly one is set).",
  fields: {
    level: field.assetId("level", {
      dependency: false,
      doc:
        "The target Level's Asset ID (a link: checked by the importer, never preloaded with this Level).",
    }),
    codeLevel: field.string({
      maxLength: 64,
      doc: "Name of a code Level in createGame({ levels }), when the target is code.",
    }),
    spawnPoint: field.string({ default: "default", maxLength: 32 }),
    transition: field.enum(["cut", "fade"], { default: "fade" }),
    fadeS: field.number({ default: 0.35, min: 0, max: 3, unit: "s" }),
    enabled: field.boolean({ default: true, doc: "Game code toggles it (the demo's gear gate)." }),
  },
});

/** Live Entity with spawnPoint.name === name (lowest EntityId), or null. */
export function findSpawnPoint(world: World, name: string): EntityId | null;
/**
 * Writes the Spawn Point's World Position and rotation into the `transform` of every Entity with
 * `atSpawnPoint` (several Entities share the point; spreading them is game code). Returns how many
 * moved; 0 and TAE7306 (warning, unless name is "default") when no Spawn Point has the name. Called
 * outside phases during the switch, before physics.settle(), so freshly spawned bodies start there
 * with zero velocity.
 */
export function placeAtSpawnPoint(world: World, name: string): number;
```

World reads no input or physics Component here: what moves is decided only by the `atSpawnPoint`
marker, which the Player Prefabs carry (`prefab.windup-toy`, `prefab.windup-player`). Code Levels
that add no `atSpawnPoint` are untouched (D6).

System **`engine.levelPortals`** (postTick, after label `physicsWriteback`): for each
`triggerEntered` whose trigger has an enabled `levelPortal` and whose other Entity has
`atSpawnPoint`, call `level.request(portal.level || portal.codeLevel, { spawnPoint, transition })`
once (a second portal in the same Tick is ignored; a request while `level.pending` is set is
ignored). Exactly one of `level` and `codeLevel` must be non-empty: the world format's `validate`
reports both-set or both-empty as TAE7201 in documents, and the System logs TAE7302 once per
Entity for code-spawned portals. A portal target is a **link**, not a dependency: it is listed in
the manifest entry's `links`, checked to exist by `assets:check`, shown by `usages`, and loaded
only when the portal fires (the Tick hold covers the load, §6.6). `GameOptionsBase.levels?: Readonly<Record<string, LevelDefinition>>` lets portals name code
Levels. The browser overlay `engine/src/glue/level_fade.ts` sets the `engine-fade` DOM slot's opacity
from `level.fade`, interpolated by the Frame alpha (UI is HTML/CSS).

### 6.8 Saving a Level (WLD-01 "save")

```ts
export interface LevelSaveOptions {
  /** The document the World was loaded from: name, settings, script, entry order and unspawned entries come from it. */
  readonly base: LevelDocument;
  /**
   * Default false: a base entry whose Entity is not alive is kept verbatim. true (the M08 editor's
   * explicit delete): such entries are removed and their ids appended to `retiredIds`.
   */
  readonly removeMissing?: boolean;
}
/**
 * World -> Level document (authored purpose, compact), as a **merge onto `base`**:
 * - Base entries are visited in base order. An entry with a live Entity of that Stable ID is
 *   rewritten from the World. An entry without one (not spawned: `persistence.editorOnly`, an
 *   unresolved Prefab; or despawned by gameplay or a Level Script) is copied verbatim unless
 *   `removeMissing`.
 * - A plain entry is rewritten as the compact encoding of its live Components.
 * - An instance entry (prefabInstance.path "") is rewritten as: every patch key the base entry
 *   already had, with its live value **even when that value equals the resolved Prefab's** (an
 *   author's pin stays a pin), plus diffs against the resolved Prefab for keys it did not have;
 *   `$overrides` the same way per child path; removed Components as `null`, cleared optional fields
 *   as `null` (§4.2). Its children are not written separately. An unresolved instance is copied
 *   back unchanged.
 * - Live Entities with a `uid` that no base entry names are appended in EntityId order (entries
 *   whose uid has a "/" belong to their instance and are never appended).
 * - Entities without a `uid` (script and System spawns) are not written.
 * - `componentVersions` = current version of every Component the result uses (R5); `retiredIds` =
 *   base's plus the ids removed by `removeMissing`.
 */
export function levelDocumentFromWorld(world: World, options: LevelSaveOptions): LevelDocument;
```

`save_level_test.ts`: load → save → `formatDocument` equals the committed (canonical) file for
`assets-demo`, `tabletop` and `shelf-one`; after moving a crate and recoloring an instance child, the
saved document holds exactly that `transform` patch and one `$overrides` entry. Further cases, each
surviving load → save byte for byte: an `editorOnly` entry, an entry despawned by a Level Script, an
instance whose patch pins a value equal to the Prefab's (then the Prefab changes: the pin still
wins), an instance of a missing Prefab, and `removeMissing: true` (entry gone, id in `retiredIds`).

Implementation note (stream B): three rules keep load -> save byte for byte. (1) Plain entries pin
their keys like instance entries: a field the base entry wrote is written again with its live value,
even when it equals the default. (2) A parented Entity's `transform` is derived by core.hierarchy,
so saving writes the authored transform (the base entry's, or the resolved Prefab's for instance
children) instead of the derived one. (3) A reference that was set aside because it points into a
missing Prefab (null at runtime) is written back as the authored string.

Implementation note (review fixes): (1) Pins follow the field schema: an author-pinned variant whose
live case differs from the pinned case is written whole (no keys of the old case as null), and only
optional fields are written as null. (2) A record merges key-wise on load, so an instance patch
writes a record key the live data dropped as null when the record's values are optional; any other
dropped key cannot be expressed as a patch, and saving throws the new **TAE7311** instead of writing
a Level that loads different data.

### 6.9 Hot apply (AST-09 for documents)

```ts
export interface LevelDiff {
  readonly spawn: readonly string[]; // Stable IDs new in the document
  readonly despawn: readonly string[]; // Stable IDs gone from the document
  /** Stable ID -> Component names whose authored data changed (null value = removed). */
  readonly change: Readonly<Record<string, readonly string[]>>;
  readonly settingsChanged: boolean;
}
export function diffResolvedLevels(before: ResolvedLevel, after: ResolvedLevel): LevelDiff;
/** Applies a diff at a Tick boundary (outside phases): remove + add for changed Components (physics rebuilds through its hooks), spawn/despawn by Stable ID, then applyHierarchy. */
export function applyLevelDiff(world: World, after: ResolvedLevel, diff: LevelDiff): void;
```

Rules: when a document (the current Level, or a Prefab it uses, or an Animation Graph) changes, the
engine re-resolves the current Level and applies the diff at the next Tick boundary. Components not
in the diff are untouched. Entities with `atSpawnPoint` keep their runtime `transform` even when the
author changed it (their authored position matters only when no Spawn Point exists), and keep
`characterState`; their other changed Components are applied. `settingsChanged` re-applies style
(instant) and Perspective.
A document that fails to load logs **TAE7307** with the problems and keeps the running Level.
Entities without a `uid` are never touched. `lastHotReload()` records `{ assetId, file, receivedAt,
appliedAt, tick, diff counts }` (automation, e2e timing).

Implementation note (stream B): a failed reload keeps the previous value in the registry, so hot
apply first awaits the changed Asset's `ready` and reports TAE7307 when it rejects. Changed
Components that are `characterState`/`characterIntent` are never replaced.

Implementation note (integration): a changed `transform` on an Entity that has one is overwritten
in place (`world.add`), not removed and added: the removal left `collider`/`characterController`
Entities without a transform for a moment, so physics logged TAE6103 (a demo mouse on hot reload).
Physics follows the written transform like a teleport in its next sync. `hot_apply_test.ts` covers
it.

---

## 7. Prefabs (WLD-03)

### 7.1 The Prefab document (`prefab` v1)

```ts
export interface PrefabDocument extends DocumentEnvelope {
  readonly type: "prefab";
  readonly formatVersion: 1;
  readonly id: string; // "prefab.<name>"
  readonly doc?: string;
  /** Makes this Prefab a Prefab Variant of another Prefab. */
  readonly base?: string;
  /** Required and complete (rule R5). */
  readonly componentVersions: Readonly<Record<string, number>>;
  /**
   * Child paths renamed since earlier versions of this Prefab: old path -> new path ("lid" -> "cover").
   * Applied to `$overrides` keys of instances and to saved Stable IDs ("crate-1/lid") during
   * resolution, so a rename never breaks a Level or a Save.
   */
  readonly renamed?: Readonly<Record<string, string>>;
  /** Entry ids removed from this Prefab; no entry may use them again (TAE7201). */
  readonly retiredIds?: readonly string[];
  /**
   * Non-variants: entries[0] is the root with "id": "root" and no parent (it may itself be an
   * instance, `$prefab`); other entries reach the root through parent. Variants: patch entries
   * (matched by id, no parent) and `$add` entries (new ids, with parent).
   */
  readonly entities: readonly EntityDocument[];
}
```

```json
{
  "$schema": "../schemas/prefab.schema.json",
  "type": "prefab",
  "formatVersion": 1,
  "id": "prefab.toy-crate",
  "doc": "A wooden toy crate with a felt lid; static collider.",
  "componentVersions": { "collider": 1, "mesh": 1, "parent": 1, "rigidBody": 1, "transform": 1 },
  "entities": [
    {
      "id": "root",
      "mesh": {
        "shape": "roundedBox",
        "size": { "x": 0.8, "y": 0.6, "z": 0.6 },
        "color": "light-wood",
        "family": "wood"
      },
      "collider": { "shape": { "kind": "box", "size": { "x": 0.8, "y": 0.6, "z": 0.6 } } },
      "rigidBody": { "kind": "fixed" },
      "transform": {}
    },
    {
      "id": "lid",
      "parent": { "entity": "root", "position": { "x": 0, "y": 0.33, "z": 0 } },
      "mesh": {
        "shape": "roundedBox",
        "size": { "x": 0.84, "y": 0.06, "z": 0.64 },
        "color": "tomato",
        "family": "felt"
      },
      "transform": {}
    }
  ]
}
```

Variant:

```json
{
  "type": "prefab",
  "formatVersion": 1,
  "id": "prefab.toy-crate-red",
  "base": "prefab.toy-crate",
  "doc": "The toy crate painted red, with a gear on the lid.",
  "componentVersions": { "mesh": 1, "parent": 1 },
  "entities": [
    { "id": "root", "mesh": { "color": "hazard", "family": "paintedMetal" } },
    {
      "id": "gear",
      "$add": true,
      "$prefab": "prefab.gear",
      "parent": { "entity": "lid", "position": { "x": 0, "y": 0.2, "z": 0 } }
    }
  ]
}
```

Nested (`apps/sandbox/content/prefabs/crate-stack.prefab.json` and the identical fixture
`world/testdata/prefabs/crate-stack.prefab.json`): an empty root plus three `prefab.toy-crate`
instances, so it spawns **7** Entities.

```json
{
  "$schema": "../schemas/prefab.schema.json",
  "type": "prefab",
  "formatVersion": 1,
  "id": "prefab.crate-stack",
  "doc": "Three toy crates stacked; the top lid is painted in the collectible color.",
  "componentVersions": { "mesh": 1, "parent": 1, "transform": 1 },
  "entities": [
    { "id": "root", "transform": {} },
    {
      "id": "bottom",
      "$prefab": "prefab.toy-crate",
      "parent": { "entity": "root", "position": { "x": 0, "y": 0.3, "z": 0 } }
    },
    {
      "id": "middle",
      "$prefab": "prefab.toy-crate",
      "parent": { "entity": "bottom", "position": { "x": 0.05, "y": 0.66, "z": 0 } }
    },
    {
      "id": "top",
      "$prefab": "prefab.toy-crate",
      "parent": { "entity": "middle", "position": { "x": -0.04, "y": 0.66, "z": 0.02 } },
      "$overrides": { "lid": { "mesh": { "color": "collectible" } } }
    }
  ]
}
```

### 7.2 Semantics (resolution order is fixed)

`resolvePrefab(id)` produces a flat list of `ResolvedEntry { path, data, prefab }` (`path` = `""` for
the root, `"lid"`, `"gear/arm"` for nested children; `data` = complete document-form Component map):

0. **Migrate each layer first.** Every document in the chain (this Prefab, its base chain, every
   nested Prefab) is migrated to current Component versions with **its own** `componentVersions`
   before any merge (§4.1 "Migration order"): complete entries in `"full"` mode, patch entries
   (variant patches, instance entries, `$overrides`) in `"patch"` mode. The merge below therefore only
   ever combines current-version data, and an inheriting patch never gains an old default.
1. **Base.** Non-variant: its entries. Variant: resolve `base` first (recursively; a variant of a
   variant is fine), then apply the variant's entries. A patch entry (no `$add`) names a resolved
   path and merges its Components (core `mergeData` semantics with `nullClearsOptional`: objects
   field-wise, lists replaced whole, variant tag change replaces) or removes them (`null`); it may
   not carry `parent` (TAE7201) and an id the base does not have is **TAE7406** ("patch entry \"x\"
   matches no entity of base prefab.y; add `\"$add\": true` to add one"). An `$add` entry appends a
   new entity, which must reach the root through `parent` (TAE7406); an `$add` id the base already
   has is TAE7201 ("base prefab.y gained an entity \"x\"; rename the added entity"), so a later
   base edit can never silently turn an addition into a patch. A variant cannot delete entities in
   M04.
2. **Nested instances.** An entry with `$prefab` expands to that Prefab's resolved list; the nested
   root takes the entry's `id` as its path, children become `<id>/<childPath>`; the entry's own
   Components patch the nested root, its `$overrides` patch nested children by child path
   (TAE7407 for an unknown path, after mapping old paths through the nested Prefab's `renamed`).
   Entry ids are single segments, so `<id>/<childPath>` can never equal another entry's id.
3. **References** inside the Prefab are local paths (`"root"`, `"lid"`, `"gear/arm"` from the outer
   Prefab's point of view); a reference starting with `/` is absolute and resolved when spawned.
4. **Depth** ≤ 8 nested Prefabs (TAE7404); a Prefab reaching itself through `base` or nesting is
   TAE7403 with the chain. **Size**: the resolver counts expanded entries before allocating them and
   stops with **TAE7409** at `DocumentLimits.maxExpandedEntities` (default 20 000), naming the
   chain, so a few kilobytes of Prefabs with wide fan-out cannot expand to millions of Entities.
5. **Instance in a Level (or `spawnPrefab`)**: the instance entry's Components patch the root, its
   `$overrides` patch children by path, `null` removes. Precedence: base → variant chain → enclosing
   Prefab overrides → instance (highest).
6. **Stable IDs**: with an instance id `crate-1`, the root's `uid` is `crate-1` and each child's is
   `crate-1/<path>`; every spawned Entity gets `prefabInstance { prefab, path }` (authored: false).
   Without an instance id (runtime `spawnPrefab` without `id`) no `uid` is assigned.
7. **Transforms**: the root's `transform` in the Prefab is its default; the instance's `transform`
   patch (usually `position`) wins; children follow through `parent` (core.hierarchy; spawn calls
   `applyHierarchy` once).

Resolved Prefabs are cached in the Resource `prefabs` keyed by Asset ID and the manifest hash of every
document in the chain (hot reload invalidates them). A Prefab's `renamed` map is also applied when a
Save or dump is spawned: a saved uid `crate-1/lid` whose instance Prefab now says `"lid": "cover"`
spawns as `crate-1/cover` (M10 uses the same function, `mapRenamedPaths`).

### 7.3 Spawn by name

```ts
export interface SpawnPrefabOptions {
  /** Stable ID of the instance root (children get "<id>/<path>"); default: none. */
  readonly id?: string;
  /** Root World Position; merged over the Prefab's root transform. */
  readonly at?: Partial<Vec3>;
  readonly rotation?: Quat;
  /** Root patch in runtime form (EntityIds allowed). */
  readonly patch?: SpawnData;
  /** Child path -> runtime-form patch. */
  readonly overrides?: Readonly<Record<string, SpawnData>>;
}
/**
 * Spawn a loaded Prefab by Asset ID. Works inside phases (deferred, like world.spawn) and outside.
 * TAE7401 unknown Prefab (did-you-mean over manifest prefab IDs), TAE7402 known but not loaded
 * ("preload it": `await game.assets.preload(["prefab.gear"])`; Level dependencies are preloaded).
 * Returns the root EntityId.
 */
export function spawnPrefab(world: World, prefab: string, options?: SpawnPrefabOptions): EntityId;

/** Resource "prefabs". */
export interface PrefabLibrary {
  has(id: string): boolean; // loaded and resolved
  resolve(id: string): ResolvedPrefab; // TAE7401/7402
}
export interface ResolvedPrefab {
  readonly id: string;
  readonly entries: readonly ResolvedEntry[];
}
export interface ResolvedEntry {
  readonly path: string;
  readonly prefab: string;
  readonly data: Readonly<Record<string, unknown>>;
}
```

Exit criterion 3 (`world/src/prefabs/prefab_spawn_test.ts`): `spawnPrefab(world, "prefab.crate-stack",
{ id: "stack" })` spawns 7 Entities with uids `stack`, `stack/bottom`, `stack/bottom/lid`,
`stack/middle`, `stack/middle/lid`, `stack/top`, `stack/top/lid`; `stack/top/lid` carries the nested
override color (`collectible`) and the other lids keep `tomato`; `spawnPrefab(world, "prefab.toy-crate-red", { id: "red",
overrides: { lid: { mesh: { color: "ink" } } } })` spawns root (`hazard`, `paintedMetal`), lid (`ink`),
gear and gear children with correct parents and World Positions after one Tick.

`resolve_prefab_test.ts` also pins the layering rules with the §16.4 `mover` Component: a Prefab
saved with `mover` v2 `{ maxSpeed: 6 }` instanced by a Level whose `componentVersions` says `mover:
1` with the patch `"mover": {}` resolves to `maxSpeed: 6` (patch mode fills no old default), while a
plain v1 Level entry `"mover": {}` resolves to `maxSpeed: 3` (full mode fills the old default 3); a
variant whose base gains an entity with the id of an `$add` entry fails with TAE7201; a variant
patch entry with an unknown id fails with TAE7406; a `renamed` child path keeps an old `$overrides`
key working.

Implementation note (stream B): `prefabInstance.prefab` is the instanced Prefab (the Level
instance's `$prefab`, or `spawnPrefab`'s Asset ID) and `path` the child path inside it, also for
nested children (`stack/top/lid` has `{ prefab: "prefab.crate-stack", path: "top/lid" }`), so saving
finds every diff from the instance entry; `ResolvedEntry.prefab` names the contributing Prefab.
The nesting bound counts nested instances only (a variant's `base` chain is checked for cycles,
not depth). The test Component is registered as `worldMover` with the §16.4 shape, because the
sandbox registers its own `mover` and both share the global `ComponentTypes` map.

---

## 8. Chunk Keys and Levels as one Chunk (WLD-08, WLD-12)

```ts
/** Chunk edge length, m (ADR 0016). */
export const CHUNK_SIZE_M = 64;
/** |x| and |z| of every valid Chunk Key are below this (2^25; ±2.1e9 m). */
export const CHUNK_KEY_LIMIT = 33_554_432;
/** The integer grid coordinate of a Chunk. */
export interface ChunkKey {
  readonly x: number;
  readonly z: number;
}
/** Writable form for allocation-free `out` parameters. */
export interface MutableChunkKey {
  x: number;
  z: number;
}

/** Chunk containing a World Position: (floor(x / 64), floor(z / 64)), -0 -> 0. TAE7501 for non-finite or out-of-range positions. */
export function chunkKeyOf(
  position: Readonly<{ x: number; z: number }>,
  out?: MutableChunkKey,
): ChunkKey;
/** One safe integer per Chunk Key: (x + 2^25) * 2^26 + (z + 2^25). Map keys, Sets, sorting. */
export function chunkKeyId(key: ChunkKey): number;
export function chunkKeyFromId(id: number, out?: MutableChunkKey): ChunkKey; // TAE7501 when not a valid id
/** "x,z" ("-3,12"); parseChunkKey is its inverse (TAE7502 with the text). */
export function chunkKeyToString(key: ChunkKey): string;
export function parseChunkKey(text: string): ChunkKey;
/** Minimum corner (x * 64, z * 64) and center. */
export function chunkOrigin(
  key: ChunkKey,
  out?: { x: number; z: number },
): { x: number; z: number };
export function chunkCenter(
  key: ChunkKey,
  out?: { x: number; z: number },
): { x: number; z: number };
/** True when chunkKeyOf(position) equals key. */
export function chunkContains(key: ChunkKey, position: Readonly<{ x: number; z: number }>): boolean;
export function chunkKeysEqual(a: ChunkKey, b: ChunkKey): boolean;
/** Chebyshev distance in Chunks. */
export function chunkDistance(a: ChunkKey, b: ChunkKey): number;
/**
 * Writes the (2r+1)^2 keys around center into out (rows z = -r..r, then x = -r..r), reusing out's
 * objects; returns the count. r is an integer 0..16.
 */
export function chunkNeighborhood(center: ChunkKey, radius: number, out: MutableChunkKey[]): number;
/** The Chunk Key of a Level: document.chunk or (0, 0). */
export function levelChunkKey(level: Pick<LevelDocument, "chunk">): ChunkKey;
```

Rules:

- Division by 64 is exact in float64, so `Math.floor(x / 64)` is the true floor for every finite
  `x`; `-0` results are normalized to `0`; `x = -0.0` → chunk `0`, `x = -1e-300` → chunk `-1`,
  `x = 63.99999999999999` → `0`, `x = 64` → `1`, `x = -64` → `-1`, `x = -64.000001` → `-2`,
  `x = 1e7 + 0.1` → `156250`, `x = -1e9` → `-15625000`, `x = 2^31` → TAE7501.
- **A Level is one Chunk by document.** Every Entity a Level document spawns belongs to the Level's
  `chunk` regardless of its World Position; Levels may extend beyond 64 m (Shelf 1 ≈ 50 m, future
  Levels larger) and never stream or Recenter (ADR 0015). In M13 a `chunk` document (type `chunk`)
  will carry the same `entities` section (Chunk Content); the spawning, reference and Prefab code is
  shared. **Chunk Content positions are absolute float64 World Positions** in both formats (chunk
  membership of a `chunk` document's entries is checked with `chunkContains`), so neither format
  needs a migration when M13 arrives; if M13 wants Chunk-local positions it adds an `origin` field
  (absent = absolute). ADR 0048.
- C#: `ToyArtEngine.Server.World.ChunkKey` (`readonly record struct ChunkKey(int X, int Z)`,
  `FromPosition(double x, double z)`, `Id` (`long`, same formula), `Parse`, `ToString` → `"x,z"`),
  tested against the same vectors in `schemas/fixtures/chunk-keys.json` (exit criterion 7 on both sides).

Implementation note (stream B): the fixture spells numbers a Data Document cannot carry as strings
(`"-0"`, `"NaN"`, `"Infinity"`, `"-Infinity"`, integral values beyond 2^53 such as `"1e300"`),
because `binary_document_test.ts` normalizes every committed JSON file under `schemas/`. The C#
error codes TAE7501/TAE7502 are constants on `ChunkKey` (`OutOfRangeCode`, `InvalidTextCode`).

---

## 9. JSON Schemas and the engine catalog (DEV-14, DEV-15)

### 9.1 Generator

```ts
// packages/world/src/schemas/document_schemas.ts (exported from @toyart/world)
/** schemas/components/<name>.schema.json content: authored form of one Component (runtime fields excluded). */
export function componentJsonSchema(component: RegisteredComponent): Record<string, unknown>;
/** Level document schema: envelope + LevelSettings + entity entries whose Component keys $ref the component schemas (null allowed for instance removals), "id"/"$prefab"/"$overrides" rules ("$children" and other "$" keys rejected), additionalProperties false. */
export function levelJsonSchema(
  registry: RegistryView,
  componentSchemaBase: string,
): Record<string, unknown>;
export function prefabJsonSchema(
  registry: RegistryView,
  componentSchemaBase: string,
): Record<string, unknown>;
/** Full (dump) form: every Component incl. authored: false, runtime fields included. */
export function worldDumpJsonSchema(
  registry: RegistryView,
  componentSchemaBase: string,
): Record<string, unknown>;
```

`tools/schemas.ts` (`deno run --allow-read --allow-write tools/schemas.ts [--check]`) builds a
headless Game with every engine Plugin and writes:

```text
schemas/level.schema.json            schemas/prefab.schema.json         schemas/world-dump.schema.json
schemas/asset-manifest.schema.json   schemas/asset-sidecar.schema.json  schemas/animation-graph.schema.json
schemas/style-preset.schema.json     (moved; the presets' "$schema" becomes "../../../schemas/style-preset.schema.json")
schemas/components/<name>.schema.json  (one per engine Component, 2020-12, "$id": "components/<name>.schema.json")
<project contentDir>/schemas/level.schema.json, prefab.schema.json
                                     (one pair per project found by findProjects(): engine + project Plugins,
                                      every Component inlined under "$defs", no $ref outside the file)
```

Project Level and Prefab files point their `"$schema"` at `../schemas/level.schema.json` /
`../schemas/prefab.schema.json` (files live in `content/levels/` and `content/prefabs/`). `--check`
exits 1 listing stale files. `deno task codegen` runs protocol codegen, then
`tools/schemas.ts`, then `tools/catalog.ts`; `codegen:check` runs all three with `--check`.
`tools/style_schema.ts` is deleted (its `objectSchema`/`fieldSchema` live on as core `fieldsJsonSchema`)
in the same commit that switches the `codegen`/`codegen:check` task bodies from it to
`tools/schemas.ts`, so `deno task ci` never runs a deleted file. Every schema file is canonical JSON
(the context-free key order of §3.3, `properties` included) so the files diff cleanly. The Level,
Prefab and worldDump schemas mark `componentVersions` required (R5) and constrain entry `id` to
`ENTRY_ID_PATTERN` (Levels, Prefabs).

Implementation note (stream D2): (1) `schemas/components/` holds one schema per registered engine
Component, `authored: false` ones and `uid` included, because the engine catalog points every
Component at `components/<name>.schema.json`; the Level and Prefab schemas still reference only
authored Components. (2) Formats without their own `jsonSchema` (`assetManifest`, `assetSidecar`)
get the default schema from `tools/document_format_schema.ts` (envelope + full-form
`fieldsJsonSchema(fields)`); the manifest schema adds the Asset ID `propertyNames` of `assets` and
the R6 `file` pattern, which core `Fields` cannot express. (3) Every generated file carries a
`$comment` naming the generator. (4) Write mode also removes `*.schema.json` files in the generated
folders that no generator writes any more (a renamed Component); `--check` lists them as stale.
(5) The `schemas` and `catalog` task bodies in root `deno.json` belong to stream G; their commands
are `deno run --allow-read --allow-write tools/schemas.ts` and `… tools/catalog.ts`. `codegen:check`
runs both tools with `--allow-read` only.

### 9.2 Validation in tests

`world/src/schemas/committed_documents_test.ts` compiles the generated schemas with
`import Ajv2020 from "ajv/dist/2020.js"` (through the root import map entry
`"ajv": "npm:ajv@8.20.0"`, like `three/addons/...`; no inline versioned specifier) and validates every committed `*.level.json`, `*.prefab.json`,
`*.animgraph.json`, `*.asset.json` and `assets.manifest.json` under `apps/` (Levels and Prefabs
against their project's schema) and every `testdata/` fixture marked
current; `loadDocument` must agree (a document valid for one is valid for the other; the test lists
disagreements). The v1 fixture is validated after migration.

Implementation note (stream B): the test builds the Level, Prefab and worldDump schemas in memory
with the §9.1 functions (Component schemas referenced and inlined) and validates the world fixtures
and every committed app Level and Prefab against its project's registry. It imports
`{ Ajv2020 } from "ajv/dist/2020.js"` (the named export): Deno types the default import of the
CommonJS module as a namespace without a construct signature. `componentJsonSchema` also writes
`$defs.patch` (the patch form, `null` allowed on optional fields), which instance entries
reference as `<name>.schema.json#/$defs/patch`; the base `"#/$defs/"` inlines every Component
schema under `$defs` (`component.<name>`, `patch.<name>`) for project schemas.

### 9.3 The engine catalog (`engineCatalog` v1)

```ts
// packages/engine/src/catalog/engine_catalog.ts (exported from @toyart/engine)
export interface EngineCatalogDocument extends DocumentEnvelope {
  readonly type: "engineCatalog";
  readonly formatVersion: 1;
  readonly plugins: readonly { name: string; doc: string; dependsOn: readonly string[] }[];
  readonly components: readonly {
    name: string;
    formerNames: readonly string[];
    plugin: string;
    doc: string;
    visual: boolean;
    authored: boolean;
    persist: boolean;
    version: number;
    behavior: boolean;
    schema: string /* "components/<name>.schema.json" */;
  }[];
  readonly systems: readonly {
    name: string;
    plugin: string;
    phase: string;
    order: number;
    after: readonly string[];
    before: readonly string[];
    doc: string;
  }[];
  readonly resources: readonly { name: string; plugin: string; doc: string }[];
  readonly events: readonly {
    name: string;
    plugin: string;
    doc: string;
    fields: Record<string, unknown>;
  }[];
  readonly behaviors: readonly { name: string; plugin: string; doc: string }[];
  readonly generators: readonly {
    name: string;
    version: number;
    doc: string;
    params: Record<string, unknown>;
  }[];
  readonly actions: readonly {
    name: string;
    kind: "button" | "axis" | "axis2";
    bindings: readonly string[];
  }[];
  readonly documentFormats: readonly {
    type: string;
    formatVersion: number;
    fileSuffix: string;
    assetType: string | null;
    schema: string | null;
    migrations: readonly string[];
  }[];
  readonly assetTypes: readonly { type: string; idPrefix: string; extensions: readonly string[] }[];
  readonly errors: readonly { code: string; title: string; level: string; package: string }[];
}
export function buildEngineCatalog(game: HeadlessGame): EngineCatalogDocument;
```

Order: everything sorted by name; Systems by phase then order (the `printSystems()` order). No dates,
paths or versions that change per run. `tools/catalog.ts` writes `schemas/engine-catalog.json`;
`deno task catalog` = `deno run --allow-read --allow-write tools/catalog.ts`. With
`--project <dir>` (for example `deno task catalog --project apps/demo`) it builds the headless Game
from that project's `toyart.project.ts` instead (engine + project Plugins and Level Scripts) and
prints the catalog to stdout, with two extra top-level keys, `levelScripts: string[]` and
`assets: { id, type }[]` (from the project manifest); nothing is written, so project catalogs never
churn in git. A test asserts the catalog lists every name `registry()` lists.

---
## 10. The Asset registry (`@toyart/assets`; AST-01, 02, 03, 04, 07, 09, 10, 12, 13, 14, 16)

### 10.1 Asset IDs and types

```ts
export type AssetType = AssetTypeName; // "mesh" | "texture" | "level" | "prefab" | "animationGraph" | "data"
export const ASSET_TYPES: readonly AssetType[];
/** ID prefix per type. */
export const ASSET_ID_PREFIX: Readonly<Record<AssetType, string>>; // mesh "mesh", texture "texture", level "level", prefab "prefab", animationGraph "anim", data "data"
/** Source extensions the importer accepts per type (lower case). */
export const ASSET_EXTENSIONS: Readonly<Record<AssetType, readonly string[]>>;
// mesh [".glb", ".gltf"], texture [".ktx2", ".png", ".jpg", ".jpeg", ".webp"], level [".level.json"], prefab [".prefab.json"], animationGraph [".animgraph.json"], data [registered fileSuffix values]

/** An Asset ID: "<prefix>.<name>", name = kebab ([a-z0-9]+(-[a-z0-9]+)*), total <= 96. */
export type AssetId = string;
export const ASSET_ID_PATTERN: RegExp; // /^(mesh|texture|level|prefab|anim|data)\.[a-z0-9]+(-[a-z0-9]+)*$/
export function isAssetId(text: string): boolean;
/** Type implied by the prefix, or null. */
export function assetTypeOf(id: string): AssetType | null;
/** Validates and returns the ID (TAE7002 with the rule and a corrected suggestion). `asset("mesh.toy-car")` (AST-01). */
export function asset(id: string): AssetId;
/**
 * Derived ID of a source file: type prefix + file stem ("char-windup-toy.glb" -> "mesh.char-windup-toy").
 * The importer uses it exactly once per binary source, when it creates the sidecar (§10.2a); Data
 * Documents never use it (their "id" is required, and the importer only suggests this value in TAE7201).
 */
export function assetIdFromFile(file: string): AssetId | null;
```

### 10.2 Unsupported formats (AST-14, both sides)

```ts
/** Extension -> one-paragraph conversion guide (Blender 4.x: File > Export > glTF 2.0 (.glb), "+Y Up", apply transforms, Meshopt off; then deno task assets:import). */
export const UNSUPPORTED_FORMATS: Readonly<Record<string, string>>; // .fbx .obj .dae .3ds .blend .max .stl .ply .usd .usda .usdc .usdz
/** Throws TAE7010 naming the file, why glTF/GLB is the only mesh format (ADR 0018) and the conversion steps. */
export function checkSupportedFile(file: string): void;
```

The importer calls it per source file; `assets.registerEntry` (dev/tests) calls it on `entry.file`.

### 10.2a Asset sidecars (`assetSidecar` v1, `<file>.asset.json`)

```ts
// packages/assets/src/manifest/sidecar_format.ts
export interface AssetSidecarDocument extends DocumentEnvelope {
  readonly type: "assetSidecar";
  readonly formatVersion: 1;
  /** The binary source's Asset ID. Written once on first import; edit it only to rename the Asset on purpose. */
  readonly asset: AssetId;
  /** Former IDs after a deliberate rename (move the old `asset` value here); they keep resolving (TAE7013). */
  readonly aliases?: readonly AssetId[];
  /** Import settings; absent = defaults (§10.3 MeshImportSettings / TextureImportSettings). */
  readonly import?: Partial<MeshImportSettings> | Partial<TextureImportSettings>;
}
export const assetSidecarFormat: DocumentFormat<AssetSidecarDocument>;
/** "source/char-windup-toy.glb" -> "source/char-windup-toy.glb.asset.json". */
export function sidecarFileOf(sourceFile: string): string;
```

```json
{
  "$schema": "../../../../schemas/asset-sidecar.schema.json",
  "type": "assetSidecar",
  "formatVersion": 1,
  "asset": "mesh.prop-draco-crate",
  "import": { "compression": "keep" }
}
```

Sidecars are not Assets (no envelope `id`, no manifest entry) and are never served or loaded at
runtime; they are committed next to their source. Rules (`tools/assets/sidecars.ts`, run at step 2
of §11.2):

| Situation | Importer action |
| --- | --- |
| Binary source without a sidecar, no orphan sidecar matches | Create `<file>.asset.json` with `asset = assetIdFromFile(file)` and no `import` (canonical text). |
| Source and sidecar both present | Use the sidecar's `asset` (TAE7005 when its prefix does not match the file type). |
| Source renamed together with its sidecar (any content change) | ID kept: the sidecar travels with the file. |
| Orphan sidecar (its source is gone) + one source without a sidecar whose SHA-256 equals the orphan's last manifest `source.hash` | A rename without the sidecar: the importer renames the sidecar to the new source and keeps the ID. |
| Orphan sidecar without such a match | **TAE7107** (error, exit 1): "sidecar x.asset.json has no source; rename it with its source, or delete it to retire mesh.x". |
| Two sidecars claim one ID | **TAE7103**. |

The first import after M04 creates the sidecars of every committed source in the same commit, so the
second run changes no byte (D13).

### 10.3 The Asset Manifest (`assetManifest` v1)

```ts
export interface AssetManifestDocument extends DocumentEnvelope {
  readonly type: "assetManifest";
  readonly formatVersion: 1;
  /** IMPORTER_VERSION of the tool that wrote it (a bump re-imports every Asset). */
  readonly importer: number;
  /** Sorted by Asset ID. */
  readonly assets: Readonly<Record<AssetId, AssetManifestEntry>>;
}
export interface AssetManifestEntry {
  readonly type: AssetType;
  /**
   * Path relative to the content root, "/" separators ("imported/mesh.char-windup-toy.glb");
   * must match ^(?!/)(?!.*\.\.)[a-z0-9._/-]+$ (no absolute paths, no "..", no scheme; TAE7011).
   */
  readonly file: string;
  /** "sha256-" + 64 lower-case hex of the file bytes. */
  readonly hash: string;
  readonly size: number;
  /** Direct dependencies (preloaded with this Asset), sorted. */
  readonly deps: readonly AssetId[];
  /** Direct links (referenced, never preloaded: `dependency: false` fields such as portal targets), sorted; absent when empty. */
  readonly links?: readonly AssetId[];
  /** Former IDs of this Asset (document `formerIds`, sidecar `aliases`), sorted; absent when empty. */
  readonly aliases?: readonly AssetId[];
  /** Resolved import settings (the sidecar's `import` over defaults); absent for documents. */
  readonly import?: MeshImportSettings | TextureImportSettings;
  /** The source the output was made from (absent when the file is its own source). */
  readonly source?: { readonly file: string; readonly hash: string };
  readonly meta?: MeshMeta | TextureMeta;
}
export interface MeshImportSettings {
  readonly compression: "meshopt" | "keep"; // keep: copy as is (Draco test fixture)
  readonly textures: "etc1s" | "uastc" | "keep";
}
export interface TextureImportSettings {
  readonly usage: "color" | "normal" | "data"; // color: sRGB ETC1S; normal/data: linear UASTC + zstd
  readonly mipmaps: boolean; // default true
}
export interface MeshMeta {
  readonly bounds: { readonly min: Vec3; readonly max: Vec3 }; // m, bind pose, root space
  readonly triangles: number;
  readonly skinned: boolean;
  /** Joint names in skin order (empty when not skinned). */
  readonly bones: readonly string[];
  /** Clip name -> duration (s). What headless animation needs. */
  readonly clips: Readonly<Record<string, { readonly durationS: number }>>;
  readonly morphs: readonly string[];
  /** One per glTF material, in material order. */
  readonly materials: readonly { readonly name: string; readonly family: string; readonly color: string; readonly map: boolean }[];
}
export interface TextureMeta {
  readonly width: number;
  readonly height: number;
  readonly colorSpace: "srgb" | "linear";
  readonly mipmaps: boolean;
  readonly format: "ktx2-etc1s" | "ktx2-uastc" | "png" | "jpg" | "webp";
}
```

Example (excerpt of `apps/sandbox/content/assets.manifest.json`; hashes shortened here only):

```json
{
  "$schema": "../../../schemas/asset-manifest.schema.json",
  "type": "assetManifest",
  "formatVersion": 1,
  "importer": 1,
  "assets": {
    "anim.windup-toy": {
      "type": "animationGraph",
      "file": "anim/windup-toy.animgraph.json",
      "hash": "sha256-5f0c…",
      "size": 1893,
      "deps": ["mesh.char-windup-toy"]
    },
    "level.assets-demo": {
      "type": "level",
      "file": "levels/assets-demo.level.json",
      "hash": "sha256-91aa…",
      "size": 4012,
      "deps": ["mesh.prop-draco-crate", "mesh.prop-new", "prefab.felt-rug", "prefab.toy-crate", "prefab.toy-crate-red", "prefab.windup-toy"]
    },
    "mesh.char-windup-toy": {
      "type": "mesh",
      "file": "imported/mesh.char-windup-toy.glb",
      "hash": "sha256-c3e1…",
      "size": 61204,
      "deps": [],
      "import": { "compression": "meshopt", "textures": "etc1s" },
      "source": { "file": "source/char-windup-toy.glb", "hash": "sha256-7b42…" },
      "meta": {
        "bounds": { "min": { "x": -0.32, "y": 0, "z": -0.3 }, "max": { "x": 0.32, "y": 1, "z": 0.34 } },
        "triangles": 6144,
        "skinned": true,
        "bones": ["root", "hips", "head", "key", "foot-l", "foot-r"],
        "clips": { "fall": { "durationS": 0.8 }, "idle": { "durationS": 2 }, "jump-air": { "durationS": 0.6 }, "land": { "durationS": 0.3 }, "run": { "durationS": 0.6 }, "walk": { "durationS": 1 } },
        "morphs": ["squash", "eyes-closed"],
        "materials": [
          { "name": "vinyl_body", "family": "vinyl", "color": "hero-primary", "map": false },
          { "name": "paintedMetal_key", "family": "paintedMetal", "color": "collectible", "map": false },
          { "name": "vinyl_eyes", "family": "vinyl", "color": "ink", "map": false }
        ]
      }
    },
    "texture.felt-dots": {
      "type": "texture",
      "file": "imported/texture.felt-dots.ktx2",
      "hash": "sha256-0d9e…",
      "size": 5051,
      "deps": [],
      "import": { "usage": "color", "mipmaps": true },
      "source": { "file": "source/felt-dots.png", "hash": "sha256-44c0…" },
      "meta": { "width": 256, "height": 256, "colorSpace": "srgb", "mipmaps": true, "format": "ktx2-etc1s" }
    }
  }
}
```

`deps` of documents: every string field with `format: "assetId"` and `dependency` not false
(schema walk over each entity's Components, after Prefab-free parsing), every `$prefab` key, a
Prefab's `base`, an Animation Graph's `model`. `links`: every `assetId` string with `dependency:
false`. A `deps` or `links` entry naming an ID absent from the manifest is kept (it is the missing
Asset). For committed content `assets:import`/`assets:check` treat it as an error (TAE7108, exit 1,
§11.2 step 6); the dev content plugin only warns (TAE7001) and the runtime draws a placeholder.
An ID found in another entry's `aliases` resolves to that entry (TAE7013 deprecation warning naming
the file to update; `--migrate` rewrites it).

### 10.4 Handles, groups, loaders

```ts
export type AssetStatus = "loading" | "ready" | "failed" | "released";

/** A counted reference to one Asset. */
export interface AssetHandle<T = unknown> {
  readonly id: AssetId;
  readonly type: AssetType;
  readonly status: AssetStatus;
  /** The loaded value (undefined until ready). For types without a loader: the manifest entry. */
  readonly value: T | undefined;
  readonly error: ToyArtError | undefined;
  /** Increments when hot reload replaces the value (render compares it). */
  readonly version: number;
  /** Resolves with the value; rejects with the TAE70xx error. */
  readonly ready: Promise<T>;
  /** Drops this reference (TAE7009 when called twice). The value is disposed at the end of the Frame in which the count reached 0, unless re-acquired. */
  release(): void;
}

/** A set of handles acquired together (a Level's dependencies). */
export interface AssetGroup {
  readonly ids: readonly AssetId[];
  readonly failed: readonly AssetId[];
  release(): void;
}

export interface LoadProgress {
  readonly loadedItems: number;
  readonly totalItems: number;
  readonly loadedBytes: number; // from manifest sizes
  readonly totalBytes: number;
  /** 0..1 by bytes (items when every size is 0). */
  readonly fraction: number;
}

/** Turns bytes into a value. Render registers "mesh" and "texture"; the registry owns the document loader. */
export interface AssetLoader<T = unknown> {
  readonly type: AssetType;
  load(entry: AssetManifestEntry, bytes: ArrayBuffer, ctx: AssetLoadContext): Promise<AssetLoadResult<T>>;
  dispose(value: T): void;
}
export interface AssetLoadContext {
  readonly id: AssetId;
  /** Load a dependency through the registry (counted for the duration of this load only). */
  acquire<D>(id: AssetId): AssetHandle<D>;
  readonly log: Logger;
}
export interface AssetLoadResult<T> {
  readonly value: T;
  /** Estimated GPU bytes for budgets (0 for CPU-only values). */
  readonly gpuBytes: number;
}

/** Where bytes come from. */
export interface AssetSource {
  fetch(file: string): Promise<ArrayBuffer>;
  readonly description: string;
}
/** Browser/Vite: fetch(baseUrl + file). Rejects a `file` that fails the manifest file pattern (TAE7011). */
export function httpAssetSource(baseUrl: string): AssetSource;
/** Deno (tests, tools, headless Games): Deno.readFile(new URL(file, rootUrl)), same file pattern check, and the resolved URL must stay under rootUrl. */
export function fileAssetSource(rootUrl: string | URL): AssetSource;
```

### 10.5 The registry (Resource `assets`)

```ts
export interface AssetOptions {
  /** Manifest URL/path relative to the source root, or the document itself. Default: none (empty registry). */
  readonly manifest?: string | AssetManifestDocument;
  /** Default: from the project (§14.1): browser httpAssetSource(BASE_URL + contentUrl), headless httpAssetSource(projectContentUrl(project).href); no project: browser BASE_URL + "content/", headless none (TAE7003 on fetch). */
  readonly source?: AssetSource;
  readonly budgets?: Partial<AssetBudgets>;
  /** Dev: verify SHA-256 of fetched bytes against the manifest (TAE7007). Default: dev builds true, production false. */
  readonly verifyHashes?: boolean;
}
export interface AssetBudgets {
  readonly textureBytes: number; // default 1 GiB desktop, 256 MiB on coarse-pointer devices (PERF-02)
  readonly meshBytes: number;    // default 256 MiB / 96 MiB
  readonly dataBytes: number;    // default 64 MiB / 32 MiB
}
export const DEFAULT_ASSET_BUDGETS: { readonly desktop: AssetBudgets; readonly mobile: AssetBudgets };

export interface AssetRegistry {
  readonly formats: DocumentFormatRegistry;
  readonly manifest: AssetManifestView;
  /** Resolves when the configured manifest is loaded (start() awaits it). */
  readonly ready: Promise<void>;
  has(id: AssetId): boolean;
  entry(id: AssetId): AssetManifestEntry | undefined;
  /**
   * Counted handle; starts loading on first acquire. An alias (a former ID) maps to the current ID
   * (TAE7013 warning once per alias; the handle's `id` is the current ID). Unknown ID: a failed
   * handle with TAE7001 (did-you-mean), logged once per ID.
   */
  acquire<T = unknown>(id: AssetId): AssetHandle<T>;
  /** Acquire every ID and wait; never rejects for failed Assets (they are listed in `failed`). */
  preload(ids: readonly AssetId[], options?: { readonly onProgress?: (p: LoadProgress) => void; readonly signal?: AbortSignal }): Promise<AssetGroup>;
  /** Loaded, migrated, validated, frozen document (a short-lived acquire). TAE7005 when the Asset is not a document. */
  document<T extends DocumentEnvelope>(id: AssetId): Promise<Readonly<T>>;
  /** Already-loaded document or undefined (sync; Systems and Prefab spawns). */
  loadedDocument<T extends DocumentEnvelope>(id: AssetId): Readonly<T> | undefined;
  /** Direct or transitive dependencies (AST-16), sorted, cycles tolerated. */
  dependencies(id: AssetId, options?: { readonly transitive?: boolean }): readonly AssetId[];
  /** Assets that depend on or link to id (direct; transitive with the option; `links: false` leaves links out). */
  usages(
    id: AssetId,
    options?: { readonly transitive?: boolean; readonly links?: boolean },
  ): readonly AssetId[];
  /** TAE7006 for a type that already has a loader. */
  registerLoader(loader: AssetLoader): void;
  /** Replace the manifest (hot reload, tests). Changed hashes reload acquired Assets in place. */
  setManifest(manifest: AssetManifestDocument): void;
  /** Dev and tests: add or replace one entry (checkSupportedFile, TAE7010). */
  registerEntry(id: AssetId, entry: AssetManifestEntry): void;
  /** Hot reload and manifest changes; called outside phases. */
  onChange(listener: (change: AssetChange) => void): Unsubscribe;
  stats(): AssetStats;
}
export interface AssetChange {
  readonly id: AssetId;
  readonly kind: "added" | "changed" | "removed";
  readonly hash: string | null;
}
export interface AssetStats {
  readonly counts: Readonly<Record<AssetStatus, number>>;
  readonly bytes: { readonly texture: number; readonly mesh: number; readonly data: number };
  readonly budgets: AssetBudgets;
  readonly loaders: readonly AssetType[];
}
declare module "@toyart/core" {
  interface ResourceTypes { assets: AssetRegistry }
}
export function createAssetsPlugin(options?: AssetOptions): Plugin; // Resource "assets"; async load = fetch the manifest
```

Lifecycle rules:

- **AST-10 ref counting.** `acquire` increments, `release` decrements; at 0 the value is queued for
  disposal at the end of the current Frame (`render.draw` end in browsers, the end of `step()`
  headless) and disposed (`loader.dispose`, GPU memory freed) unless re-acquired first. A Level load
  acquires the new Level's group before releasing the old one (§6.5), so shared Assets survive.
- **Budgets.** After each load the registry adds the loader's `gpuBytes` (textures, meshes) or the
  byte size (data) to its category; exceeding a budget logs **TAE7008** once per category until usage
  drops below 90 %.
- **Failures.** Fetch errors, hash mismatches (dev), loader errors → handle `failed` with TAE7003
  (`details { id, file, cause }`), logged once per ID. Consumers decide on placeholders (§12.7).
- **Headless.** Types without a loader (no renderer) resolve to their manifest entry immediately
  (`value` = entry), so Level loads, Prefabs and animators work in `deno test` with
  `fileAssetSource`.
- **Production.** `verifyHashes` off; the hot-change channel is not bundled (D15).

Implementation note (stream C): the contract names the moments (end of Frame, a content change
from the hot channel, the Game's Component registry for document validation, `toyart.assets()`
ref counts) but no API through which engine drives them. So `@toyart/assets` exports one internal
seam, `assetRegistrySeams(registry): AssetRegistrySeams`, for engine only, with
`endFrame(): number` (engine calls it after `render.draw` in browsers and at the end of every
headless `step()`; until it does, released Assets are never disposed),
`applyContentChange(change): Promise<void>` (the client half of §10.9), `useComponentRegistry(view)`
(the assets Plugin passes `world.registry`) and `assets()` (`{ id, type, status, refs, bytes }` per
manifest entry and acquired ID, for `WorldAutomation.assets()`; `bytes` counts toward the budgets).
Two smaller choices: a loader that throws a `ToyArtError` keeps that error on the handle (the
document loader's TAE7201/7202/7210/7012 and render's own TAE7003 stay specific), and only other
throws become TAE7003; the documented failures (fetch, hash, no source, JSON syntax) are TAE7003 as
stated, with TAE7007 named in the cause of a hash mismatch. `onChange` runs per changed entry after
the reload of an acquired Asset settled, so a listener reads the new document with
`loadedDocument`; a reload in place keeps the old value and status until the new value is ready.

### 10.6 Placeholders (AST-13)

The registry never draws. Render's `model` sync treats an unknown ID, a failed handle or a handle
whose type is not `mesh` as missing: it draws the checker toy block (§12.7) and logs **TAE7004**
`missingAssetOnEntity` once per Entity and Asset ID, with `details { assetId, entity, uid, cause }`
and a "why/fix" naming the manifest, the import task and did-you-mean IDs. `animator.graph` failures
log TAE5006 (§13). The audio "beep" is deferred to M14.

### 10.7 Data assets (AST-07)

`level`, `prefab`, `animationGraph` and `data` entries load through the built-in document loader:
fetch → byte limit (`DocumentLimits.maxBytes`, TAE7210) → `JSON.parse` (TAE7003 on syntax errors
with line/column) → `loadDocument(format, raw, { registry, file })` (normalize with limits, migrate,
leaf diff in dev, validate, freeze). The manifest itself loads through
the same path (`assetManifestFormat`). Style Presets stay code-imported JSON (ADR 0039) in M04.

### 10.8 AST-12 progress and loading screens

`preload(ids, { onProgress })`, `level.request(level, { onProgress })` and `game.loadLevel(level,
{ onProgress })` report `LoadProgress` after every item; a Level load reports 100 % before the switch.
M05's loading screen (UI-14) reads exactly this.

### 10.9 Hot reload channel and the content plugin (AST-09)

```ts
// @toyart/assets/vite (Deno/Vite side only)
export interface ToyartContentPluginOptions {
  /** Content root relative to the Vite root ("content"). */
  readonly root: string;
  /** URL prefix (default "/content/"). */
  readonly base?: string;
}
/**
 * Dev: serves `<base>assets.manifest.json` as the live manifest (committed manifest + every document
 * found under root, hashed on the fly, so documents need no import run in dev) and `<base><file>` for
 * every manifest file; watches root (server.watcher) and sends
 * `server.ws.send({ type: "custom", event: CONTENT_CHANGED_EVENT, data: ContentChange })` for every
 * changed document, imported file or manifest; returns [] from handleHotUpdate for content files
 * (never a page reload). Never serves `source/` or `*.asset.json`. Build: emits the committed manifest and every listed file under
 * `dist/<base>`; never `source/`.
 */
export function toyartContentPlugin(options: ToyartContentPluginOptions): import("vite").Plugin;

// @toyart/assets (browser side, dev only)
export const CONTENT_CHANGED_EVENT = "toyart:content-changed";
export interface ContentChange {
  readonly id: AssetId;
  readonly file: string; // "/"-normalized, relative to the root
  readonly hash: string;
  /** Documents only: the new text (saves a fetch). */
  readonly text?: string;
  readonly removed?: boolean;
}
```

Client flow (engine wires it when `import.meta.hot` exists): event → `assets.setManifest` /
document reload → `onChange` → world re-resolves the current Level if the changed ID is the Level or
one of its dependencies, applies the diff at the next Tick boundary (§6.9); render reloads mesh and
texture handles whose hash changed (handle `version` bump; slots swap objects at the next sync).
Windows backslashes are normalized; Deno-side watchers in tools debounce 50 ms per path (VERIFIED:
two `modify` events per write).

AST-09 scope in M04: content files (documents, meshes, textures) reload in place as above. **Code**
keeps Vite's default behaviour (HMR where a module accepts it, otherwise a full page reload); the
fast state-preserving restart for code edits is deferred to M08 (editor), and server-side edits
reach the client through M06's change channel, which replaces the Vite event with the same
`ContentChange` shape (§20).

Implementation note (stream C): the Vite side cannot build a Game, so it has no Component schemas
for the `format: "assetId"` walk. A live document whose bytes equal its committed entry keeps that
entry (the importer's `deps`/`links`); a new or edited one gets a schema-free scan: every string in
it that is an Asset ID (its own `id`, `formerIds` and `$schema` aside) is a dependency, except IDs
its committed entry lists in `links`. A new portal target may therefore be preloaded in dev until
the next `assets:import`. The plugin rescans after file events (coalesced for 20 ms) and sends one
`ContentChange` per manifest entry that changed (documents with `text`, removals with `removed`),
including entries changed by a rewritten committed manifest, so every event carries a real Asset
ID. The build fails with TAE7105 when a listed file is missing or its SHA-256 differs from the
committed manifest. The client re-fetches the live manifest when the registry was configured with a
manifest path, otherwise it patches the one entry.
---

## 11. Projects, import tooling and the procedural toy generator (AST-08, AST-14, AST-16)

### 11.1 Projects and tasks

A **Project** keeps its CONTEXT.md meaning: the editable content of a Game (Levels, Prefabs,
Recipes, Assets). Before M06 stores it on the server, a Project lives in an app's content folder,
and the app (an engine-repo host, CONTEXT.md "App") declares it together with the code that gives
it meaning (Plugins, Level Scripts, input Actions) in a **Project Definition**: exactly one per app,
in `<app>/toyart.project.ts`. The Game, the importer, the schema and catalog tools and the headless
tests all read that object, so they can never disagree about which Components a document may use
or which Actions a Plugin may read.

```ts
// packages/engine/src/project.ts (exported from @toyart/engine)
export interface ProjectDefinition {
  /** Lower-case kebab ("sandbox", "demo"). */
  readonly name: string;
  /**
   * `import.meta.url` of the toyart.project.ts module. Content paths resolve against it at runtime
   * (a variable, so Vite never rewrites it as an asset URL).
   */
  readonly projectUrl: string;
  /** Content folder relative to the project module, "/" separators, no trailing slash. Default "content". */
  readonly contentDir?: string;
  /** Browser URL of the content folder relative to Vite's BASE_URL. Default "content/" (toyartContentPlugin's base). */
  readonly contentUrl?: string;
  /** Game Plugins (Components, Systems, document formats). Engine Plugins are always added. */
  readonly plugins?: readonly Plugin[];
  /** Level Scripts by name (Level documents' "script"). */
  readonly levelScripts?: Readonly<Record<string, LevelScript>>;
  /**
   * The project's Actions, Axes and Bindings (Actions can only be declared through input options).
   * createGame merges options.input over it per Action/Axis name, options winning; scalar fields
   * (deadzone, touchControls, ...) from options win when set.
   */
  readonly input?: InputOptions;
  /** Asset ID of the first Level (createGame uses it unless options.level or options.startLevel is set). */
  readonly startLevel?: string;
  /** Registry options other than the manifest location (budgets, verifyHashes). */
  readonly assets?: Omit<AssetOptions, "manifest" | "source">;
}
/** Validates (TAE9012: name pattern, startLevel prefix, levelScripts names) and returns the definition frozen. */
export function defineProject(definition: ProjectDefinition): ProjectDefinition;
/** file: (Deno) or http(s): URL of the content folder: new URL(contentDir + "/", projectUrl). Pure URL math, no Deno API. */
export function projectContentUrl(project: ProjectDefinition): URL;
```

```ts
// apps/sandbox/toyart.project.ts
import { defineProject } from "@toyart/engine";
import { sandboxInputOptions } from "./src/sandbox_input.ts";
import { sandboxLevelScripts, sandboxPlugins } from "./src/sandbox_plugins.ts";

/** The sandbox Project Definition: shared by the page, headless tests, assets:import, schemas and catalog. */
export const sandboxProject = defineProject({
  name: "sandbox",
  projectUrl: import.meta.url,
  plugins: sandboxPlugins,
  levelScripts: sandboxLevelScripts,
  input: sandboxInputOptions,
});
```

`apps/demo/toyart.project.ts` exports `demoProject` (`plugins: [demoPlugin]`, `levelScripts:
demoLevelScripts`, `startLevel: "level.tabletop"`, plus `input` if the demo declares Actions).
Every sandbox Game that used to pass `input: sandboxInputOptions` (`main.ts`,
`make_recordings.ts`, the replay test, the Level tests) passes `project: sandboxProject` instead or
keeps passing the same `input`; the merged input options are equal, so recordings replay unchanged
(TAE3006 compares the merged options). How each consumer uses it:

| Consumer                                        | Use                                                                                                                                                                                                                                                                |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `createGame({ project })` (browser)             | plugins, levelScripts, input, startLevel; manifest `<BASE_URL><contentUrl>assets.manifest.json` through `httpAssetSource`.                                                                                                                                         |
| `createGame({ project, headless: true })`       | same, with `httpAssetSource(projectContentUrl(project).href)`: Deno's `fetch` reads `file:` URLs with `--allow-read`, so no Deno-only import enters engine (`project_test.ts` proves it).                                                                          |
| `tools/assets/projects.ts` `findProjects(args)` | imports every `apps/*/toyart.project.ts` (or the `--project <dir>` given), takes its single exported `ProjectDefinition` (TAE9012 when there is none or more than one), sorted by name. Used by `assets:import`, `tools/schemas.ts`, `tools/catalog.ts --project`. |

`options.plugins`/`options.levelScripts` given next to `project` are appended after the project's
(duplicate Level Script names TAE7303); `options.input` is merged over `project.input` (above).

| Task                 | Command                                                                              | Notes                                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `assets:import`      | `deno run --allow-read --allow-write --allow-env tools/assets/import.ts`             | every project from `findProjects`; `--project <dir>` for one; `--migrate` rewrites documents to the current versions and alias references to current IDs (canonical) |
| `assets:check`       | `… tools/assets/import.ts --check`                                                   | no writes; exit 1 listing every file that would change, every non-canonical content file and every cross-document error (in `deno task ci`)                          |
| `assets:generate`    | `deno run --allow-read --allow-write --allow-env tools/assets/toys/generate_toys.ts` | writes the procedural source GLBs/PNGs; `--check` compares bytes (in `deno task ci`)                                                                                 |
| `schemas`, `catalog` | `tools/schemas.ts`, `tools/catalog.ts`                                               | also run by `codegen` / `codegen:check`; `catalog --project <dir>` prints a project catalog (§9.3)                                                                   |

### 11.2 Steps per project content folder

1. **Scan** every file under the content folder except `imported/`, `schemas/`, `README.md` and
   `assets.manifest.json`, sorted by path. `*.asset.json` files are read as sidecars (§10.2a), not as
   sources. Classify by extension (§10.1). Unsupported 3D formats → **TAE7010** (error, exit 1). Audio
   (`.ogg .mp3 .wav .mid`) → **TAE7106** warning "audio import arrives in M14", skipped. Anything else
   → TAE7106 warning, skipped.
2. **IDs.** Documents: their `id` (must be a valid ID of their type; TAE7005). Binary sources: the
   sidecar's `asset`, after the sidecar rules of §10.2a (create on first import, re-pair a renamed
   source by hash, TAE7107 for an orphan). Two sources claiming one ID → **TAE7103**. With `--check`,
   a sidecar that would be created or renamed counts as a change (TAE7105).
3. **Skip unchanged.** An entry is reused when its `source.hash`, resolved `import` settings and the
   manifest `importer` equal the current ones and the output file exists with `hash`.
4. **Meshes** (`import_mesh.ts`): read with gltf-transform `NodeIO` (all extensions,
   `draco3d.decoder` registered so Draco sources read), validate (§11.4), extract `MeshMeta`, map
   material families and colors, then unless `compression: "keep"`: the vendored `dedup()`,
   `prune()`, `meshopt({ encoder, level: "medium", ... })` of §11.3 (`meshopt` runs `reorder` and
   `quantize` itself; no separate reorder or quantize step, which would quantize twice);
   embedded images → KTX2 through the per-slot texture path (§11.5) as `KHR_texture_basisu`; write
   `imported/<id>.glb` with `registerDependencies({ "meshopt.encoder", "meshopt.decoder" })`.
5. **Textures** (`import_texture.ts`): PNG → KTX2 (§11.5) to `imported/<id>.ktx2`; KTX2 sources are
   copied; JPG/WebP are copied with a TAE7106 warning ("shipping format is KTX2; PNG sources convert").
6. **Documents** (`import_documents.ts`): `loadDocument` with a headless Game built from the project
   (`createGame({ headless: true, project })`: engine Plugins + project Plugins and Level Scripts),
   computing `deps` and `links`; an older `formatVersion` warns
   "run `deno task assets:import --migrate`" (with `--migrate`: rewrite with `formatDocument`); a
   document is its own file (no output copy). **Cross-document check**: after every document of
   the project is loaded, the tool runs `resolvePrefab` on every Prefab and `resolveLevel` on every
   Level against the project's new manifest (headless, no rendering). Any missing dependency or
   link, unknown `$overrides` path (TAE7407), unresolved reference (TAE7206), unknown Level Script,
   Prefab cycle or expansion limit is collected into one **TAE7108** error (exit 1) listing every
   problem with its file and path. A non-canonical content file is TAE7105 under `--check`.
7. **Manifest**: entries sorted by ID, written with `formatDocument`; the file is rewritten only when
   its text changes.
8. **Hash** every output with `crypto.subtle.digest("SHA-256")`.

Determinism (exit criterion 5, D13): all encoders are VERIFIED deterministic across processes on
Windows; the tool sorts every list it writes; no timestamps. Identical bytes on Linux are assumed,
not yet proven, and CI compares Linux re-encodes against outputs committed from any OS: stream D1
therefore runs `assets:generate --check` and `assets:check` on the Linux CI image before it
commits the first outputs (risk and fallback in §19.3). `import_test.ts` runs the importer twice on a temp
copy of a fixture project (one generated skinned GLB, one 64×64 PNG, no sidecars) and asserts: the
first run created both sidecars, the PNG became KTX2 (`ktx-parse`: `vkFormat` 0 + BasisLZ
supercompression, sRGB transfer, 7 levels), the GLB carries `EXT_meshopt_compression` and
`KHR_mesh_quantization`, every manifest hash equals the SHA-256 of its file, and the second run
changes no byte (directory hash before/after). `sidecars_test.ts` covers the §10.2a table (rename
with sidecar + content edit keeps the ID; rename without sidecar re-pairs by hash; orphan → TAE7107).
`--check` on the committed projects runs in CI.

Implementation note (stream D1): (1) `tools/assets/import_documents.ts` (stream D2) did not exist,
so D1 created it as a skeleton with the seam the CLI calls, `importDocuments({ project, documents,
binaryEntries, migrate, check }) → { entries, rewrites, warnings, errors }`: every `*.json` file
that is not a sidecar goes to it, and it returns the document entries (D2 adds `deps`/`links`,
`--migrate` and the TAE7108 cross check). Non-canonical documents are rewritten by a plain import
and are TAE7105 under `--check`. (2) With `--check` the skip-unchanged rule (step 3) is off: every
Asset is re-encoded in memory and compared. An import that reports an error writes nothing. Files
under `imported/` that the new manifest no longer lists are removed (a change under `--check`).
(3) The render fixture (§18.1) is written by `tools/assets/render_fixture.ts` from
`packages/render/testdata/char-windup-toy.glb`, which `assets:generate` writes byte-identical to the
sandbox source; `render_fixture_test.ts` keeps both in sync. (4) The Linux byte-identity run is a CI
step (`deno task assets:generate --check` and `deno task assets:check` on the ubuntu image), not a
local run.

Implementation note (stream D2): (1) The document step picks the format by the longest registered
`fileSuffix` of an Asset format (a Game's `data` formats included); a document's `id` is checked
after loading, so a Level v1 file (no `id`) gets the one its migration writes. (2) An older
`formatVersion` without `--migrate` is reported as a TAE7105 _warning_ naming the file and the
versions (no dedicated code exists; the file loads and the import succeeds). (3) `--migrate` writes
the document at the current format version and, for entity documents, at the current Component
versions (`migrateEntityEntries`, patch mode for instances and variant patches) with a matching
`componentVersions`; former IDs are rewritten schema-free (every string value equal to an alias,
except the document's own `id`, `formerIds` and `$schema`). (4) TAE7108 problems use the path
`<file>: <document path>` and start their message with the underlying code: TAE7001 for a missing
dependency or link (one problem per place the ID is written), the resolution codes (TAE7407,
TAE7206, TAE7303, TAE7403, TAE7409, ...) as thrown, and TAE7308 for a Level instance whose Prefab
exists but does not resolve. Documents that fail to load are reported once with their own error and
do not cascade into TAE7108. (5) The tools reach `resolveLevel`, `resolvePrefab`,
`migrateEntityEntries`, `entryMode` and the dependency walk by relative path into
`packages/world/src/` (they are not public world API); helpers live in
`tools/assets/document_references.ts` and `tools/assets/document_cross_check.ts`.

Implementation note (review fixes): (1) The importer loads the manifest it built with
`assetManifestFormat` before writing anything; a problem (a sidecar alias or `formerIds` equal to
another Asset's ID, say) is an import error and nothing is written. A source or document path the
manifest file pattern rejects (upper case, spaces) is the new **TAE7109** with a lower-case kebab
suggestion. (2) A reused (unchanged) entry takes its `aliases` from the current sidecar only, so
import and `--check` agree after an alias is removed. (3) Warning-level mesh rule findings and
gltf-transform log warnings reach the report as one **TAE7110** warning per file. (4) A sidecar
re-paired with a renamed source is rewritten canonically with the `$schema` of its new folder, and
a sidecar whose text is not canonical is rewritten (listed by `--check`, §11.1). (5) JPG/WebP
entries keep the sidecar's `mipmaps` (generated at runtime); a KTX2 source whose color primaries
the runtime would not read as the manifest's color space (not BT.709, or unspecified with an sRGB
transfer) is TAE7102.

### 11.3 Exact encoder settings

| Asset                 | Library call                                   | Settings                                                                                                                                                                                                                                                                                            |
| --------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mesh                  | vendored `tools/assets/vendor/gltf_transform/` | `dedup()`, `prune()`, `meshopt({ encoder: MeshoptEncoder, level: "medium", quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeWeight: 8 })` (meshopt runs `reorder({ target: "size" })` and `quantize()` internally; `level: "medium"` quantizes morph targets too, see §12.2) |
| Color texture         | `encodeToKTX2`                                 | `isUASTC: false`, `qualityLevel: 128`, `compressionLevel: 2`, `generateMipmap: true`, `isSetKTX2SRGBTransferFunc: true`, `isPerceptual: true`, `isYFlip: false`                                                                                                                                     |
| Normal / data texture | `encodeToKTX2`                                 | `isUASTC: true`, `needSupercompression: true` (zstd), `generateMipmap: true`, `isSetKTX2SRGBTransferFunc: false`, `isPerceptual: false`                                                                                                                                                             |

`quiet_stdout.ts` replaces `console.log`/`console.info` with a buffer during each encode and restores
them in `finally`; the captured text is attached to TAE7104 when an encode fails.

**Vendored transforms.** `tools/assets/vendor/gltf_transform/` holds TypeScript ports of `dedup`,
`prune`, `reorder`, `quantize` and `meshopt` (with only the helpers they use) from
`@gltf-transform/functions` 4.5.1, unchanged in behaviour, with the upstream MIT `LICENSE` and a
header naming the source version in every file. They import only `@gltf-transform/core` and
`@gltf-transform/extensions` (never `ndarray-pixels`, `ndarray` or `sharp`). The vendored folder is
exempt from the ~300-line rule (DEV-06 exception: third-party port kept close to upstream for
diffing). Stream D1 proves equivalence once, in a throwaway `-A` script outside the repo that
imports the npm package, and records in the PR that both produce byte-identical GLBs for the
generated toys; from then on `import_test.ts` pins the output SHA-256 of the fixture GLB. Upgrading
gltf-transform means re-porting and re-running that comparison.

Implementation note (stream D1): the transforms also need a few `gl-matrix` 3.4.4 functions (MIT),
which upstream bundles; they are ported into `vendor/gltf_transform/gl_matrix.ts`. Upstream
`prune()` detects solid-color textures by decoding images through `ndarray-pixels`; the port
decodes 8-bit RGB/RGBA PNGs with `tools/visual/png_decode.ts` and treats every other image as not
solid (upstream's result when decoding fails). The equivalence run (npm package vs port, `dedup,
prune, meshopt` with the settings above) gave byte-identical GLBs for all five generated meshes
and the render fixture.

Implementation note (integration): the importer calls `prune({ keepAttributes: true })`, not
`prune()`. Upstream's default drops vertex attributes that no glTF material references, and the
generated props carry no textures in their GLB (a Prefab binds one at runtime through
`model.texture`), so `prune()` stripped `TEXCOORD_0` from the crate and the felt rug, and the rug's
KTX2 map sampled a missing `uv` attribute (three logged `Vertex attribute "uv" not found`).
`IMPORTER_VERSION` is 2 for this change (manifests `"importer": 2`); `import_mesh_test.ts` checks
that the rug keeps its UVs. The skinned toys have no UVs, so their outputs are unchanged.

### 11.4 Mesh rules (asset-authoring.md, enforced; all problems reported at once as TAE7101)

| Rule                                                                                                                                   | Check                                                                           | Level                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| One root node per scene; root scale 1; no negative scale                                                                               | node TRS                                                                        | error                                                                    |
| ≤ 4 influences                                                                                                                         | no `JOINTS_1`/`WEIGHTS_1`                                                       | error                                                                    |
| ≤ 64 bones; skeleton root named `root`                                                                                                 | skin joints                                                                     | error                                                                    |
| Rest pose equals bind pose (needed by `toyBindPosition`, §12.4)                                                                        | each joint's world rest matrix × its inverse bind matrix = identity within 1e-4 | error ("apply the armature's rest pose before export")                   |
| Bone names kebab (`hips`, `foot-l`, `tail-1`)                                                                                          | `/^[a-z0-9]+(-[a-z0-9]+)*$/`                                                    | error                                                                    |
| Clip interpolation LINEAR or STEP                                                                                                      | samplers (`CUBICSPLINE` → error "bake to linear at 30 fps")                     | error                                                                    |
| Clip names from asset-authoring (`idle walk run jump-start jump-air fall land hurt interact victory fidget-n`) or kebab                | names                                                                           | unknown kebab names: warning                                             |
| ≤ 3 materials per prop, ≤ 6 per character (skinned)                                                                                    | material count                                                                  | error                                                                    |
| `metallicFactor` ≤ 0.3                                                                                                                 | materials                                                                       | warning                                                                  |
| Material family: `extras.toyart.family`, else `<family>_` name prefix (camelCase family ids, e.g. `glossyPlastic_shell`), else `vinyl` | materials                                                                       | info                                                                     |
| Material color: `extras.toyart.color` (a Palette Slot id), else the base color factor as `#rrggbb` (sRGB)                              | materials                                                                       | info (hex colors do not follow palette swaps; a warning suggests a slot) |
| Triangle budget (Player 12 000, NPC 8 000, props 3 000; by `char-`/`prop-`/`kit-` prefix)                                              | `triangles`                                                                     | warning                                                                  |

### 11.5 PNG decode

`tools/visual/png_decode.ts` (8-bit RGB/RGBA, non-interlaced). Other PNG kinds (palette, grey, 16-bit,
interlaced) → TAE7102 "re-save as 8-bit RGBA PNG". `@gltf-transform/functions` is not a dependency
(§11.3), so nothing can load `sharp`; `tools/assets/no_sharp_scan_test.ts` fails when any file
under `tools/` or `packages/` imports `@gltf-transform/functions`, `ndarray-pixels` or `sharp`
(§17.7). Embedded images are extracted as bytes with `@gltf-transform/core` and encoded by the path
above.

### 11.6 The procedural toy generator

`tools/assets/toys/generate_toys.ts` builds glTF documents with gltf-transform from `TOY_SPECS`
(`toy_specs.ts`) and writes **raw** GLBs (the importer compresses them):

| Output                                                                                                                                                                                                   | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/sandbox/content/source/char-windup-toy.glb`                                                                                                                                                        | 1.0 m wind-up toy (Diorama Player scale): lathe-profile capsule body with real bevels (rounded silhouette at 64 px), head sphere, two feet, side key (shaft + bow), two eyes; ≈ 6 100 triangles; bones `root` (floor), `hips`, `head`, `key`, `foot-l`, `foot-r`; rigid weights except a 0.08 m hips–head blend; clips (30 fps, LINEAR) `idle` 2 s, `walk` 1 s, `run` 0.6 s, `jump-air` 0.6 s, `fall` 0.8 s, `land` 0.3 s (key spin in every loop, no baked squash); morph targets `squash` (body) and `eyes-closed` (eye Y scale 0.1); materials `vinyl_body` (`hero-primary`), `paintedMetal_key` (`collectible`), `vinyl_eyes` (`ink`) with `extras.toyart` |
| `apps/sandbox/content/source/prop-toy-crate.glb`                                                                                                                                                         | static 0.8 × 0.6 × 0.6 m beveled crate with UVs, `wood_crate` (`light-wood`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `apps/sandbox/content/source/prop-felt-rug.glb`                                                                                                                                                          | 3 × 0.02 × 2 m rug with UVs, `felt_rug`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `apps/sandbox/content/source/prop-draco-crate.glb` + its sidecar `prop-draco-crate.glb.asset.json` (`"asset": "mesh.prop-draco-crate"`, `"import": { "compression": "keep" }`, written by the generator) | the crate, Draco-compressed (`draco({ method: "edgebreaker" })`), so the browser path decodes Draco lazily                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `apps/sandbox/content/source/felt-dots.png` (derived ID `texture.felt-dots`)                                                                                                                             | 256² procedural felt dots (palette colors only), 8-bit RGBA                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `apps/demo/content/source/char-windup-player.glb`                                                                                                                                                        | the demo Player (same rig and clips as the sandbox toy plus `jump-start`, `hurt`, `victory`, `fidget-1`), 1.0 m                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `apps/demo/content/source/char-windup-mouse.glb`                                                                                                                                                         | 0.45 m wind-up mouse: body, head, `ear-l/r`, `tail-1/2`, `key`, two wheels; clips `idle` 1.6 s, `walk` 0.8 s, `run` 0.5 s, `hurt` 0.4 s; morph `eyes-closed`; materials `felt_body` (`warm-gray`), `vinyl_nose` (`bubblegum`), `paintedMetal_key` (`collectible`)                                                                                                                                                                                                                                                                                                                                                                                              |

Rules: joint nodes carry local translations (the rest pose is the bind pose), inverse bind
matrices are inverses of each joint's world bind matrix (column-major), the skinned mesh node is a
sibling of `root` under one group node, `weights` channels target the mesh node, mesh extras
`targetNames` name the morph targets. A toy with N materials is one glTF mesh with N primitives,
which three loads as a `Group` holding N `SkinnedMesh`es that share one `Skeleton`, each with its
own `morphTargetInfluences` (clip morph tracks target `<mesh>_1`, `_2`, … per primitive). Same
input → same bytes (`generate_toys_test.ts` generates twice in memory and compares SHA-256; it also
parses the output with three's `GLTFLoader` + `MeshoptDecoder` after an in-memory import and checks
one skinned mesh node (3 `SkinnedMesh` primitives sharing one `Skeleton`), the clip list and every
primitive's `morphTargetDictionary`).

Implementation note (stream D1): (1) The mouse has a fourth material `vinyl_eyes` (`ink`) so its
`eyes-closed` morph has eyes to close; the wheels share `paintedMetal_key` and are the `foot-l`/
`foot-r` bones. (2) `squash` moves every primitive (body, key, eyes) toward the floor, so the eyes
and key stay attached while squashed; `eyes-closed` moves only the eyes primitive. (3) The key sits
on the toy's back (−Z; the toy faces +Z) and turns about its shaft. (4) Clip morph tracks: `land`
(eyes squint) on both toys, `hurt` on the Player and the mouse; `walk` and `run` plant the left
foot at phase 0.25 and the right at 0.75, where the graphs put their `footstep` events. (5) The
generator also writes `packages/render/testdata/char-windup-toy.glb` (the render fixture's raw
source).

---

## 12. Render additions (REN-28, AST-03, AST-04, AST-13)

### 12.1 The `model` Component

```ts
/** "model": draw an imported glTF Asset. Visual; one renderable per Entity (TAE2015 with mesh or paperCutout). */
export const Model = defineComponent("model", {
  doc:
    "Draws an imported mesh Asset (glTF/GLB) with toy materials; skinned when the Asset has a skin.",
  visual: true,
  fields: {
    asset: field.assetId("mesh", { doc: "The mesh Asset to draw." }),
    texture: field.optional(
      field.assetId("texture", { doc: "Replaces every material's base color map." }),
    ),
    family: field.optional(
      field.enum(MATERIAL_FAMILIES, { doc: "Overrides every material's Material Family." }),
    ),
    color: field.optional(
      field.color({ doc: "Overrides every material's color (Palette Slot or hex)." }),
    ),
    offset: field.object({
      position: field.vec3({ unit: "m" }),
      rotationDeg: field.vec3({ unit: "deg" }),
      scale: field.vec3({ default: { x: 1, y: 1, z: 1 } }),
    }),
    castShadow: field.boolean({ default: true }),
    receiveShadow: field.boolean({ default: true }),
    layer: field.enum(["props", "decor", "editor", "debug"], { default: "props" }),
  },
});
```

The model is drawn at native size (1 unit = 1 m) times `transform.scale` × `offset.scale`; `feelPose`
composes on top like for `mesh` (pivot base = the model's floor, pivot center = bounds center).
Blob-shadow footprint = manifest `bounds` x/z × scale, read from the manifest entry, so it is
correct in every state: while the handle is `loading` the slot draws **only** the blob shadow (no
mesh, no placeholder flash), when `ready` the model, when unknown or `failed` the checker toy block
(§12.7). `readability`, `styleOverride` and hulls work as for `mesh`. An Entity with more than one
of `model`, `paperCutout` and `mesh` logs **TAE2015** once per Entity (warning) and draws one, by
precedence `model` > `paperCutout` > `mesh`; TAE2010 keeps its M03 meaning (invalid Paper Cutout).

Implementation note (stream E): TAE2015 is logged by the browser backend's render sync (a
query hook per conflicting pair), so headless Games, which have no render sync, do not log it.
Model slots join mesh slots for blob shadows, culling and camera follow through a shared
`DrawnSlot` shape; `Renderer` gains a read-only `models` member (the §12.7 counts) that engine's
`renderInfo().models` reads.

### 12.2 Loaders (registered by render)

```ts
/** Called by engine wiring after renderer init: registers the "mesh" and "texture" loaders on the registry. */
export function registerRenderAssetLoaders(assets: AssetRegistry, renderer: Renderer): void;
```

- `backend/assets/load_gltf_addons.ts` is the only file importing addons, all through one
  `await import()` per addon on first use: `GLTFLoader`, `DRACOLoader` with
  `setDecoderPath(DRACO_GLTF_CONFIG)` (both from `three/addons/loaders/DRACOLoader.js`; the
  glTF-only decoder, 192.4 kB wasm, emitted by Vite as a lazy hashed asset from three's
  `new URL(…, import.meta.url)` and fetched only when a Draco GLB loads; VERIFIED §0.1), `KTX2Loader`
  (built-in transcoder URL, `detectSupport(renderer)` once), `MeshoptDecoder` (`await ready`),
  `SkeletonUtils`. No option, no app file, no `?url` import anywhere. `assets.e2e.ts` asserts that
  loading the Draco crate fetched the 192 kB glTF `draco_decoder*.wasm` and not the full decoder.
- `mesh` loader: `GLTFLoader.parseAsync(bytes, "")` → `ModelAsset { scene, skinned, clips: Map<name,
  AnimationClip>, boneNames, morphNames, materials (from manifest meta), bounds }`. Once per Asset,
  in this order: (1) **`deinterleaveMorphAttributes`**: every attribute in every geometry's
  `morphAttributes` that is an `InterleavedBufferAttribute` is copied into a plain
  `BufferAttribute` of the same array type, item size and `normalized` flag (the Meshopt importer
  output stores morph targets as interleaved normalized `Int16Array`s, which three 0.187's WebGPU
  morph path ignores, VERIFIED §0.1); (2) `outlineNormal` (fixed `addOutlineNormals`, `getX/Y/Z`);
  (3) `toyBindPosition` (§12.4). `gpuBytes` = sum of attribute and index byte lengths + embedded
  texture estimates.
- `texture` loader: KTX2 via `KTX2Loader`; PNG/JPG/WebP via `ImageBitmapLoader`; `colorSpace` from
  `meta.colorSpace` (KTX2 DFD must agree, else TAE7003), `generateMipmaps` for non-KTX2 when
  `meta.mipmaps`, linear filtering, never nearest (no pixel art). `gpuBytes` = transcoded size estimate.

Implementation note (stream E): `registerRenderAssetLoaders` reads the running backend's three
module and renderer at load time, so registering before start is allowed and a load before start
fails with TAE7003. PNG/JPG/WebP bytes come from the registry (its source and hash check are the only
fetch) and are decoded with `createImageBitmap`, which is what `ImageBitmapLoader` does after its own
fetch.

### 12.3 Model instances and materials

- One `SkeletonUtils.clone(asset.scene)` per Entity (fresh bones, shared geometry; VERIFIED). Static
  models use `scene.clone()`.
- Every imported material is replaced by a toy material from `ToyMaterials.acquire` with
  `MaterialKeyParts { family: model.family ?? meta.family, colorRef: model.color ?? meta.color,
  roleClass, parallaxLayer: -1, rimScale, kind, map }` where `kind` = `"solidTextured"` when
  `model.texture` is set or `meta.map` is true, else `"solid"`; `map` = the texture Asset ID (or
  `"<meshId>#<textureIndex>"` for embedded maps), `""` otherwise. The `solidTextured` graph multiplies
  the family color by the sRGB map (one graph per detail recipe and material class, as M03 §6.1).
- Program budget: M03's per-Quality budget (low 64, medium 96, high 128 live shader stages) still holds
  for the reference Levels; `assets-demo` adds at most 12 stages on `low` (skinned × solid, skinned ×
  textured, static textured, placeholder, skinned hulls), asserted in `assets.e2e.ts`.

Implementation note (stream E): `SkeletonUtils.clone` gives every cloned `SkinnedMesh` its own
`Skeleton` object over the same fresh bones, so the instance re-binds every primitive to the first
primitive's skeleton: one `Skeleton` per instance, as §11.6 and exit criterion 1 state. The
`placeholder` kind's second color is a per-material `accentColor` uniform written from the palette
(`hazard`) like the base color.

### 12.4 `toyBindPosition` (detail without swimming)

Every model geometry carries a `toyBindPosition` vec3 attribute: the bind-pose vertex position in
**meters, in model-root space**, mapped into the model's unit box (`(p - boundsCenter) /
boundsSize`, per axis, with the manifest `meta.bounds`, which are in the same meter space).
`bind_position.ts` computes `p` once per Asset on the loaded scene, before any animation runs:

- **Skinned meshes**: `quantize()` folds the dequantization into the inverse bind matrices and
  leaves the skinned node at identity, so `getX/Y/Z` plus the node transform gives quantized-volume
  units, not meters (VERIFIED: body box [-0.455…1] instead of [0.02…1.12] m). With the skeleton in
  its rest pose (the importer enforces rest = bind, §11.4), `p` = `skinnedMesh.applyBoneTransform(i,
  v)` (that is `bindMatrixInverse · Σ wₖ (boneWorldₖ · boneInverseₖ) · bindMatrix · v`) followed by
  the mesh's matrix relative to the model root (VERIFIED within 0.128 mm of the raw positions). All
  primitives of a mesh share one quantization volume, so per-primitive bounds are never used.
- **Static meshes**: `p` = the node's matrix relative to the model root × `getX/Y/Z` (for static
  meshes `quantize()` folds the dequantization into the node).

The toy graphs read `toyBindPosition` wherever the M03 graphs read `positionLocal` for meshes
(`toy_material.ts`: height gradient `height01`, detail recipes scaled by `modelScale` = bounds size
× scale), so patterns stick to the skin and quantized units never leak. `bind_position_test.ts`
runs on a quantized skinned fixture with three primitives (the importer's output for the sandbox
toy) and asserts every `toyBindPosition` lies in [-0.5, 0.5]³ (± 1e-3) and matches the raw source
positions mapped the same way within 0.2 mm / bounds size.

The attribute set of model geometries is fixed:
`position, normal, uv (when present), skinIndex+skinWeight (skinned), toyBindPosition, outlineNormal`
(+ morph attributes), keeping render-object variants bounded (M03 §6.1).

Implementation note (stream E): the material key has no per-Asset value, so the detail recipes
read `toyBindPosition × modelScale` (the unit box times the instance scale), not `× bounds size`:
pattern density follows the model's box rather than meters. The height gradient is exact. The
cached unit geometries of `mesh` Entities carry `toyBindPosition` too (a copy of their unit-box
position), so one `solid` graph serves meshes and models and M03 meshes render as before.

### 12.5 Skinned and morph meshes, hulls

- Hull of a skinned mesh: `new SkinnedMesh(hullGeometry, hullMaterial)`, `hull.bind(source.skeleton,
  source.bindMatrix)`, `hull.morphTargetInfluences = source.morphTargetInfluences` (same array),
  `hull.morphTargetDictionary = source.morphTargetDictionary`; `hullGeometry` shares `position`,
  `skinIndex`, `skinWeight`, `index`, the **de-interleaved** `morphAttributes` (§12.2),
  `morphTargetsRelative` and has its own
  `normal` = the smoothed outline normal, so the hull's `vertexNode` reads skinned `positionLocal` and
  `normalLocal` (VERIFIED 0 gaps; recipe (c) of §0.1). Static model hulls follow M03 (shared geometry,
  `outlineNormal`).
- Hulls keep the M03 rules: present at opacity 0 when a preset hides them, per-role opacity, width in
  screen px at 1080 p with a 1 px floor.
- One hull per primitive: a multi-material model is several `SkinnedMesh`es sharing one
  `Skeleton` (§11.6); each gets its own hull bound to that skeleton and sharing that primitive's
  influences array.
- Morph targets: GLTFLoader's `morphTargetDictionary` drives clip morph tracks and procedural weights
  (§13.6); the toy material compiles morphs through node `setupPosition` (VERIFIED on raw GLBs, and
  on importer output only after de-interleaving, §0.1). Tests: `morph_import_gpu_test.ts` (real
  WebGPU in Deno, skipped without an adapter) loads the importer's `mesh.char-windup-toy` through the
  `mesh` loader and asserts that `squash` = 1 changes the toy's pixel coverage (2802 → about 2604 px
  in the probe setup); `skinned_hull_gpu_test.ts` adds a hull-gap check with `squash` = 1 (0 gaps).

### 12.6 The pose sampler (`render.skinning`, preRender, after `render.sync`)

```ts
// internal (backend/skinning/pose_sampler.ts); listed because streams E and F meet here
export interface PoseRowView {
  readonly clip: string;
  readonly time: number; // s, already interpolated by alpha (or stepped)
  readonly weight: number;
  readonly layer: number;
}
```

**Snapshot.** `render.snapshot` copies `animatorPose` only (it never reads `animator`): the pose
rows as 4 floats each (clip index, time, weight, layer) into a per-Entity `Float64Array` of fixed
capacity 8 rows, and the procedural morph weights into a per-Entity `Float64Array` indexed by the
`CompiledGraph`'s precompiled morph-name index (`morphNames`, §18.2), looked up once when the slot
binds. It never copies `animatorPose.params` and never uses core's generic `copyObject` or
`copyFieldValue` for these fields (they allocate per Frame for records; the critique probe measured
96 B per Entity per Tick). The snapshot step is part of the allocation gate (§17.6).

**Sampling.** For each skinned slot whose Entity has an `animatorPose`:

1. Read the pose rows from the previous and current Tick snapshots. Interpolate `time` (adding the
   clip duration when a looping clip wrapped) and `weight` by the Frame alpha. Stepped Entities
   (`animatorPose.stepFps > 0`) use the current snapshot values without interpolation.
2. Per layer, in order: sample each row's clip tracks with a cached key index per track (binary
   search on a miss): LINEAR lerp for vectors and morph weights, normalized lerp plus renormalize
   for quaternions (shortest path), STEP holds the key.
3. Blend the rows by weight into a per-slot scratch pose (a `Float32Array` per bone: T, R, S).
   Additive layers add the delta to the clip's time-0 pose, masked by the layer's bone set (the
   bone and its descendants).
4. Write each bone's `position`, `quaternion` and `scale`, and the morph weights (clip weights plus
   the snapshot's procedural morphs, clamped to 0..1) into **every** `SkinnedMesh` primitive of the
   instance: a multi-material model has one `morphTargetInfluences` array per primitive (§11.6), so
   the sampler's bind step records, per morph name, every `(influences array, index)` pair, and a
   clip morph track (`<mesh>_N.morphTargetInfluences`) writes the primitive it targets.

Bones without any track keep their bind pose. Allocation-free after the slot's first Frame (D14,
gate §17.6). No `AnimationMixer`, no `KeyframeTrack.evaluate`, no
`KeyframeTrack.createInterpolant()`.

Stepped snapshot rule (ANI-08, `backend/skinning/stepping.ts`): for an Entity whose
`animatorPose.stepFps > 0`, render shows the current snapshot of the pose rows and of `feelPose`
without alpha interpolation (both change only on step boundaries, §13.3 step 8). Its `transform`
interpolates by alpha as for every other Entity, unless `animatorPose.holdTransform` is true, in
which case the transform also shows the snapshot of the last step Tick (`render.snapshot` keeps the
transform of `animatorPose.steppedAtTick`). Camera rigs follow the interpolated transform, so the
default never judders.

Implementation note (stream E): `PoseSamplerApi.bind` receives no clip list, so a pose row's
`clipIndex` indexes the bound Asset's clips in `ModelAsset.clips` order; render's snapshot builds the
map from `CompiledGraph.clipNames` to those indices once per bind (a name the Asset lacks gets -1 and
is skipped). `PoseRowView` lives in `skinning/pose_snapshot.ts` and is re-exported from
`pose_sampler.ts`.

Implementation note (review fixes): (1) `bind` registers one morph-channel block per
`morphTargetInfluences` array: outline hulls are skinned children sharing their source's array, and
binding them as primitives wrote their never-animated channels over the clip morph weights. (2) An
override layer blends only the morph channels its rows animate; the others keep the pose below,
like bones outside its mask. (3) `PoseSnapshot.interpolate` matches each current row to the previous
Tick's row of the same clip and layer, not the same slot: a transition writes the new state's rows
first, which moved every row down and froze the pose for a Tick at each crossfade; an unmatched row
shows its current values. (4) The allocation gate (§17.6) is awaited now; it had passed without
measuring. Allocation-free for real: doubles reach the per-track helpers and `interpolate` through
holder objects (`SampleArgs`, `FrameAlpha`), and quaternion lengths use `Math.sqrt`, not
`Math.hypot` (V8 boxes the arguments of both kinds of call).

### 12.7 The checker toy block (AST-13)

`placeholder.ts`: a rounded box (corner radius 0.06 of its size) sized to the manifest `bounds` of the
missing Asset when the entry exists, else 0.6 m, standing on the floor pivot; material kind
`"placeholder"`: a 0.25 m world-space checker of Palette Slots `cream` and `hazard` through the toy
lighting model; always outlined (role `hazard` outline unless the Entity has its own readability role).
It is swapped for the model when the handle becomes ready (and back when hot reload removes the Asset).
`renderer.info()`/`renderInfo()` gains `models: { static: number; skinned: number; placeholders:
number; loading: number }` (`loading` = slots whose handle is still `loading`, drawing only the blob
shadow from the manifest bounds, §12.1).

### 12.8 Recompile guard

New model and placeholder render objects build at spawn, Level load (inside the M03 prewarm) or when an
Asset finishes loading after the prewarm; each is a **new** render object, which the M03 guard allows
(U3). Swapping placeholder → model never re-builds an existing render object. Hot reload replaces
objects (new builds, allowed in dev).

---
## 13. Animation additions (ANI-04, ANI-05, ANI-06, ANI-08, ANI-13)

### 13.1 The `animator` and `animatorPose` Components

`animator` is what an author writes; `animatorPose` is what the System derives from it. The
`authored` purpose reads only `animator`, the render snapshot reads only `animatorPose`.

```ts
/** "animator": plays an Animation Graph on the Entity's skinned model. Authored data only (ADR 0047). */
export const Animator = defineComponent("animator", {
  doc: "Plays an Animation Graph on this Entity's skinned model: states, blends, events, morphs; evaluated per Tick into animatorPose.",
  visual: true,
  fields: {
    graph: field.assetId("animationGraph", { doc: "The Animation Graph (anim.*)." }),
    speed: field.number({ default: 1, min: 0, max: 4, doc: "Playback rate multiplier." }),
    steppingFps: field.integer({ default: 0, min: 0, max: 30, doc: "Stop-motion rate; 0 = the Style Preset's animation.steppingFps (0 there = smooth)." }),
    holdTransform: field.boolean({ default: false, doc: "Stop-motion also holds the drawn transform between steps (props); characters keep false so camera follow stays smooth." }),
    params: field.record(field.number(), { doc: "Initial values of unsourced graph params (booleans as 0/1). Live values are in animatorPose.params." }),
  },
});

/** "animatorPose": derived per-Tick animation state of an animator Entity. Never authored, never saved. */
export const AnimatorPose = defineComponent("animatorPose", {
  doc: "Live animation state written by animation.animator every Tick (params, states, pose rows, morphs); render samples it. Visual, derived.",
  visual: true,
  authored: false,
  persist: false,
  fields: {
    params: field.record(field.number(), { doc: "Live param values (sourced params rewritten every Tick; triggers 1 until consumed)." }),
    layers: field.list(
      field.object({
        state: field.string({ maxLength: 32 }),
        phase: field.number({ min: 0, max: 1, doc: "Normalized time in the state (0..1, wraps when looping)." }),
        stateTicks: field.integer({ min: 0, doc: "Ticks spent in the state." }),
        previous: field.string({ maxLength: 32, doc: "State fading out (\"\" = none)." }),
        previousPhase: field.number({ min: 0, max: 1 }),
        fadeTicks: field.integer({ min: 0, doc: "Total Ticks of the running crossfade (0 = none)." }),
        fadeElapsed: field.integer({ min: 0 }),
      }),
      { maxLength: 4 },
    ),
    poses: field.list(
      field.object({
        clip: field.string({ maxLength: 48 }),
        time: field.number({ min: 0, unit: "s" }),
        weight: field.number({ min: 0, max: 1 }),
        layer: field.integer({ min: 0, max: 3 }),
      }),
      { maxLength: 8, doc: "Flat sampling instructions for render; rows with weight 0 are unused." },
    ),
    morphs: field.record(field.number({ min: 0, max: 1 }), { doc: "Procedural morph weights (blink)." }),
    blinkStartTick: field.tick(),
    blinkEndTick: field.tick(),
    stepFps: field.integer({ min: 0, max: 30, doc: "Resolved stop-motion rate (0 = smooth)." }),
    holdTransform: field.boolean({ doc: "Copy of animator.holdTransform for render." }),
    steppedAtTick: field.tick({ doc: "Last Tick the stepped pose changed (stop-motion)." }),
  },
});
```

Lifecycle: the animation Plugin adds `animatorPose` (pre-sized: 4 layers, 8 rows, one `params` key per
graph param, one `morphs` key per procedural morph) whenever `animator` is added, and removes it
with `animator` (query hooks, like `feelPose`). Spawning data that contains `animatorPose` (a dump
round trip) keeps the given values. `setAnimatorParam` and `fireAnimatorTrigger` write
`animatorPose.params`; `animator` is never written by the engine after spawn. Because `animatorPose`
is `persist: false`, a Save restarts animations at their entry states (visual only).

### 13.2 Animation Graph documents (`animationGraph` v1)

```ts
export interface AnimationGraphDocument extends DocumentEnvelope {
  readonly type: "animationGraph";
  readonly formatVersion: 1;
  readonly id: string; // "anim.<name>"
  readonly doc?: string;
  /** The mesh Asset whose clips, bones and morphs the graph uses (a dependency). */
  readonly model: string;
  readonly params: Readonly<Record<string, GraphParam>>;
  readonly layers: readonly GraphLayer[]; // 1..4
  readonly events?: readonly GraphEvent[];
  readonly blink?: GraphBlink;
}
export type GraphParam =
  | { readonly kind?: "number"; readonly default?: number; readonly source?: string; readonly measure?: "value" | "length" | "lengthXZ" | "x" | "y" | "z" }
  | { readonly kind: "boolean"; readonly default?: boolean; readonly source?: string; readonly equals?: string }
  | { readonly kind: "trigger" };
export interface GraphLayer {
  readonly name: string;
  readonly blend?: "override" | "additive"; // default override
  readonly weight?: number | string;        // constant 0..1 or a number param name; default 1
  readonly mask?: readonly string[];        // bone names (with descendants); absent = whole skeleton
  readonly entry: string;
  readonly states: Readonly<Record<string, GraphState>>;
  readonly transitions?: readonly GraphTransition[];
}
export type GraphState =
  | { readonly clip: string; readonly loop?: boolean; readonly speed?: number }
  | { readonly blend1d: { readonly param: string; readonly points: readonly Blend1dPoint[] }; readonly loop?: boolean; readonly speed?: number }
  | { readonly blend2d: { readonly x: string; readonly y: string; readonly points: readonly Blend2dPoint[] }; readonly loop?: boolean; readonly speed?: number };
export interface Blend1dPoint {
  readonly clip: string;
  readonly at: number;
  /**
   * Movement speed (param units, usually m/s) at which this clip's feet do not slide. When set, the
   * clip plays at rate clamp(blendSpeed / nativeSpeed, 0.5, 1.6); absent = rate 1. blendSpeed is the
   * param value (blend1d) or the length of (x, y) (blend2d). > 0.
   */
  readonly nativeSpeed?: number;
}
export interface Blend2dPoint {
  readonly clip: string;
  readonly at: readonly [number, number];
  readonly nativeSpeed?: number;
}
export interface GraphTransition {
  readonly from: string; // state name or "*"
  readonly to: string;
  /** All must hold: [param, op, value]; op "==" "!=" "<" "<=" ">" ">="; a trigger param is written [name, "==", true]. */
  readonly when?: readonly (readonly [string, "==" | "!=" | "<" | "<=" | ">" | ">=", number | boolean])[];
  /** Also requires phase >= 1 of a non-looping state (or one full cycle of a looping state). */
  readonly atEnd?: boolean;
  readonly fadeS?: number; // default 0.15
}
export interface GraphEvent {
  readonly clip: string;
  readonly timeS: number;
  readonly name: string; // camelCase: "footstep"
}
export interface GraphBlink {
  readonly morph: string;                              // "eyes-closed"
  readonly intervalS: readonly [number, number];       // default [2, 6] (principles §9.4)
  readonly closedS: number;                            // default 0.12
}
```

`apps/sandbox/content/anim/windup-toy.animgraph.json`:

```json
{
  "$schema": "../../../../schemas/animation-graph.schema.json",
  "type": "animationGraph",
  "formatVersion": 1,
  "id": "anim.windup-toy",
  "doc": "Locomotion blend by controller speed, jump and landing for the wind-up toy.",
  "model": "mesh.char-windup-toy",
  "params": {
    "speed": { "source": "characterState.velocity", "measure": "lengthXZ" },
    "grounded": { "kind": "boolean", "source": "characterState.grounded", "default": true }
  },
  "layers": [
    {
      "name": "base",
      "entry": "locomotion",
      "states": {
        "locomotion": {
          "blend1d": {
            "param": "speed",
            "points": [{ "clip": "idle", "at": 0 }, { "clip": "walk", "at": 2, "nativeSpeed": 2 }, { "clip": "run", "at": 5, "nativeSpeed": 5 }]
          }
        },
        "air": { "clip": "jump-air" },
        "fall": { "clip": "fall" },
        "land": { "clip": "land", "loop": false }
      },
      "transitions": [
        { "from": "locomotion", "to": "air", "when": [["grounded", "==", false]], "fadeS": 0.1 },
        { "from": "air", "to": "land", "when": [["grounded", "==", true]], "fadeS": 0.05 },
        { "from": "air", "to": "fall", "atEnd": true, "fadeS": 0.2 },
        { "from": "fall", "to": "land", "when": [["grounded", "==", true]], "fadeS": 0.05 },
        { "from": "land", "to": "locomotion", "atEnd": true, "fadeS": 0.15 }
      ]
    }
  ],
  "events": [{ "clip": "walk", "timeS": 0.25, "name": "footstep" }, { "clip": "walk", "timeS": 0.75, "name": "footstep" }, { "clip": "run", "timeS": 0.15, "name": "footstep" }, { "clip": "run", "timeS": 0.45, "name": "footstep" }],
  "blink": { "morph": "eyes-closed", "intervalS": [2, 6], "closedS": 0.12 }
}
```

Blend points `idle 0, walk 2, run 5` m/s and the matching `nativeSpeed` values are TUNED for the
1.0 m toy (the Player's `ground.maxSpeed` reaches run). Landing is reached only from `air` and
`fall`: `"from": "*"` matches every state except the target, so a `*` transition on a lasting
condition such as `grounded == true` would also fire from `locomotion` every Tick and loop
locomotion → land → locomotion. `*` is meant for trigger conditions (the demo's
`{ "from": "*", "to": "hurt", "when": [["bonked", "==", true]] }`), which a firing consumes.
A lasting `*` condition is fine only when the target never leaves (a terminal state).
`windup_toy_graph_test.ts` loads this exact file and asserts that a grounded toy
stays in `locomotion` for 120 Ticks and that jump → air → land → locomotion runs once.

Blend weights (`blend_spaces.ts`, pure, allocation-free, exported for tests):

```ts
/** 1D: points sorted by `at` (compile rejects unsorted or duplicate `at`, TAE5009); below the first / above the last -> that point 1; else linear between the two neighbors. */
export function blend1dWeights(at: ArrayLike<number>, value: number, out: Float64Array): void;
/**
 * 2D freeform-cartesian gradient bands: for each point i,
 *   w_i = min over j != i of clamp01(1 - ((p - p_i) · (p_j - p_i)) / |p_j - p_i|^2),
 * then normalized to sum 1. If every w_i is 0 (cannot happen inside the convex hull; guards float
 * error outside it), the nearest point gets 1. An exact hit on p_i gives w_i = 1. Compile rejects
 * fewer than 2 points or two equal points (TAE5009).
 */
export function blend2dWeights(xs: ArrayLike<number>, ys: ArrayLike<number>, x: number, y: number, out: Float64Array): void;
/** Playback rate of one point: nativeSpeed ? clamp(blendSpeed / nativeSpeed, 0.5, 1.6) : 1. */
export function blendPointRate(blendSpeed: number, nativeSpeed: number | undefined): number;
```

`blend_spaces_test.ts` vectors: 1D at 3.5 m/s with the points above → walk 0.5, run 0.5, rates 1.6
and 0.7; 2D with points (0,0), (0,2), (2,0), (−2,0): at (0,1) → (0,0) 0.5 and (0,2) 0.5, at (1,0) →
(0,0) 0.5 and (2,0) 0.5, sums 1 everywhere on a 21×21 grid, no weight outside [0, 1].

Compilation (`compileAnimationGraph(doc, meta: MeshMeta)`, cached in Resource `animationGraphs` per
Asset ID + hash): clip names must exist in `meta.clips` (**TAE5007**, did-you-mean), mask bones in
`meta.bones` (**TAE5012**), blink morph in `meta.morphs`, params referenced by states/transitions must
be declared (**TAE5008**), `source` must be a NumericPath of a registered Component (number, boolean or
enum field; `measure` only on vec3) — all problems in one **TAE5009**. Sources compile to direct
accessors (no string work per Tick).

Implementation note (stream F): the compiler takes the registry as a third argument,
`compileAnimationGraph(doc, meta, registry)` (internal, not exported), because sources compile
against Component schemas. The format's `validate` checks the structure of `params` and `layers`
(TAE7201 at load: kinds, keys, exactly one of `clip`/`blend1d`/`blend2d`, known `entry`/`from`/`to`,
condition shapes, 1..4 layers, unique layer names) and the compiler repeats it before its mesh and
registry checks. One compile rule is added: the pose rows a graph can need at once (per layer, its
largest state or a crossfade's target plus the largest state it can fade out of, summed over layers)
must fit the 8 rows of `animatorPose.poses` (TAE5009). Resource `animationGraphs` is
`{ get(id): CompiledGraph | undefined; status(id): "unrequested" | "loading" | "ready" | "failed";
error(id): ToyArtError | undefined }` (`get` starts loading); it holds one counted handle per graph
until teardown and recompiles when the handle version or the graph's mesh entry changes.

### 13.3 The System `animation.animator` (postTick, after `animation.tweens`, before `animation.feel`)

Per Entity with `animator` and `animatorPose`, ascending EntityId (with a compiled graph; else the
Entity is skipped, its rows keep weight 0 and TAE5006 is logged once). Reads `animator`, the param
source Components by name, the Style Vector's `animation.steppingFps` channel, the manifest and the
compiled graph; writes only `animatorPose` and `animationEvent`. Every number below lives in
`animatorPose` (written `pose.` for short).

1. **Params**: for each sourced param read the Component value on the same Entity (absent Component
   → param default), apply `measure`/`equals`, store in `pose.params` (booleans 0/1). Unsourced
   params start at `animator.params[name]` (else the graph default) when `animatorPose` is added, and
   keep the last value `setAnimatorParam` wrote; triggers are 1 until consumed.
2. **Transitions** per layer: the first transition in list order whose `from` matches, whose `when`
   holds and whose `atEnd` holds fires (at most one per layer per Tick): `previous ← state`,
   `previousPhase ← phase`, `state ← to`, `phase ← 0`, `stateTicks ← 0`, `fadeTicks ←
   round(fadeS · tickRate)`, `fadeElapsed ← 0`; triggers used by it reset to 0. A transition fired
   during a crossfade replaces the fading-out state (no third state).
3. **Advance**: `k = fixedDelta · animator.speed · (state.speed ?? 1)`. Clip state: `phase += k /
   duration`. Blend state: weights `wᵢ` from `blend1dWeights` or `blend2dWeights` (§13.2), rates
   `rᵢ = blendPointRate(blendSpeed, nativeSpeedᵢ)`, **phase sync**: `phase += k · Σ(wᵢ · rᵢ /
   durationᵢ)`, each clip's time = `phase · durationᵢ`, so every clip stays on the same foot while
   each plays near its native speed. Looping wraps phase to [0, 1); non-looping clamps at 1.
   `stateTicks += 1`. The fading-out state advances the same way.
4. **Crossfade weight** `f = easeInOutSine(fadeElapsed / fadeTicks)` (core's easing): new state rows × `f`, old rows ×
   `1 − f`; `fadeElapsed += 1`; at the end `previous ← ""`.
5. **Pose rows**: write rows (clip, time = phase · duration, weight × layer weight, layer) into
   `pose.poses`, reusing the pre-sized list; unused rows get weight 0 (steady state allocates
   nothing).
6. **Events** (ANI-06): for the state's dominant clip (largest weight; ties: earlier point), each graph
   event whose `timeS` lies in `(previousTime, time]` (with wrap) emits `animationEvent { entity,
   name, clip, layer }`; several crossings in one Tick emit in time order. Fading-out states emit
   nothing. Events are computed every Tick from the unstepped clock, so stepping never moves them.
7. **Blink** (ANI-13): with `blink`, `pose.blinkStartTick`/`blinkEndTick` schedule from
   `deriveSeed(world.seed, "blink", uid ?? EntityId)` and the Tick (interval uniform in `intervalS`);
   `pose.morphs[morph]` = 1 between start and end, eased over 2 Ticks at each edge, else 0.
8. **Stepping** (ANI-08): `pose.stepFps = animator.steppingFps || round(style animation.steppingFps)`
   (values 1–3 become 4, above 30 become 30), `pose.holdTransform = animator.holdTransform`. When
   `stepFps > 0`, the clocks of steps 1–4 still advance every Tick, but `pose.poses` and
   `pose.morphs` are rewritten only on Ticks where `⌊tick · fixedDelta · stepFps⌋` changes (then
   `pose.steppedAtTick ← tick`); `animation.feel` likewise rewrites `feelPose` of such an Entity only
   on those Ticks. Render shows the stepped rows and `feelPose` without interpolation and keeps
   interpolating `transform` unless `holdTransform` (§12.6). Simulation, physics and the State Hash
   are unaffected (both Components are visual).

Determinism: pure function of Component data, graph, manifest durations and Tick (D11). The System
reads `characterState` by Component name through compiled param accessors (animation does not import
physics).

Implementation note (stream F): `animatorPose.params` and `animatorPose.morphs` are *live record
views*: plain objects whose keys are enumerable accessors onto `Float64Array`s the System owns. In
V8 a fractional number written or read through a computed key (`params[name]`) allocates a heap
number once the site sees a second key, which the D14 gate measured at 16 B per access; the views
keep the System on typed arrays while code, dumps, hashing and the inspector read and write the
records as numbers. Layer states and pose rows are objects of two private constructors (the
`vector_values.ts` idea), reused every Tick. TAE5006 is logged once the graph has *failed*
(unknown, load error, compile error); while it is still loading the Entity is skipped silently.
Blink (step 7): `closedS` rounds to at least one Tick; the weight is 0.5 on the first and the last
closed Tick and 1 between; each interval is drawn from the blink seed and the Tick the previous
blink ended (the first from the Tick the Entity is first evaluated).

### 13.4 Events and API

```ts
/** "animationEvent": a clip-time event (footstep, attack frame) for SFX/VFX; visual consumers only. */
export const AnimationEvent = defineEvent("animationEvent", {
  doc: "A named moment in an animation clip (footstep, attack frame), for sound and visual effects.",
  fields: {
    entity: field.entity(),
    name: field.string({ maxLength: 32 }),
    clip: field.string({ maxLength: 48 }),
    layer: field.integer({ min: 0, max: 3 }),
  },
});

/** Set a number/boolean param in animatorPose.params (code-driven params; sourced params are overwritten next Tick). TAE5008 unknown name. Inside or outside phases. */
export function setAnimatorParam(world: World, entity: EntityId, name: string, value: number | boolean): void;
/** Set a trigger param in animatorPose.params to 1 until a transition consumes it. */
export function fireAnimatorTrigger(world: World, entity: EntityId, name: string): void;
/** Back to the entry states, phases 0, no fades, params from animator.params (hot reload of a graph calls it). */
export function resetAnimator(world: World, entity: EntityId): void;
```

These three are visual-side helpers: gameplay Systems may call them (the demo's bonk fires
`bonked`), because M03 U5 forbids gameplay only to *read* visual Components, and a written param
never flows back into simulation; reading `animatorPose` or `animationEvent` from gameplay is
forbidden (D11, §0.2).

### 13.5 Interplay with feel and Character Controllers

- `feelPose` (squash, lean, jiggle, idle) composes on the model root as for `mesh`; skinned clips
  must not contain squash (asset rule).
- **`toyLocomotion` is skipped automatically on Entities with an `animator`**: `animation.feel`
  (`feel/motion_layers.ts`) contributes nothing from the `toyLocomotion` layer for such an Entity
  (its runtime fields stay at their values) and logs **TAE5011** (warning) once per Entity. The hop
  can therefore never double the walk cycle, whatever order Components are added in; removing the
  `animator` re-enables the layer. The shipped Prefabs never combine them.
- `animator` without `model` (or with a static model) logs **TAE5010** once (engine glue) and still
  evaluates (the graph may drive morphs later).
- `engine.feelTriggers` keeps turning `characterLanded` into `squash`; the graph's `land` state plays
  the clip; both are visual.

### 13.6 Morph targets (ANI-13)

Clip morph tracks (glTF `weights`) are sampled like bone tracks (§12.6); procedural weights from
`animatorPose.morphs` are added and the sum clamped to 0..1 per target, and written to every
primitive that has the morph (a blink must close the eyes primitive, a squash must deform the body
and its hull). A graph may also name morph targets in an additive layer's clips (mouth shapes
later). Morph names come from the manifest. The render side only works on importer output because
the `mesh` loader de-interleaves morph attributes (§12.2); `morph_import_gpu_test.ts` guards it.

### 13.7 `AnimationFeel.steppingFps` (style, additive)

`steppingFps: field.integer({ default: 0, min: 0, max: 30, doc: "Stop-motion rate for animated
Entities; 0 = smooth (ANI-08)." })` in the `animation` section; both shipped presets carry 0
(`version` stays 1, ADR 0039). It is discrete (not blended; the heaviest contributor wins, M03 §0).
No Style Layer sets it in M04 (a `stopMotion` layer is deferred, §20).

Implementation note (stream F): an integer preset field becomes a `scalar` channel under the M03
§4.1 layout rules, so `animation.steppingFps` blends like a number and the animator rounds it
(§13.3 step 8), as that step reads the channel. "Discrete, heaviest contributor wins" would need a
style-layout rule for integer fields; in M04 it makes no difference (both presets carry 0 and no
Style Layer sets it), so that rule lands with the `stopMotion` layer (§20).
---

## 14. Engine wiring, projects, options, automation, exports; sandbox and demo content

### 14.1 Plugins and options

Plugin order (`resolve_options.ts collectPlugins`): style, procgen, input, **assets**, animation,
physics, render, **world**, engine, project Plugins, then `options.plugins`.

```ts
export interface GameOptionsBase {
  // ...M01–M03 fields
  /** The app's Project Definition (§11.1): Plugins, Level Scripts, input, start Level and content location. */
  readonly project?: ProjectDefinition;
  /** Level loaded by start(): code Level, Level document or Asset ID. Wins over project.startLevel; setting both `level` and `startLevel` is TAE9011. */
  readonly level?: LevelSource;
  /** Code Levels by name (levelPortal.level may name them). */
  readonly levels?: Readonly<Record<string, LevelDefinition>>;
  /** Level Scripts by name (Level documents' "script"); appended after project.levelScripts. */
  readonly levelScripts?: Readonly<Record<string, LevelScript>>;
  /** Asset registry options (manifest, source, budgets); fields given here win over the project's defaults. */
  readonly assets?: AssetOptions;
}
export interface BrowserGameOptions extends GameOptionsBase {
  // ...M01–M03 fields
  /** Asset ID of the first Level (live since M04). TAE9011 when `level` is also set. Default: project.startLevel. */
  readonly startLevel?: string;
}

export interface GameBase {
  // ...
  /** Resource "assets". */
  readonly assets: AssetRegistry;
  /** Code Level, Level document or Asset ID; resolves when the Level is live (§6.6). Outside phases (TAE1110). */
  loadLevel(level: LevelSource, options?: LevelRequestOptions): Promise<void>;
  /** World dump (DEV-16). */
  dumpWorld(options?: DumpWorldOptions): WorldDumpDocument;
}
export interface HeadlessGame extends GameBase {
  // ...M01–M03 members; step(ticks) now throws TAE7305 before a Tick while level.phase === "loading" (§6.6)
  /**
   * Runs exactly `ticks` Ticks (default 1) like step(), but awaits `level.ready` whenever a Level
   * switch holds Ticks at a boundary, then continues. Rejects with the load error. Use it for
   * headless routes that cross portals; the Tick sequence equals the browser's.
   */
  stepAsync(ticks?: number): Promise<void>;
}
```

Resolution of the start Level: `options.level` › `options.startLevel` › `project.startLevel`; `level`
and `startLevel` both set → **TAE9011**. Resolution of the asset source: `options.assets.source` ›
browser `httpAssetSource(BASE_URL + project.contentUrl)` / headless with a project
`httpAssetSource(projectContentUrl(project).href)` › none (TAE7003 on fetch). The manifest defaults to
`"assets.manifest.json"` when a project is given. Without `project` and `assets` the registry is empty
and every M03 behaviour is unchanged (§18.3).

Implementation note (stream 0): the `level`, `levelScripts` and `prefabs` Resources belong to the
world Plugin. `createWorldPlugin(options?: WorldPluginOptions)` (exported from `@toyart/world`)
takes `{ tickBoundary?, onLevelLoaded?, levelScripts? }`; engine passes its late Tick-boundary
scheduler, the renderer prewarm and the project's and options' Level Scripts, so behaviour is the
M03 one. `resolve_options.ts` exports `resolveInputOptions`, `resolveLevelScripts`,
`resolveAssetOptions` and `resolveStartLevel` (TAE9011) for that wiring.

`start()`: awaits every Plugin `load` (assets: manifest fetch), browser: renderer init →
`registerRenderAssetLoaders(assets, renderer)` → connect the content-change
channel in dev → load the start Level (by Asset ID: preload with progress, then switch) → prewarm
(M03) → loop.

### 14.2 Schedule (M04 additions marked +; the `hello` table of M03 §11.1 plus the M04 rows)

```text
postTick    1   physics.writeback         physics    (label physicsWriteback)
postTick    2   physics.debugDraw         physics    after physics.writeback
postTick    3   engine.cameraZones        engine     after physicsWriteback
postTick    4 + engine.levelPortals       engine     after physicsWriteback, before engine.feelTriggers
postTick    5   engine.feelTriggers       engine     after physicsWriteback, before style.evaluate
postTick    6   style.evaluate            style      (label style)
postTick    7   hello.squashOnBump        hello      before animation.tweens
postTick    8   animation.tweens          animation  (label animation)
postTick    9 + animation.animator        animation  after animation.tweens, before animation.feel (label animation)
postTick    10  animation.feel            animation  before core.hierarchy (label animation)
postTick    11  core.hierarchy            core
postTick    12  render.snapshot           render     (browser; + animatorPose rows/morphs, stepped snapshots)
preRender   3   render.sync               render     + model slots (model_sync.ts), placeholders
preRender   4 + render.skinning           render     after render.sync, before render.particles
```

`apps/sandbox/src/hello_level_test.ts` asserts the full table (stream 0 writes it on day 1). No new Tick-phase System
in core packages; `engine.levelPortals` only calls `level.request` (queued to the Tick boundary).

### 14.3 Automation and the `toyart` console (DEV-09; `ToyArtAutomation` stays `version: 1`, additive)

```ts
export interface WorldAutomation {
  /** Entity by EntityId or Stable ID: every Component (dump form) plus { id, uid }; null when dead. */
  inspect(entity: number | string): Record<string, unknown> | null;
  /** EntityIds having every named Component (ascending). `toyart.query("transform", "animator")`. */
  query(...components: string[]): number[];
  /** A worldDump document (JSON-safe). */
  dumpWorld(options?: DumpWorldOptions): WorldDumpDocument;
  /** Every manifest entry with its handle status and ref count. */
  assets(): readonly { id: string; type: string; status: string; refs: number; bytes: number }[];
  /** Load a Level by Asset ID, code Level name, or a Level document given as a JSON value (validated like any document); resolves when live. */
  loadLevel(level: string | Record<string, unknown>): Promise<void>;
  /** LevelControl state plus the active Tick holds (JSON-safe). */
  level(): {
    current: string | null;
    currentId: string | null;
    pending: string | null;
    phase: string;
    fade: number;
    holds: readonly string[];
  };
  /** The last hot apply (dev) or null. */
  lastHotReload(): {
    assetId: string;
    file: string;
    receivedAt: number;
    appliedAt: number;
    tick: number;
    spawned: number;
    despawned: number;
    changed: number;
  } | null;
}
export interface ToyArtAutomation extends StyleAutomation, WorldAutomation {
  /* M01–M03 members unchanged */
}
```

`installAutomation` also sets `window.toyart = window.__toyart` (same object, same gating: dev builds
or `VITE_TOYART_AUTOMATION=true`). `renderInfo()` gains `models` (§12.7).

### 14.4 `packages/engine/mod.ts` additions

```ts
// world
export type {
  ChunkKey,
  DumpWorldOptions,
  EntityDocument,
  EntityRef,
  LevelContext,
  LevelControl,
  LevelDefinition,
  LevelDiff,
  LevelDocument,
  LevelPhase,
  LevelRequestOptions,
  LevelSaveOptions,
  LevelScript,
  LevelScripts,
  LevelSettings,
  LevelSource,
  LevelTransition,
  MutableChunkKey,
  PrefabDocument,
  PrefabLibrary,
  ResolvedEntry,
  ResolvedPrefab,
  SerializedEntities,
  SerializeEntitiesOptions,
  SpawnEntityDocumentsOptions,
  SpawnPrefabOptions,
  WorldDumpDocument,
} from "@toyart/world";
export {
  AtSpawnPoint,
  CHUNK_KEY_LIMIT,
  CHUNK_SIZE_M,
  chunkCenter,
  chunkContains,
  chunkDistance,
  chunkKeyFromId,
  chunkKeyId,
  chunkKeyOf,
  chunkKeysEqual,
  chunkKeyToString,
  chunkNeighborhood,
  chunkOrigin,
  defineLevel,
  dumpWorld,
  findSpawnPoint,
  levelChunkKey,
  levelDocumentFromWorld,
  levelFormat,
  LevelPortal,
  loadWorldDump,
  parseChunkKey,
  Persistence,
  placeAtSpawnPoint,
  prefabFormat,
  PrefabInstance,
  serializeEntities,
  spawnEntityDocuments,
  SpawnPoint,
  spawnPrefab,
  worldDumpFormat,
  worldErrors,
  worldInfo,
} from "@toyart/world";
// assets
export type {
  AssetBudgets,
  AssetChange,
  AssetGroup,
  AssetHandle,
  AssetId,
  AssetLoadContext,
  AssetLoader,
  AssetLoadResult,
  AssetManifestDocument,
  AssetManifestEntry,
  AssetManifestView,
  AssetOptions,
  AssetRegistry,
  AssetSidecarDocument,
  AssetSource,
  AssetStats,
  AssetStatus,
  AssetType,
  ContentChange,
  DocumentEnvelope,
  DocumentFormat,
  DocumentFormatRegistry,
  DocumentLimits,
  DocumentMigration,
  LoadProgress,
  MeshImportSettings,
  MeshMeta,
  MigrationResult,
  NormalizeOptions,
  TextureImportSettings,
  TextureMeta,
} from "@toyart/assets";
export {
  asset,
  ASSET_ID_PREFIX,
  ASSET_TYPES,
  assetsErrors,
  assetSidecarFormat,
  assetsInfo,
  assetTypeOf,
  compareDocumentKeys,
  CONTENT_CHANGED_EVENT,
  decodeDocumentBinary,
  DEFAULT_DOCUMENT_LIMITS,
  defineDocumentFormat,
  encodeDocumentBinary,
  formatDocument,
  httpAssetSource,
  isAssetId,
  loadDocument,
  migrateDocument,
} from "@toyart/assets";
// core additions
export type {
  ComponentMigration,
  DocumentPurpose,
  MigrationMode,
  MigrationPaths,
  StableIds,
} from "@toyart/core";
export {
  checkNoDroppedLeaves,
  ENTRY_ID_PATTERN,
  isStableId,
  leafPaths,
  STABLE_ID_PATTERN,
  Uid,
} from "@toyart/core";
// (TimeControl.hold/holds are members of the existing TimeControl type; no new export)
// animation additions
export type {
  AnimationGraphDocument,
  Blend1dPoint,
  Blend2dPoint,
  GraphBlink,
  GraphEvent,
  GraphLayer,
  GraphParam,
  GraphState,
  GraphTransition,
} from "@toyart/animation";
export {
  AnimationEvent,
  animationGraphFormat,
  Animator,
  AnimatorPose,
  blend1dWeights,
  blend2dWeights,
  blendPointRate,
  fireAnimatorTrigger,
  resetAnimator,
  setAnimatorParam,
} from "@toyart/animation";
// render additions
export { Model } from "@toyart/render";
// engine
export type { EngineCatalogDocument } from "./src/catalog/engine_catalog.ts";
export type { WorldAutomation } from "./src/automation_world.ts";
export type { ProjectDefinition } from "./src/project.ts";
export { buildEngineCatalog } from "./src/catalog/engine_catalog.ts";
export { defineProject, projectContentUrl } from "./src/project.ts";
```

Removed (deprecated "until M04", M03 §19): `selectActiveCamera`, `activeCameraYawDeg` (render and
engine `mod.ts`) and `StyleRegistry.register` (alias of `registerLayer`). `fileAssetSource` is exported
from `@toyart/assets` only (Deno tests and tools), never from `@toyart/engine` (browser bundle).
`toyartContentPlugin` reaches Games through the separate subpath `@toyart/engine/vite` (§2), never
through `@toyart/engine`'s `mod.ts`.

### 14.5 Glue

- `engine/src/glue/animator_lint.ts`: a query hook on `animator` logs TAE5010 once per Entity
  (TAE5011 is logged by `animation.feel`, §13.5).
- `engine/src/glue/level_step_guard.ts`: installs `simulation.setStepGuard` so `game.step()` throws
  TAE7305 while `level.phase === "loading"` (§6.6); `stepAsync` lives in `game_handle.ts`.
- `engine/src/glue/level_fade.ts` (browser): the `engine-fade` overlay slot (full-screen `div`,
  `pointer-events: none`, background `var(--toyart-fade, #1b1a2a)`), opacity = interpolated `level.fade`.
- `engine/src/level_wiring.ts`: hot changes → re-resolve → `applyLevelDiff` on the Tick-boundary
  scheduler (keeping `atSpawnPoint` transforms, §6.9); graph changes → `resetAnimator` on affected
  Entities.
- `engine/src/replay.ts`: `replayRecording` steps through `stepAsync` (§6.6).

Implementation note (stream G): the dev content channel (`glue/content_channel.ts`, loaded only
behind `if (import.meta.hot)`, so production builds carry neither the module nor the event name)
notes each `ContentChange` with its arrival time and hands it to the registry seam
(`assetRegistrySeams(assets).applyContentChange`). `level_wiring.ts` listens to `assets.onChange`
and asks `level.applyContentChange` to re-resolve only for Assets that arrived through that channel;
changes made by code (`setManifest`, `registerEntry`) leave the Level to that code, so a test or
tool that drives `level.applyContentChange` itself is not applied twice. Graph resets run for every
change. The engine Plugin installs the wiring per World (`levelWiringOf(world)`). The
`animator_lint.ts` hook skips a `model` whose Asset the manifest does not know (render's TAE7004
already names it), and it is the second glue file the U5 scan allows (a spawn-time hook, not a Tick
System). `toyart.loadLevel(name)` looks the name up in `createGame({ levels })` before treating it
as an Asset ID; any object passed to it is requested as a Level document (validated, D2/D16).
Released Assets are disposed by `endFrame()` after every `step()`, `advance()` and browser Frame.

### 14.6 Sandbox content (`apps/sandbox/content/`)

```text
assets.manifest.json                  generated
source/char-windup-toy.glb            generated (§11.6), committed
source/prop-toy-crate.glb, prop-felt-rug.glb, prop-draco-crate.glb, felt-dots.png
source/*.asset.json                   one committed sidecar per binary source (§10.2a)
imported/mesh.char-windup-toy.glb, mesh.prop-toy-crate.glb, mesh.prop-felt-rug.glb, mesh.prop-draco-crate.glb, texture.felt-dots.ktx2
levels/assets-demo.level.json         level.assets-demo
prefabs/windup-toy.prefab.json        prefab.windup-toy (model + animator + characterController + playerInput + atSpawnPoint + squash + lean + readability player + styleAnchor)
prefabs/toy-crate.prefab.json         prefab.toy-crate (mesh crate + lid child)
prefabs/toy-crate-red.prefab.json     prefab.toy-crate-red (variant + nested prefab.gear)
prefabs/crate-stack.prefab.json       prefab.crate-stack (3 nested crates, override on top/lid)
prefabs/gear.prefab.json              prefab.gear (torus collectible, idleMotion)
prefabs/felt-rug.prefab.json          prefab.felt-rug (model mesh.prop-felt-rug + texture texture.felt-dots)
anim/windup-toy.animgraph.json        anim.windup-toy
```

`prefab.windup-toy` (complete; the Player Prefab pattern both apps use):

```json
{
  "$schema": "../schemas/prefab.schema.json",
  "type": "prefab",
  "formatVersion": 1,
  "id": "prefab.windup-toy",
  "doc": "The skinned wind-up toy Player: model, animator, third-person Character Controller, feel.",
  "componentVersions": {
    "animator": 1,
    "atSpawnPoint": 1,
    "characterController": 1,
    "lean": 1,
    "model": 1,
    "playerInput": 1,
    "readability": 1,
    "squash": 1,
    "styleAnchor": 1,
    "transform": 1
  },
  "entities": [
    {
      "id": "root",
      "animator": { "graph": "anim.windup-toy" },
      "atSpawnPoint": {},
      "characterController": { "movement": { "mode": "thirdPerson" } },
      "lean": {},
      "model": {
        "asset": "mesh.char-windup-toy",
        "offset": { "position": { "x": 0, "y": -0.5, "z": 0 } }
      },
      "playerInput": {},
      "readability": { "role": "player" },
      "squash": {},
      "styleAnchor": {},
      "transform": {}
    }
  ]
}
```

Pivot rule: `transform.position` of a Character Controller is the capsule center (M02), the model's
pivot is its floor (bones `root` at y = 0, manifest bounds y 0..1), so `model.offset.position.y` is
−0.5 for the 1 m toy and Spawn Points stand at y = 0.5. No `toyLocomotion` (the clips walk, §13.5).

`assets-demo.level.json` entries: `floor`, `wall-n`, `wall-s`, `wall-e`, `wall-w` (felt/wood boxes),
`rug` (`prefab.felt-rug`), `player` (`prefab.windup-toy`), `camera` (`follow: "player"`),
`crate-1`, `crate-2` (`prefab.toy-crate`), `crate-red` (variant with an `$overrides` entry), `stack`
(`prefab.crate-stack`), `draco-crate` (`model: mesh.prop-draco-crate`), `drop-pedestal`
(`model: mesh.prop-new` — **missing on purpose**: the placeholder until someone imports
`prop-new.glb`, which is the milestone demo), `spawn-default` (y = 0.5), `light-key` (point light).
The sandbox registers it as `?level=assetsDemo` and Digit8 (Action `levelAssetsDemo` in
`sandbox_input.ts`; `sandbox_physics_plugin.ts` maps it to the Asset ID; `levels_by_name.ts` maps
names to code Levels or Asset IDs); `apps/sandbox/toyart.project.ts` exports `sandboxProject`
(§11.1, with `input: sandboxInputOptions`); `main.ts` passes `project: sandboxProject`;
`vite.config.ts` adds `toyartContentPlugin({ root: "content" })` imported from
`@toyart/engine/vite`.
Level and Prefab files point `$schema` at the generated `content/schemas/` (§9.1). The M02/M03 sandbox Levels stay code (recordings, D6).
`.gitignore`: `apps/sandbox/content/levels/e2e-*.level.json`.

Implementation note (stream H): (1) `drop-pedestal` is not an entry of `assets-demo.level.json`:
committed content naming a missing Asset fails the importer's cross-document check (TAE7108 with
TAE7001, §11.2 step 6), so `assets:import`/`assets:check` could not pass with it. The Level names the
sandbox's one Level Script instead (`"script": "assetsDemo"`, `sandboxLevelScripts`,
`src/levels/assets_demo_script.ts`), which spawns the pedestal (`name: "drop-pedestal"`, `model:
mesh.prop-new` on the floor at (0, 0, −4), no Stable ID, so a save never writes it) and logs an info
hint while the manifest lacks `mesh.prop-new`. The milestone demo is unchanged: importing
`prop-new.glb` adds the manifest entry and the placeholder swaps to the model. (2) Sandbox
`toy-crate.prefab.json` is collider-only (no `rigidBody`), unlike the world fixture: a nested crate
in `prefab.crate-stack` has a `parent`, and physics refuses a body with a parent (TAE6104).
(3) `levels_by_name.ts` keeps `sandboxLevels` (code Levels, used by recordings and tests) and adds
`sandboxDocumentLevels` (name → Asset ID) and `sandboxLevelSource(name)`, which also passes any
`level.*` Asset ID through, so `?level=level.<name>` loads a Level file directly. `main.ts` passes
`project: sandboxProject` and `levels: sandboxLevels`, and sets `window.__loadId` together with the
`game` global (same automation gating).

### 14.7 Demo M04 slice (`apps/demo/`, public API only)

Content (`apps/demo/content/`):

| Asset ID                                                                                                                  | File                                 | Notes                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `level.tabletop`                                                                                                          | `levels/tabletop.level.json`         | the M03 Tabletop as data (`settings.perspective: "topDown"`, `style: "diorama"`, `script: "tabletop"`), Player, camera, 6 gears, the portal, 1 wind-up mouse                                                                                                                                                    |
| `level.shelf-one`                                                                                                         | `levels/shelf-one.level.json`        | Shelf 1 as data (`sideScroller`, `storybook`, `script: "shelfOne"`), 5 gears, Moving Platforms, the goal portal, 2 wind-up mice                                                                                                                                                                                 |
| `prefab.windup-player`                                                                                                    | `prefabs/windup-player.prefab.json`  | the `prefab.windup-toy` shape (§14.6) with `model: mesh.char-windup-player` (offset y −0.5), `animator: anim.windup-player`, `characterController: { movement: { mode: "platformer" } }`, plus `fallRespawn: { belowY: -6 }` (no `toyLocomotion`); per-Level instance patches below                             |
| `prefab.windup-mouse`                                                                                                     | `prefabs/windup-mouse.prefab.json`   | `model: mesh.char-windup-mouse`, `animator: { graph: anim.windup-mouse, steppingFps: 12 }` (on twos; `holdTransform` stays false so it glides smoothly while its pose steps), `characterController`, `windupMouse`, `readability: hazard`                                                                       |
| `prefab.gear`, `prefab.portal`, `prefab.book`, `prefab.block`, `prefab.block-felt` (variant), `prefab.shelf-board-moving` | `prefabs/*.prefab.json`              | graybox pieces (former `graybox.ts`/`gameplay_pieces.ts` builders); `prefab.portal` has a sensor collider and `levelPortal`                                                                                                                                                                                     |
| `anim.windup-player`, `anim.windup-mouse`                                                                                 | `anim/*.animgraph.json`              | player: locomotion blend, air, fall, land with the explicit `air → land` and `fall → land` transitions of §13.2, `* → hurt` on trigger `bonked`, `* → victory` on trigger `won`; mouse: `blend1d` idle/walk/run by speed, `* → hurt` on trigger `bonked`, `hurt → locomotion` at end (no lasting `*` condition) |
| `mesh.char-windup-player`, `mesh.char-windup-mouse`                                                                       | `imported/*.glb` from `source/*.glb` | generated (§11.6)                                                                                                                                                                                                                                                                                               |

Code changes:

- `src/levels/tabletop.ts`, `shelf_one.ts`, `graybox.ts`, `gameplay_pieces.ts`, `shelf_backdrop.ts`,
  `demo_levels.ts` are replaced by the JSON files (converted once with a throwaway script that is not
  kept) and `src/levels/level_scripts.ts` (`tabletop`, `shelfOne`: `removeCollectedGears`).
- `apps/demo/toyart.project.ts` exports `demoProject` (`plugins: [demoPlugin]`, `levelScripts:
  demoLevelScripts`, `startLevel: "level.tabletop"`); `main.ts` passes `project: demoProject`.
- `apps/demo/vite.config.ts` adds `toyartContentPlugin({ root: "content" })` imported from
  `@toyart/engine/vite` (§2), so dev serves `/content/**` with hot reload and the build emits
  `dist/content/assets.manifest.json` plus every listed file (§17.5).
- Player instance patches per Level (the Player Prefab carries `platformer`):
  `tabletop.level.json` → `{ "id": "player", "$prefab": "prefab.windup-player", "transform":
  { "position": { "x": <spawn x>, "y": 0.5, "z": <spawn z> } }, "characterController":
  { "movement": { "mode": "topDown" } }, "fallRespawn": { "point": { <same position> } } }`;
  `shelf-one.level.json` → the same without the `characterController` patch and with its own
  position and `fallRespawn.point`. Every Spawn Point stands at the capsule-center height (floor +
  0.5 m). The positions are the M03 Levels' current values (converted once).
- Demo Component `portal` is retired in favor of the engine's `levelPortal` plus demo `gearGate
  { gearsNeeded }`; System `demo.gearGates` (tick) sets `levelPortal.enabled` from `progress`.
- Enemy: demo Component `windupMouse { from: vec3, to: vec3, speed: 2.5 m/s, pauseS: 0.6,
  bonkCooldownTick: tick }`; System `demo.mousePatrol` (tick, before `physics.sync`) writes the
  mouse's `characterIntent.move` toward the current end, turning around after `pauseS`; System
  `demo.mouseBonk` (tick): Player within 0.7 m (XZ) and cooldown passed → `applyKnockback(world,
  player, away · 5 m/s + up 3 m/s, 0.25)`, `fireAnimatorTrigger(player, "bonked")`,
  `fireAnimatorTrigger(mouse, "bonked")`, mouse reverses; no gear loss ("every hit is a bonk").
- Footsteps: `demo.footstepPuffs` (postTick, visual) turns `animationEvent` `footstep` into a
  `particleBurst` (`runDust` preset).
- Tests: `demo_smoke_test.ts` loads both Levels headless with `createGame({ headless: true, project:
  demoProject })`; `demo_route_test.ts` walks the same route as `demo.e2e.ts` over the JSON Levels
  with `stepAsync` (it crosses the portal);
  `demo_mouse_test.ts` (patrol turns, bonk knockback, cooldown, animator triggers);
  `demo_levels_save_test.ts` (load → `levelDocumentFromWorld` → equals the files);
  `demo_imports_test.ts` adds `"@toyart/engine/vite"` to `ALLOWED` (still public engine API; no
  other change; `toyart.project.ts` imports only `@toyart/engine` and app files), and
  docs/demo-game.md's rule reads "`@toyart/engine` and its public subpaths". `demo.e2e.ts` keeps its path, shard (`rest`) and viewport, and adds two
  assertions (§17.4).
- `apps/demo/content/schemas/` is generated (demo Components included); the demo Level files point
  their `$schema` there.

Implementation note (stream I): (1) The generated toys face +Z while a Character Controller's yaw 0
faces −Z (`quat.fromYaw`), so both toy Prefabs set `model.offset.rotationDeg.y: 180`; without it
the toy walks backward (the sandbox's `prefab.windup-toy` needs the same). (2) A complete
`levelPortal` must name a target (TAE7201), so `prefab.portal` defaults to `level: "level.tabletop"`
(the hub) and each instance states its own target. (3) One more variant, `prefab.gear-upright`
(the gear turned toward a side camera, as M03's `facing: "upright"`). (4) `prefab.windup-mouse`
uses a top-down controller on both Levels (capsule 0.375 m × r 0.1875 m, layer `npc`) and draws the
0.24 m mouse at 1.5 × size so the hazard reads at the demo's camera distances; spawn heights are
float32-exact so a load → save round trip is byte-identical. (5) `windupMouse` also holds the
runtime fields `returning` (boolean) and `pauseEndTick` (tick); `demo.mouseBonk` skips a Player
0.8 m or more above or below the mouse (jumping over it is safe) and its cooldown is 1 s. (6)
Gears are remembered by Stable ID (ids unique across the demo, `tabletop-gear-1`), which replaces
M03's `name`. (7) The trigger `won` fires when the last gear of a Level is collected. (8) The
browser automation has no `stepAsync`, so `demo_route.ts` steps one Tick at a time while
`level().pending` is set and, when a Tick ends with `phase === "loading"`, waits before it looks
at the World again (so its next input lands on the same Tick whatever the load took);
`demo_route_test.ts` runs it with `stepAsync` and with `automation.step`, each with Shelf 1 loaded
before the switch Tick and while Ticks hold, and asserts equal results and State Hashes (only
`loadWaits` differs). (9) `levelDocumentFromWorld`
writes a variant field whose tag an instance patch changed as the whole variant (the Tabletop
Player's `characterController.movement` becomes every `topDown` knob instead of `{ "mode":
"topDown" }`), so `demo_levels_save_test.ts` checks that one patch by its mode and the rest byte
for byte; the world save should write the compact form of the new tag.

---

## 15. Errors

Catalogs: `assetsErrors` (`@toyart/assets`), `worldErrors` (`@toyart/world`), additions to
`coreErrors`, `animationErrors`, `renderErrors`, `engineErrors`. `errors_catalog_test.ts` adds
`{ pkg: "assets", prefix: /^TAE7[01]\d\d$/ }` and `{ pkg: "world", prefix: /^TAE7[2-5]\d\d$/ }`
(79xx stays procgen). The import-tool codes TAE71xx live in `assetsErrors` (tools are not packages
and raise them through it). Every code gets an anchor and heading in `docs/errors.md`; the range
table lists the second-digit split. **Retired**: TAE9007 (Level request replaced) and TAE9010
(Level request before start) are marked "retired in M04; see TAE7309 / TAE7310" in docs/errors.md
and removed from `engineErrors` (LevelControl moved to world, which may not import engine; codes
are never renumbered). **Widened texts**: TAE1004 also names the reserved words `__proto__`,
`constructor`, `prototype`; TAE1005 also rejects `field.optional(field.entity())`.

| Code    | Name                       | Level   | What / why / fix (short)                                                                                                                                                                                                                                                    |
| ------- | -------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TAE1009 | duplicateStableId          | error   | Two Entities claim Stable ID "x" (`details.entities`). Stable IDs are unique per World; give the new Entity another `id`, or despawn the old one first.                                                                                                                     |
| TAE1010 | invalidStableId            | error   | "Crate 1" is not a Stable ID: lower-case kebab segments joined by "/". Suggests `crate-1`.                                                                                                                                                                                  |
| TAE1011 | invalidComponentMigrations | error   | Component "x" version 3 needs migrations from 1 and 2 (found: 2). Add the missing step or lower `version`.                                                                                                                                                                  |
| TAE2015 | severalRenderables         | warning | Entity e has more than one of `model`, `paperCutout`, `mesh`; drawing only `model` (precedence model > paperCutout > mesh). Logged once per Entity. TAE2010 keeps its M03 meaning.                                                                                          |
| TAE5006 | animationGraphUnavailable  | error   | Animator on Entity e (uid) cannot use graph "anim.x": unknown/failed (cause). The Entity keeps its bind pose. Fix: import/name the graph.                                                                                                                                   |
| TAE5007 | unknownClip                | error   | Graph "anim.x" uses clip "wlak" that mesh "mesh.y" does not have; did you mean "walk"? Clips come from the manifest.                                                                                                                                                        |
| TAE5008 | unknownAnimatorParam       | error   | Param "sped" is not declared in graph "anim.x"; did you mean "speed"?                                                                                                                                                                                                       |
| TAE5009 | invalidAnimationGraph      | error   | Graph "anim.x" has N problems (list with paths).                                                                                                                                                                                                                            |
| TAE5010 | animatorWithoutSkin        | warning | Entity e has `animator` but no skinned `model`; nothing moves until it gets one.                                                                                                                                                                                            |
| TAE5011 | animatorWithToyLocomotion  | warning | Entity e has `animator` and `toyLocomotion`; the `toyLocomotion` layer is skipped (the clips already step). Remove `toyLocomotion` to silence this. Logged once per Entity by `animation.feel`.                                                                             |
| TAE5012 | unknownMaskBone            | error   | Layer "face" masks bone "hed", which mesh "mesh.y" does not have; did you mean "head"?                                                                                                                                                                                      |
| TAE7001 | unknownAssetId             | error   | No Asset "mesh.toy-carr" in the manifest; did you mean "mesh.toy-car"? Run `deno task assets:import` after adding files.                                                                                                                                                    |
| TAE7002 | invalidAssetId             | error   | "Mesh/Toy Car" is not an Asset ID: `<prefix>.<kebab-name>` with prefixes mesh, texture, level, prefab, anim, data. Suggests `mesh.toy-car`.                                                                                                                                 |
| TAE7003 | assetLoadFailed            | error   | Asset "x" (file f) failed to load: cause (HTTP status, parse error with line/column, decoder error).                                                                                                                                                                        |
| TAE7004 | missingAssetOnEntity       | error   | Entity e ("uid") draws a placeholder: Asset "mesh.x" is unknown/failed/not a mesh. Fix: import it or correct `model.asset`.                                                                                                                                                 |
| TAE7005 | assetTypeMismatch          | error   | Field `model.asset` wants a mesh Asset; "texture.x" is a texture. / Document id prefix does not match its type.                                                                                                                                                             |
| TAE7006 | duplicateAssetLoader       | error   | A loader for "mesh" is already registered.                                                                                                                                                                                                                                  |
| TAE7007 | assetHashMismatch          | error   | Asset "x": fetched bytes hash h1, manifest says h2 (dev). Re-run the import or restart the dev server.                                                                                                                                                                      |
| TAE7008 | assetBudgetExceeded        | warning | Texture memory 1.1 GiB exceeds the 1 GiB budget (PERF-02); largest Assets listed.                                                                                                                                                                                           |
| TAE7009 | handleReleasedTwice        | error   | Handle for "x" was released twice; each acquire gets exactly one release.                                                                                                                                                                                                   |
| TAE7010 | unsupportedAssetFormat     | error   | "hero.fbx": FBX is not supported (ADR 0018). Convert to glTF/GLB: steps (Blender export settings), then `deno task assets:import`.                                                                                                                                          |
| TAE7011 | invalidManifest            | error   | The Asset Manifest has N problems (paths), including a `file` outside the content root ("../x", "/x", a scheme).                                                                                                                                                            |
| TAE7012 | unknownDocumentType        | error   | Document type "levle" is not registered; did you mean "level"?                                                                                                                                                                                                              |
| TAE7013 | assetIdAlias               | warning | "mesh.toy-car" is a former ID of "mesh.toy-racer" (file f); update the reference or run `deno task assets:import --migrate`. Once per alias.                                                                                                                                |
| TAE7101 | meshRulesViolated          | error   | "char-x.glb" breaks N asset-authoring rules (list: rule, value, limit).                                                                                                                                                                                                     |
| TAE7102 | textureRulesViolated       | error   | "tex-x.png": 16-bit PNG; re-save as 8-bit RGBA PNG. (Also size limits.)                                                                                                                                                                                                     |
| TAE7103 | duplicateAssetIdInImport   | error   | Two sources claim "mesh.x": a.glb and b.glb. Rename one or pin IDs with sidecars.                                                                                                                                                                                           |
| TAE7104 | encoderFailed              | error   | Encoding "x" failed in step s (captured encoder output attached).                                                                                                                                                                                                           |
| TAE7105 | importOutOfDate            | error   | `--check`: N files would change or are not canonical (list). Run `deno task assets:import` (or `--migrate`) and commit.                                                                                                                                                     |
| TAE7106 | fileSkipped                | warning | "music.ogg" skipped: audio import arrives in M14 / unknown file type.                                                                                                                                                                                                       |
| TAE7107 | orphanSidecar              | error   | "source/hero.glb.asset.json" has no source file and no renamed source matches its hash. Rename it together with its source (the ID lives in the sidecar), or delete it to retire `mesh.hero`.                                                                               |
| TAE7108 | contentCrossCheckFailed    | error   | Project "demo": N cross-document problems (file, path, code): missing dependency or link, unknown override path, unresolved reference, unknown Level Script, Prefab cycle or size. Fix and re-run.                                                                          |
| TAE7109 | contentFileNameNotAllowed  | error   | "source/Toy Crate.glb" cannot be listed in the Asset Manifest (lower-case letters, digits, `._-/` only); rename it to "source/toy-crate.glb". Nothing is written.                                                                                                           |
| TAE7110 | meshRuleWarnings           | warning | "source/char-bear.glb" imported with N asset-authoring warning(s): triangle budget, metallic factor, unknown clip names, hex colors; gltf-transform notes. One per file.                                                                                                    |
| TAE7201 | invalidDocument            | error   | "x.level.json" (level v2) has N problems (paths: unknown keys, wrong types, runtime fields in an authored document, the reserved entry key `$children`, unknown `$` keys, multi-segment or retired entry ids, `componentVersions` lacking a used Component, `$add` misuse). |
| TAE7202 | documentTooNew             | error   | "x.level.json" has formatVersion 3; this engine reads up to 2. Update the engine.                                                                                                                                                                                           |
| TAE7203 | invalidDocumentFormat      | error   | Format "x": migrations must cover 1..n-1 contiguously / duplicate type.                                                                                                                                                                                                     |
| TAE7204 | migrationDroppedValues     | error   | Migration "level 1 -> 2" dropped leaf paths (list), or declares a move whose target is missing. Keep the field, declare it in `moves` (old path → new path) or in `removes`.                                                                                                |
| TAE7205 | documentTypeMismatch       | error   | Expected a "prefab" document, "x.json" is a "level".                                                                                                                                                                                                                        |
| TAE7206 | unresolvedReference        | error   | References that point nowhere (paths and values; did-you-mean among document ids).                                                                                                                                                                                          |
| TAE7207 | componentVersionTooNew     | error   | Document stores "mover" version 3; the registered Component is version 2.                                                                                                                                                                                                   |
| TAE7208 | nonSerializableValue       | error   | Value at path is NaN/Infinity/a Map/an unsafe integer/a string with a lone surrogate/a forbidden key (`__proto__`, `constructor`, `prototype`); documents hold JSON values only. (A `dump` purpose World dump writes non-finite numbers as strings instead, §5.5.)          |
| TAE7209 | binaryDecodeFailed         | error   | MessagePack bytes are malformed, not a document object, or hold bin/ext/timestamp values, unsafe integers or non-string keys.                                                                                                                                               |
| TAE7210 | documentLimitExceeded      | error   | "x.level.json": limit `maxDepth` (64) exceeded at path p (also bytes, entities, string length, keys per object).                                                                                                                                                            |
| TAE7301 | levelEntityWithoutId       | error   | Level entries need an "id" (paths). Suggests ids from `name` values.                                                                                                                                                                                                        |
| TAE7302 | unknownLevel               | error   | No Level "level.shelf-too" / code Level "shelfToo"; did you mean …?                                                                                                                                                                                                         |
| TAE7303 | unknownLevelScript         | error   | Level script "tabltop" is not registered; did you mean "tabletop"? Register it in `createGame({ levelScripts })`. / duplicate name.                                                                                                                                         |
| TAE7304 | levelRecipeNotSupported    | error   | `settings.recipe` is reserved until Recipes arrive (M11); remove it.                                                                                                                                                                                                        |
| TAE7305 | levelStillLoading          | error   | `step()` reached a Tick while Level "x" is still loading (Ticks are held). Use `await game.stepAsync(n)`, or `await game.world.resource("level").ready` before stepping.                                                                                                    |
| TAE7306 | unknownSpawnPoint          | warning | Level "x" has no Spawn Point "door-b"; Players keep authored positions.                                                                                                                                                                                                     |
| TAE7307 | hotReloadFailed            | warning | Edited "x" does not load (problems); the running Level is unchanged.                                                                                                                                                                                                        |
| TAE7308 | levelAssetsFailed          | warning | Level "x" loaded with N failed Assets (placeholders): list; plus the overrides and references set aside because their Prefab is missing or failed.                                                                                                                          |
| TAE7309 | levelRequestReplaced       | warning | A Level request for "y" replaced the pending request for "x" (replaces retired TAE9007).                                                                                                                                                                                    |
| TAE7310 | levelRequestBeforeStart    | error   | `level.request` was called before the Simulation exists (from a Plugin's `setup`); thrown (replaces retired TAE9010, same text).                                                                                                                                            |
| TAE7311 | unsavableRemoval           | error   | Saving cannot write that the record key at `crate.scores.b` was removed: a Prefab instance's record patch merges key by key, so only a record of optional values can clear a key (null).                                                                                    |
| TAE7401 | unknownPrefab              | error   | No Prefab "prefab.gaer"; did you mean "prefab.gear"?                                                                                                                                                                                                                        |
| TAE7402 | prefabNotLoaded            | error   | Prefab "prefab.gear" is not loaded; `await game.assets.preload(["prefab.gear"])` (Level dependencies preload automatically).                                                                                                                                                |
| TAE7403 | prefabCycle                | error   | Prefab chain loops: a → b → a.                                                                                                                                                                                                                                              |
| TAE7404 | prefabTooDeep              | error   | Prefab nesting deeper than 8 (chain).                                                                                                                                                                                                                                       |
| TAE7405 | prefabRootInvalid          | error   | `entities[0]` of a Prefab must have "id": "root" and no `parent`.                                                                                                                                                                                                           |
| TAE7406 | prefabChildWithoutParent   | error   | Prefab entry "lid" does not reach the root through `parent`. / Variant patch entry "x" matches no entity of base "prefab.y"; add `"$add": true` to add one.                                                                                                                 |
| TAE7407 | overrideTargetUnknown      | error   | Override "lidd" names no entity of "prefab.toy-crate"; did you mean "lid"?                                                                                                                                                                                                  |
| TAE7408 | removalOutsideInstance     | error   | A Component set to null outside a Prefab instance or variant (path).                                                                                                                                                                                                        |
| TAE7409 | prefabExpansionTooLarge    | error   | "prefab.x" expands to more than 20 000 Entities (`maxExpandedEntities`; chain listed).                                                                                                                                                                                      |
| TAE7501 | chunkKeyOutOfRange         | error   | Position x = 3e9 m is outside the Chunk Key range (±2.1e9 m) / non-finite.                                                                                                                                                                                                  |
| TAE7502 | invalidChunkKeyText        | error   | "3;4" is not a Chunk Key; write "x,z" with integers.                                                                                                                                                                                                                        |
| TAE9011 | levelAndStartLevel         | error   | `level` and `startLevel` are both set; keep one.                                                                                                                                                                                                                            |
| TAE9012 | invalidProject             | error   | Project "My App" is invalid: name must be lower-case kebab / `startLevel` must be a `level.*` Asset ID / "apps/x/toyart.project.ts" exports no (or more than one) ProjectDefinition.                                                                                        |

Implementation note (stream 0): the document codes TAE7201–TAE7210 are raised by the document
model in `@toyart/assets` (`readEnvelope`, `defineDocumentFormat`, `normalizeDocumentValue`,
`decodeDocumentBinary`, `loadDocument`), which may not import world, so they live in
`assetsErrors`, not `worldErrors`. `errors_catalog_test.ts` uses `{ pkg: "assets", prefix:
/^TAE7[0-2]\d\d$/ }` and `{ pkg: "world", prefix: /^TAE7[3-5]\d\d$/ }`; world code raises the 72xx
codes through `assetsErrors` (world imports assets). Core's leaf diff and Component migrations push
plain problems for TAE7204/TAE7207 that their callers wrap. The retired TAE9007/TAE9010 keep their
docs headings with the title suffix "(retired)".

---
## 16. Usage examples

### 16.1 Start a Game on its project (browser)

```ts
// apps/demo/main.ts
import { createGame } from "@toyart/engine";
import { demoProject } from "./toyart.project.ts";

const game = createGame({
  container: "#game",
  project: demoProject, // plugins, Level Scripts, input, startLevel "level.tabletop", content at <BASE_URL>content/
});
await game.start();
```

```ts
// apps/demo/vite.config.ts (excerpt)
import { toyartContentPlugin } from "@toyart/engine/vite";
// plugins: [deno(), toyartContentPlugin({ root: "content" })]
```

### 16.2 Headless test over the same files

```ts
import { createGame } from "@toyart/engine";
import { sandboxProject } from "../toyart.project.ts";

// The project carries sandboxInputOptions, so the level-switch Actions its Plugins read exist (no TAE3001).
const game = createGame({ headless: true, project: sandboxProject }); // reads content/ through file: fetch
await game.start();
await game.loadLevel("level.assets-demo", { spawnPoint: "default" });
game.input.setAxis("move", { x: 0, y: 1 });
game.step(90);
const player = game.world.resource("stableIds").get("player")!;
const walkOrRun = game.world.get(player)!.animatorPose!.poses.filter((r) => r.clip !== "idle" && r.weight > 0.5);
// A route through a levelPortal: await game.stepAsync(600) instead of game.step(600) (§6.6).
```

### 16.3 Spawn a Prefab by name from a System (exit criterion 3)

```ts
import { defineSystem, spawnPrefab } from "@toyart/engine";

export const dropGear = defineSystem({
  name: "demo.dropGear",
  phase: "tick",
  run(world, ctx) {
    for (const crate of ctx.events.read("crateBroken")) {
      spawnPrefab(world, "prefab.gear", { at: crate.position });
    }
  },
});
```

### 16.4 A Component that changed shape (version 2 with a migration)

```ts
export const Mover = defineComponent("mover", {
  doc: "Moves the Entity along the ground with the move Axis.",
  version: 2,
  migrations: [{
    from: 1,
    doc: "speed (m/s) became maxSpeed; the v1 default was 3.",
    moves: { speed: "maxSpeed" },
    defaults: { speed: 3 }, // filled in "full" mode only, before migrate runs
    migrate: ({ speed, ...rest }) => (speed === undefined ? rest : { ...rest, maxSpeed: speed }),
  }],
  fields: { maxSpeed: field.number({ default: 4, min: 0, unit: "m/s" }) },
});
// A Level with componentVersions { mover: 1 } and a plain entry "mover": {} loads as { maxSpeed: 3 }
// (full mode: defaults fill speed = 3, then the move). An instance patch "mover": {} in the same Level
// stays {} (patch mode) and inherits the Prefab's value. A current-shape entry "mover": { maxSpeed: 5 }
// without a componentVersions entry is TAE7201 (rule R5), never silently migrated.
// The leaf diff sees the leaf path "speed" covered by the move to "maxSpeed";
// levelDocumentFromWorld writes componentVersions: { mover: 2, ... }.
// Without `moves`, the same step fails with TAE7204 "speed dropped by component mover 1 -> 2".
```

### 16.5 Dump the World from the browser console (milestone demo)

```js
toyart.query("animator");            // [14, 22]
toyart.inspect("player");            // { id: 14, uid: "player", transform: {...}, animator: {...}, animatorPose: {...}, ... }
copy(JSON.stringify(toyart.dumpWorld(), null, 2));
```

### 16.6 Chunk Keys

```ts
import { chunkKeyId, chunkKeyOf, chunkNeighborhood } from "@toyart/engine";

const key = chunkKeyOf({ x: -0.5, z: 1e7 + 3 }); // { x: -1, z: 156250 }
const ring: { x: number; z: number }[] = Array.from({ length: 9 }, () => ({ x: 0, z: 0 }));
const n = chunkNeighborhood(key, 1, ring); // 9, rows z-1..z+1
const id = chunkKeyId(key); // one safe integer, same value in C# ChunkKey.Id
```

### 16.7 Saving a Level after an edit

```ts
const level = game.world.resource("level");
const doc = levelDocumentFromWorld(game.world, { base: level.document! });
await Deno.writeTextFile("content/levels/assets-demo.level.json", formatDocument(doc));
```

### 16.8 A Game's own data asset format (AST-07)

```ts
export const dialogueFormat = defineDocumentFormat<DialogueDocument>({
  type: "demo.dialogue",
  formatVersion: 1,
  doc: "Lines a character says, by key.",
  assetType: "data",
  fileSuffix: ".dialogue.json",
  fields: { id: field.assetId("data"), lines: field.record(field.string({ maxLength: 240 })) },
  migrations: [],
});
// Plugin setup: world.resource("assets").formats.register(dialogueFormat);
// const lines = await game.assets.document<DialogueDocument>("data.mouse-lines");
```

### 16.9 Reacting to footsteps (visual consumer, ANI-06)

```ts
export const footstepPuffs = defineSystem({
  name: "demo.footstepPuffs",
  phase: "postTick",
  after: ["animation.animator"],
  run(world, ctx) {
    for (const e of ctx.events.read("animationEvent")) {
      if (e.name !== "footstep") continue;
      const t = world.get(e.entity)?.transform;
      if (t) ctx.events.emit("particleBurst", { preset: "runDust", position: t.position, tick: ctx.time.tick });
    }
  },
});
```
---

## 17. Tests, benches, Playwright and CI

### 17.1 Feature IDs → API → tests

| Feature                             | API (section)                                                                                                                                       | Tests                                                                                                                                                                                                                                                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AST-01 Asset registry and IDs       | `asset`, `isAssetId`, `AssetRegistry.acquire/has/entry`, sidecars (§10.1, §10.2a, §10.5)                                                            | `assets/src/asset_id_test.ts`, `registry/asset_registry_test.ts`, `manifest/sidecar_format_test.ts`, `tools/assets/sidecars_test.ts`                                                                                                                                                                       |
| AST-02 Asset manifest               | `assetManifestFormat`, `AssetManifestEntry` (§10.3)                                                                                                 | `manifest/manifest_format_test.ts`, `tools/assets/manifest_writer_test.ts`                                                                                                                                                                                                                                 |
| AST-03 glTF/GLB loader              | render `mesh` loader, Meshopt/Draco lazy, `DRACO_GLTF_CONFIG`, morph de-interleave (§12.2)                                                          | `render/src/backend/assets/mesh_loader_test.ts` (Deno, Meshopt fixture: morph attributes are plain `BufferAttribute`s after load, same type and `normalized`), `register_render_loaders_test.ts`, `assets.e2e.ts` (Draco crate, 192 kB glTF decoder fetched)                                               |
| AST-04 Texture loaders              | render `texture` loader, KTX2 `detectSupport`, color space from meta (§12.2)                                                                        | `texture_loader_test.ts` (PNG headless path with a stub), `assets.e2e.ts` (KTX2 rug)                                                                                                                                                                                                                       |
| AST-07 Data assets                  | `defineDocumentFormat`, `loadDocument`, document loader (§3, §10.7)                                                                                 | `documents/document_format_test.ts`, `load_document_test.ts`, `registry/document_loader_test.ts`                                                                                                                                                                                                           |
| AST-08 Import pipeline              | `deno task assets:import`, projects (§11)                                                                                                           | `tools/assets/import_test.ts`, `import_mesh_test.ts`, `import_texture_test.ts`, `mesh_rules_test.ts`, `projects_test.ts`, `no_sharp_scan_test.ts`, `import_permissions_test.ts`, `import_documents_test.ts` (cross-document check, TAE7108), CI `assets:check`                                             |
| AST-09 Hot reload                   | `toyartContentPlugin`, `ContentChange`, `applyLevelDiff` (§10.9, §6.9)                                                                              | `vite/live_manifest_test.ts`, `world/src/level/hot_apply_test.ts`, `assets.e2e.ts`                                                                                                                                                                                                                         |
| AST-10 Lifetime and memory          | handles, groups, disposal, budgets (§10.4–§10.5)                                                                                                    | `registry/ref_counts_test.ts`, `budgets_test.ts`, `world/src/level/level_assets_lifetime_test.ts`, `assets.e2e.ts` (reload: lease counts return to post-load values)                                                                                                                                       |
| AST-12 Loading progress             | `LoadProgress`, `preload`, `onProgress` (§10.8)                                                                                                     | `registry/progress_test.ts`, `engine/src/level_by_id_test.ts`                                                                                                                                                                                                                                              |
| AST-13 Missing asset fallback       | placeholder, TAE7004, loading blob shadow (§10.6, §12.1, §12.7)                                                                                     | `render/src/backend/models/model_sync_test.ts` (missing, failed, loading states; `models.loading`), `assets.e2e.ts`                                                                                                                                                                                        |
| AST-14 Unsupported formats          | `checkSupportedFile`, TAE7010 (§10.2)                                                                                                               | `assets/src/unsupported_formats_test.ts`, `tools/assets/import_test.ts` (FBX fixture)                                                                                                                                                                                                                      |
| AST-16 Dependency graph             | `deps`, `dependencies`, `usages` (§10.3, §10.5)                                                                                                     | `manifest/manifest_view_test.ts`, `tools/assets/import_documents_test.ts`                                                                                                                                                                                                                                  |
| WLD-01 Level format                 | `levelFormat`, `LevelDocument`, `levelDocumentFromWorld` (§6.1, §6.8)                                                                               | `world/src/level/level_format_test.ts`, `save_level_test.ts`, `schemas/committed_documents_test.ts`                                                                                                                                                                                                        |
| WLD-02 Level load/unload            | `loadLevel(LevelSource)`, `LevelControl`, `TimeControl.hold`, `stepAsync` (§4.6, §6.5, §6.6)                                                        | `core/src/loop/time_hold_test.ts`, `load_level_test.ts`, `level_control_test.ts`, `engine/src/level_by_id_test.ts`, `engine/src/step_async_test.ts`                                                                                                                                                        |
| WLD-03 Prefabs                      | `prefabFormat`, `resolvePrefab`, `spawnPrefab` (§7)                                                                                                 | `prefabs/resolve_prefab_test.ts` (layering, `$add`, `renamed`, TAE7409), `prefab_spawn_test.ts`, `clear_optional_test.ts`, `level/missing_prefab_test.ts` (placeholder Entity, TAE7308, save writes the entry back)                                                                                        |
| WLD-04 Serialization                | codec, `serializeEntities`, `encodeDocumentBinary` (§3.3, §4.5, §5)                                                                                 | `core/src/ecs/document_codec_test.ts`, `world/src/entities/serialization_purposes_test.ts`, `engine/src/serialization_roundtrip_test.ts`                                                                                                                                                                   |
| WLD-05 Versioning and migrations    | `migrateDocument`, `ComponentMigration` (modes, `defaults`, `formerNames`), required `componentVersions`, `checkNoDroppedLeaves` (§3.4, §4.1, §6.2) | `core/src/ecs/leaf_paths_test.ts`, `migrate_document_test.ts`, `core/src/ecs/component_migration_test.ts` (full vs patch mode), `world/src/entities/migrate_entity_entries_test.ts` (R5 TAE7201, former names), `level_v1_to_v2_test.ts`                                                                   |
| WLD-14 Spawn points and transitions | `spawnPoint`, `atSpawnPoint`, `levelPortal`, `LevelTransition` (§6.7)                                                                               | `spawn_points_test.ts` (only `atSpawnPoint` Entities move; a `playerInput` Entity without the marker stays), `engine/src/glue/level_portals_test.ts`, `level_control_test.ts` (fade Ticks), `hot_apply_test.ts` (marker keeps runtime transform)                                                           |
| WLD-15 Persistence flags            | `persistence`, `authored`, `persist`, `runtime` (§4.1, §4.4, §5.3)                                                                                  | `serialization_purposes_test.ts`, `builtin_flags_test.ts`                                                                                                                                                                                                                                                  |
| CORE-12 Stable IDs                  | `uid`, `stableIds`, references (§4.3, §5.2)                                                                                                         | `core/src/ecs/stable_ids_test.ts`, `spawn_entity_documents_test.ts`                                                                                                                                                                                                                                        |
| WLD-08 Chunk grid                   | `chunkKeyOf` and helpers; C# `ChunkKey` (§8)                                                                                                        | `world/src/chunks/chunk_key_test.ts`, `chunk_neighborhood_test.ts`, `ChunkKeyTests.cs`                                                                                                                                                                                                                     |
| WLD-12 Levels as single Chunk       | `LevelDocument.chunk`, `levelChunkKey` (§8)                                                                                                         | `chunk_key_test.ts` (Level entities' chunk is the Level's, Shelf 1 positions beyond 64 m)                                                                                                                                                                                                                  |
| REN-28 Skinned and morph meshes     | `model`, skinned hulls, `toyBindPosition`, pose sampler (§12)                                                                                       | `model_instance_test.ts`, `skinned_hulls_test.ts`, `skinned_hull_gpu_test.ts` (Deno WebGPU, skipped without adapter; head 90° and `squash` = 1), `morph_import_gpu_test.ts` (importer output morphs), `bind_position_test.ts` (quantized skinned, 3 primitives), `smooth_normals_test.ts`, `assets.e2e.ts` |
| ANI-04 Skeletal playback            | `animator`, `animatorPose`, `animation.animator`, `render.skinning` (§13.1, §13.3, §12.6)                                                           | `animator_system_test.ts`, `animator_pose_hooks_test.ts` (added/removed with `animator`; `authored` purpose never writes it), `pose_sampler_test.ts`                                                                                                                                                       |
| ANI-05 Blending and state machines  | graph layers, gradient-band blend spaces, `nativeSpeed`, transitions, masks (§13.2–§13.3)                                                           | `blend_spaces_test.ts` (§13.2 vectors), `state_machine_test.ts`, `compile_graph_test.ts`, `pose_blend_test.ts`, `feel/motion_layers_test.ts` (toyLocomotion skipped with `animator`, TAE5011 once)                                                                                                         |
| ANI-06 Animation events             | `animationEvent` (§13.3–§13.4)                                                                                                                      | `clip_events_test.ts`, `animator_system_test.ts`                                                                                                                                                                                                                                                           |
| ANI-08 Stop-motion stepping         | `steppingFps`, `holdTransform` (§12.6, §13.3, §13.7)                                                                                                | `animator_stepping_test.ts` (rows and `feelPose` change only on step Ticks; events unchanged), `render/src/backend/skinning/stepping_test.ts` (transform interpolates by default, holds with `holdTransform`)                                                                                              |
| ANI-13 Morph target animation       | clip morph tracks, `blink` (§13.6)                                                                                                                  | `blink_test.ts`, `pose_sampler_test.ts` (morph track and procedural weight written to every primitive's influences), `morph_import_gpu_test.ts`                                                                                                                                                            |
| DEV-09 Runtime inspector            | `toyart.inspect/query` (§14.3)                                                                                                                      | `engine/src/automation_world_test.ts`                                                                                                                                                                                                                                                                      |
| DEV-14 Engine catalog               | `buildEngineCatalog`, `deno task catalog` (§9.3)                                                                                                    | `engine/src/catalog/engine_catalog_test.ts`, `tools/catalog_test.ts`, `codegen:check`                                                                                                                                                                                                                      |
| DEV-15 JSON Schemas                 | `tools/schemas.ts`, `fieldsJsonSchema` (§9)                                                                                                         | `core/src/ecs/json_schema_test.ts`, `tools/schemas_test.ts`, `schemas/committed_documents_test.ts`                                                                                                                                                                                                         |
| DEV-16 World state dump             | `dumpWorld`, `worldDumpFormat`, non-finite strings (§5.5)                                                                                           | `world/src/entities/world_dump_test.ts` (NaN → "NaN" in `dump`, TAE7208 in `save`, round trip), `automation_world_test.ts`                                                                                                                                                                                 |

### 17.2 Exit criteria → tests

| # | Exit criterion                                                                                                                          | Proof                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| - | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 | Meshopt skinned glTF by Asset ID, idle/walk/run blended by controller speed; toon material and outlines on the skinned mesh             | Headless `apps/sandbox/src/assets_demo_test.ts`: load `level.assets-demo` by ID, drive the Player at 0, 1, 3.5 and 6 m/s, assert the `animatorPose.poses` weights equal `blend1dWeights` of the measured speed (idle→walk→run), the phase advance equals `Σ wᵢ · rᵢ / durationᵢ` with the `nativeSpeed` rates, and walk and run stay phase-synced (the graph stays in `locomotion` while grounded, `windup_toy_graph_test.ts`). `render/src/backend/models/model_instance_test.ts`: the loaded `mesh.char-windup-toy` (Meshopt, `EXT_meshopt_compression`) becomes three `SkinnedMesh` primitives sharing one `Skeleton`, each with `ToyMaterial` and a skinned hull bound to that skeleton. `skinned_hull_gpu_test.ts` (real WebGPU in Deno, skipped without an adapter): head rotated 90° and `squash` = 1, 0 hull gaps; `morph_import_gpu_test.ts`: the imported morphs change coverage. `assets.e2e.ts`: `renderInfo().models.skinned ≥ 1`, the Player's hull exists with opacity > 0, a capture after walking shows outline-colored pixels around the toy (checklist probe), no TAE except the intended TAE7004. |
| 2 | Entity ↔ JSON and Entity ↔ MessagePack deep-equal for every built-in Component; a formatVersion 1 Level migrates without dropped fields | `engine/src/serialization_roundtrip_test.ts` (§5.4, `-0` included and equal `hashWorld` for `save`/`dump`; the list of Components comes from the registry, so a new built-in Component is covered automatically; the test fails if a Component is missing sample data). `world/src/level/level_v1_to_v2_test.ts`: path-based leaf diff with zero problems (and TAE7204 for the broken-step variant, §6.2), byte equality with `level-v1-migrated.level.json`, the result loads and spawns.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 3 | Nested Prefab with an instance override and a Prefab Variant spawn correctly by name                                                    | `world/src/prefabs/prefab_spawn_test.ts` (§7.3), plus `resolve_prefab_test.ts` precedence table (base, variant, nested override, instance override, null removal).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 4 | Missing Asset → checker toy block + TAE naming Asset ID and Entity; FBX rejected with conversion instructions                           | `model_sync_test.ts` (headless render sync with the three stand-in: placeholder object present, TAE7004 `details.assetId === "mesh.prop-new"`, `details.uid === "drop-pedestal"`, logged once over 10 Frames); `assets.e2e.ts` (`renderInfo().models.placeholders === 1`, `errors()` contains it); `tools/assets/import_test.ts` (an `.fbx` fixture → TAE7010 whose `fix` mentions glTF export steps) and `tools/assets/import_validity_test.ts` (the CLI exits 1 with TAE7010 on stderr); `unsupported_formats_test.ts` (runtime `registerEntry`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 5 | `assets:import` converts PNG → KTX2 and compresses GLB with Meshopt, writes SHA-256 hashes, second run changes nothing                  | `tools/assets/import_test.ts` (§11.2; the first run also creates the sidecars); CI `deno task assets:check` on the committed projects.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 6 | Editing a Level JSON on disk updates the running sandbox within 1 s without a page reload                                               | `assets.e2e.ts`: the page loads `level.e2e-hot` (written by the test into the git-ignored `e2e-*.level.json`), the test rewrites the file moving `crate-a` by 2 m, then polls `__toyart.inspect("crate-a").transform.position.x` and `lastHotReload()`; asserts the new position, `appliedAt − writeTime < 1000` ms (both `Date.now()` on one machine) and an unchanged `window.__loadId`. Headless `hot_apply_test.ts` covers the diff rules.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 7 | Chunk Key helpers tested for negative coordinates and positions beyond 1e7 m                                                            | `world/src/chunks/chunk_key_test.ts` and `ChunkKeyTests.cs`, both over `schemas/fixtures/chunk-keys.json` (the §8 vectors plus ±1e7, ±1e9, ±(2^31·64 − 1) out of range, `-0`, ids and string round trips).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

### 17.3 Other tests per package (beyond §17.1)

- core: `schema_test.ts` (`field.assetId` incl. `dependency`, `stableId` maxLength 512, `runtime`
  default on `tick`, `optional(entity)` rejected), `names_test.ts` (`__proto__`, `constructor`,
  `prototype` rejected with TAE1004; `$`-prefixed names still rejected), `stable_ids_test.ts`
  (`ENTRY_ID_PATTERN`; `a:b` rejected, the scope reserve), `merge_field_values_test.ts`
  (`nullClearsOptional`; `Object.hasOwn` lookups), `proto_safety_test.ts` (D16),
  `component_test.ts` (flags defaults, `formerNames`),
  `leaf_paths_test.ts` (moves cover sub-paths, removals, a dropped field masked by an equal value
  elsewhere still fails, emptied containers count), `time_hold_test.ts` (§4.6), `hash_world_test.ts` (`runtime`/`format`
  do not change hashes: same values → same hash as M03).
- assets: `canonical_json_test.ts` (context-free key order incl. `$prefab`/`$add`/`$overrides`, UTF-16
  code-unit order with a non-BMP key, exact `JSON.stringify(v, null, 2)` layout, idempotence, `-0`),
  `binary_document_test.ts` (D1 property test, R2 vectors from `schemas/fixtures/document-binary.json`),
  `normalize_test.ts` (`nonFinite: "string"`, `negativeZero: "path"`, lone surrogates, banned keys,
  unsafe integers, a 10 000-deep array without stack overflow), `document_limits_test.ts` (every
  limit, MessagePack bin/ext rejected), `envelope_test.ts`, `file_source_test.ts` (file pattern,
  `..` rejected), `sidecar_format_test.ts`, `manifest_view_test.ts` (aliases, links, `usages`).
- world: `builtin_flags_test.ts` (§4.4 table and the "State:"/"Runtime:" doc rule),
  `resolve_level_test.ts` (expansion order, paths in errors, `$children` and unknown `$` keys
  rejected, multi-segment entry ids rejected), `level_scripts_test.ts`, `hostile_documents_test.ts`
  (D16), `committed_documents_test.ts` (ajv vs `loadDocument`), `level_control_test.ts` (TAE7309,
  TAE7310).
- render: `material_key_test.ts` (`map` part), `placeholder_test.ts`, `register_render_loaders_test.ts`
  (lazy: no addon module evaluated before the first acquire; the Draco loader gets
  `DRACO_GLTF_CONFIG`), `model_sync_test.ts` (TAE2015 precedence), `layering_scan_test.ts` additions
  (no `?` in import specifiers under `packages/` or `apps/`).
- animation: `param_sources_test.ts`, `graph_library_test.ts` (hot reload invalidation),
  `windup_toy_graph_test.ts` (§13.2).
- engine: `level_by_id_test.ts` (Ticks hold while loading: the switch Tick is equal with 0 ms and
  300 ms artificial load delay; `time.holds` shows `level:<id>` while loading; TAE7305; replay
  awaits), `step_async_test.ts` (a portal route gives the same Tick count and State Hash with
  `stepAsync` as a browser-style loop), `project_test.ts` (`defineProject` validation, TAE9012,
  headless file: fetch, option precedence, `input` merge), `visual_reads_test.ts` (adds
  `animator`, `animatorPose`, `animationEvent`, `model` to the visual list),
  `toyart_global_test.ts`, `deprecated_aliases_removed_test.ts`, `engine_vite_export_test.ts`
  (`@toyart/engine/vite` re-exports the plugin; `mod.ts` does not).
- sandbox: `apps/sandbox/src/hello_level_test.ts` (§14.2 table), `assets_demo_test.ts`.
- tools: `schemas_test.ts` (project schemas self-contained: no `$ref` leaves the file),
  `catalog_test.ts` (`--project` prints, writes nothing), `generate_toys_test.ts`,
  `quiet_stdout_test.ts`, `projects_test.ts`, `sidecars_test.ts` (aliases), `no_sharp_scan_test.ts`,
  `import_permissions_test.ts`, `import_documents_test.ts` (TAE7108 cases: a removed Prefab child
  named in a Level's `$overrides`, a removed Prefab still instanced, a missing link).
- `tools/docs/contract_snippets_test.ts`: `CONTRACTS` adds `docs/architecture/m04-runtime-api.md`
  (every `defineComponent`/`defineEvent` block in this file type-checks against core).

### 17.4 Playwright plan (`TOYART_E2E=1`)

New file `apps/sandbox/e2e/assets.e2e.ts` (own shard `assets`): starts the sandbox **Vite dev server**
programmatically (`createServer` with the sandbox config, port 5185, `strictPort`), Chromium with the
pinned `browser_flags.ts`, viewport 480×270, `?quality=low&level=assetsDemo&automation=1`:

1. Skinned toy and outlines (exit 1, browser half); Draco crate loaded (`assets()` status `ready`,
   the fetched decoder is the 192 kB glTF `draco_decoder*.wasm`, from `DRACO_GLTF_CONFIG`); felt
   rug KTX2 ready; program-stage budget (§12.3).
2. Placeholder and TAE7004 (exit 4).
3. Lease leak check (AST-10): record `toyart.assets()` `refs` per ID after the first load, call
   `__toyart.loadLevel("level.assets-demo")` again, wait for `ready`, and assert every `refs` value
   equals the recorded one (no leaked leases, nothing released that the Level still uses).
4. Hot reload (exit 6), with `finally` deleting the e2e Level file.
5. Hostile document (D16, a few ms): `page.evaluate` builds a Level document whose record fields
   and `settings.style.overrides.materials` carry `"__proto__": { "w": 7 }` via `JSON.parse`, calls
   `__toyart.loadLevel(document)` with it, expects rejection with TAE7201/TAE7208 and asserts `({}).w === undefined`.
   The GLB-drop step of the milestone demo (copy a GLB to `content/source/prop-new.glb`, run
   `deno task assets:import`, watch the pedestal swap) is not automated in the browser, because it would
   rewrite the committed manifest; its two halves are covered separately: `tools/assets/import_test.ts`
   (a dropped file gets `mesh.prop-new` and a manifest entry) and `asset_registry_test.ts` +
   `model_sync_test.ts` (a `changed` manifest entry turns an acquired failed handle into a ready one and
   the slot swaps placeholder → model). The PR records a manual run of the full demo.

Budget: ≈ 85 s on the CI runner (dev server start ≈ 3 s, five scenarios in one page session; the
fifth costs milliseconds).

Implementation note (stream H): (1) `screenRect` returns null for a `model` Entity (the slot object
is a group without geometry), so step 1 finds the toy by capturing it shown and hidden (`hidden`
set through automation, time paused, camera settled) and checks the changed region
(`e2e/silhouette.ts`): its upper silhouette edge must be mostly darker than the background behind it
(the hull outline) and the checklist `readableAgainstSurround` probe must pass on its bounds. The
Player's hull is asserted through `renderInfo().effects.hullRoles` containing `player` on `low`.
(2) The registry logs TAE7001 (error) on acquiring the unknown `mesh.prop-new` (§10.5), next to
render's TAE7004, so step 2 expects exactly those two codes, both naming `mesh.prop-new`;
TAE1105 (catch-up limit while SwiftShader compiles shaders) is ignored. (3) The hostile step
expects its rejection to be logged once as `[level] TAE7201`. (4) Helpers live in
`e2e/assets_page.ts`; the test also passes the production-build part of `deno task e2e` (it builds
the sandbox first). Measured locally: 10 s for the test, 12 s for the whole shard.

`apps/demo/e2e/demo.e2e.ts` stays in `rest` with its viewport and quality, and gains two cheap
assertions: after start, `renderInfo().models.skinned >= 2` (Player and wind-up mouse); its existing
route now runs over the JSON Levels and reaches Shelf 1 through the `levelPortal`
(`__toyart.level().current === "shelfOne"`, `currentId === "level.shelf-one"`). No new visual baseline
case is added (§0.2).

### 17.5 Perf budgets and bundle rules (benches report in the PR)

| Measure                                                                  | Budget                                                 | Bench                                               |
| ------------------------------------------------------------------------ | ------------------------------------------------------ | --------------------------------------------------- |
| `animation.animator`, 100 animated Entities, 1 blend layer               | ≤ 0.25 ms per Tick                                     | `animation/src/animator/animator_bench.ts`          |
| Pose sampling, 8-bone toy, 6 rows                                        | ≤ 8 µs per Entity per Frame                            | `render/src/backend/skinning/pose_sampler_bench.ts` |
| Level resolve + spawn, 200 Entities incl. 40 Prefab instances (headless) | ≤ 12 ms                                                | `world/src/level/load_level_bench.ts`               |
| `loadDocument` of a 200-Entity Level (parse, migrate, validate)          | ≤ 8 ms                                                 | `assets/src/documents/load_document_bench.ts`       |
| `encodeDocumentBinary` / decode, 200 Entities                            | ≤ 1 ms each                                            | `binary_document_bench.ts`                          |
| `dumpWorld`, 300 Entities                                                | ≤ 2 ms                                                 | `world_dump_bench.ts`                               |
| Hot apply of a one-Component change in a 200-Entity Level                | ≤ 3 ms                                                 | `hot_apply_bench.ts`                                |
| Entry chunk growth (gzip) from assets + world + animator code            | ≤ 45 kB (sandbox and demo, reported by `check:bundle`) | `check:bundle`                                      |

`check:bundle` additions (`apps/sandbox/check_production_bundle.ts`, exported helpers unit-tested):

- `GLTFLoader`, `KTX2Loader`, `DRACOLoader`, `MeshoptDecoder`, `SkeletonUtils` are not in eager chunks
  (marker strings per addon); their chunks are reachable only through dynamic imports.
- The Rapier detector keys on the inlined-WASM marker `AGFzbQEAAAA` **and** the string
  `RawIntegrationParameters`. The reason is `KTX2Loader`'s chunk, which inlines the zstd decoder
  WASM in base64 and therefore contains the marker (VERIFIED in the Vite build); three's meshopt
  decoder uses its own encoding without the marker. `check_production_bundle_test.ts` adds a
  `rapierProblems` case with a KTX2Loader-like chunk (marker, no `RawIntegrationParameters`: no
  problem) next to the existing Rapier cases.
- No `toyart:content-changed`, no `window.toyart =` install string, no `@gltf-transform`, no
  `ktx2-encoder` in any chunk.
- `dist/content/assets.manifest.json` exists for both apps; every listed file exists in
  `dist/content/` with its SHA-256; no `dist/content/source/`.
- Draco decoder files present in `dist/` but unreachable from eager chunks are fine (VERIFIED dist
  gotcha); only reachability counts. `DRACOLoader.js` also references the full decoder through
  `new URL`, so its files may be emitted too; they are never fetched (`assets.e2e.ts` checks the
  fetched file).

Implementation note (stream G): in the Vite 8.3.8 production build the class name
`RawIntegrationParameters` is minified away; the wasm-bindgen export names
(`rawintegrationparameters_new`, ...) survive, so the detector keys on the inlined-WASM marker and
the lower-case `rawintegrationparameters`. Addon markers that survive minification:
`THREE.GLTFLoader`, `THREE.KTX2Loader`, `THREE.DRACOLoader`, `meshopt_decodeVertexBuffer`,
`preserveBonePositions` (SkeletonUtils). The growth budget is reported against the M03 builds'
eager gzip bytes (commit 4b9fada: sandbox 198,822 B, demo 190,159 B, measured with the check's own
gzip) as a warning, not a failure. Measured on this branch before H and I: +70.4 kB for both apps,
over the 45 kB budget (raw entry bytes by area: animator 35 kB, world 56 kB, assets 41 kB,
`@msgpack/msgpack` 14 kB, render additions 32 kB, core 15 kB); see the PR for the follow-up.

Implementation note (review fixes, deviation): the 45 kB budget is not met. The Animation Graph
JSON Schema builder (with core `fieldsJsonSchema`) left the eager chunk: it is now
`animationGraphJsonSchema` in `@toyart/animation`, which `tools/schemas.ts` calls the way it calls
world's `levelJsonSchema`, instead of a `jsonSchema` hook on `animationGraphFormat` (about 2 kB gzip).
The measured growth after that is +69.8 kB (sandbox) and +67.6 kB (demo). Until the document, Level
and animator paths are lazy-loaded, 45 kB stays the target (a warning) and `check:bundle` **fails**
above a measured cap of **75 kB** (`ENTRY_GROWTH_CAP_BYTES`), so the growth cannot creep further.

### 17.6 PERF-05 allocation gates (appended to `deno task test:alloc`)

| File                                                              | Measures (steady state, after warm-up)                                                                                                                                                  |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/animation/src/animator/animator_system_alloc_test.ts`   | 600 Ticks, 20 animators, blend1d + transitions + blink, graph without events: 0 B/Tick                                                                                                  |
| `packages/render/src/backend/skinning/pose_sampler_alloc_test.ts` | 600 Frames of the `render.snapshot` copy of `animatorPose` (rows and morphs, 20 Entities) plus sampling and blending 6 rows into a headless three skeleton with 3 primitives: 0 B/Frame |
| `packages/core/src/ecs/stable_ids_alloc_test.ts`                  | 100 000 `stableIds.get` calls: 0 B                                                                                                                                                      |
| `packages/world/src/chunks/chunk_key_alloc_test.ts`               | 100 000 `chunkKeyOf(p, out)` + `chunkNeighborhood(c, 2, out)`: 0 B                                                                                                                      |

Event emission in `animation.animator` is excluded from the gate like other event producers (M03
precedent); the graph in the gate has no events.

Implementation note (stream G): `deno task test:alloc` gains `--allow-read`, because the pose
sampler gate reads the render fixture GLB.

Implementation note (integration): `deno task bench` gains `--allow-read` too, because the M04
benches read fixture GLBs and documents (without it the bench run failed with NotCapable).

### 17.7 Layering test additions (`engine/src/layering_test.ts`, `layering_scan_test.ts`)

`assets: ["core"]`, `world: ["core", "assets", "style"]`, `animation: ["core", "style", "assets"]`,
`render: ["core", "style", "procgen", "assets"]`; scans of §2 (encoders only in `tools/`, addon imports
only in `load_gltf_addons.ts`, no import specifier containing `?` under `packages/` or `apps/`,
`vite` only in `packages/assets/vite/` (re-exported only by `packages/engine/vite.ts`),
`fileAssetSource` never imported by `packages/engine/src`, `apps/demo` or `apps/*/main.ts`).
`tools/assets/no_sharp_scan_test.ts`: no file under `tools/` or `packages/` imports
`@gltf-transform/functions`, `ndarray-pixels`, `ndarray` or `sharp`, and root `deno.json` maps none
of them. `tools/assets/import_permissions_test.ts` spawns
`deno run --allow-read --allow-write --allow-env` (exactly the `assets:import` permissions, no
`--allow-ffi`) on a probe that imports every module under `tools/assets/` (vendored transforms,
`meshoptimizer`, `ktx2-encoder`, `draco3dgltf` included) and asserts exit 0; `deno task test`
allows `run=deno`, so the test runs in the normal suite.

### 17.8 CI impact (each job stays under 10 minutes)

- `.github/workflows/ci.yml`: every job's `timeout-minutes` drops from 20 to 10; e2e matrix adds
  `- { name: assets, only: assets, skip: "", visual: "" }`; `rest` skip becomes
  `"visual,style_transition,capture,hello,quality,platformer,assets"` (`e2e_shards_test.ts` keeps
  every `*.e2e.ts` in exactly one shard).
- `deno task ci` adds `assets:check` and `assets:generate --check` after `codegen:check` (≈ 15 s:
  the Basis WASM init is ≈ 0.4 s, five textures/meshes re-encode in memory).
- The `dotnet` job gains `ChunkKeyTests` (milliseconds).
- Lockfile: `deno.lock` gains `@gltf-transform/core|extensions`, `meshoptimizer`, `ktx2-encoder`,
  `ktx-parse`, `draco3dgltf` and `ajv`, and no native package (`sharp`, `ndarray-pixels` are absent
  because `@gltf-transform/functions` is vendored, §11.3). Stream G runs `deno install --frozen` on
  the Linux CI image and on a Windows runner once before merge and records the result in the PR.
- Cross-OS bytes: stream D1 runs `assets:generate --check` and `assets:check` on the Linux CI image
  before committing the first generated outputs (§11.2, §19.3).
- Stream G records the measured durations of every job in the PR; a job above 8 min is split before
  merge (the `deno` job's `test` step can move into its own job).

---

## 18. Implementation streams for parallel work

### 18.1 Streams and file ownership

Merge order: **0 → (A, C, D1, F in parallel; E after D1's fixture commit) → B (after A and C) → D2
(after B) → G → (H, I in parallel) → J**. Every stream merges only after the streams it depends on,
so no stream needs a stub beyond the ones stream 0 ships. Files are disjoint: each file has exactly
one owner at a time ("after 0" means stream 0 creates the file and hands it over); a stream that
needs a change in a file it does not own asks its owner. Stream 0 keeps `deno task ci` green from
day 1 with the M02/M03 day-1 rules: the final schedule (§14.2) with stub Systems, every public
export present with a working default (stubs return defaults, never throw "not implemented"), every
Component/event/Resource/format definition final (flags of §4.4, schemas of §6, §7, §10.3, §13),
every error template and its docs/errors.md heading, and the internal seams of §18.2. Generated
files (`schemas/**`, `apps/*/content/schemas/**`, manifests, sidecars, `imported/**`) are never
hand-edited: after D1's and D2's first commits, any stream that changes their inputs re-runs
`deno task codegen` / `deno task assets:import` and commits the output with its change.

| Stream                                      | Owns (creates or edits)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Delivers                                                                               | Depends on                              |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------- |
| **0 Skeleton**                              | core: `component.ts` (incl. `formerNames`), `component_migration.ts` (types + TAE1011 check), `leaf_paths.ts` (types + stub that pushes nothing), `schema.ts` (flags, `assetId` with `dependency`, `stableId`), `names.ts` (reserved words, TAE1004), `builtin_components.ts` (`uid`), `stable_ids.ts` patterns (`STABLE_ID_PATTERN`, `ENTRY_ID_PATTERN`), `registry.ts`, `core_plugin.ts`, `core_errors.ts`, `loop/time.ts` (`hold`/`holds` members with a working no-op default); moves `engine/src/level*.ts` → `world/src/level/` (no behaviour change; TAE9007/9010 retired, TAE7309/7310 added); `render_sync.ts` split; every new Component/event/Resource definition (`model`, `animator`, `animatorPose`, `animationEvent`, `spawnPoint`, `atSpawnPoint`, `levelPortal`, `prefabInstance`, `persistence`; `windupMouse`/`gearGate` stay demo-owned) and the §4.4 flag and "State:"/"Runtime:" doc edits on existing Components (`squash`, `idleMotion`, `cutoutMotion`, `jiggle`, `lean`, `followThrough`, `toyLocomotion`, `platformPath`, `tweens`, `camera`, `cameraZone`); every `DocumentFormat` object (incl. `assetSidecarFormat`) with final `fields` and empty-bodied `validate`; `packages/engine/src/project.ts` (complete: `defineProject`, `projectContentUrl`, TAE9012, `input`); the project part of `packages/engine/src/resolve_options.ts` (complete: plugins, levelScripts and input merge, so `createGame({ headless: true, project })` works from day 1; G owns the file afterwards); `packages/engine/src/catalog/engine_catalog.ts` (complete `buildEngineCatalog`: a read-only walk of the registry); `packages/engine/vite.ts` + the `./vite` export in `packages/engine/deno.json`; `apps/demo/src/demo_imports_test.ts` (`ALLOWED` gains `@toyart/engine/vite`); `apps/sandbox/toyart.project.ts` and `apps/demo/toyart.project.ts` (final shape, existing Plugins, `input: sandboxInputOptions`; adds the empty `sandboxLevelScripts` export to `apps/sandbox/src/sandbox_plugins.ts` and creates `apps/demo/src/levels/level_scripts.ts` exporting an empty `demoLevelScripts`, handed to H and I); every error catalog + docs/errors.md headings (incl. the two "retired" entries); `seams.ts` files of §18.2; stub Systems (`animation.animator`, `render.skinning`, `engine.levelPortals`); `apps/sandbox/src/hello_level_test.ts` table; `layering_test.ts` map; `errors_catalog_test.ts`; `contract_snippets_test.ts`; all `mod.ts`; root `deno.json` imports (new pins), `fmt.exclude`, task names (bodies may be `echo` until their stream lands); `builtin_flags_test.ts` | compiling skeleton, final names, flags, schedule, project objects, catalog builder     | —                                       |
| **A Core data model + documents**           | `core/src/ecs/stable_ids.ts` (index), `document_codec.ts` (incl. `rebaseTickFields`, `negativeZeroPaths`), `json_schema.ts`, `component_migration.ts` body (modes, `defaults`), `leaf_paths.ts` body, `merge_field_values.ts` (`Object.hasOwn`, `nullClearsOptional`), `hierarchy_system.ts` (`applyHierarchy`), `core/src/loop/time.ts` + `simulation.ts` (holds, accumulator clear, `setStepGuard`), `core/src/testing/sample_data.ts` (with `-0`), `core/src/ecs/proto_safety_test.ts`; `assets/src/documents/**` (normalize, limits, canonical JSON, canonical MessagePack); `schemas/fixtures/document-binary.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | §3, §4 (incl. §4.6), D16 core half                                                     | 0                                       |
| **C Assets runtime**                        | `packages/assets/src/**` except `documents/**` (incl. `manifest/sidecar_format.ts` body, aliases, links, the manifest file pattern in both sources), `packages/assets/vite/**`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | §10                                                                                    | 0                                       |
| **D1 Asset import**                         | `tools/assets/**` except `import_documents.ts` (CLI, `projects.ts`, `sidecars.ts`, mesh and texture import, `manifest_writer.ts`, `vendor/gltf_transform/**`, `toys/**`, `no_sharp_scan_test.ts`, `import_permissions_test.ts`); generated `content/source/**` (sources and sidecars), `content/imported/**` and both apps' manifests (first commit, after the Linux `--check` run of §11.2); the render test fixture `packages/render/testdata/char-windup-toy.meshopt.glb` (+ its raw source), committed first so E can start                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | §11 except step 6, exit 5                                                              | 0                                       |
| **E Render**                                | `packages/render/src/components/model.ts`, `src/assets/**`, `src/backend/assets/**` (incl. `morph_attributes.ts`, `DRACO_GLTF_CONFIG`), `backend/models/**` (loading/placeholder/model states, blob shadow from manifest bounds, TAE2015), `backend/skinning/**` (sampler over every primitive, stepping incl. `holdTransform`), `backend/outline/skinned_hulls.ts`, `outline/smooth_normals.ts`, `backend/materials/**` (new kinds), `materials/material_key.ts`, `three_types_skinning.ts`, `render_sync.ts`/`mesh_sync.ts` hooks for model slots, `render.snapshot` additions (`animatorPose` rows and morphs into `Float64Array`s), `renderInfo.models` (incl. `loading`), the deprecated aliases in render `mod.ts` and `camera/active_camera.ts` (removal), GPU tests (`morph_import_gpu_test.ts`, `skinned_hull_gpu_test.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | §12, exit 1 (render side), 4 (render side)                                             | 0; D1's fixture commit                  |
| **F Animation + style**                     | `packages/animation/src/animator/**` (incl. `animator_pose_component.ts` hooks, `CompiledGraph.morphNames`), `animation_plugin.ts` bodies, `packages/animation/src/feel/motion_layers.ts` and `feel_system.ts` (toyLocomotion skip, stepped `feelPose` writes), `packages/style/src/style_preset_sections/animation.ts` (`steppingFps`), both preset JSON files (the `steppingFps` value and the `$schema` line pointing at `schemas/style-preset.schema.json`), `StyleRegistry.register` alias removal in style                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | §13                                                                                    | 0                                       |
| **B World**                                 | `packages/world/src/**` (levels, LevelControl holds, entities incl. `migrate_entity_entries.ts`, prefabs incl. missing-Prefab placeholders and `renamed`, chunks, schemas, hot apply, save as merge onto base, spawn points, `hostile_documents_test.ts`), `world/testdata/**`; C# `ChunkKey.cs`, `ChunkKeyTests.cs`, the test `.csproj` item that copies `schemas/fixtures/chunk-keys.json` to the test output, `schemas/fixtures/chunk-keys.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | §5–§8, §9.1 library, exit 2 (v1 fixture), 3, 7                                         | 0, A, C (ref counting for Level groups) |
| **D2 Schemas, catalog and document checks** | `tools/schemas.ts`, `tools/catalog.ts` (+ tests), `tools/assets/import_documents.ts` (deps, links, `--migrate`, the cross-document check, TAE7108) + its test, deletion of `tools/style_schema.ts` together with the `codegen`/`codegen:check` task bodies in root `deno.json` (same commit), the generated `schemas/**` (except fixtures), both apps' `content/schemas/**` (first commit)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | §9, §11.2 step 6                                                                       | 0, A, B, D1                             |
| **G Engine integration**                    | `packages/engine/src/**` except `project.ts` and `catalog/` (options, wiring, glue incl. `level_step_guard.ts`, `stepAsync`, `replay.ts`, automation, toyart global, round-trip test, level-by-id test, the engine re-exports of removed aliases, `deprecated_aliases_removed_test.ts`, `engine_vite_export_test.ts`), `resolve_options.ts` after 0, `apps/sandbox/check_production_bundle.ts` (+ test), root `deno.json` task bodies other than `codegen`/`codegen:check` (`test:alloc` list, `ci`), `deno.lock`, `.github/workflows/ci.yml`, `apps/sandbox/e2e/e2e_shards_test.ts` expectations, `server/src/ToyArtEngine.Client/ToyArtEngine.Client.csproj` (pack `packages/**/*.json`, `schemas/**/*.json`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | §14.1–§14.5, §17.5, §17.8 (incl. the `deno install --frozen` check); exit 2 end to end | A, B, C, D1, D2, E, F                   |
| **H Sandbox content + e2e**                 | `apps/sandbox/toyart.project.ts` (after 0), `apps/sandbox/content/**` documents (levels, prefabs, anim), `apps/sandbox/vite.config.ts`, `main.ts`, `src/sandbox_plugins.ts` (after 0; fills `sandboxLevelScripts`), `src/sandbox_physics_plugin.ts` (Digit8 → `level.assets-demo`), `src/sandbox_input.ts` (Action `levelAssetsDemo` on Digit8), `src/levels/levels_by_name.ts`, `src/assets_demo_test.ts`, `apps/sandbox/e2e/assets.e2e.ts`, `.gitignore` entries                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | §14.6, exits 1, 4, 6 end to end                                                        | G                                       |
| **I Demo**                                  | `apps/demo/**` except `src/demo_imports_test.ts` (incl. `toyart.project.ts` and `src/levels/level_scripts.ts` after 0, `vite.config.ts`, `main.ts`, `e2e/demo.e2e.ts` additions)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | §14.7                                                                                  | G                                       |
| **J Docs and ADRs**                         | every doc in §19 (incl. docs/demo-game.md's import rule), the milestone record (feature status, exit-criterion proof links, CI durations, `--frozen` results)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | §19                                                                                    | H, I                                    |

### 18.2 Internal seams fixed by stream 0

```ts
// packages/world/src/seams.ts (internal)
export interface ResolvedLevel {
  readonly document: Readonly<LevelDocument>;
  /** Flat, Prefab-expanded entries in spawn order; refs still strings. */
  readonly entries: readonly ResolvedLevelEntry[];
  readonly scriptName: string | null;
  readonly dependencies: readonly string[];
}
export interface ResolvedLevelEntry {
  readonly uid: string;
  /** unresolved: true for the placeholder Entity of a missing or failed Prefab (§6.5). */
  readonly prefabInstance:
    | { readonly prefab: string; readonly path: string; readonly unresolved?: true }
    | null;
  /** Document form, current Component versions (every layer migrated before merging, §7.2), complete after merges. */
  readonly data: Readonly<Record<string, unknown>>;
  readonly source: string; // error path: "entities[3]<prefab.toy-crate#lid>"
}

// packages/render/src/backend/seams.ts (additions)
export interface ModelAsset {
  /** Morph attributes already de-interleaved; toyBindPosition and outlineNormal already added (§12.2). */
  readonly scene: Object3D;
  readonly skinned: boolean;
  readonly clips: ReadonlyMap<string, AnimationClip>;
  readonly boneNames: readonly string[];
  readonly morphNames: readonly string[];
  readonly bounds: { readonly min: Vec3; readonly max: Vec3 };
  readonly materials: MeshMeta["materials"];
}
export interface PoseSamplerApi {
  /**
   * Bind a model instance once; returns a sampler slot id. Collects every SkinnedMesh primitive of
   * the instance (they share one Skeleton) and, per morph name of `morphNames`, every
   * (morphTargetInfluences array, index) pair, so morph writes reach every primitive.
   */
  bind(instance: Object3D, asset: ModelAsset, morphNames: readonly string[]): number;
  /** Sample and blend rows into the bound instance (allocation-free). */
  apply(
    slot: number,
    rows: ArrayLike<number>, /* 4 floats per row: clipIndex, time, weight, layer */
    rowCount: number,
    morphs: ArrayLike<number>, /* procedural weights indexed like CompiledGraph.morphNames */
    masks: readonly (readonly string[] | null)[],
    additive: readonly boolean[],
  ): void;
  unbind(slot: number): void;
}

// packages/animation/src/animator/seams.ts
export interface CompiledGraph {
  readonly id: string;
  readonly clipNames: readonly string[]; // index = clipIndex used in pose rows by render
  /** Procedural morph names (blink morph, ...): index = slot in the render snapshot's morph array. */
  readonly morphNames: readonly string[];
  readonly layerMasks: readonly (readonly string[] | null)[];
  readonly layerAdditive: readonly boolean[];
}
```

Render maps `animatorPose.poses[].clip` names to clip indices through `CompiledGraph.clipNames` and
`animatorPose.morphs` keys to snapshot slots through `CompiledGraph.morphNames` (read from the
`animationGraphs` Resource by name), so string lookups happen once per slot bind.

```ts
// packages/core/src/loop/simulation.ts (internal seam, A implements, engine G uses)
/** Called before every Tick that step() runs; may throw (TAE7305). null removes it. */
setStepGuard(guard: (() => void) | null): void;

// packages/world/src/level/level_control.ts (internal, B implements, engine G reads)
/** True while LevelControl holds Ticks for a pending resolve (phase "loading"). */
readonly isHoldingTicks: boolean;
```

Implementation note (stream B): `LevelControlState` (the `level` Resource's value) also carries
the internal seams engine's `level_wiring.ts` and automation read through a structural cast:
`resolvedLevel` (the current `ResolvedLevel` or null), `lastHotReload` (the record
`lastHotReload()` returns) and `applyContentChange({ assetId, file?, receivedAt? }): Promise<boolean>`,
which re-resolves the current Level after a document it uses changed (the Level, a Prefab, any
dependency), applies the diff at the next Tick boundary (resolves true) or logs TAE7307 (false).
`TickBoundaryScheduler` gains an optional `attached` flag (the late scheduler sets it), so a
document cut requested outside phases still throws TAE7310 before the Simulation exists.

### 18.3 Integration checklist (stream G, then H and I)

1. `createGame` with no `project` and no `assets` option behaves exactly as M03 (empty registry; every M03 test green); `createGame({ headless: true, project: sandboxProject })` declares the sandbox Actions (no TAE3001).
2. Replay tests unchanged (D6); `hello_level_test.ts` table matches §14.2.
3. Headless `assets_demo_test.ts` and the demo smoke/route tests pass from JSON through `project`
   (the route test with `stepAsync`).
4. `deno task build` + `check:bundle` pass with the §17.5 rules; `assets.e2e.ts` and `demo.e2e.ts` pass.
5. `deno task codegen:check`, `assets:check`, `assets:generate --check` clean on a fresh clone, on
   Linux (CI) and Windows.
6. `deno task verify` and `dotnet pack -c Release -o artifacts/packages` pass.

---

## 19. Doc, ADR and config changes shipped with M04; risks

### 19.1 New ADRs

Format of ADR 0001; numbers from 0042:

| ADR  | Title                                                   | Decision in one line                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0042 | Data Documents, canonical JSON and migrations           | Every persisted JSON value has the envelope `type` + `formatVersion` (+ `$schema`, `id` for Assets), a body described by core `Fields`, canonical JSON as the text form and MessagePack (`sortKeys`, string keys) as the equivalent binary form; ordered document and Component migrations run on load and declare the leaf paths they move or remove, checked by a path-based leaf diff; newer versions fail loudly; changing a default needs a version bump with declarative old `defaults`; `componentVersions` is required and complete, and Component migrations run per document layer (full or patch mode) before Prefab merges; canonical JSON key order is context-free (head keys, then UTF-16 code units) and the canonical MessagePack encoding is fully specified with committed vectors; normalization rejects prototype keys, lone surrogates and unsafe integers under size limits; `save`/`dump` keep `-0` through `negativeZero`; only `dump`-purpose World dumps spell non-finite numbers as strings. Supersedes ADR 0006's "`version` field" wording (Style Presets keep `version`, ADR 0039). |
| 0043 | Stable Entity IDs and document references               | Document Entities carry a required single-segment `id` (`/` is reserved for instance paths, `:` for a later document scope); ids are document-local, M10 Saves record `{ level, uid }` pairs and retired ids are listed so they are never reused; runtime keeps the id in the core `uid` Component with a `stableIds` index; references are strings (Stable ID, `~n` local, `/abs` inside Prefabs), resolved in two passes (Saves and dumps also against the live World); code-spawned Entities have no `uid`, so recordings keep their hashes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 0044 | Prefab instances, overrides, variants and nesting       | Prefabs are documents with a `root`; instance entries use the reserved keys `$prefab` and `$overrides` (`$children` reserved), so no Component name is taken; instances patch root and children by path, `null` removes (a Component, or unsets an optional field), variants patch their base by id and add entities only with `$add`, nesting ≤ 8 with an expansion limit, fixed precedence over layers migrated separately; `renamed` keeps old child paths working; a missing Prefab spawns a placeholder instead of failing the Level; instances get `<id>/<path>` Stable IDs and `prefabInstance` provenance so Levels save back (as a merge onto the loaded document) as instance + diff.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 0045 | Asset IDs, sidecars, projects and a three-free registry | Type-prefixed kebab Asset IDs; Data Documents self-identify; a binary Asset's ID is derived once and stored in an auto-created, committed `<file>.asset.json` sidecar (renames with content edits keep it); one canonical manifest per project content folder with hashes, deps and meta (clip durations for headless animation); deliberate renames keep old IDs as aliases (`formerIds`, sidecar `aliases`); portal targets are links, not dependencies; one Project Definition (`defineProject`) per app shared by Game, tools and tests; `@toyart/assets` is core-only with ref-counted handles and loaders registered by render (Draco through three's `DRACO_GLTF_CONFIG`).                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 0046 | WASM import toolchain with committed outputs            | `@gltf-transform/core` and `/extensions` + `meshoptimizer` (Meshopt only) and `ktx2-encoder` (ETC1S color, UASTC normal/data) through Deno; no native binaries: `@gltf-transform/functions` would load the native `sharp` at import time (through `ndarray-pixels`), so its five geometry transforms are vendored (MIT, attributed) and every importer module must load without `--allow-ffi` (test); imported files, sidecars and manifests are committed and checked for byte-stable re-import in CI on Linux; committed content is cross-checked by resolving every Level and Prefab; toys are generated by an in-repo script.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 0047 | Skeletal animation as visual Tick data                  | The authored `animator` Component names a graph; the derived visual `animatorPose` holds live state and pose rows, evaluated in `postTick` from Animation Graph documents and manifest clip durations (gradient-band 2D blends, `nativeSpeed` rates, phase sync); render samples glTF tracks with an engine-owned allocation-free sampler (no `AnimationMixer`); events from dominant clips for visual consumers only; stepping holds pose rows and `feelPose` while transforms interpolate (opt-in `holdTransform`); `toyLocomotion` is skipped on animated Entities.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 0048 | Levels are one Chunk document                           | A Level's Entities belong to its `chunk` regardless of position (Levels may exceed 64 m); Chunk Key math is floor division with `-0 → 0`, range ±2^25, one packed safe-integer id shared by TS and C#; the Level `entities` section is the Chunk Content M13 reuses, with absolute World Positions (a later `origin` field may opt into local ones).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 0049 | Generated JSON Schemas and the engine catalog           | `schemas/` holds every generated engine file (document schemas, per-Component schemas, the engine catalog, test fixtures) and each project gets self-contained Level/Prefab schemas in `content/schemas/`, all produced by `deno task codegen` and checked by `codegen:check`; the Style Preset schema moves there (supersedes ADR 0039's file location only).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 0050 | Tick holds for asynchronous Level loads                 | Core `TimeControl.hold(reason)` stops Ticks while Frames run, stacks, stays separate from `pause()`, clears the accumulator on the last release and is ignored by `step()`; Level switches by Asset ID hold from the end of the fade-out until the switch, headless code uses `stepAsync`, so the switch Tick never depends on load time.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

### 19.2 Doc and config updates

- `docs/roadmap/m04-assets-levels-animation.md`: status, "Feature status" table (32 IDs), the
  encoder decision under Risks (ADR 0046), exit-criterion proof links, CI durations;
  `docs/roadmap/README.md` status.
- `docs/features.md`: status of the 32 features; text fixes: AST-08 ("thumbnails and audio loudness:
  part deferred (M08, M14)"), AST-13 ("beep: part deferred to M14"), DEV-15 ("Recipes: part deferred
  to M11"), WLD-14 ("transitions: cut and fade; seamless Open World transitions M13"), AST-04 ("JPG/WebP
  load at runtime; the importer converts PNG only"), REN-14 ("image cutouts: deferred to M08"), ANI-03
  ("bone targets: deferred, see M04 §20"), AST-09 ("content files reload in place in M04; code keeps
  Vite HMR / full reload, the state-preserving restart is deferred to M08; server-side edits M06").
- `docs/art-style/asset-authoring.md`: status note (tooling exists: `deno task assets:import`), the
  family prefix rule accepts camelCase ids (`glossyPlastic_`), `extras.toyart.color` (Palette Slot)
  documented, cubic-spline clips rejected, rest pose must equal bind pose, sidecar name
  `<file>.asset.json` (never `*.meta`), renaming an Asset on purpose (`aliases`/`formerIds`).
- `CONTEXT.md` changed term: **Project** keeps its entry and gains one sentence: "Before server
  storage (M06) a Project lives in an engine-repo app's content folder and is declared by a
  Project Definition." `CONTEXT.md` new terms: **Project Definition** (the `defineProject` object
  in an app's `toyart.project.ts`: content location, Plugins, Level Scripts, input), **Data
  Document**, **Format Version**, **Migration**, **Stable ID**,
  **Local Reference**, **Prefab Instance**, **Prefab Override** (per-instance patch; distinct from Edit
  Layer, whose "overrides" Avoid entry stays), **Prefab Variant**, **Chunk Content**, **Asset
  Manifest**, **Content Folder** (a Project's `content/`), **Placeholder** (checker toy block), **Spawn Point**, **Level Portal**,
  **Level Script**, **Animator**, **Animator Pose**, **Animation Graph**, **Animation Clip**, **Blend
  Space**, **Native Speed**, **Pose Row**, **Animation Event**, **Stop-motion Stepping**, **World Dump**,
  **Engine Catalog**, **Asset Sidecar**, **Asset Link** (a non-preloaded Asset reference such as a
  portal target), **Tick Hold**; Level entry notes "one Chunk by document, may exceed 64 m".
- `docs/errors.md`: §15 headings; range table rows 70xx–75xx; TAE9007 and TAE9010 marked
  "retired in M04" with pointers to TAE7309/TAE7310; TAE1004 and TAE1005 texts widened.
- `docs/architecture/overview.md`: package graph (§2), the document model paragraph, world reaches
  physics/render by Resource name, Asset registry and loaders.
- `docs/architecture/m01|m02|m03-runtime-api.md` are not edited; their §17/§18/§19 seams are closed by
  this document (noted in the M04 PR).
- Package READMEs: assets (registry, manifest, documents, encoder decision with versions, content
  plugin), world (Levels, Prefabs, Chunk Keys, serialization; "Scenes" wording removed), core (flags,
  `uid`, codec, JSON Schema), render (`model`, skinning, placeholders), animation (animator, graphs),
  engine (options, automation, catalog).
- `AGENTS.md`: binding contracts add `m04-runtime-api.md` ("where they disagree, M04 wins"); status
  line; Map rows `apps/*/content/`, `apps/*/toyart.project.ts`, `schemas/`, `tools/assets/`; Commands rows `deno task
  assets:import` (`--check`, `--migrate`), `deno task assets:generate`, `deno task catalog`, "schemas
  regenerate with `deno task codegen`".
- `CONTRIBUTING.md`: rule R4 (defaults are data, via migration `defaults`), R5 (complete
  `componentVersions`), "every Component or format change ships a migration and a fixture", and
  "renames use `formerNames`, Prefab `renamed`, `formerIds`/`aliases`".
- `docs/demo-game.md`: M04 row done; content authoring line "Levels and Prefabs are JSON under
  `apps/demo/content/` from M04; edited in the F1 editor from M08"; the import rule reads
  "`@toyart/engine` and its public subpaths (`@toyart/engine/vite` in `vite.config.ts`)".
- `deno.json`: imports `@gltf-transform/core@4.5.1`, `@gltf-transform/extensions@4.5.1`,
  `meshoptimizer@1.3.0`, `ktx2-encoder@0.6.0`, `ktx-parse@1.1.0`, `draco3dgltf@1.5.9`,
  `ajv@8.20.0` (exact `npm:` pins; no `@gltf-transform/functions`);
  tasks `assets:import`, `assets:check`, `assets:generate`, `catalog`, `schemas`; `codegen` and
  `codegen:check` run schemas and catalog; `ci` adds `assets:check` and `assets:generate --check`;
  `test:alloc` appends §17.6; `fmt.exclude` adds the content and `schemas/` globs.
- `.gitignore`: `apps/sandbox/content/levels/e2e-*.level.json`.
- `.gitattributes`: `*.glb`, `*.ktx2`, `*.png` already binary; add `apps/*/content/imported/** -diff`.
- `templates/`: unchanged in M04 (Game-side importer and a template `toyart.project.ts` arrive with
  server Asset storage, §20).

Implementation note (stream J): docs/features.md has no status column ("implementation status is
tracked per milestone"), so the status of the 32 features is the "Feature status" table of the
milestone record; features.md got the text fixes above. Two stale references outside the list were
fixed with the same change: docs/art-style/style-system.md and packages/style/README.md now point at
`schemas/style-preset.schema.json` (and style-system.md lists `AnimationFeel.steppingFps`), and the
style README names `registerLayer` instead of the removed `register` alias.

### 19.3 Risks carried into implementation

| Risk                                                                                                                                                                                                                                          | Mitigation and owner                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The vendored gltf-transform transforms drift from upstream (bug fixes, a gltf-transform upgrade).                                                                                                                                             | D1 records the byte-equivalence run in the PR and `import_test.ts` pins the output hash; an upgrade re-ports the five files and repeats the comparison; owner: whoever bumps `@gltf-transform/core`.                                                                                                                                                                           |
| Byte-identical import output across operating systems is unproven (only Windows measured): CI re-encodes on Linux (GLB via JS math + meshopt WASM, KTX2 via Basis WASM, PNG via `CompressionStream`) and compares bytes with committed files. | Owner D1: run `assets:generate --check` and `assets:check` on the Linux CI image before committing the first outputs and record it. Fallback if bytes differ: compare decoded content (PNG pixels, KTX2 levels after transcoding to RGBA, GLB accessor data) instead of raw bytes for `--check`, or generate the committed outputs on Linux only (a CI job that uploads them). |
| A Draco decoder file name or emission change in a three or Vite upgrade.                                                                                                                                                                      | `assets.e2e.ts` asserts the fetched decoder size and name; `check:bundle` checks reachability only.                                                                                                                                                                                                                                                                            |
| Headless Deno `fetch` of `file:` URLs is the project content source for tests and tools.                                                                                                                                                      | `project_test.ts` covers it under the narrow `deno task test` permissions; `fileAssetSource` stays available as an explicit override.                                                                                                                                                                                                                                          |
| A Tick hold could leave a Game stuck if a resolve never settles.                                                                                                                                                                              | Every resolve rejects on fetch or decode errors (TAE7003/7201/…), which releases the hold and keeps the current Level; `time.holds` and `level.phase` are visible in automation for e2e diagnosis.                                                                                                                                                                             |
| Gradient-band 2D blending is new code without a reference implementation in the repo.                                                                                                                                                         | The §13.2 vectors and the 21×21 sum-to-one grid test pin it; M04's shipped graphs use only `blend1d`.                                                                                                                                                                                                                                                                          |
| CI time: the `assets` shard (≈ 85 s) and the `deno` job additions (≈ 15 s).                                                                                                                                                                   | Measured in the PR by G; any job above 8 min is split before merge (§17.8).                                                                                                                                                                                                                                                                                                    |

---

## 20. Deferred to later milestones

| Milestone / item                                                                                                                                                                 | Seam left in M04                                                                                                                                  | What plugs in                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M05 loading screens (UI-14), string tables, input maps, dialogue                                                                                                                 | `LoadProgress`, `onProgress`, `data` asset type, `defineDocumentFormat`                                                                           | loading screen UI; `data.*` formats for strings and glyph sets                                                                                                                  |
| M06 server Asset storage (SRV-13), browser cache (AST-15), server-side manifests, Game-side importer in the template, server-side edits (AST-09)                                 | manifest format, `AssetSource`, content hashes, `toyartContentPlugin`, `ContentChange`, `DocumentLimits`, `schemas/fixtures/document-binary.json` | server-written manifests, HTTP/WebSocket change events replacing the Vite channel, cached fetches by hash; the C# document reader passes the same MessagePack vectors           |
| M08 code hot reload (AST-09 code half)                                                                                                                                           | Vite HMR as is; `dumpWorld`/`loadWorldDump` (state capture with Tick rebasing)                                                                    | a state-preserving restart: dump the World, rebuild the Game with the new code, load the dump                                                                                   |
| M06 QA-09 migration tests for every past version                                                                                                                                 | `testdata/level-v1.level.json`, `migrateDocument`, `checkNoDroppedLeaves`                                                                         | a fixture per format version per milestone in CI                                                                                                                                |
| M08 editor: entity creation with Stable IDs, deleting entities in variants, Prefab editing, "find usages" UI, thumbnails (AST-08), image Paper Cutouts (REN-14)                  | `levelDocumentFromWorld`, `persistence.editorOnly`, `usages()`, `prefabInstance`                                                                  | editor save, variant entity removal (`removed` reserved for a later format version), thumbnail renders, `paperCutout.shape: "image"` with `texture` Assets                      |
| M09 networking                                                                                                                                                                   | `persistence.replicate`, Stable IDs, MessagePack documents                                                                                        | net ids mapped from Stable IDs, per-field replication flags (`replicate` reserved), Snapshots                                                                                   |
| M10 Saves                                                                                                                                                                        | `save` purpose, `componentVersions`, `SeededRandom.getState`                                                                                      | Save documents (integer-keyed binary allowed on top of §3.3) recording `{ level, uid }` pairs and using `rebaseTickFields`, `negativeZero`, `externalRefs: "live"`, Edit Layers |
| M11 Recipes, Kit Pieces, `aoVertex`, ground-contact darkening                                                                                                                    | `settings.recipe` (reserved, TAE7304), `toyBindPosition` attribute set, `MeshSlot.groundY`                                                        | Recipe documents and schema, vertex AO baked by importers and Kit Piece Generators, `groundY` uniform                                                                           |
| M13 Open World Chunks, streaming, AST-11 bundles                                                                                                                                 | Chunk Content shape, Chunk Key math, `dependencies()`                                                                                             | `chunk` documents per Chunk Key (absolute positions; the reserved `<scope>:` Stable ID prefix), Streaming Rings, dependency-based bundles                                       |
| M14 audio import (loudness), missing-asset beep                                                                                                                                  | importer skips audio with TAE7106                                                                                                                 | audio loaders and normalization                                                                                                                                                 |
| M18 Animation LOD (ANI-15), PERF-11 CI budgets, quality-aware variants (AST-18)                                                                                                  | pose rows, stepping, per-slot sampling                                                                                                            | distance-based sampling rates, bundle-size gates, variant Assets                                                                                                                |
| Later: root motion (ANI-14), IK (ANI-11), skeletal secondary motion (ANI-03 bones), vertex colors (`COLOR_0`) in toy materials, CUBICSPLINE sampling, JPG/WebP → KTX2 conversion | pose sampler, attribute sets, importer rules                                                                                                      | root-motion extraction, IK layers, bone springs as `followThrough` targets, vertex-color graph kind, cubic sampler, image decoders                                              |
| Later: `stopMotion` Style Layer and a `stopMotion { fps, holdTransform }` Component for rigid toys without an animator                                                           | `AnimationFeel.steppingFps`, `animatorPose.stepFps`/`holdTransform`, the stepped snapshot rule (§12.6)                                            | a registered Style Layer setting `animation.steppingFps`; render reading the same rule for feel-only Entities                                                                   |
| Later: bone springs (`secondary` in graphs)                                                                                                                                      | `animatorPose` (new fields append), pose sampler per-bone writes                                                                                  | spring rotations added after clip sampling                                                                                                                                      |
| Later: `$children` nesting syntax in entity entries                                                                                                                              | the key is reserved (TAE7201)                                                                                                                     | flattened like Prefab children, parented automatically                                                                                                                          |
| Later: gltfpack or quantized-position experiments                                                                                                                                | importer settings in sidecars, `IMPORTER_VERSION`                                                                                                 | a TUNED importer option after size and decode measurements                                                                                                                      |
| Later: visual baseline for skinned models (`assetsDemo-low`)                                                                                                                     | the `assets` e2e shard and program budget                                                                                                         | a baseline case once the skinned look settles                                                                                                                                   |
