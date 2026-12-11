/**
 * `deno task visual:accept <dir> [<dir>...]` (M03 contract §13.4 "Accepting and regenerating"):
 * take the actual captures of downloaded `visual-regression-*` CI artifacts as the new committed
 * baselines. CI splits the visual run over parallel jobs, one artifact each; pass every one of them
 * (their reports are merged and must share one backend key; each case is taken from the artifact
 * whose report lists it).
 *
 * Copies `<dir>/<key>/<caseId>/actual.png` of every `expect: "match"` case (not `pending`) into
 * `apps/sandbox/baselines/<key>/<caseId>.png` for the required backend key
 * (`backends.required`, today `webgl2-swiftshader-linux`), then prints the diff summary from
 * `<dir>/report.json`. Refuses an artifact made on any other backend key: other keys are local
 * baselines (`deno task visual -- --local`), never committed. Every match case needs its
 * report entry, and a case whose capture is unusable (not repeatable, logged errors or TAE2013; see
 * `capturesUnusable`) is refused unless `--force` is given: comparator, probe and budget failures
 * are the look changes an update accepts, a broken capture is not.
 *
 * Review `compare.png` of every changed case and list them in the PR description before committing
 * the PNGs.
 *
 * @module
 */

import { decodePng } from "./png_decode.ts";
import {
  capturesUnusable,
  formatReportSummary,
  parseVisualReport,
  type VisualReport,
} from "./visual_report.ts";
import {
  caseCaptureSize,
  readVisualManifest,
  VISUAL_MANIFEST_PATH,
  type VisualManifest,
} from "./visual_manifest.ts";

/** Options of {@link acceptBaselines}. */
export interface AcceptOptions {
  /** The unpacked artifacts (each holds report.json and `<key>/<caseId>/actual.png`). */
  readonly artifactDirs: readonly string[];
  /** apps/sandbox/baselines (the manifest's folder). */
  readonly baselinesDir: string;
  readonly manifest: VisualManifest;
  /** Accept captures the report marks unusable or does not list (`--force`). Default false. */
  readonly force?: boolean;
}

/** What {@link acceptBaselines} did. */
export interface AcceptSummary {
  readonly backendKey: string;
  /** Baseline files written, relative to `baselinesDir`. */
  readonly copied: readonly string[];
  /** The report's per-case summary. */
  readonly summary: string;
}

function join(...parts: string[]): string {
  return parts.join("/").replaceAll("\\", "/").replace(/\/+/g, "/");
}

/** The reports of several artifacts as one, and the folder each case came from. */
async function mergeReports(
  artifactDirs: readonly string[],
): Promise<{ report: VisualReport; dirOf: Map<string, string> }> {
  if (artifactDirs.length === 0) throw new Error("visual:accept: no artifact folder given");
  const reports: VisualReport[] = [];
  const dirOf = new Map<string, string>();
  for (const dir of artifactDirs) {
    const report = parseVisualReport(JSON.parse(await Deno.readTextFile(join(dir, "report.json"))));
    if (reports.length > 0 && report.backendKey !== reports[0].backendKey) {
      throw new Error(
        `visual:accept: ${dir} has backend key "${report.backendKey}", ${artifactDirs[0]} "${
          reports[0].backendKey
        }"`,
      );
    }
    for (const item of report.cases) {
      if (dirOf.has(item.id)) {
        throw new Error(`visual:accept: case ${item.id} is in ${dirOf.get(item.id)} and ${dir}`);
      }
      dirOf.set(item.id, dir);
    }
    reports.push(report);
  }
  return {
    report: { ...reports[0], cases: reports.flatMap((report) => report.cases) },
    dirOf,
  };
}

/** Copy the actual PNG of every `match` case of the required key; throws on another key or a missing file. */
export async function acceptBaselines(options: AcceptOptions): Promise<AcceptSummary> {
  const { artifactDirs, baselinesDir, manifest } = options;
  const { report, dirOf } = await mergeReports(artifactDirs);
  if (!manifest.backends.required.includes(report.backendKey)) {
    throw new Error(
      `visual:accept refuses backend key "${report.backendKey}": only ${
        manifest.backends.required.join(", ")
      } baselines are committed (other keys are local: deno task visual -- --local)`,
    );
  }
  const key = report.backendKey;
  // A pending case (its Level does not exist yet) is skipped by the run, so it has no capture.
  const matchCases = manifest.cases.filter((item) =>
    (item.expect ?? "match") === "match" && item.pending === undefined
  );
  if (options.force !== true) {
    const refused: string[] = [];
    for (const item of matchCases) {
      const entry = report.cases.find((reported) => reported.id === item.id);
      if (entry === undefined) refused.push(`${item.id}: not in report.json (the run aborted?)`);
      else if (capturesUnusable(entry.failure)) refused.push(`${item.id}: ${entry.failure}`);
    }
    if (refused.length > 0) {
      throw new Error(
        `visual:accept refuses unusable captures (--force accepts them anyway):\n- ${
          refused.join("\n- ")
        }`,
      );
    }
  }
  const missing: string[] = [];
  const sources: { id: string; bytes: Uint8Array }[] = [];
  for (const item of matchCases) {
    const source = join(dirOf.get(item.id) ?? artifactDirs[0], key, item.id, "actual.png");
    try {
      const bytes = await Deno.readFile(source);
      const image = await decodePng(bytes); // never commit a broken or wrong-size PNG
      const size = caseCaptureSize(manifest, item);
      if (image.width !== size.width || image.height !== size.height) {
        throw new Error(
          `${source} is ${image.width} x ${image.height}, the manifest captures ${size.width} x ${size.height}`,
        );
      }
      sources.push({ id: item.id, bytes });
    } catch (error) {
      if (error instanceof Deno.errors.NotFound) missing.push(source);
      else throw error;
    }
  }
  if (missing.length > 0) {
    throw new Error(`visual:accept: the artifact lacks\n- ${missing.join("\n- ")}`);
  }
  await Deno.mkdir(join(baselinesDir, key), { recursive: true });
  const copied: string[] = [];
  for (const { id, bytes } of sources) {
    await Deno.writeFile(join(baselinesDir, key, `${id}.png`), bytes);
    copied.push(join(key, `${id}.png`));
  }
  return { backendKey: key, copied, summary: formatReportSummary(report) };
}

async function main(args: readonly string[]): Promise<number> {
  const force = args.includes("--force");
  const artifactDirs = args.filter((arg) => arg !== "--force");
  if (artifactDirs.length === 0) {
    console.error(
      "usage: deno task visual:accept <unpacked visual-regression artifact folder>... [--force]",
    );
    return 2;
  }
  const repoRoot = new URL("../../", import.meta.url);
  const manifestUrl = new URL(VISUAL_MANIFEST_PATH, repoRoot);
  const result = await acceptBaselines({
    artifactDirs,
    baselinesDir: decodeURIComponent(new URL("./", manifestUrl).pathname).replace(
      /^\/([A-Za-z]:)/,
      "$1",
    ),
    manifest: await readVisualManifest(manifestUrl),
    force,
  });
  console.log(result.summary);
  console.log(`\nwrote ${result.copied.length} baselines:\n  ${result.copied.join("\n  ")}`);
  console.log("\nReview compare.png of every changed case and list them in the PR description.");
  return 0;
}

if (import.meta.main) Deno.exit(await main(Deno.args));
