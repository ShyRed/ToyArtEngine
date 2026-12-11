/**
 * The cold loads whose First Playable Set the demo smoke e2e measures against the 3 MB download
 * budget (PERF-13, M22 §18). `low` loads the `low` asset variants (M18: the lowest-bitrate audio
 * alternates, coarser textures and meshes), so a load at `low` alone measures the smallest set,
 * not what a desktop Player downloads. The e2e therefore measures two cold loads and checks each:
 *
 * - `low`: the main test page (a fixed, cheap start for the scripted route), written to
 *   `download-report-low.json`;
 * - `high`: a separate cold load in a fresh browser context (the default desktop Quality, full
 *   asset variants), written to `download-report.json`, the report `perf:check --download` reads.
 *
 * @module
 */

/** The Quality of a measured cold load. */
export type DownloadLoadQuality = "low" | "high";

/** One measured cold load: its Quality and the report file it writes into the e2e report folder. */
export interface DownloadLoad {
  readonly quality: DownloadLoadQuality;
  /** File name in the e2e report folder. */
  readonly reportFile: string;
}

/** Every cold load the demo e2e measures; each must stay within the download budget. */
export const DOWNLOAD_LOADS: readonly DownloadLoad[] = [
  { quality: "low", reportFile: "download-report-low.json" },
  { quality: "high", reportFile: "download-report.json" },
];

/** The report file of the cold load at `quality`. */
export function downloadReportFile(quality: DownloadLoadQuality): string {
  const load = DOWNLOAD_LOADS.find((entry) => entry.quality === quality);
  if (load === undefined) throw new Error(`no download load at quality ${quality}`);
  return load.reportFile;
}

/** The demo URL of a cold load at `quality` (WebGL2, automation on, a fixed seed). */
export function demoLoadUrl(baseUrl: string, quality: DownloadLoadQuality): string {
  return `${baseUrl.replace(/\/+$/, "")}/?renderer=webgl2&automation=1&seed=1&quality=${quality}`;
}
