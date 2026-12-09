/**
 * `deno task art:sheet` (QA-22, M21 contract §17.3): the Art Review sheet, a labelled contact
 * sheet of every Look Target at each Quality (frozen render time), the Toy Figure crowd, the
 * demo's Levels at each Quality, the default Screens (title, pause, settings), the editor shell
 * (F1 on `lookVillage`) and every `--url` page at each Quality, captured at 960 × 540.
 *
 * 1. Parse the arguments (`art_sheet_args.ts`); plan the subjects (`art_sheet_subjects.ts`). A
 *    subject whose Level does not exist yet is drawn as "missing" (TAE9724 with `--strict`).
 * 2. Build the sandbox, the demo and the examples app with automation (like `deno task visual`)
 *    and serve them with `vite preview` (the `serve_and_test.ts` helpers, ports 4173–4175).
 * 3. Capture every subject in one browser (`apps/sandbox/e2e/art_sheet_capture.ts`).
 * 4. Write `<out>/art-sheet.png` (rows per subject, columns per Quality, label strips drawn with
 *    `bitmap_font.ts`), `<out>/art-sheet.json` (the cell index: subject, Quality, renderer,
 *    adapter, backend, file, capture time, load report; and the missing subjects) and every cell
 *    as `<out>/cells/<subject>-<quality>.png`.
 * 5. Exit 1 when a subject failed (TAE9724 names it and its page errors); the sheet is still
 *    written, with the failed cells drawn as "failed".
 *
 * `--subjects` captures a partial sheet (only the apps those subjects need are built and served);
 * `--merge <dir>` skips steps 2 and 3 and composes the partial sheets in the subfolders of `<dir>`
 * (`art_sheet_merge.ts`); a subject no partial sheet captured is drawn as "failed".
 *
 * @module
 */

import { toolchainErrors } from "../toolchain/toolchain_errors.ts";
import { writePng } from "../visual/png_encode.ts";
import {
  buildApps,
  SERVED_APPS,
  startPreview,
  stopServer,
  waitForServer,
} from "../../apps/sandbox/e2e/serve_and_test.ts";
import {
  type CapturedCell,
  captureSubject,
  launchSheetBrowser,
  type SheetBrowser,
} from "../../apps/sandbox/e2e/art_sheet_capture.ts";
import {
  levelAvailable,
  LOOK_LEVELS,
  TOY_FIGURE_CROWD,
} from "../../apps/sandbox/e2e/look_levels.ts";
import { type ArtSheetArgs, parseArtSheetArgs } from "./art_sheet_args.ts";
import { readPartialSheets, type SheetIndexCell } from "./art_sheet_merge.ts";
import {
  appsFor,
  cellFileName,
  EDITOR_SHEET_LEVEL,
  type PlannedSubject,
  planSubjects,
  selectSubjects,
  sheetPlanOf,
} from "./art_sheet_subjects.ts";
import { composeSheet } from "./sheet_image.ts";
import { layoutSheet } from "./sheet_layout.ts";

/** Size of a cell on the sheet (half the capture), px. */
export const SHEET_CELL = { width: 480, height: 270 } as const;

const REPO_ROOT = new URL("../../", import.meta.url);

/** The output folder as a URL (a relative `--out` is relative to the repository root). */
function outDir(out: string): URL {
  const withSlash = out.endsWith("/") ? out : `${out}/`;
  if (/^[a-zA-Z]:[\\/]/.test(out) || out.startsWith("/")) {
    return new URL(`file:///${withSlash.replace(/\\/g, "/").replace(/^\//, "")}`);
  }
  return new URL(withSlash, REPO_ROOT);
}

/** The Levels the subjects may need (Look Targets, the crowd, the editor's) that exist. */
async function availableLevels(): Promise<Set<string>> {
  const names = new Set([
    ...LOOK_LEVELS.map((level) => level.name),
    TOY_FIGURE_CROWD.name,
    EDITOR_SHEET_LEVEL,
  ]);
  const found = new Set<string>();
  for (const name of names) if (await levelAvailable(name)) found.add(name);
  return found;
}

/** `http://localhost:<port>` of a served app. */
function originOf(name: "sandbox" | "demo" | "examples"): string {
  return `http://localhost:${SERVED_APPS.find((app) => app.name === name)!.port}`;
}

/** Step 3: every capturable subject; failures collected, not thrown. */
async function captureAll(
  sheet: SheetBrowser,
  subjects: readonly PlannedSubject[],
  args: ArtSheetArgs,
): Promise<{ cells: CapturedCell[]; failures: Map<string, Error> }> {
  const origins = {
    sandbox: originOf("sandbox"),
    demo: originOf("demo"),
    examples: originOf("examples"),
  };
  const cells: CapturedCell[] = [];
  const failures = new Map<string, Error>();
  for (const subject of subjects) {
    if (subject.missing !== undefined) {
      console.log(subject.missing);
      continue;
    }
    const started = performance.now();
    try {
      cells.push(...await captureSubject(sheet, origins, subject, args.qualities));
      console.log(`art:sheet ${subject.subject}: ${Math.round(performance.now() - started)} ms`);
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error));
      failures.set(subject.kind === "screen" ? "screen" : subject.subject, failure);
      console.error(failure.message);
    }
  }
  return { cells, failures };
}

/** Step 4: the sheet, the cells and the index. */
async function writeSheet(
  out: URL,
  args: ArtSheetArgs,
  renderer: string,
  subjects: readonly PlannedSubject[],
  cells: readonly CapturedCell[],
  failures: ReadonlyMap<string, Error>,
): Promise<void> {
  await Deno.mkdir(new URL("cells/", out), { recursive: true });
  const byKey = new Map(cells.map((cell) => [`${cell.subject}|${cell.quality}`, cell]));
  const layout = layoutSheet(
    sheetPlanOf(subjects, args.qualities),
    SHEET_CELL.width,
    SHEET_CELL.height,
  );
  const sheet = composeSheet(layout, (rect) => {
    const cell = byKey.get(`${rect.subject}|${rect.quality}`);
    if (cell !== undefined) return cell.image;
    const subject = subjects.find((s) => s.subject === rect.subject);
    if (subject?.missing !== undefined) return { reason: "missing" };
    return { reason: "failed" };
  });
  await writePng(new URL("art-sheet.png", out), sheet);
  const index: SheetIndexCell[] = [];
  for (const cell of cells) {
    const file = cellFileName(cell);
    await writePng(new URL(file, out), cell.image);
    index.push({
      subject: cell.subject,
      quality: cell.quality,
      renderer,
      adapter: cell.adapter,
      backend: cell.backend,
      file,
      capturedAt: cell.capturedAt,
      loadReport: cell.loadReport,
    });
  }
  const json = {
    format: "toyart-art-sheet",
    version: 1,
    renderer,
    qualities: args.qualities,
    sheet: "art-sheet.png",
    cells: index,
    missing: subjects.filter((s) => s.missing !== undefined).map((s) => ({
      subject: s.subject,
      note: s.missing,
    })),
    failed: [...failures].map(([subject, error]) => ({ subject, message: error.message })),
  };
  await Deno.writeTextFile(new URL("art-sheet.json", out), `${JSON.stringify(json, null, 2)}\n`);
}

/** Steps 1 to 5; returns the exit code. */
async function main(argv: readonly string[]): Promise<number> {
  const args = parseArtSheetArgs(argv);
  const available = await availableLevels();
  const planned = planSubjects(args, (level) => available.has(level));
  if (args.merge !== null) {
    const merged = await readPartialSheets(outDir(args.merge));
    const out = outDir(args.out);
    await writeSheet(out, args, merged.renderer, planned, merged.cells, merged.failures);
    console.log(`art:sheet: merged ${merged.cells.length} cells into ${out.pathname}`);
    const captured = new Set(merged.cells.map((cell) => cell.subject));
    const absent = planned.filter((s) => s.missing === undefined && !captured.has(s.subject));
    for (const subject of absent) {
      console.error(`art:sheet: no partial sheet has ${subject.subject}`);
    }
    return merged.failures.size === 0 && absent.length === 0 ? 0 : 1;
  }
  const subjects = selectSubjects(planned, args.subjects);
  const missing = subjects.filter((subject) => subject.missing !== undefined);
  if (args.strict && missing.length > 0) {
    for (const subject of missing) {
      console.error(
        toolchainErrors.artSheetCaptureFailed({
          subject: subject.subject,
          errors: [subject.missing!],
        })
          .message,
      );
    }
    return 1;
  }
  const needed = appsFor(subjects);
  const served = SERVED_APPS.filter((app) => needed.includes(app.name));
  for (const app of served) {
    const buildCode = await buildApps(app.name);
    if (buildCode !== 0) {
      console.error(`art:sheet: the ${app.name} build failed (code ${buildCode})`);
      return buildCode;
    }
  }
  const servers = served.map((app) => ({ app, server: startPreview(app) }));
  try {
    for (const { app, server } of servers) await waitForServer(app, server);
    const sheet = await launchSheetBrowser(args.renderer);
    let result: Awaited<ReturnType<typeof captureAll>>;
    try {
      console.log(`art:sheet: ${sheet.renderer}, ${args.qualities.join(", ")}`);
      result = await captureAll(sheet, subjects, args);
    } finally {
      await sheet.browser.close();
    }
    const out = outDir(args.out);
    await writeSheet(out, args, sheet.renderer, subjects, result.cells, result.failures);
    console.log(`art:sheet: wrote ${new URL("art-sheet.png", out).pathname}`);
    return result.failures.size === 0 ? 0 : 1;
  } finally {
    for (const { server } of servers) await stopServer(server);
  }
}

if (import.meta.main) {
  try {
    Deno.exit(await main(Deno.args));
  } catch (error) {
    console.error(`art:sheet: ${error instanceof Error ? error.message : error}`);
    Deno.exit(1);
  }
}
