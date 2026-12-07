/**
 * The dev content state of the Vite content plugin (AST-09, M04 §10.9): the current live manifest,
 * a coalescing rescan after file events, and one {@link ContentChange} per Asset whose entry
 * changed (documents carry their new text). Independent of Vite, so it is unit-tested directly.
 *
 * Deno/Vite side only.
 *
 * @module
 */

import type { AssetId } from "../src/asset_id.ts";
import { contentHash } from "../src/content_hash.ts";
import type { ContentChange } from "../src/dev/content_changes.ts";
import type { AssetManifestDocument } from "../src/manifest/manifest_format.ts";
import { diffManifests } from "../src/registry/manifest_changes.ts";
import { isDocumentCandidate, isIgnoredChange, joinPath, MANIFEST_FILE } from "./content_paths.ts";
import { absentReferences } from "./absent_references.ts";
import { mergeLiveManifest, readCommittedManifest, scanLiveDocuments } from "./live_manifest.ts";

/** Milliseconds file events are coalesced before one rescan (one atomic save may fire twice). */
export const RESCAN_DELAY_MS = 20;

/** The live content of one content root. */
export interface LiveContent {
  /** The current live manifest (after the first `refresh`). */
  manifest(): AssetManifestDocument;
  /** True when `file` (content-relative) is listed by the live manifest (and so may be served). */
  serves(file: string): boolean;
  /** Rescan now; returns the changes since the previous scan (and reports them to `onChanges`). */
  refresh(): Promise<readonly ContentChange[]>;
  /** A file event (content-relative path): schedules one coalesced rescan. Ignored files do nothing. */
  fileChanged(file: string): void;
  /** Receives the changes of every scheduled rescan. */
  onChanges: (changes: readonly ContentChange[]) => void;
  /** Receives rescan failures and warnings. */
  onWarning: (message: string) => void;
}

/** Live content over the absolute content root `rootDir`. */
export function createLiveContent(rootDir: string): LiveContent {
  let current: AssetManifestDocument = {
    type: "assetManifest",
    formatVersion: 4,
    importer: 0,
    assets: {},
  };
  let files = new Set<string>();
  const knownIds = new Map<string, AssetId>();
  const binaryHashes = new Map<string, { hash: string; size: number }>();
  const changedBinaries = new Set<string>();
  /** "file id" pairs already warned about (TAE7001), so each warns once until fixed. */
  let warnedAbsent = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<readonly ContentChange[]> = Promise.resolve([]);

  /** Re-hash binary files that changed on disk since the last scan. */
  const hashBinaries = async (): Promise<void> => {
    for (const file of changedBinaries) {
      try {
        const bytes = await Deno.readFile(joinPath(rootDir, file));
        binaryHashes.set(file, { hash: await contentHash(bytes), size: bytes.byteLength });
      } catch {
        binaryHashes.delete(file);
      }
    }
    changedBinaries.clear();
  };

  const scan = async (): Promise<readonly ContentChange[]> => {
    const skipped: string[] = [];
    const committed = await readCommittedManifest(rootDir);
    for (const [id, entry] of Object.entries(committed.assets ?? {})) {
      if (!knownIds.has(entry.file)) knownIds.set(entry.file, id);
    }
    await hashBinaries();
    const scanned = await scanLiveDocuments(rootDir, knownIds, skipped);
    for (const file of skipped) {
      live.onWarning(
        `content file "${file}" skipped: use lower-case names (a-z, 0-9, ".", "_", "-")`,
      );
    }
    const next = mergeLiveManifest(committed, scanned, binaryHashes);
    const absent = new Set<string>();
    for (const reference of absentReferences(next)) {
      const key = `${reference.file} ${reference.id}`;
      absent.add(key);
      if (!warnedAbsent.has(key)) live.onWarning(reference.message);
    }
    warnedAbsent = absent;
    const changes = diffManifests(current, next).map((change): ContentChange => {
      const entry = change.entry ?? change.previous;
      const document = scanned.find((item) => item.id === change.id);
      return {
        id: change.id,
        file: entry?.file ?? "",
        hash: entry?.hash ?? "",
        ...(change.kind !== "removed" && document !== undefined ? { text: document.text } : {}),
        ...(change.kind === "removed" ? { removed: true } : {}),
      };
    });
    current = next;
    files = new Set(Object.values(next.assets).map((entry) => entry.file));
    for (const document of scanned) knownIds.set(document.file, document.id);
    return changes;
  };

  const live: LiveContent = {
    manifest: () => current,
    serves: (file) => files.has(file),
    refresh() {
      running = running.then(scan, scan);
      return running;
    },
    fileChanged(file) {
      if (isIgnoredChange(file)) return;
      if (file !== MANIFEST_FILE && !isDocumentCandidate(file)) changedBinaries.add(file);
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        live.refresh().then(
          (changes) => {
            if (changes.length > 0) live.onChanges(changes);
          },
          (error) => live.onWarning(`content rescan failed: ${String(error)}`),
        );
      }, RESCAN_DELAY_MS);
    },
    onChanges: () => {},
    onWarning: () => {},
  };
  return live;
}
