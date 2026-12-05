/**
 * The assets error catalog (M04 §15): TAE70xx registry and loading, TAE71xx the import tool
 * (`deno task assets:import` raises them through this catalog; tools are not packages) and TAE72xx
 * documents, codec and migrations (the document model lives in this package, see the
 * implementation note in M04 §15). Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate, formatDidYouMean as hint } from "@toyart/core";

/** Where a document came from, for messages: the file when known, else the format. */
function where(p: { readonly file?: string; readonly type?: string }): string {
  return p.file !== undefined
    ? `"${p.file}"`
    : p.type !== undefined
    ? `A "${p.type}" document`
    : "A document";
}

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const assetsErrorTemplates = {
  unknownAssetId: errorTemplate<{ id: string; candidates: readonly string[] }>()({
    code: "TAE7001",
    title: "Unknown Asset ID",
    level: "error",
    what: (p) => `No Asset "${p.id}" in the Asset Manifest.${hint(p.candidates)}`,
    why: () =>
      "Assets are referenced by Asset ID only, and the manifest lists every Asset of the Project.",
    fix: () =>
      "Correct the ID, or add the file under the content folder and run `deno task assets:import` (documents need no import in dev).",
  }),
  invalidAssetId: errorTemplate<{ id: string; suggestion: string }>()({
    code: "TAE7002",
    title: "Invalid Asset ID",
    level: "error",
    what: (p) => `"${p.id}" is not an Asset ID.`,
    why: () =>
      "An Asset ID is <prefix>.<kebab-name> (at most 96 characters) with one of the prefixes mesh, texture, level, prefab, anim, data, table, recipe, audio.",
    fix: (p) => p.suggestion === "" ? 'Write it like "mesh.toy-car".' : `Use "${p.suggestion}".`,
  }),
  assetLoadFailed: errorTemplate<{ id: string; file: string; cause: string }>()({
    code: "TAE7003",
    title: "Asset load failed",
    level: "error",
    what: (p) => `Asset "${p.id}" (file ${p.file}) failed to load: ${p.cause}.`,
    why: () => "Fetching, parsing or decoding the file failed, so the Asset has no value.",
    fix: () =>
      "Check that the file exists and parses (re-run `deno task assets:import`); consumers draw placeholders meanwhile.",
  }),
  missingAssetOnEntity: errorTemplate<
    { assetId: string; entity: number; uid: string; cause: string; candidates: readonly string[] }
  >()({
    code: "TAE7004",
    title: "Missing Asset on Entity",
    level: "error",
    what: (p) =>
      `Entity ${p.entity}${
        p.uid === "" ? "" : ` ("${p.uid}")`
      } draws a placeholder: Asset "${p.assetId}" is ${p.cause}.`,
    why: (p) =>
      `The Asset cannot be drawn, so the checker toy block stands in for it.${hint(p.candidates)}`,
    fix: () =>
      "Import the Asset (`deno task assets:import`, see the Asset Manifest) or correct `model.asset`.",
  }),
  assetTypeMismatch: errorTemplate<
    { site: string; expected: string; id: string; actual: string }
  >()({
    code: "TAE7005",
    title: "Asset type mismatch",
    level: "error",
    what: (p) => `${p.site} wants a ${p.expected} Asset; "${p.id}" is a ${p.actual}.`,
    why: () =>
      "Each Asset ID prefix names exactly one asset type, and fields and documents name the type they accept.",
    fix: () => "Reference an Asset of the right type, or fix the document's id prefix.",
  }),
  duplicateAssetLoader: errorTemplate<{ type: string }>()({
    code: "TAE7006",
    title: "Duplicate Asset loader",
    level: "error",
    what: (p) => `A loader for "${p.type}" Assets is already registered.`,
    why: () => "Each asset type has exactly one loader (render registers mesh and texture).",
    fix: () => "Register each loader once.",
  }),
  assetHashMismatch: errorTemplate<{ id: string; actual: string; expected: string }>()({
    code: "TAE7007",
    title: "Asset hash mismatch",
    level: "error",
    what: (p) =>
      `Asset "${p.id}": the fetched bytes hash ${p.actual}, the manifest says ${p.expected}.`,
    why: () =>
      "Dev builds verify every fetched file against the manifest, so stale files are noticed.",
    fix: () => "Re-run `deno task assets:import`, or restart the dev server.",
  }),
  assetBudgetExceeded: errorTemplate<
    { category: string; bytes: number; budget: number; largest: readonly string[] }
  >()({
    code: "TAE7008",
    title: "Asset budget exceeded",
    level: "warn",
    what: (p) =>
      `${p.category} memory ${p.bytes} bytes exceeds the ${p.budget} byte budget (largest: ${
        p.largest.join(", ")
      }).`,
    why: () => "Asset budgets keep memory within the device limits (PERF-02).",
    fix: () => "Use smaller or fewer Assets, or raise `assets.budgets`.",
  }),
  handleReleasedTwice: errorTemplate<{ id: string }>()({
    code: "TAE7009",
    title: "Handle released twice",
    level: "error",
    what: (p) => `The handle for "${p.id}" was released twice.`,
    why: () =>
      "Handles are counted references; a second release would free an Asset someone else uses.",
    fix: () => "Call release() exactly once per acquire().",
  }),
  unsupportedAssetFormat: errorTemplate<{ file: string; format: string; steps: string }>()({
    code: "TAE7010",
    title: "Unsupported Asset format",
    level: "error",
    what: (p) => `"${p.file}": ${p.format} is not supported.`,
    why: () =>
      "glTF 2.0 (GLB) is the only mesh format (ADR 0018): one well-specified format keeps import and loading reliable.",
    fix: (p) => `${p.steps} Then run \`deno task assets:import\`.`,
  }),
  invalidManifest: errorTemplate<{ file: string; count: number }>()({
    code: "TAE7011",
    title: "Invalid Asset Manifest",
    level: "error",
    what: (p) => `The Asset Manifest ${p.file} has ${p.count} problem(s).`,
    why: () =>
      'Every entry needs a type, a file inside the content root (no absolute paths, no "..", no scheme), a hash and a size.',
    fix: () => "Re-run `deno task assets:import`; never edit the manifest by hand.",
  }),
  unknownDocumentType: errorTemplate<{ type: string; candidates: readonly string[] }>()({
    code: "TAE7012",
    title: "Unknown document type",
    level: "error",
    what: (p) => `Document type "${p.type}" is not registered.${hint(p.candidates)}`,
    why: () =>
      "A document's `type` names the format that reads it; engine Plugins and Games register formats.",
    fix: () =>
      "Fix the type, or register the format in a Plugin's setup (assets.formats.register).",
  }),
  assetIdAlias: errorTemplate<{ alias: string; id: string; file: string }>()({
    code: "TAE7013",
    title: "Asset ID alias",
    level: "warn",
    what: (p) => `"${p.alias}" is a former ID of "${p.id}" (referenced from ${p.file}).`,
    why: () =>
      "Renamed Assets keep resolving through their former IDs until the references are updated.",
    fix: () => "Update the reference, or run `deno task assets:import --migrate`.",
  }),
  meshRulesViolated: errorTemplate<{ file: string; count: number }>()({
    code: "TAE7101",
    title: "Mesh rules violated",
    level: "error",
    what: (p) => `"${p.file}" breaks ${p.count} asset-authoring rule(s).`,
    why: () =>
      "docs/art-style/asset-authoring.md fixes bones, influences, clips, materials and budgets so meshes animate and shade correctly.",
    fix: () => "Fix each listed rule in the source file and re-export it.",
  }),
  textureRulesViolated: errorTemplate<{ file: string; reason: string }>()({
    code: "TAE7102",
    title: "Texture rules violated",
    level: "error",
    what: (p) => `"${p.file}": ${p.reason}.`,
    why: () => "The importer decodes 8-bit RGB/RGBA, non-interlaced PNGs only.",
    fix: () => "Re-save the image as an 8-bit RGBA PNG.",
  }),
  duplicateAssetIdInImport: errorTemplate<{ id: string; files: readonly string[] }>()({
    code: "TAE7103",
    title: "Duplicate Asset ID in import",
    level: "error",
    what: (p) => `Several sources claim "${p.id}": ${p.files.join(", ")}.`,
    why: () => "An Asset ID names exactly one Asset of the Project.",
    fix: () => "Rename one source, or pin the IDs in their sidecars.",
  }),
  encoderFailed: errorTemplate<{ file: string; step: string; output: string }>()({
    code: "TAE7104",
    title: "Encoder failed",
    level: "error",
    what: (p) => `Encoding "${p.file}" failed in step ${p.step}.`,
    why: (p) => p.output === "" ? "The encoder reported an error." : `Encoder output: ${p.output}`,
    fix: () => "Check that the source file is valid; re-export it and run the import again.",
  }),
  importOutOfDate: errorTemplate<{ count: number; files: readonly string[] }>()({
    code: "TAE7105",
    title: "Import out of date",
    level: "error",
    what: (p) => `${p.count} file(s) would change or are not canonical: ${p.files.join(", ")}.`,
    why: () =>
      "Committed imports, sidecars, manifests and documents must equal what the importer writes.",
    fix: () => "Run `deno task assets:import` (or `--migrate`) and commit the result.",
  }),
  fileSkipped: errorTemplate<{ file: string; reason: string }>()({
    code: "TAE7106",
    title: "File skipped",
    level: "warn",
    what: (p) => `"${p.file}" skipped: ${p.reason}.`,
    why: () =>
      "The importer handles glTF/GLB meshes, PNG/KTX2 textures, OGG/MP3/WAV audio and registered documents.",
    fix: () =>
      "Remove the file from the content folder, or wait for the milestone that imports it.",
  }),
  orphanSidecar: errorTemplate<{ sidecar: string; id: string }>()({
    code: "TAE7107",
    title: "Orphan sidecar",
    level: "error",
    what: (p) => `"${p.sidecar}" has no source file and no renamed source matches its hash.`,
    why: () =>
      "A binary Asset's ID lives in its sidecar, so a sidecar without its source would lose or misassign the ID.",
    fix: (p) => `Rename it together with its source, or delete it to retire \`${p.id}\`.`,
  }),
  contentCrossCheckFailed: errorTemplate<{ project: string; count: number }>()({
    code: "TAE7108",
    title: "Content cross-check failed",
    level: "error",
    what: (p) => `Project "${p.project}": ${p.count} cross-document problem(s).`,
    why: () =>
      "Every Level and Prefab of committed content must resolve: dependencies and links exist, override paths and references resolve, Level Scripts are registered, no Prefab cycle or size limit.",
    fix: () => "Fix each listed problem (file, path, code) and re-run `deno task assets:import`.",
  }),
  contentFileNameNotAllowed: errorTemplate<{ file: string; suggestion: string }>()({
    code: "TAE7109",
    title: "Content file name not allowed",
    level: "error",
    what: (p) => `"${p.file}" cannot be listed in the Asset Manifest.`,
    why: () =>
      'Manifest file paths use lower-case letters, digits, ".", "_", "-" and "/" only, so the manifest the importer writes is one the importer and the runtime accept again.',
    fix: (p) => `Rename it to "${p.suggestion}" (and its sidecar with it).`,
  }),
  meshRuleWarnings: errorTemplate<{ file: string; count: number }>()({
    code: "TAE7110",
    title: "Mesh rule warnings",
    level: "warn",
    what: (p) => `"${p.file}" imported with ${p.count} asset-authoring warning(s).`,
    why: () =>
      "Some asset-authoring rules are advice, not errors: triangle budgets, metallic materials, unknown clip names, hex colors that do not follow palette swaps, and the encoder's own notes.",
    fix: () =>
      "Check each listed warning in the source file; re-export it if the warning is not intended.",
  }),
  unreadableAudioFile: errorTemplate<{ file: string; reason: string }>()({
    code: "TAE7111",
    title: "Unreadable audio file",
    level: "error",
    what: (p) => `"${p.file}" is not a readable audio file: ${p.reason}.`,
    why: () =>
      "Audio is copied without transcoding, so the importer must read the header: WAV (PCM 16/24-bit or float 32), OGG (Vorbis or Opus) or MP3.",
    fix: () => "Re-export the sound as OGG Vorbis, MP3 or 16-bit PCM WAV.",
  }),
  tooManyAudioChannels: errorTemplate<{ file: string; channels: number }>()({
    code: "TAE7112",
    title: "Too many audio channels",
    level: "error",
    what: (p) => `"${p.file}" has ${p.channels} channels.`,
    why: () =>
      "Sounds are mono or stereo: spatial sounds are panned by the engine and the mono setting sums two channels.",
    fix: () => "Re-export the sound as mono (spatial effects) or stereo (music, ambience).",
  }),
  audioAlternateDurationMismatch: errorTemplate<
    { id: string; file: string; durationS: number; alternate: string; alternateS: number }
  >()({
    code: "TAE7113",
    title: "Audio alternates differ in duration",
    level: "warn",
    what: (p) =>
      `${p.id}: "${p.alternate}" lasts ${p.alternateS.toFixed(3)} s, "${p.file}" ${
        p.durationS.toFixed(3)
      } s.`,
    why: () =>
      "Alternate encodings must be the same sound: loop points and music sync use one duration whichever file the browser plays.",
    fix: () => "Export every encoding from the same source, or remove the stale file.",
  }),
  invalidAudioImportSettings: errorTemplate<{ file: string; count: number }>()({
    code: "TAE7114",
    title: "Invalid audio import settings",
    level: "error",
    what: (p) => `"${p.file}": ${p.count} problem(s) in import.audio.`,
    why: () =>
      "import.audio holds the playback settings of the sound (bus, loop points, tempo, jitter, voices, priority, caption) within their ranges.",
    fix: () => "Fix each listed setting (docs/architecture/m14-runtime-api.md §4.2).",
  }),
  invalidDocument: errorTemplate<
    { file?: string; type?: string; formatVersion?: number; assetId?: string; count: number }
  >()({
    code: "TAE7201",
    title: "Invalid document",
    level: "error",
    what: (p) =>
      `${where(p)}${
        p.type !== undefined && p.file !== undefined
          ? ` (${p.type} v${p.formatVersion ?? "?"})`
          : ""
      } has ${p.count} problem(s).`,
    why: () =>
      "Documents are validated before they are used: unknown keys, wrong types, runtime fields in authored documents, reserved entry keys, invalid or retired entry ids and incomplete componentVersions are errors.",
    fix: () => "Fix each listed problem (paths point into the document).",
  }),
  documentTooNew: errorTemplate<
    { file?: string; type: string; formatVersion: number; supported: number }
  >()({
    code: "TAE7202",
    title: "Document too new",
    level: "error",
    what: (p) =>
      `${
        where(p)
      } has formatVersion ${p.formatVersion}; this engine reads ${p.type} up to ${p.supported}.`,
    why: () =>
      "A newer format version was written by a newer engine; loading it best-effort could lose data.",
    fix: () => "Update the engine.",
  }),
  invalidDocumentFormat: errorTemplate<{ type: string; reason: string }>()({
    code: "TAE7203",
    title: "Invalid document format",
    level: "error",
    what: (p) => `Document format "${p.type}": ${p.reason}.`,
    why: () => "Formats have unique types and migrations covering 1..formatVersion-1 contiguously.",
    fix: () => "Add the missing migration steps, or rename the duplicate format.",
  }),
  migrationDroppedValues: errorTemplate<{ label: string; count: number }>()({
    code: "TAE7204",
    title: "Migration dropped values",
    level: "error",
    what: (p) =>
      `Migration "${p.label}" dropped ${p.count} leaf path(s) or declares a move whose target is missing.`,
    why: () => "Migrations may change values but never silently lose a field (invariant D3).",
    fix: () =>
      "Keep the field, declare it in `moves` (old path -> new path) or list it in `removes`.",
  }),
  documentTypeMismatch: errorTemplate<{ file?: string; expected: string; actual: string }>()({
    code: "TAE7205",
    title: "Document type mismatch",
    level: "error",
    what: (p) =>
      `Expected a "${p.expected}" document, ${
        p.file === undefined ? "got" : `"${p.file}" is`
      } a "${p.actual}".`,
    why: () => "Each loader reads one document format.",
    fix: () => "Reference a document of the expected type.",
  }),
  unresolvedReference: errorTemplate<{ file?: string; count: number }>()({
    code: "TAE7206",
    title: "Unresolved reference",
    level: "error",
    what: (p) =>
      `${
        p.file === undefined ? "A document" : `"${p.file}"`
      } has ${p.count} reference(s) that point nowhere.`,
    why: () =>
      "Entity references in documents name Stable IDs or local ids of the same document (or the live World for Saves and dumps).",
    fix: () => "Fix each listed path: reference an existing id, or write null.",
  }),
  componentVersionTooNew: errorTemplate<
    { component: string; stored: number; registered: number }
  >()({
    code: "TAE7207",
    title: "Component version too new",
    level: "error",
    what: (p) =>
      `The document stores "${p.component}" version ${p.stored}; the registered Component is version ${p.registered}.`,
    why: () => "Data written by a newer Component version cannot be read best-effort.",
    fix: () => "Update the engine or the Game Plugin that defines the Component.",
  }),
  nonSerializableValue: errorTemplate<{ path: string; value: string }>()({
    code: "TAE7208",
    title: "Non-serializable value",
    level: "error",
    what: (p) => `The value at ${p.path} is ${p.value}.`,
    why: () =>
      "Documents hold JSON values only: no NaN/Infinity, Maps, typed arrays, unsafe integers, lone surrogates or the keys __proto__, constructor and prototype. (A dump-purpose World dump writes non-finite numbers as strings instead.)",
    fix: () => "Store a finite number, a plain object or array, or a well-formed string.",
  }),
  binaryDecodeFailed: errorTemplate<{ reason: string }>()({
    code: "TAE7209",
    title: "Binary decode failed",
    level: "error",
    what: (p) => `MessagePack document bytes could not be decoded: ${p.reason}.`,
    why: () =>
      "Binary documents are canonical MessagePack of a JSON object: no bin, ext or timestamp values, safe integers and string keys only.",
    fix: () => "Re-encode the document with encodeDocumentBinary.",
  }),
  documentLimitExceeded: errorTemplate<
    { file?: string; limit: string; value: number; path: string }
  >()({
    code: "TAE7210",
    title: "Document limit exceeded",
    level: "error",
    what: (p) =>
      `${where(p)}: limit \`${p.limit}\` (${p.value}) exceeded at ${
        p.path === "" ? "the root" : p.path
      }.`,
    why: () =>
      "DocumentLimits bound size, depth and counts before anything recursive runs, so a hostile document cannot exhaust memory.",
    fix: () => "Split the document, or pass larger `limits` when the content is trusted.",
  }),
} as const;

/** Typed factories for every assets error: `throw assetsErrors.unknownAssetId({ id, candidates })`. */
export const assetsErrors = defineErrors(assetsErrorTemplates);
