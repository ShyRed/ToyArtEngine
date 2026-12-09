/**
 * The e2e report folder (ADR 0130): `TOYART_E2E_REPORT_DIR`, else `apps/sandbox/e2e/out/report`.
 * `e2e_runs.ts` writes the JUnit reports and `e2e-result.json` there, `timing_budget.ts` the
 * `timing.jsonl` lines and `visual_runner.ts` the `visual-new.jsonl` lines; each CI shard uploads
 * it as `e2e-report-<shard>` for the CI gate.
 *
 * @module
 */

/** A `file:` URL as a file path (`/D:/x` on Windows as `D:/x`). */
export function filePath(url: URL): string {
  return decodeURIComponent(url.pathname).replace(/^\/(\w:)/, "$1");
}

/** The default report folder. */
export const DEFAULT_REPORT_DIR = filePath(new URL("./out/report", import.meta.url));

/** The report folder: `value` (default `TOYART_E2E_REPORT_DIR`) without a trailing slash, else the default. */
export function e2eReportDir(
  value: string | undefined = Deno.env.get("TOYART_E2E_REPORT_DIR"),
): string {
  return value ? value.replace(/[\/]+$/, "") : DEFAULT_REPORT_DIR;
}

/** `TOYART_E2E_SHARD` (the CI shard name), or null when unset or empty. */
export function e2eShard(
  value: string | undefined = Deno.env.get("TOYART_E2E_SHARD"),
): string | null {
  return value || null;
}
