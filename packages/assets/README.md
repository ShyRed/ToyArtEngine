# @toyart/assets

Asset IDs, the Asset registry, the Asset Manifest and the Data Document model: everything that
turns content files into validated, reference-counted data (AST-01, 02, 07, 09, 10, 12, 13, 14, 16;
WLD-04, WLD-05). The binding API contract is
[docs/architecture/m04-runtime-api.md §3 and §10](../../docs/architecture/m04-runtime-api.md#3-the-document-model-toyartassets-ast-07-wld-04-wld-05);
the import tool that writes the manifests is described in §11 and lives in `tools/assets/`.

Status: M04, with audio Assets and manifest format 2 from M14 and `midi` Assets and manifest
format 3 from M15. Data Documents (envelope, formats, normalization, canonical JSON, canonical
MessagePack, migrations, loading), Asset IDs and Asset Sidecars, the Asset Manifest with
dependencies and usages, the registry Resource `assets` with ref-counted handles, preloads with
progress, budgets and hot reload, HTTP and file sources, and the Vite content plugin.

M18 (AST-18) bumps the Asset Manifest to format 5: audio `meta` and each audio alternate may carry
`bitrateKbps` (written by `deno task assets:import` from the file size and duration), so the audio
loader can play the lowest-bitrate playable file on the `low` Quality Preset.
`assetManifestV4ToV5` is a pass-through migration (an absent bitrate means unknown)
([m18-runtime-api.md §11](../../docs/architecture/m18-runtime-api.md#11-quality-aware-asset-variants-ast-18)).

## Responsibilities

- **Asset IDs.** `<prefix>.<kebab-name>` with a prefix per type: `mesh.`, `texture.`, `level.`,
  `prefab.`, `anim.` (Animation Graph), `data.` (other registered documents), `table.` (Data
  Tables), `recipe.` (Recipes), `audio.` (sounds and music, M14) and `midi.` (Standard MIDI
  Files, M15). `asset(id)` validates
  the form (TAE7002); `assetIdFromFile` derives an ID from a file name; `checkSupportedFile` rejects
  FBX, OBJ, DAE, 3DS, BLEND, MAX, STL, PLY and USD with step-by-step glTF conversion text (TAE7010).
  No API takes a file path or URL for an Asset (ADR 0045).
- **Data Documents** (ADR 0042). `defineDocumentFormat({ type, formatVersion, fields, migrations, ... })`
  declares a format; formats live in `assets.formats`. `loadDocument(format, raw, ...)` runs envelope
  check → `normalizeDocumentValue` (rejects non-finite numbers, lone surrogates, unsafe integers and
  the keys `__proto__`, `constructor`, `prototype`, TAE7208, within `DocumentLimits`, TAE7210) →
  ordered migrations with the leaf-path check (TAE7204) → validation listing every problem → deep
  freeze. `formatDocument` writes canonical JSON; `encodeDocumentBinary`/`decodeDocumentBinary` are
  the same value as canonical MessagePack (vectors in `schemas/fixtures/document-binary.json`).
- **Asset Manifest and sidecars.** `assetManifestFormat` (`assets.manifest.json`, one per Content
  Folder, sorted by ID: type, file, `sha256-` hash, size, `deps`, `links`, aliases, import settings,
  source and meta such as mesh bounds, bone names, clip durations and morph names) and
  `assetSidecarFormat` (`<file>.asset.json`: a binary source's Asset ID, aliases, import settings).
  Both are created by `deno task assets:import`. Never edit the manifest by hand; in a sidecar, write
  `aliases` (a deliberate rename) and `import` (import settings) by hand, but never change `asset`.
  The manifest is at format version 4 (M16, adds the `dialogue` and `worldTransformation` types):
  version 1 to 3 manifests migrate unchanged (`assetManifestV1ToV2`, `assetManifestV2ToV3`,
  `assetManifestV3ToV4`, fixtures in `testdata/`).
- **Gameplay Kit documents (M16 §13.1, §15.1).** Types `dialogue` (`*.dialogue.json`) and
  `worldTransformation` (`*.transformation.json`) are Data Documents read by the document loader;
  their formats and validation live in `@toyart/engine/kit`, and the server reads the same files
  ([docs/gameplay-kit.md](../../docs/gameplay-kit.md)).
- **Audio Assets (M14 §4.2, ADR 0094).** Type `audio`, sources `.ogg`, `.mp3` and `.wav`. Files
  with the same folder and stem are one Asset: the first by preference (OGG, MP3, WAV) is `file`,
  the others are `alternates` (`AudioAlternate`: file, hash, size, mime). `meta` is `AudioMeta`
  (mime, durationS, sampleRate, channels, read from the file headers); `import.audio` holds the
  hand-written `AudioImportSettings` (bus, loop points, tempo and bars, volume, jitter, voices,
  priority, caption) checked by `audioImportSettingsProblems`. The sidecar may be named after the
  first file (`squeak.ogg.asset.json`, the name a first import creates), after the stem
  (`squeak.asset.json`) or after an alternate. A loader picks the encoding to fetch with
  `selectFile(entry)`; the registry fetches that file and verifies its own hash. The `audio` loader
  itself lives in `@toyart/audio`. Authoring rules and the `import.audio` fields:
  `docs/art-style/asset-authoring.md#audio`; playback: `docs/audio.md`.
- **MIDI Assets (M15 §8.1).** Type `midi`, sources `.mid` and `.midi`, copied byte for byte to
  `imported/<asset-id>.<ext>`. The sidecar holds the Asset ID and `aliases` only: `midi` Assets
  have no import settings, no `meta` and no `alternates`. The importer checks the header (`MThd` of
  length 6, format 0 or 1, a ticks-per-quarter-note division, at least one complete `MTrk` chunk,
  at most 1 MiB) and fails with TAE7115 otherwise; the runtime parses the file on first play. The
  `midi` loader and the parser live in `@toyart/audio`.
- **Registry** (Resource `assets`, `createAssetsPlugin(options)`): `acquire(id)` returns a counted
  `AssetHandle` (`release()`; at zero the value is disposed at the end of the Frame unless
  re-acquired), `preload(ids, { onProgress })` returns an `AssetGroup` and reports `LoadProgress`,
  `document(id)` / `loadedDocument(id)` return frozen documents, `dependencies(id, { transitive })`
  and `usages(id)` answer bundling and "find usages", `registerLoader(loader)` plugs in a loader by
  type, `stats()` reports bytes per category against `AssetBudgets` (TAE7008), `onChange` reports
  manifest and hot-reload changes. An unknown ID gives a failed handle with did-you-mean (TAE7001); an
  alias (former ID) maps to the current one with a deprecation warning (TAE7013).
  `mergeManifest(manifest, source)` (M08 §14.2) adds a second manifest whose files come from another
  source, the Game server's uploads manifest: an ID the base manifest lists is skipped with one
  warning, merged entries survive base manifest replacements (hot reload).
- **Loaders.** Levels, Prefabs, Animation Graphs and `data` documents load through the built-in
  document loader. Render registers the `mesh` and `texture` loaders after renderer init; types
  without a loader resolve to their manifest entry, so headless Games run every Level, Prefab and
  animator path without three.js.
- **Sources.** `httpAssetSource(baseUrl)` (browser, and headless Deno through `file:` URLs) and
  `fileAssetSource(rootUrl)` (Deno only, for tests and tools; never in a browser bundle).
- **Hot reload (dev).** `toyartContentPlugin({ root })` in the subpath `@toyart/assets/vite`
  (re-exported as `@toyart/engine/vite`; Vite side only) serves `/content/**`, merges live-scanned
  documents into the dev manifest (documents need no import run in dev), watches the Content Folder
  and sends one `toyart:content-changed` event per changed Asset without a page reload. On build it
  emits the committed manifest and every listed file to `dist/content/` and never `source/`. The
  browser side (`connectContentChanges`) is wired by engine behind `import.meta.hot`, so production
  builds carry none of it.
- **Without a Game server (M06).** `toyartNoGameServerPlugin()`, from the same subpath, answers
  `POST /api/auth/refresh` with 204 in Vite's dev and preview servers, so a browser Game served by
  Vite alone restores "no session" instead of logging a failed request. It lives here because Vite
  code stays in `packages/assets/vite/` (layering rule); it has nothing to do with Assets otherwise.
- **One call per Game (M07).** `toyartVite({ content? })`, from the same subpath, returns every
  Vite plugin a Game needs, in order: `@deno/vite-plugin` (with POSIX paths on Windows),
  `toyartContentPlugin({ root: content ?? "content" })` and `toyartNoGameServerPlugin()`. A Game's
  `vite.config.ts` passes it as is: `defineConfig({ plugins: toyartVite() })`.

```ts
import { createGame } from "@toyart/engine";
import { sandboxProject } from "./toyart.project.ts";

const game = createGame({ headless: true, project: sandboxProject });
await game.start();
const toy = game.assets.acquire("mesh.char-windup-toy"); // counted handle
await toy.ready;
game.assets.dependencies("level.assets-demo", { transitive: true }); // every Asset the Level needs
toy.release();
```

## Import tool and encoder decision

`deno task assets:import` (`tools/assets/import.ts`, never imported by a package) imports every
Project's Content Folder: meshes to Meshopt GLB, PNG to KTX2, audio copied byte for byte with its
headers read (WAV PCM 16/24-bit and float 32, OGG Vorbis and Opus, MP3; TAE7111-TAE7114), MIDI
copied after a header check (TAE7115; generated tunes and test fixtures are written with the
Standard MIDI File writer `tools/assets/toys/midi_encode.ts`),
documents checked, sidecars created, the manifest written; a second run changes no byte, and `deno task assets:check` fails CI on any
difference or broken cross-document reference. Decision (ADR 0046): **WASM encoders through Deno,
no native binaries**: `@gltf-transform/core` and `@gltf-transform/extensions` 4.5.1, `meshoptimizer`
1.3.0, `ktx2-encoder` 0.6.0 (ETC1S for color, UASTC + zstd for normal and data maps), `ktx-parse`
1.1.0 and `draco3dgltf` 1.5.9 (reading Draco sources). The five geometry transforms used are
vendored from `@gltf-transform/functions` 4.5.1 (MIT) in `tools/assets/vendor/gltf_transform/`,
because that package loads the native `sharp` at import time. Meshopt is the only emitted mesh
compression.

## Must NOT

- Import any package but `@toyart/core`, or three.js (three-free registry; checked by
  `packages/engine/src/layering_test.ts`).
- Import the encoders (`@gltf-transform/*`, `meshoptimizer`, `ktx2-encoder`, `draco3dgltf`) or
  `ajv`; they belong to `tools/`.
- Decide how Assets are drawn or played: render draws, and draws the checker toy block for a missing
  mesh (TAE7004).
- Accept FBX, OBJ or other unsupported formats (convert to glTF instead).

## Asset bundles and streaming (M13, AST-11)

`AssetLoadQueue` (`src/streaming/`) loads `AssetBundle`s (`{ id, assets }`) with their
dependencies: priorities `visible` before `near` before `prefetch` (FIFO within one), 4 loads at a
time, Assets shared between bundles loaded once. `load(bundle, priority)` returns a `BundleHandle`
(`progress`: loaded, failed, total, bytes from the Asset Manifest sizes; `done`; `onProgress`);
`setPriority` moves a queued bundle, `cancel` drops its not-yet-started loads. Failures count in
`failed` and log through the registry's errors. `game.assets.loadBundle` uses one queue per Game;
the engine builds one bundle per Open World Chunk (`"chunk:x,z"`) and prefetches the next ring
ahead of the Player.

## Later milestones

- Server Asset storage and server-written manifests (M06, SRV-13), a browser cache by hash (AST-15),
  loudness normalization of audio, thumbnails (M08).

## Dependencies

- `@toyart/core`

npm: `@msgpack/msgpack` (canonical MessagePack); `vite` types in `vite/` only.
