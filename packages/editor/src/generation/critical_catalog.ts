/**
 * The critical catalog in the editor (M12 §9.2, §14): `GET /api/critical-generators`, fetched once
 * per Editor Host through its authenticated HTTP, parsed into the Critical Generators and their
 * params. Without a Game server (or a signed-in Account) the catalog is unavailable (TAE9612) and
 * the critical override rows are read-only.
 *
 * @module
 */

import { type Signal, signal } from "@preact/signals";
import type { ToyArtError } from "@toyart/core";
import { editorErrors } from "../editor_errors.ts";
import { accountSignedIn, gameServerUnavailable } from "../session/mode.ts";

/** The route of the critical catalog (M12 §9.2). */
export const CRITICAL_CATALOG_PATH = "/api/critical-generators";

/** The kinds of a Critical Generator param (C# `CriticalParamKind`). */
export type CriticalParamKindName = "integer" | "number" | "boolean" | "string" | "enum" | "json";

/** One param of a Critical Generator (a catalog `params` entry). */
export interface CriticalParamInfo {
  readonly name: string;
  readonly kind: CriticalParamKindName;
  readonly doc: string;
  /** The default value (a parsed JSON value). */
  readonly default: unknown;
  readonly min?: number;
  readonly max?: number;
  /** Unit of a number param ("m", "deg", "%"). */
  readonly unit?: string;
  /** The values of an enum param. */
  readonly values?: readonly string[];
}

/** One Critical Generator of the catalog. */
export interface CriticalGeneratorInfo {
  readonly name: string;
  readonly version: number;
  readonly doc: string;
  readonly dataTag: number;
  /** "terrain" | "layout" | "placements" | "game". */
  readonly output: string;
  readonly params: readonly CriticalParamInfo[];
}

/** The catalog: the Critical Generators by name. */
export interface CriticalCatalog {
  readonly generators: readonly CriticalGeneratorInfo[];
  /** The Generator named `name`, or undefined. */
  get(name: string): CriticalGeneratorInfo | undefined;
}

/** The catalog's loading state. */
export type CriticalCatalogState =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly catalog: CriticalCatalog }
  | { readonly status: "unavailable"; readonly error: ToyArtError };

const KINDS: readonly CriticalParamKindName[] = [
  "integer",
  "number",
  "boolean",
  "string",
  "enum",
  "json",
];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A catalog `default` sent as JSON text (`"4"`) is read as its value; other values stay. */
function defaultValue(kind: CriticalParamKindName, value: unknown): unknown {
  if (typeof value !== "string" || kind === "string" || kind === "enum") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function parseParam(value: unknown): CriticalParamInfo {
  if (!isRecord(value) || typeof value.name !== "string") {
    throw new Error("a param has no name");
  }
  const kind = value.kind as CriticalParamKindName;
  if (!KINDS.includes(kind)) throw new Error(`param "${value.name}" has kind "${value.kind}"`);
  return {
    name: value.name,
    kind,
    doc: typeof value.doc === "string" ? value.doc : "",
    default: defaultValue(kind, value.default),
    ...(typeof value.min === "number" ? { min: value.min } : {}),
    ...(typeof value.max === "number" ? { max: value.max } : {}),
    ...(typeof value.unit === "string" ? { unit: value.unit } : {}),
    ...(Array.isArray(value.values) ? { values: value.values.map(String) } : {}),
  };
}

function parseGenerator(value: unknown): CriticalGeneratorInfo {
  if (!isRecord(value) || typeof value.name !== "string") {
    throw new Error("a Generator has no name");
  }
  return {
    name: value.name,
    version: Number(value.version),
    doc: typeof value.doc === "string" ? value.doc : "",
    dataTag: Number(value.dataTag),
    output: String(value.output),
    params: Array.isArray(value.params) ? value.params.map(parseParam) : [],
  };
}

/** Parses a catalog document (`{ generators: [...] }`); a malformed one throws. */
export function parseCriticalCatalog(json: unknown): CriticalCatalog {
  if (!isRecord(json) || !Array.isArray(json.generators)) {
    throw new Error("the answer has no generators list");
  }
  const generators = json.generators.map(parseGenerator);
  const byName = new Map(generators.map((generator) => [generator.name, generator]));
  return { generators, get: (name) => byName.get(name) };
}

/** The HTTP member of `NetClient` the catalog fetch uses. */
interface CatalogHttp {
  request<T>(method: "GET", path: string): Promise<{ readonly body: T | null }>;
}

/** The host members the catalog fetch reads. */
export interface CatalogHost {
  readonly net: unknown;
}

/** TUNED: an "unavailable" catalog is fetched again when shown at least this long after (ms). */
export const CRITICAL_CATALOG_RETRY_MS = 5_000;

interface HostCatalog {
  readonly state: Signal<CriticalCatalogState>;
  /** When the last attempt started (ms). */
  attemptMs: number;
}

const catalogs = new WeakMap<object, HostCatalog>();

function unavailable(reason: string): CriticalCatalogState {
  return { status: "unavailable", error: editorErrors.criticalCatalogUnavailable({ reason }) };
}

async function fetchCatalog(http: CatalogHttp): Promise<CriticalCatalogState> {
  try {
    const answer = await http.request<unknown>("GET", CRITICAL_CATALOG_PATH);
    return { status: "ready", catalog: parseCriticalCatalog(answer.body) };
  } catch (error) {
    return unavailable(error instanceof Error ? error.message : String(error));
  }
}

/**
 * The critical catalog of `host`: fetched on the first call, then the same signal for the rest of
 * the session. No Game server, no signed-in Account or a failed fetch: "unavailable" with TAE9612
 * (logged once by the caller that shows it). An "unavailable" catalog is tried again when it is
 * asked for {@link CRITICAL_CATALOG_RETRY_MS} or more after the last attempt (the section shows
 * it again after a sign-in or a restarted Game server), into the same signal.
 */
export function criticalCatalogOf(
  host: CatalogHost,
  nowMs: number = Date.now(),
): Signal<CriticalCatalogState> {
  const known = catalogs.get(host);
  if (known !== undefined) {
    if (
      known.state.value.status === "unavailable" &&
      nowMs - known.attemptMs >= CRITICAL_CATALOG_RETRY_MS
    ) attempt(host, known, nowMs);
    return known.state;
  }
  const entry: HostCatalog = {
    state: signal<CriticalCatalogState>({ status: "loading" }),
    attemptMs: 0,
  };
  catalogs.set(host, entry);
  attempt(host, entry, nowMs);
  return entry.state;
}

/** One fetch of the catalog (or the reason there is none) into `entry.state`. */
function attempt(host: CatalogHost, entry: HostCatalog, nowMs: number): void {
  entry.attemptMs = nowMs;
  const http = (host.net as { readonly http?: CatalogHttp } | null)?.http;
  if (host.net === null || http === undefined || gameServerUnavailable(host)) {
    entry.state.value = unavailable("no Game server");
  } else if (!accountSignedIn(host)) {
    entry.state.value = unavailable("no Account is signed in");
  } else {
    if (entry.state.value.status !== "loading") entry.state.value = { status: "loading" };
    void fetchCatalog(http).then((result) => (entry.state.value = result));
  }
}
