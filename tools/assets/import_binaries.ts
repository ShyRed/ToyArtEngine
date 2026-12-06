/**
 * The per-type import of binary sources for one Project run (M04 §11.2, M14 §4.3, M15 §8.1):
 * meshes and textures (re-encoded, or reused from the previous manifest), audio (every encoding
 * copied) and MIDI (a header-checked copy). Each importer plans its writes on the run state and
 * returns the Asset's manifest entry, or null after recording an error.
 *
 * @module
 */

import type {
  AssetManifestDocument,
  AssetManifestEntry,
  AudioImportBlock,
  MeshImportSettings,
  TextureImportSettings,
} from "@toyart/assets";
import type { ToyArtError } from "@toyart/core";
import { bytesEqual, IMPORTED_DIR, readFileOrNull, sha256 } from "./content_files.ts";
import { meshFindingWarnings } from "./classify_content.ts";
import { type AudioSourceGroup, importAudio } from "./import_audio.ts";
import { importMesh, resolveMeshSettings } from "./import_mesh.ts";
import { importMidi } from "./import_midi.ts";
import { importTexture, resolveTextureSettings } from "./import_texture.ts";
import { reusableEntry } from "./manifest_writer.ts";
import type { SidecarAssignment } from "./sidecars.ts";

/** One planned file write (or removal when `bytes` is null). */
export interface FileChange {
  readonly file: string;
  readonly bytes: Uint8Array | null;
}

/** Mutable state of one import run, shared by the per-type importers. */
export interface ImportRunState {
  /** The Content Folder. */
  readonly root: URL;
  /** `check`: write nothing, re-encode in memory to report every change. */
  readonly options: { readonly check: boolean };
  /** Planned writes and removals, applied only when the run has no errors. */
  readonly changes: FileChange[];
  readonly warnings: ToyArtError[];
  readonly errors: ToyArtError[];
}

/** Records a write when the bytes differ from the file on disk. */
export async function planWrite(
  state: ImportRunState,
  file: string,
  bytes: Uint8Array,
): Promise<void> {
  const current = await readFileOrNull(new URL(file, state.root));
  if (current === null || !bytesEqual(current, bytes)) state.changes.push({ file, bytes });
}

/** Imports (or reuses) one binary source; returns its manifest entry or null on error. */
export async function importBinary(
  state: ImportRunState,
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
export async function importAudioAsset(
  state: ImportRunState,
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
export async function importMidiAsset(
  state: ImportRunState,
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
