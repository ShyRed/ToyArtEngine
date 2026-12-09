/**
 * `deno task art:sheet --merge <dir>` (M21 contract §17.3, §20.2): CI captures the Art Review
 * sheet in several jobs, a few subjects each (`--subjects`), because the cold Look Target opens
 * alone take longer than one 10-minute job. Each job uploads a partial sheet (`art-sheet.json` and
 * `cells/`); the merge job downloads them into the subfolders of `<dir>` and composes the one
 * `art-sheet.png` the owner reviews.
 *
 * {@link mergePartialIndexes} is pure; {@link readPartialSheets} reads the folders.
 *
 * @module
 */

import { readPng } from "../visual/png_decode.ts";
import type { CapturedCell } from "../../apps/sandbox/e2e/art_sheet_capture.ts";

/** One cell entry of `art-sheet.json`. */
export interface SheetIndexCell {
  readonly subject: string;
  readonly quality: string;
  readonly renderer: string;
  readonly adapter: string;
  readonly backend: string;
  /** The cell's PNG, relative to the sheet's folder (`cells/<subject>-<quality>.png`). */
  readonly file: string;
  readonly capturedAt: string;
  readonly loadReport: unknown;
}

/** The parts of a (partial) `art-sheet.json` the merge reads. */
export interface PartialSheetIndex {
  readonly format: string;
  readonly renderer: string;
  readonly cells: readonly SheetIndexCell[];
  readonly failed: readonly { readonly subject: string; readonly message: string }[];
}

/** A partial sheet and the folder it was read from. */
export interface PartialSheet {
  readonly dir: string;
  readonly index: PartialSheetIndex;
}

/** The merged index: every cell with the folder of its PNG, the failures, the renderer(s). */
export interface MergedSheetIndex {
  readonly renderer: string;
  readonly cells: readonly (SheetIndexCell & { readonly dir: string })[];
  readonly failed: ReadonlyMap<string, string>;
}

/**
 * Merges partial sheets: the union of their cells and failures. Throws on a sheet that is not an
 * Art Review sheet and on a cell (subject and Quality) that two partial sheets both captured.
 */
export function mergePartialIndexes(parts: readonly PartialSheet[]): MergedSheetIndex {
  const cells: (SheetIndexCell & { dir: string })[] = [];
  const seen = new Map<string, string>();
  const failed = new Map<string, string>();
  const renderers = new Set<string>();
  for (const { dir, index } of parts) {
    if (index.format !== "toyart-art-sheet") {
      throw new Error(`${dir}: not an Art Review sheet (format ${index.format})`);
    }
    renderers.add(index.renderer);
    for (const cell of index.cells) {
      const key = `${cell.subject} at ${cell.quality}`;
      const other = seen.get(key);
      if (other !== undefined) throw new Error(`${key} is in both ${other} and ${dir}`);
      seen.set(key, dir);
      cells.push({ ...cell, dir });
    }
    for (const failure of index.failed) failed.set(failure.subject, failure.message);
  }
  return { renderer: [...renderers].sort().join("+"), cells, failed };
}

/**
 * Reads every subfolder of `dir` that holds an `art-sheet.json` and merges them: the cells with
 * their decoded PNGs, the failures as errors and the renderer. Throws when there is none.
 */
export async function readPartialSheets(dir: URL): Promise<{
  readonly renderer: string;
  readonly cells: CapturedCell[];
  readonly failures: Map<string, Error>;
}> {
  const parts: PartialSheet[] = [];
  const names: string[] = [];
  for await (const entry of Deno.readDir(dir)) if (entry.isDirectory) names.push(entry.name);
  for (const name of names.sort()) {
    const folder = new URL(`${name}/`, dir);
    let text: string;
    try {
      text = await Deno.readTextFile(new URL("art-sheet.json", folder));
    } catch (error) {
      if (error instanceof Deno.errors.NotFound) continue;
      throw error;
    }
    parts.push({ dir: folder.href, index: JSON.parse(text) as PartialSheetIndex });
  }
  if (parts.length === 0) throw new Error(`--merge: no art-sheet.json under ${dir.pathname}`);
  const merged = mergePartialIndexes(parts);
  const cells: CapturedCell[] = [];
  for (const cell of merged.cells) {
    cells.push({
      subject: cell.subject,
      quality: cell.quality,
      image: await readPng(new URL(cell.file, cell.dir)),
      backend: cell.backend,
      adapter: cell.adapter,
      capturedAt: cell.capturedAt,
      loadReport: cell.loadReport,
    });
  }
  const failures = new Map(
    [...merged.failed].map(([subject, message]) => [subject, new Error(message)]),
  );
  return { renderer: merged.renderer, cells, failures };
}
