/**
 * Reading benchmark results for `bench:check` (M18 §15.1, §15.2): the JSON of `deno bench --json`
 * and of the server benches (`deno task bench:server --json <file>`), each turned into mean
 * milliseconds per bench id. Pure.
 *
 * A TypeScript bench's id is `<path from the repo root>#<bench name>`; a server bench's id is its
 * `server/...` name.
 *
 * @module
 */

/** Mean milliseconds per bench id. */
export type BenchMeans = Map<string, number>;

/** The id of the TypeScript calibration bench. */
export const TS_CALIBRATION_ID = "tools/perf/calibration_bench.ts#calibration";

/** The id of the server calibration bench. */
export const SERVER_CALIBRATION_ID = "server/calibration";

/** The part of one `deno bench --json` entry this reads. */
interface DenoBenchEntry {
  readonly origin: string;
  readonly name: string;
  readonly results: readonly { readonly ok?: { readonly avg: number } }[];
}

/** The JSON object of a `deno bench --json` run, skipping anything a bench printed before it. */
function denoBenchJson(text: string): { benches: DenoBenchEntry[] } {
  const start = text.search(/^\{/m);
  if (start < 0) throw new Error("deno bench printed no JSON report");
  return JSON.parse(text.slice(start));
}

/** The id of one `deno bench --json` entry: `<path relative to repoRoot>#<name>`. */
function denoBenchId(bench: DenoBenchEntry, root: string): string {
  const origin = decodeURIComponent(bench.origin);
  const path = origin.toLowerCase().startsWith(root) ? origin.slice(root.length) : origin;
  return `${path}#${bench.name}`;
}

/** The repository root as the lower-case prefix {@link denoBenchId} strips. */
function rootPrefix(repoRoot: URL): string {
  return decodeURIComponent(repoRoot.href).toLowerCase();
}

/**
 * Means of a `deno bench --json` report (`avg` is in nanoseconds), keyed by
 * `<path relative to repoRoot>#<name>`. Failed benches are left out; {@link failedDenoBenches}
 * lists them.
 */
export function parseDenoBench(text: string, repoRoot: URL): BenchMeans {
  const means: BenchMeans = new Map();
  const root = rootPrefix(repoRoot);
  for (const bench of denoBenchJson(text).benches) {
    const avg = bench.results.find((result) => result.ok !== undefined)?.ok?.avg;
    if (avg === undefined) continue;
    means.set(denoBenchId(bench, root), avg / 1e6);
  }
  return means;
}

/**
 * The ids of the benches in a `deno bench --json` report that produced no measurement (they threw,
 * so `deno bench` exits 1 but still prints the report). Sorted.
 */
export function failedDenoBenches(text: string, repoRoot: URL): string[] {
  const root = rootPrefix(repoRoot);
  return denoBenchJson(text).benches
    .filter((bench) => !bench.results.some((result) => result.ok !== undefined))
    .map((bench) => denoBenchId(bench, root))
    .sort();
}

/** Milliseconds per unit name the server benches may report. */
const UNIT_MS: Readonly<Record<string, number>> = {
  ms: 1,
  us: 1e-3,
  "µs": 1e-3,
  ns: 1e-6,
  s: 1000,
};

/** Mean milliseconds of one server bench value (a number in ms, or an object with a unit). */
function serverMeanMs(value: unknown): number | undefined {
  if (typeof value === "number") return value;
  if (typeof value !== "object" || value === null) return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.meanMs === "number") return record.meanMs;
  if (typeof record.meanUs === "number") return record.meanUs * 1e-3;
  if (typeof record.meanNs === "number") return record.meanNs * 1e-6;
  if (typeof record.mean === "number") {
    const scale = UNIT_MS[typeof record.unit === "string" ? record.unit : "ms"];
    return scale === undefined ? undefined : record.mean * scale;
  }
  return undefined;
}

/**
 * Means of the server bench JSON. The bench project writes a top-level array
 * `[{ id, meanMs }]`; also accepted: `{ benches: [{ id | name, meanMs | meanUs | mean + unit }] }`,
 * or a record of id to value at the top level or under `benchmarks` / `results`, where a value is
 * milliseconds or an object like the array entries.
 */
export function parseServerBench(text: string): BenchMeans {
  const parsed = JSON.parse(text) as unknown;
  const json = (Array.isArray(parsed) ? { benches: parsed } : parsed) as Record<string, unknown>;
  const means: BenchMeans = new Map();
  const add = (id: unknown, value: unknown) => {
    const mean = serverMeanMs(value);
    if (typeof id === "string" && mean !== undefined) {
      means.set(id.startsWith("server/") ? id : `server/${id}`, mean);
    }
  };
  if (Array.isArray(json.benches)) {
    for (const entry of json.benches as Record<string, unknown>[]) {
      add(entry.id ?? entry.name, entry);
    }
    return means;
  }
  const record = (json.benchmarks ?? json.results ?? json) as Record<string, unknown>;
  for (const [id, value] of Object.entries(record)) add(id, value);
  return means;
}

/** The calibration id a bench is divided by. */
export function calibrationOf(id: string): string {
  return id.startsWith("server/") ? SERVER_CALIBRATION_ID : TS_CALIBRATION_ID;
}

/**
 * Calibrated Ratios (M18 §15.1): each bench mean divided by the calibration mean of the same run
 * (server benches by the server calibration). The calibrations themselves and benches whose
 * calibration did not run are left out.
 */
export function calibratedRatios(means: BenchMeans): Map<string, number> {
  const ratios = new Map<string, number>();
  for (const [id, mean] of means) {
    if (id === TS_CALIBRATION_ID || id === SERVER_CALIBRATION_ID) continue;
    const calibration = means.get(calibrationOf(id));
    if (calibration === undefined || calibration <= 0) continue;
    ratios.set(id, mean / calibration);
  }
  return ratios;
}

/**
 * A TypeScript bench's mean in reference milliseconds (M23 §9.1): `mean × referenceCalibrationMs /
 * runCalibrationMean`, what the bench would measure on the reference machine. Null when the bench
 * or the run's calibration did not run, or the reference is not measured (0).
 */
export function referenceMs(
  id: string,
  means: BenchMeans,
  referenceCalibrationMs: number,
): number | null {
  const mean = means.get(id);
  const calibration = means.get(TS_CALIBRATION_ID);
  if (mean === undefined || calibration === undefined || !(calibration > 0)) return null;
  if (!(referenceCalibrationMs > 0)) return null;
  return (mean * referenceCalibrationMs) / calibration;
}
