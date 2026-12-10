/**
 * URL options of browser Games (§8.3): `?renderer`, `?seed`, `?log`, `?debug` and `?automation`,
 * plus M03's `?quality` and `?style` (M03 contract §12.2) and M18's `?profile=1|marks|0` (M18
 * contract §5.2; honored in every build, like `?quality`), `?luminanceGuard=1|0` (M18 §13.7) and
 * M21's `?frozen=<seconds>` (M21 §16: the render clock frozen from the start) and `?nocache=1|0`
 * (M21 §11.3: the Generation Cache off for the session; honored in every build, like `?quality`),
 * and M22's `?locale=<locale>` (§19.2: requests a locale at start; every build, except the
 * Pseudo-locale `qps`, which only dev and automation builds honor).
 *
 * Every value is parsed strictly; an invalid one logs TAE9004 (warn) and is ignored. `?debug`,
 * `?automation`, `?luminanceGuard` and `?frozen` are honored only when `allowDevTools` is true (dev builds and
 * builds with `VITE_TOYART_AUTOMATION=true`, owner decision in §8.5); otherwise they are ignored
 * with a debug log.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, type LogLevel } from "@toyart/core";
import { QUALITY_LEVELS, type QualityLevel, type RendererPreference } from "@toyart/render";
import type { StyleSpec } from "@toyart/style";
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
  /** `?quality=auto|low|medium|high|ultra` (M03 §12.2, M21 §3.3): overrides createGame({ quality }). */
  readonly quality?: "auto" | QualityLevel;
  /**
   * `?style=diorama`, `?style=storybook` or `?style=id:weight,id:weight` (M03 §12.2): overrides
   * createGame({ style }). A single id other than a shipped one becomes `{ blend: { id: 1 } }`.
   * Only the syntax is checked here; `resolveBrowserOptions` checks the ids against the Game's
   * Style Presets.
   */
  readonly style?: StyleSpec;
  /** `?profile=1` enables profiling, `?profile=marks` with User Timing marks, `0` keeps it off (M18 §5.2). */
  readonly profile?: boolean | "marks";
  /**
   * `?luminanceGuard=0` stops the Luminance Guard's readback (M18 §13.7), for e2e timing checks on
   * a software GPU; `1` keeps it on. Dev and automation builds only.
   */
  readonly luminanceGuard?: boolean;
  /**
   * Since M21 (§16): `?frozen=<seconds>` freezes `renderer.time` at that render time from the
   * start (frozen-time captures). Dev and automation builds only.
   * - Implementation note (Seed): the contract does not say which builds honor it; like
   *   `?luminanceGuard` it is a capture tool, so release builds ignore it.
   */
  readonly frozen?: number;
  /**
   * Since M21 (§11.3): `?nocache=1` starts with `game.generation.cache = false` (cold load
   * measurements); `0` keeps the cache. Every build.
   */
  readonly nocache?: boolean;
  /**
   * Since M22 (§19.2): `?locale=de` requests that locale at start, like a Player's choice
   * (`ui.localization.setLocale`); `?locale=qps` the Pseudo-locale (dev and automation builds).
   */
  readonly locale?: string;
}

/** `?locale` values: the String Table BCP 47 subset (as `settings.locale`). */
const URL_LOCALE = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$/;
/** The Pseudo-locale (M22 §19.2), honored by dev and automation builds only. */
const PSEUDO_LOCALE = "qps";

const RENDERERS: readonly RendererPreference[] = ["auto", "webgpu", "webgl2"];
const QUALITIES: readonly ("auto" | QualityLevel)[] = ["auto", ...QUALITY_LEVELS];
/** A Style Preset id as it may appear in `?style` (camelCase, digits, `-`, `_` and `/`). */
const STYLE_ID = /^[A-Za-z][\w/-]*$/;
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
    quality?: "auto" | QualityLevel;
    style?: StyleSpec;
    profile?: boolean | "marks";
    luminanceGuard?: boolean;
    frozen?: number;
    nocache?: boolean;
    locale?: string;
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

  const quality = params.get("quality");
  if (quality !== null) {
    if ((QUALITIES as readonly string[]).includes(quality)) {
      result.quality = quality as "auto" | QualityLevel;
    } else {
      warnInvalid("quality", quality, `expected ${QUALITIES.join(", ")}`);
    }
  }

  const style = params.get("style");
  if (style !== null) {
    const parsed = parseStyle(style);
    if ("error" in parsed) warnInvalid("style", style, parsed.error);
    else result.style = parsed.spec;
  }

  const profile = params.get("profile");
  if (profile !== null) {
    if (profile === "1" || profile === "0") result.profile = profile === "1";
    else if (profile === "marks") result.profile = "marks";
    else warnInvalid("profile", profile, "expected 1, marks or 0");
  }

  const luminanceGuard = params.get("luminanceGuard");
  if (luminanceGuard !== null) {
    if (!settings.allowDevTools) {
      ignoredInThisBuild("luminanceGuard", luminanceGuard);
    } else if (luminanceGuard === "1" || luminanceGuard === "0") {
      result.luminanceGuard = luminanceGuard === "1";
    } else {
      warnInvalid("luminanceGuard", luminanceGuard, "expected 1 or 0");
    }
  }

  const frozen = params.get("frozen");
  if (frozen !== null) {
    const value = /^\d+(\.\d+)?$/.test(frozen) ? Number(frozen) : NaN;
    if (!settings.allowDevTools) {
      ignoredInThisBuild("frozen", frozen);
    } else if (Number.isFinite(value)) {
      result.frozen = value;
    } else {
      warnInvalid("frozen", frozen, "expected seconds of render time >= 0");
    }
  }

  const nocache = params.get("nocache");
  if (nocache !== null) {
    if (nocache === "1" || nocache === "0") result.nocache = nocache === "1";
    else warnInvalid("nocache", nocache, "expected 1 or 0");
  }

  const locale = params.get("locale");
  if (locale !== null) {
    if (!URL_LOCALE.test(locale)) {
      warnInvalid("locale", locale, 'expected a locale such as "de" or "de-AT"');
    } else if (locale === PSEUDO_LOCALE && !settings.allowDevTools) {
      ignoredInThisBuild("locale", locale);
    } else {
      result.locale = locale;
    }
  }

  return result;
}

/** "diorama" -> "diorama"; "myPreset" -> { blend: { myPreset: 1 } }; "a:0.7,b:0.3" -> a blend. */
function parseStyle(value: string): { readonly spec: StyleSpec } | { readonly error: string } {
  if (!value.includes(":")) {
    if (!STYLE_ID.test(value)) return { error: `"${value}" is not a Style Preset id` };
    return {
      spec: value === "diorama" || value === "storybook" ? value : { blend: { [value]: 1 } },
    };
  }
  const blend: Record<string, number> = {};
  let sum = 0;
  for (const entry of value.split(",")) {
    const separator = entry.lastIndexOf(":");
    const id = entry.slice(0, separator).trim();
    const weightText = entry.slice(separator + 1).trim();
    if (separator <= 0 || !STYLE_ID.test(id)) {
      return { error: `"${entry}" is not <presetId>:<weight>` };
    }
    const weight = /^\d+(\.\d+)?$/.test(weightText) ? Number(weightText) : NaN;
    if (!Number.isFinite(weight)) return { error: `"${weightText}" is not a weight >= 0` };
    if (id in blend) return { error: `"${id}" is listed twice` };
    blend[id] = weight;
    sum += weight;
  }
  if (!(sum > 0)) return { error: "the weights must sum to more than 0" };
  return { spec: { blend } };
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
