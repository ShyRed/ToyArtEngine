/**
 * @toyart/assets: the Asset registry, the Asset Manifest and the Data Document model (M04).
 *
 * - Asset IDs (`<prefix>.<kebab-name>`), asset types, sidecars and unsupported formats (AST-01, AST-14).
 * - Data Documents: envelope, formats, normalization, canonical JSON, canonical MessagePack,
 *   migrations and loading (AST-07, WLD-04, WLD-05).
 * - The registry (Resource `assets`): ref-counted handles, preloads with progress, documents,
 *   dependencies and usages, loaders plugged in by type (render registers mesh and texture).
 * - Sources (HTTP, Deno files) and the dev content-change channel; the Vite content plugin lives in
 *   the separate subpath `@toyart/assets/vite`.
 *
 * - Audio Assets (M14 §4.2): the `audio` type, alternates, audio meta and `import.audio`; loaders
 *   may pick an alternate file with `selectFile`.
 *
 * Imports only `@toyart/core` (three-free, D9). The binding API contract is
 * docs/architecture/m04-runtime-api.md §3 and §10 (audio: m14-runtime-api.md §4).
 *
 * @module
 */

export type { AssetId, AssetType } from "./src/asset_id.ts";
export {
  asset,
  ASSET_EXTENSIONS,
  ASSET_ID_PATTERN,
  ASSET_ID_PREFIX,
  ASSET_TYPES,
  assetIdFromFile,
  assetTypeOf,
  isAssetId,
} from "./src/asset_id.ts";
export { checkSupportedFile, UNSUPPORTED_FORMATS } from "./src/unsupported_formats.ts";
export type { DocumentEnvelope } from "./src/documents/envelope.ts";
export { readEnvelope } from "./src/documents/envelope.ts";
export type {
  DocumentFormat,
  DocumentMigration,
  DocumentSchemaContext,
  DocumentValidationContext,
} from "./src/documents/document_format.ts";
export { defineDocumentFormat } from "./src/documents/document_format.ts";
export type { DocumentFormatRegistry } from "./src/documents/format_registry.ts";
export type { NormalizeOptions } from "./src/documents/normalize.ts";
export { normalizeDocumentValue } from "./src/documents/normalize.ts";
export type { DocumentLimits } from "./src/documents/document_limits.ts";
export { DEFAULT_DOCUMENT_LIMITS } from "./src/documents/document_limits.ts";
export { compareDocumentKeys, formatDocument } from "./src/documents/canonical_json.ts";
export { decodeDocumentBinary, encodeDocumentBinary } from "./src/documents/binary_document.ts";
export type { MigrationResult } from "./src/documents/migrate_document.ts";
export { migrateDocument } from "./src/documents/migrate_document.ts";
export { loadDocument } from "./src/documents/load_document.ts";
export type {
  AssetManifestDocument,
  AssetManifestEntry,
  AudioAlternate,
  AudioImportBlock,
  AudioImportBus,
  AudioImportSettings,
  AudioMeta,
  AudioMime,
  MeshImportSettings,
  MeshMeta,
  TextureImportSettings,
  TextureMeta,
} from "./src/manifest/manifest_format.ts";
export {
  assetManifestFormat,
  assetManifestV1ToV2,
  assetManifestV2ToV3,
  assetManifestV3ToV4,
  assetManifestV4ToV5,
  MANIFEST_FILE_PATTERN,
} from "./src/manifest/manifest_format.ts";
export {
  AUDIO_IMPORT_KEYS,
  AUDIO_MIMES,
  audioImportSettingsProblems,
} from "./src/manifest/audio_settings.ts";
export type { AssetManifestView } from "./src/manifest/manifest_view.ts";
export type { AssetSidecarDocument } from "./src/manifest/sidecar_format.ts";
export { assetSidecarFormat, sidecarFileOf } from "./src/manifest/sidecar_format.ts";
export type { AssetGroup, AssetHandle, AssetStatus } from "./src/registry/asset_handle.ts";
export type {
  AssetLoadContext,
  AssetLoader,
  AssetLoadResult,
} from "./src/registry/asset_loader.ts";
export type { LoadProgress } from "./src/registry/progress.ts";
export type { AssetBudgets } from "./src/registry/budgets.ts";
export { DEFAULT_ASSET_BUDGETS } from "./src/registry/budgets.ts";
export type {
  AssetChange,
  AssetOptions,
  AssetRegistry,
  AssetStats,
} from "./src/registry/asset_registry.ts";
export { createAssetRegistry } from "./src/registry/asset_registry.ts";
export type { AssetLeaseInfo, AssetRegistrySeams } from "./src/registry/registry_seams.ts";
export { assetRegistrySeams } from "./src/registry/registry_seams.ts";
export type { AssetSource } from "./src/sources/asset_source.ts";
export { httpAssetSource } from "./src/sources/asset_source.ts";
export { fileAssetSource } from "./src/sources/file_source.ts";
export type { ContentChange, ContentHotChannel } from "./src/dev/content_changes.ts";
export { connectContentChanges, CONTENT_CHANGED_EVENT } from "./src/dev/content_changes.ts";
export { createAssetsPlugin } from "./src/assets_plugin.ts";
export { assetsErrors } from "./src/assets_errors.ts";
export { assetsInfo } from "./src/package_info.ts";

// M13 §9 (AST-11): Asset bundles and the prioritized load queue.
export type {
  AssetBundle,
  AssetLoadQueueOptions,
  AssetLoadQueueRegistry,
  AssetPriority,
  BundleHandle,
  BundleProgress,
} from "./src/streaming/asset_load_queue.ts";
export {
  AssetLoadQueue,
  DEFAULT_ASSET_LOAD_CONCURRENCY,
} from "./src/streaming/asset_load_queue.ts";
