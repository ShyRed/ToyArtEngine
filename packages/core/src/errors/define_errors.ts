/**
 * Error catalogs: each package declares its codes once and gets typed factories back.
 *
 * @module
 */

import { type ErrorCode, ToyArtError, type ValidationProblem } from "./toyart_error.ts";

/** One catalog entry. `P` is the parameter object every text function receives. */
export interface ErrorTemplate<P> {
  readonly code: ErrorCode;
  readonly title: string;
  /** "error" (thrown) or "warn" (logged with the code). */
  readonly level: "error" | "warn";
  what(params: P): string;
  why(params: P): string;
  fix(params: P): string;
}

/**
 * Write a catalog entry's parameter type once: `errorTemplate<{ entity: number }>()({ code, title,
 * level, what: (p) => ..., why: () => ..., fix: () => ... })`. The text functions get `p` typed
 * from `P`, and the factory `defineErrors` builds from the entry takes exactly `P`.
 *
 * Marked free of side effects (as is `defineErrors`), so bundlers drop a catalog no code uses.
 */
/* @__NO_SIDE_EFFECTS__ */
export function errorTemplate<P>(): (template: ErrorTemplate<P>) => ErrorTemplate<P> {
  return /* @__NO_SIDE_EFFECTS__ */ (template) => template;
}

/** The typed factories `defineErrors` returns for a catalog. */
export type ErrorFactories<T extends Record<string, ErrorTemplate<never>>> = {
  readonly [K in keyof T]: (
    params: Parameters<T[K]["what"]>[0],
    problems?: readonly ValidationProblem[],
  ) => ToyArtError;
};

/**
 * A package's catalog; each entry becomes a typed factory: `throw coreErrors.unknownComponent({ name, site, candidates })`.
 *
 * The parameter object becomes the error's `details` after a JSON-safe copy (an `Error` value
 * becomes `{ name, message }`). A parameter named `cause` also becomes the error's `cause`.
 */
/* @__NO_SIDE_EFFECTS__ */
export function defineErrors<const T extends Record<string, ErrorTemplate<never>>>(
  templates: T,
): ErrorFactories<T> {
  const factories: Record<string, unknown> = {};
  for (const [key, template] of Object.entries(templates)) {
    // The catalog's own parameter type is checked at every call site through ErrorFactories<T>.
    const typed = template as unknown as ErrorTemplate<Record<string, unknown>>;
    factories[key] = (
      params: Record<string, unknown>,
      problems?: readonly ValidationProblem[],
    ): ToyArtError =>
      new ToyArtError({
        code: typed.code,
        title: typed.title,
        what: typed.what(params),
        why: typed.why(params),
        fix: typed.fix(params),
        details: toJsonSafe(params),
        problems: problems ?? [],
        cause: params?.cause,
      });
  }
  return factories as ErrorFactories<T>;
}

/** A copy of `params` that survives JSON.stringify (Errors become `{ name, message }`). */
function toJsonSafe(params: Record<string, unknown> | undefined): Record<string, unknown> {
  if (params === undefined || params === null) return {};
  const copy: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) copy[key] = jsonSafeValue(value, 0);
  return copy;
}

function jsonSafeValue(value: unknown, depth: number): unknown {
  if (value instanceof Error) return { name: value.name, message: value.message };
  if (value === null || typeof value !== "object") {
    if (typeof value === "bigint" || typeof value === "function" || typeof value === "symbol") {
      return String(value);
    }
    if (typeof value === "number" && !Number.isFinite(value)) return String(value);
    return value;
  }
  if (depth > 8) return "[too deep]";
  if (Array.isArray(value)) return value.map((item) => jsonSafeValue(item, depth + 1));
  const copy: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) copy[key] = jsonSafeValue(inner, depth + 1);
  return copy;
}
