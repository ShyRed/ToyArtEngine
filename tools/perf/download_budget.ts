/**
 * The showcase download budget (PERF-13, M22 contract §18, ADR 0141): the **First Playable Set** of
 * a production build, the same-origin resources a real load fetched before its first playable
 * Frame plus the document, measured as gzip bytes of the build's `dist/` files.
 *
 * - The paths come from the page: `__toyart.loadReport().resources` (see
 *   `packages/engine/src/automation/page_load_report.ts`).
 * - {@link measureFirstPlayableSet} maps each path to its `dist/` file (`/` and a path ending in
 *   `/` to its `index.html`, the query and hash dropped), gzips it at level 9, and counts already
 *   compressed formats (WOFF2, PNG, KTX2, audio, ...) by their file bytes. A path with no file
 *   (an API call, a dev-only path) is listed under `missing` and counts nothing.
 * - {@link checkDownloadBudget} first throws TAE9732 when a missing path is a static asset
 *   ({@link isStaticAssetPath}: scripts, styles, the document, fonts, textures, audio, models,
 *   content JSON): the page and the measured `dist/` diverge (a base path, a stale build), and a
 *   total without those files would pass however large the download is. Then it throws TAE9730
 *   naming the five largest resources when the total is above
 *   `limits.download.firstPlayableGzipBytes` (3 MB).
 *
 * Checked by the demo smoke e2e (`apps/demo/e2e/demo.e2e.ts` writes `download-report.json`),
 * `template:smoke --mode run` per template, and `perf:check --download <report.json>`.
 *
 * @module
 */

import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { toolchainErrors } from "../toolchain/toolchain_errors.ts";
import { type PerfBudgets, readBudgets } from "./budgets.ts";

/** One resource of the First Playable Set. */
export interface FirstPlayableResource {
  /** Same-origin path, as the page fetched it (without query and hash). */
  readonly path: string;
  /** Gzip bytes (level 9), or the file bytes of an already compressed format. */
  readonly gzipBytes: number;
}

/** The First Playable Set of one app, measured against its `dist/`. */
export interface DownloadReport {
  readonly format: "toyart-download-report";
  readonly version: 1;
  /** The app or template the build belongs to (`demo`, `toyart-sidescroller`, ...). */
  readonly app: string;
  /** Largest first. */
  readonly resources: readonly FirstPlayableResource[];
  readonly totalGzipBytes: number;
  /** Paths the page fetched that have no file in `dist/` (counted as nothing). */
  readonly missing?: readonly string[];
}

/** How many resources TAE9730 names. */
export const LARGEST_SHOWN = 5;

/**
 * File extensions whose bytes are already compressed: gzip would not shrink them, and servers do
 * not gzip them, so they count by their file size.
 */
const COMPRESSED_EXTENSIONS: ReadonlySet<string> = new Set([
  "woff2",
  "woff",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "avif",
  "gif",
  "ktx2",
  "basis",
  "mp3",
  "ogg",
  "opus",
  "m4a",
  "aac",
  "webm",
  "mp4",
  "gz",
  "br",
  "zip",
]);

/**
 * File extensions of build output and content: a page path with one of these must have its file
 * in `dist/` (JSON only under a `content/` folder, see {@link isStaticAssetPath}).
 */
const STATIC_ASSET_EXTENSIONS: ReadonlySet<string> = new Set([
  ...COMPRESSED_EXTENSIONS,
  "js",
  "mjs",
  "cjs",
  "css",
  "html",
  "htm",
  "svg",
  "wasm",
  "glb",
  "gltf",
  "bin",
  "ttf",
  "otf",
  "wav",
  "flac",
  "mid",
  "midi",
]);

/** The lower-case extension of a path, or "" without one. */
function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

/** Whether `path` names an already compressed format (counted by file bytes). */
export function isCompressedFormat(path: string): boolean {
  return COMPRESSED_EXTENSIONS.has(extensionOf(path));
}

/**
 * Whether a page path names a static asset that a production build serves from `dist/`: the
 * document (`/`, a path ending in `/`, `.html`), scripts, styles, fonts, textures, audio, models
 * and JSON under a `content/` folder. Paths without such an extension (API calls such as
 * `/api/session`) may be missing from `dist/`; a missing static asset fails the check (TAE9732).
 */
export function isStaticAssetPath(path: string): boolean {
  const bare = path.replace(/[?#].*$/, "");
  if (bare === "" || bare.endsWith("/")) return true;
  const extension = extensionOf(bare);
  if (STATIC_ASSET_EXTENSIONS.has(extension)) return true;
  return extension === "json" && bare.split("/").includes("content");
}

/**
 * The `dist/`-relative file of a same-origin path: the query and hash dropped, percent escapes
 * decoded, `/` and a trailing `/` mapped to `index.html`; null for a path that leaves `dist/`.
 */
export function distFileOf(path: string): string | null {
  const bare = path.replace(/[?#].*$/, "");
  let decoded: string;
  try {
    decoded = decodeURIComponent(bare);
  } catch {
    return null;
  }
  const relative = (decoded.endsWith("/") ? `${decoded}index.html` : decoded).replace(/^\/+/, "");
  if (relative.split("/").some((part) => part === "..")) return null;
  return relative === "" ? "index.html" : relative;
}

/** `dist` as a directory URL (a path or a URL, with or without the trailing slash). */
function distUrl(dist: string | URL): URL {
  const url = typeof dist === "string" ? pathToFileURL(dist) : new URL(dist.href);
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url;
}

/**
 * Measures the First Playable Set: each distinct path of `paths` against `dist` (see the module
 * doc), largest first.
 */
export async function measureFirstPlayableSet(
  dist: string | URL,
  paths: readonly string[],
  app: string,
): Promise<DownloadReport> {
  const root = distUrl(dist);
  const byFile = new Map<string, string>();
  const missing: string[] = [];
  for (const path of paths) {
    const file = distFileOf(path);
    if (file === null) {
      missing.push(path);
      continue;
    }
    if (!byFile.has(file)) byFile.set(file, path.replace(/[?#].*$/, ""));
  }
  const resources: FirstPlayableResource[] = [];
  for (const [file, path] of byFile) {
    let bytes: Uint8Array;
    try {
      bytes = await Deno.readFile(new URL(file, root));
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound || error instanceof Deno.errors.IsADirectory)) {
        throw error;
      }
      missing.push(path);
      continue;
    }
    const gzipBytes = isCompressedFormat(file) ? bytes.byteLength : gzipSync(bytes, { level: 9 })
      .byteLength;
    resources.push({ path, gzipBytes });
  }
  resources.sort((a, b) => b.gzipBytes - a.gzipBytes || a.path.localeCompare(b.path));
  const totalGzipBytes = resources.reduce((sum, resource) => sum + resource.gzipBytes, 0);
  return {
    format: "toyart-download-report",
    version: 1,
    app,
    resources,
    totalGzipBytes,
    ...(missing.length === 0 ? {} : { missing: [...new Set(missing)].sort() }),
  };
}

/** One printable line per resource and the total (for logs and `perf:check --download`). */
export function describeDownloadReport(
  report: DownloadReport,
  limitBytes: number,
): string {
  const lines = report.resources.map((resource) => `- ${resource.path}: ${resource.gzipBytes}`);
  const missing = (report.missing ?? []).map((path) =>
    `- ${path}: no file in dist (${
      isStaticAssetPath(path) ? "a static asset: fails" : "not counted"
    })`
  );
  return [
    `First Playable Set of ${report.app}: ${report.totalGzipBytes} bytes gzip ` +
    `(limit ${limitBytes}, ${report.resources.length} resources)`,
    ...lines,
    ...missing,
  ].join("\n");
}

/**
 * Throws TAE9732 when a missing path is a static asset (the measurement does not match the page),
 * then TAE9730 when the report's total is above `limits.download.firstPlayableGzipBytes`.
 */
export function checkDownloadBudget(report: DownloadReport, budgets: PerfBudgets): void {
  const missingAssets = (report.missing ?? []).filter(isStaticAssetPath);
  if (missingAssets.length > 0) {
    throw toolchainErrors.downloadMeasurementIncomplete({ app: report.app, paths: missingAssets });
  }
  const limitBytes = budgets.limits.download.firstPlayableGzipBytes;
  if (report.totalGzipBytes <= limitBytes) return;
  throw toolchainErrors.downloadBudgetExceeded({
    app: report.app,
    totalBytes: report.totalGzipBytes,
    limitBytes,
    largest: [...report.resources]
      .sort((a, b) => b.gzipBytes - a.gzipBytes)
      .slice(0, LARGEST_SHOWN)
      .map(({ path, gzipBytes }) => ({ path, bytes: gzipBytes })),
  });
}

/** Problems of a parsed download report file; empty when it is valid. */
export function downloadReportProblems(value: unknown): string[] {
  if (typeof value !== "object" || value === null) return ["the file must hold a JSON object"];
  const report = value as Partial<DownloadReport>;
  const problems: string[] = [];
  if (report.format !== "toyart-download-report") {
    problems.push(`format: must be "toyart-download-report"`);
  }
  if (report.version !== 1) problems.push("version: must be 1");
  if (typeof report.app !== "string" || report.app === "") problems.push("app: must be a string");
  if (!Array.isArray(report.resources)) problems.push("resources: must be an array");
  else {
    report.resources.forEach((resource, index) => {
      if (
        typeof resource?.path !== "string" || typeof resource.gzipBytes !== "number" ||
        !(resource.gzipBytes >= 0)
      ) problems.push(`resources[${index}]: needs a path and gzipBytes >= 0`);
    });
  }
  if (typeof report.totalGzipBytes !== "number") problems.push("totalGzipBytes: must be a number");
  return problems;
}

/** Reads and checks a saved download report (`download-report.json`). */
export async function readDownloadReport(path: string | URL): Promise<DownloadReport> {
  const parsed: unknown = JSON.parse(await Deno.readTextFile(path));
  const problems = downloadReportProblems(parsed);
  if (problems.length > 0) {
    throw new Error(`Invalid download report ${String(path)}:\n- ${problems.join("\n- ")}`);
  }
  return parsed as DownloadReport;
}

/** The canonical text of a report file. */
export function formatDownloadReport(report: DownloadReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

/** What {@link recordDownloadReport} measures and where it writes. */
export interface RecordDownloadReportOptions {
  /** The production build folder (`dist/`) the page was served from. */
  readonly dist: string | URL;
  /** The First Playable Set paths (`__toyart.loadReport().resources`). */
  readonly paths: readonly string[];
  /** The app or template name the report names. */
  readonly app: string;
  /** Where `download-report.json` goes (a file path). */
  readonly reportPath: string;
  /** The Budget File (default: `tools/perf/budgets.json`). */
  readonly budgets?: PerfBudgets;
}

/**
 * Measures the First Playable Set, writes the report to `reportPath` (also when it is over the
 * limit, so CI uploads it) and checks it: throws TAE9730 above the limit. Returns the report.
 */
export async function recordDownloadReport(
  options: RecordDownloadReportOptions,
): Promise<DownloadReport> {
  const report = await measureFirstPlayableSet(options.dist, options.paths, options.app);
  await Deno.writeTextFile(options.reportPath, formatDownloadReport(report));
  const budgets = options.budgets ?? await readBudgets();
  console.log(describeDownloadReport(report, budgets.limits.download.firstPlayableGzipBytes));
  checkDownloadBudget(report, budgets);
  return report;
}
