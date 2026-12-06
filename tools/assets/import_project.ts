/**
 * The import of one Project content folder (M04 §11.2, M14 §4.3, M15 §8.1): scan, sidecars, skip
 * unchanged, meshes, textures, audio, MIDI, documents, manifest, hashes. With `check` nothing is written: every Asset is re-encoded
 * in memory and every file that would change is reported (TAE7105).
 *
 * @module
 */

import {
  type AssetManifestDocument,
  type AssetManifestEntry,
  assetManifestFormat,
  assetsErrors,
  type AudioImportBlock,
  loadDocument,
  type MeshImportSettings,
  type TextureImportSettings,
} from "@toyart/assets";
import type { ToyArtError } from "@toyart/core";
import {
  bytesEqual,
  IMPORTED_DIR,
  MANIFEST_FILE,
  readFileOrNull,
  relativeUrlPath,
  scanContent,
  scanImported,
  sha256,
  writeFileWithParents,
} from "./content_files.ts";
import { classifyContent, meshFindingWarnings } from "./classify_content.ts";
import {
  audioSidecarCandidates,
  type AudioSourceGroup,
  groupAudioSources,
  importAudio,
} from "./import_audio.ts";
import { type DocumentSource, importDocuments } from "./import_documents.ts";
import { importMesh, resolveMeshSettings } from "./import_mesh.ts";
import { importMidi } from "./import_midi.ts";
import { importTexture, resolveTextureSettings } from "./import_texture.ts";
import { buildManifest, manifestText, parseManifest, reusableEntry } from "./manifest_writer.ts";
import type { FoundProject } from "./projects.ts";
import { type BinarySource, planSidecars, type SidecarAssignment } from "./sidecars.ts";

/** Options of one project import. */
export interface ProjectImportOptions {
  /** `--check`: write nothing, report every change. */
  readonly check: boolean;
  /** `--migrate`: rewrite documents to the current versions (document step). */
  readonly migrate: boolean;
  /** Folder holding `schemas/` for the `$schema` of manifests and sidecars; null = no `$schema`. */
  readonly schemasRoot: URL | null;
}

/** The outcome of one project import. */
export interface ProjectImportReport {
  readonly project: string;
  /** Content-relative files written (or, with `check`, that would change). */
  readonly changed: readonly string[];
  readonly warnings: readonly ToyArtError[];
  readonly errors: readonly ToyArtError[];
  /** The manifest the import wrote (or would write). */
  readonly manifest: AssetManifestDocument;
}

/** One planned file write (or removal when `bytes` is null). */
interface FileChange {
  readonly file: string;
  readonly bytes: Uint8Array | null;
}

/** Mutable state of one run. */
interface RunState {
  readonly root: URL;
  readonly options: ProjectImportOptions;
  readonly changes: FileChange[];
  readonly warnings: ToyArtError[];
  readonly errors: ToyArtError[];
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Records a write when the bytes differ from the file on disk. */
async function planWrite(state: RunState, file: string, bytes: Uint8Array): Promise<void> {
  const current = await readFileOrNull(new URL(file, state.root));
  if (current === null || !bytesEqual(current, bytes)) state.changes.push({ file, bytes });
}

/** `$schema` for a file at `file` (content-relative) pointing at `schemas/<name>`. */
function schemaFor(state: RunState, file: string, name: string): string | null {
  if (state.options.schemasRoot === null) return null;
  return relativeUrlPath(
    new URL(".", new URL(file, state.root)),
    new URL(`schemas/${name}`, state.options.schemasRoot),
  );
}

/** Imports (or reuses) one binary source; returns its manifest entry or null on error. */
async function importBinary(
  state: RunState,
  assignment: SidecarAssignment,
  bytes: Uint8Array,
  previous: AssetManifestDocument | null,
): Promise<AssetManifestEntry | null> {
  const { source, sidecar } = assignment;
  const id = sidecar.asset;
  const settings: MeshImportSettings | TextureImportSettings = source.type === "mesh"
    ? resolveMeshSettings(sidecar.import as Partial<MeshImportSettings> | undefined)
    : resolveTextureSettings(sidecar.import as Partial<TextureImportSettings> | undefined);
  const aliases = sidecar.aliases === undefined ? {} : { aliases: [...sidecar.aliases] };
  if (!state.options.check && previous !== null) {
    const entry = previous.assets[id];
    const output = entry === undefined
      ? null
      : await readFileOrNull(new URL(entry.file, state.root));
    const reused = reusableEntry({
      previous,
      id,
      sourceHash: source.hash,
      importSettings: settings,
      outputHash: output === null ? null : await sha256(output),
    });
    if (reused !== null && reused.source?.file === source.file) {
      // Encode-derived fields come from the previous entry; aliases only from the current sidecar.
      const { aliases: _previousAliases, ...encoded } = reused;
      return { ...encoded, ...aliases };
    }
  }
  try {
    const result = source.type === "mesh"
      ? await importMesh(bytes, source.file, settings as MeshImportSettings)
      : await importTexture(bytes, source.file, settings as TextureImportSettings);
    const extension = "extension" in result ? result.extension : ".glb";
    const file = `${IMPORTED_DIR}/${id}${extension}`;
    await planWrite(state, file, result.bytes);
    state.warnings.push(...result.warnings);
    if ("findings" in result) {
      state.warnings.push(...meshFindingWarnings(source.file, result.findings));
    }
    return {
      type: source.type,
      file,
      hash: await sha256(result.bytes),
      size: result.bytes.length,
      deps: [],
      ...aliases,
      import: settings,
      source: { file: source.file, hash: source.hash },
      meta: result.meta,
    };
  } catch (error) {
    state.errors.push(error as ToyArtError);
    return null;
  }
}

/** Imports one audio Asset (copies every encoding, M14 §4.3); returns its entry or null on error. */
async function importAudioAsset(
  state: RunState,
  assignment: SidecarAssignment,
  group: AudioSourceGroup,
  bytesOf: ReadonlyMap<string, Uint8Array>,
): Promise<AssetManifestEntry | null> {
  const { sidecar } = assignment;
  const result = await importAudio({
    id: sidecar.asset,
    group,
    bytesOf,
    settings: (sidecar.import as Partial<AudioImportBlock> | undefined)?.audio,
  });
  state.warnings.push(...result.warnings);
  state.errors.push(...result.errors);
  for (const write of result.writes) await planWrite(state, write.file, write.bytes);
  if (result.entry === null) return null;
  return sidecar.aliases === undefined
    ? result.entry
    : { ...result.entry, aliases: [...sidecar.aliases] };
}

/** Imports one MIDI Asset (a header-checked copy, M15 §8.1); returns its entry or null on error. */
async function importMidiAsset(
  state: RunState,
  assignment: SidecarAssignment,
  bytes: Uint8Array,
): Promise<AssetManifestEntry | null> {
  const { sidecar, source } = assignment;
  const result = await importMidi({ id: sidecar.asset, file: source.file, bytes });
  state.errors.push(...result.errors);
  for (const write of result.writes) await planWrite(state, write.file, write.bytes);
  if (result.entry === null) return null;
  return sidecar.aliases === undefined
    ? result.entry
    : { ...result.entry, aliases: [...sidecar.aliases] };
}

/** Reads the previous manifest, or null when there is none (an invalid one is an error). */
async function readPreviousManifest(state: RunState): Promise<AssetManifestDocument | null> {
  const bytes = await readFileOrNull(new URL(MANIFEST_FILE, state.root));
  if (bytes === null) return null;
  try {
    return parseManifest(MANIFEST_FILE, decoder.decode(bytes));
  } catch (error) {
    state.errors.push(error as ToyArtError);
    return null;
  }
}

/** Runs §11.2 for one project. Writes only when `options.check` is false and nothing failed. */
export async function importProject(
  project: FoundProject,
  options: ProjectImportOptions,
): Promise<ProjectImportReport> {
  const state: RunState = {
    root: project.contentRoot,
    options,
    changes: [],
    warnings: [],
    errors: [],
  };
  const { binaries, sidecars, documents } = classifyContent(
    await scanContent(state.root),
    state.errors,
    state.warnings,
  );
  const previous = await readPreviousManifest(state);
  const bytesOf = new Map<string, Uint8Array>();
  const sources: BinarySource[] = [];
  for (const { file, type } of binaries) {
    const bytes = await Deno.readFile(new URL(file, state.root));
    bytesOf.set(file, bytes);
    if (type !== "audio") sources.push({ file, type, hash: await sha256(bytes) });
  }
  // Audio sources with the same folder and stem are one Asset, named after its first file.
  const audioGroups = new Map<string, AudioSourceGroup>();
  const audioFiles = binaries.filter((binary) => binary.type === "audio").map(({ file }) => file);
  for (const group of groupAudioSources(audioFiles)) {
    const file = group.files[0];
    audioGroups.set(file, group);
    sources.push({
      file,
      type: "audio",
      hash: await sha256(bytesOf.get(file)!),
      sidecarCandidates: audioSidecarCandidates(group),
    });
  }
  const sidecarFiles = await Promise.all(sidecars.map(async (file) => ({
    file,
    text: decoder.decode(await Deno.readFile(new URL(file, state.root))),
  })));
  const plan = planSidecars({
    sources,
    sidecars: sidecarFiles,
    previousManifest: previous,
    schemaPath: (file) => schemaFor(state, file, "asset-sidecar.schema.json"),
  });
  state.errors.push(...plan.errors);
  for (const create of plan.creates) {
    state.changes.push({ file: create.file, bytes: encoder.encode(create.text) });
  }
  for (const rewrite of plan.rewrites) {
    state.changes.push({ file: rewrite.file, bytes: encoder.encode(rewrite.text) });
  }
  for (const rename of plan.renames) {
    state.changes.push({ file: rename.from, bytes: null }, {
      file: rename.to,
      bytes: encoder.encode(rename.text),
    });
  }
  const entries: Record<string, AssetManifestEntry> = {};
  for (const assignment of plan.assignments) {
    const group = audioGroups.get(assignment.source.file);
    const bytes = bytesOf.get(assignment.source.file)!;
    const entry = group !== undefined
      ? await importAudioAsset(state, assignment, group, bytesOf)
      : assignment.source.type === "midi"
      ? await importMidiAsset(state, assignment, bytes)
      : await importBinary(state, assignment, bytes, previous);
    if (entry !== null) entries[assignment.sidecar.asset] = entry;
  }
  const documentSources: DocumentSource[] = await Promise.all(documents.map(async (file) => ({
    file,
    text: decoder.decode(await Deno.readFile(new URL(file, state.root))),
  })));
  const documentResult = await importDocuments({
    project: project.definition,
    documents: documentSources,
    binaryEntries: entries,
    migrate: options.migrate,
    check: options.check,
  });
  state.warnings.push(...documentResult.warnings);
  state.errors.push(...documentResult.errors);
  for (const rewrite of documentResult.rewrites) {
    state.changes.push({ file: rewrite.file, bytes: encoder.encode(rewrite.text) });
  }
  for (const [id, entry] of Object.entries(documentResult.entries)) {
    if (Object.hasOwn(entries, id)) {
      state.errors.push(
        assetsErrors.duplicateAssetIdInImport({
          id,
          files: [entries[id].source?.file ?? entries[id].file, entry.file],
        }),
      );
    } else entries[id] = entry;
  }
  const manifest = buildManifest(
    entries,
    schemaFor(state, MANIFEST_FILE, "asset-manifest.schema.json"),
  );
  const text = manifestText(manifest);
  // The manifest must load again (next import, runtime registry): its problems are import errors.
  try {
    loadDocument(assetManifestFormat, JSON.parse(text), { registry: null, file: MANIFEST_FILE });
  } catch (error) {
    state.errors.push(error as ToyArtError);
  }
  await planWrite(state, MANIFEST_FILE, encoder.encode(text));
  const listed = new Set(
    Object.values(manifest.assets).flatMap((entry) => [
      entry.file,
      ...(entry.alternates ?? []).map((alternate) => alternate.file),
    ]),
  );
  for (const file of await scanImported(state.root)) {
    if (!listed.has(file)) state.changes.push({ file, bytes: null });
  }
  if (!options.check && state.errors.length === 0) {
    for (const change of state.changes) {
      const url = new URL(change.file, state.root);
      if (change.bytes === null) await Deno.remove(url);
      else await writeFileWithParents(url, change.bytes);
    }
  }
  return {
    project: project.definition.name,
    changed: state.changes.map((change) => change.file),
    warnings: state.warnings,
    errors: state.errors,
    manifest,
  };
}
