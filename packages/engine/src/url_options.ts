/**
 * URL options of browser Games (§8.3): `?renderer`, `?seed`, `?log`, `?debug` and `?automation`.
 *
 * Every value is parsed strictly; an invalid one logs TAE9004 (warn) and is ignored. `?debug` and
 * `?automation` are honored only when `allowDevTools` is true (dev builds and builds with
 * `VITE_TOYART_AUTOMATION=true`, owner decision in §8.5); otherwise they are ignored with a debug log.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, type LogLevel } from "@toyart/core";
import type { RendererPreference } from "@toyart/render";
import { engineErrors } from "./engine_errors.ts";

/** The URL options that were present and valid. Absent or invalid options are undefined. */
export interface UrlOptions {
  readonly renderer?: RendererPreference;
  /** A uint32. */
  readonly seed?: number;
  /** Category (or "*") -> level, in URL order. */
  readonly log?: Readonly<Record<string, LogLevel>>;
  readonly debug?: boolean;
  /** Only ever `true` (`?automation=1`). */
  readonly automation?: true;
}

const RENDERERS: readonly RendererPreference[] = ["auto", "webgpu", "webgl2"];
const LOG_LEVELS: readonly LogLevel[] = ["debug", "info", "warn", "error", "off"];
const MAX_UINT32 = 0xffff_ffff;

const log = getLogger("engine");

/**
 * Parse the URL options from a query string such as `location.search` ("?seed=7&debug=1").
 * Unrelated parameters are ignored.
 */
export function parseUrlOptions(
  search: string,
  settings: { readonly allowDevTools: boolean },
): UrlOptions {
  const params = new URLSearchParams(search);
  const result: {
    renderer?: RendererPreference;
    seed?: number;
    log?: Record<string, LogLevel>;
    debug?: boolean;
    automation?: true;
  } = {};

  const renderer = params.get("renderer");
  if (renderer !== null) {
    if ((RENDERERS as readonly string[]).includes(renderer)) {
      result.renderer = renderer as RendererPreference;
    } else {
      warnInvalid("renderer", renderer, "expected auto, webgpu or webgl2");
    }
  }

  const seed = params.get("seed");
  if (seed !== null) {
    const value = /^\d{1,10}$/.test(seed) ? Number(seed) : NaN;
    if (Number.isInteger(value) && value <= MAX_UINT32) {
      result.seed = value;
    } else {
      warnInvalid("seed", seed, "expected a whole number from 0 to 4294967295");
    }
  }

  const logLevels = params.get("log");
  if (logLevels !== null) {
    const parsed = parseLogLevels(logLevels);
    if (typeof parsed === "string") warnInvalid("log", logLevels, parsed);
    else result.log = parsed;
  }

  const debug = params.get("debug");
  if (debug !== null) {
    if (!settings.allowDevTools) {
      ignoredInThisBuild("debug", debug);
    } else if (debug === "1" || debug === "0") {
      result.debug = debug === "1";
    } else {
      warnInvalid("debug", debug, "expected 1 or 0");
    }
  }

  const automation = params.get("automation");
  if (automation !== null) {
    if (!settings.allowDevTools) {
      ignoredInThisBuild("automation", automation);
    } else if (automation === "1") {
      result.automation = true;
    } else {
      warnInvalid("automation", automation, "expected 1");
    }
  }

  return result;
}

/** "render:debug,*:warn" -> levels, or the reason it is invalid. */
function parseLogLevels(value: string): Record<string, LogLevel> | string {
  const levels: Record<string, LogLevel> = {};
  for (const entry of value.split(",")) {
    const separator = entry.lastIndexOf(":");
    const category = entry.slice(0, separator).trim();
    const level = entry.slice(separator + 1).trim();
    if (separator <= 0 || category.length === 0) {
      return `"${entry}" is not <category>:<level>`;
    }
    if (!(LOG_LEVELS as readonly string[]).includes(level)) {
      return `"${level}" is not a log level (${LOG_LEVELS.join(", ")})`;
    }
    levels[category] = level as LogLevel;
  }
  return levels;
}

function warnInvalid(option: string, value: string, reason: string): void {
  log.warn(engineErrors.invalidUrlOption({ option, value, reason }));
}

function ignoredInThisBuild(option: string, value: string): void {
  log.debug(
    `?${option}=${value} is ignored: production builds honor it only with VITE_TOYART_AUTOMATION=true.`,
  );
}
