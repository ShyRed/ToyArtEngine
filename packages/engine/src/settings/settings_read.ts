/**
 * Reading stored settings text (M05 contract §13.2 load steps 2–4, invariant I11): parse,
 * recognise a newer `formatVersion`, migrate, then validate **per unit** so one bad field resets
 * only its unit. Pure: the store logs and writes `.broken`.
 *
 * The units are `locale`, `theme`, `quality`, `input.bindings`, the rest of `input`,
 * `accessibility`, `audio` (M14), `graphics` (M16) and `game`.
 *
 * @module
 */

import { loadDocument, migrateDocument } from "@toyart/assets";
import { isToyArtError, validateData, type ValidationProblem } from "@toyart/core";
import { DEFAULT_SETTINGS, type SettingsDocument, settingsFormat } from "./settings_format.ts";

/** One independently validated part of the settings document. */
export type SettingsUnit =
  | "locale"
  | "theme"
  | "quality"
  | "input.bindings"
  | "input"
  | "accessibility"
  | "audio"
  | "graphics"
  | "game";

/** Every unit, in document order. */
export const SETTINGS_UNITS: readonly SettingsUnit[] = [
  "locale",
  "theme",
  "quality",
  "input.bindings",
  "input",
  "accessibility",
  "audio",
  "graphics",
  "game",
];

/** Why stored text was not used in full (TAE9014 reasons). */
export type SettingsRejection = "parse" | "invalid" | "newer";

/** What {@link readSettingsText} made of stored text. */
export interface SettingsReadResult {
  /** The document to use (defaults where the text was unusable). */
  readonly document: Readonly<SettingsDocument>;
  /** Null when the text was used in full (or nothing was stored). */
  readonly rejected: SettingsRejection | null;
  /** The problems behind `rejected` (empty when null). */
  readonly problems: readonly ValidationProblem[];
  /** Units replaced by their defaults ("invalid"). */
  readonly resetUnits: readonly SettingsUnit[];
}

/** Body keys a settings document may carry besides its fields. */
const ENVELOPE_KEYS: ReadonlySet<string> = new Set(["$schema", "type", "formatVersion"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The defaults as a mutable body (no type/formatVersion). */
function defaultBody(): Record<string, unknown> {
  return {
    theme: DEFAULT_SETTINGS.theme,
    input: { ...DEFAULT_SETTINGS.input },
    accessibility: { ...DEFAULT_SETTINGS.accessibility },
    audio: { ...DEFAULT_SETTINGS.audio },
    graphics: { ...DEFAULT_SETTINGS.graphics },
    game: DEFAULT_SETTINGS.game,
  };
}

/** A stored `audio` value with missing keys (and missing Bus volumes) filled from the defaults. */
function audioWithDefaults(value: unknown): unknown {
  if (!isPlainObject(value)) return value;
  const defaults = DEFAULT_SETTINGS.audio;
  return {
    ...defaults,
    ...value,
    volumes: withDefaults(value.volumes ?? defaults.volumes, defaults.volumes),
  };
}

/**
 * Every problem of a complete settings body (fields plus the format's own checks), without
 * throwing. `body` holds the field keys only.
 */
export function settingsProblems(body: Readonly<Record<string, unknown>>): ValidationProblem[] {
  const problems = validateData(settingsFormat.fields, body);
  if (problems.length === 0) {
    settingsFormat.validate?.(body as unknown as SettingsDocument, { registry: null }, problems);
  }
  return problems;
}

/** `value` (an object or not) with the missing keys of `defaults` filled in. */
function withDefaults(value: unknown, defaults: Readonly<Record<string, unknown>>): unknown {
  return isPlainObject(value) ? { ...defaults, ...value } : value;
}

/** Sets one unit of `body` to the stored value (missing nested keys filled from the defaults). */
function placeUnit(
  body: Record<string, unknown>,
  stored: Readonly<Record<string, unknown>>,
  unit: SettingsUnit,
): void {
  const storedInput = stored.input;
  switch (unit) {
    case "input.bindings":
      body.input = {
        ...(body.input as object),
        bindings: isPlainObject(storedInput) && "bindings" in storedInput
          ? storedInput.bindings
          : isPlainObject(storedInput)
          ? DEFAULT_SETTINGS.input.bindings
          : storedInput,
      };
      return;
    case "input": {
      if (!isPlainObject(storedInput)) {
        body.input = storedInput;
        return;
      }
      const { bindings: _bindings, ...rest } = storedInput;
      body.input = {
        ...DEFAULT_SETTINGS.input,
        ...rest,
        bindings: DEFAULT_SETTINGS.input.bindings,
      };
      return;
    }
    case "accessibility":
      body.accessibility = withDefaults(stored.accessibility, DEFAULT_SETTINGS.accessibility);
      return;
    case "audio":
      if (stored.audio !== undefined) body.audio = audioWithDefaults(stored.audio);
      return;
    case "graphics":
      if (stored.graphics !== undefined) {
        body.graphics = withDefaults(stored.graphics, DEFAULT_SETTINGS.graphics);
      }
      return;
    default:
      if (stored[unit] === undefined && (unit === "theme" || unit === "game")) return;
      body[unit] = stored[unit];
  }
}

/** Copies one validated unit from `from` into `into`. */
function copyUnit(
  into: Record<string, unknown>,
  from: Readonly<Record<string, unknown>>,
  unit: SettingsUnit,
): void {
  const input = into.input as Record<string, unknown>;
  const source = from.input as Record<string, unknown>;
  if (unit === "input.bindings") input.bindings = source.bindings;
  else if (unit === "input") into.input = { ...source, bindings: input.bindings };
  else if (from[unit] !== undefined) into[unit] = from[unit];
}

/** The result for text that is used in full or not at all. */
function whole(
  rejected: SettingsRejection | null,
  problems: readonly ValidationProblem[] = [],
): SettingsReadResult {
  return { document: DEFAULT_SETTINGS, rejected, problems, resetUnits: [] };
}

/** The problems a thrown document error carries (or its message). */
function problemsOfError(error: unknown): ValidationProblem[] {
  if (isToyArtError(error) && error.problems.length > 0) return [...error.problems];
  return [{ path: "", message: error instanceof Error ? error.message : String(error) }];
}

/**
 * Stored text → the settings to use, never throwing (I11). Null text: defaults, no rejection.
 * Unparsable or non-object text: "parse". A newer `formatVersion` than this build: "newer" (defaults). Anything
 * else is migrated and validated per unit; invalid units fall back to their defaults ("invalid").
 */
export function readSettingsText(text: string | null): SettingsReadResult {
  if (text === null) return whole(null);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return whole("parse", [{ path: "", message: `not valid JSON: ${(error as Error).message}` }]);
  }
  if (!isPlainObject(raw)) {
    return whole("parse", [{ path: "", message: "expected a JSON object" }]);
  }
  const version = raw.formatVersion;
  if (typeof version === "number" && version > settingsFormat.formatVersion) {
    return whole("newer", [{
      path: "formatVersion",
      message: `stored version ${version} is newer than ${settingsFormat.formatVersion}`,
    }]);
  }
  let stored: Record<string, unknown>;
  try {
    stored = migrateDocument(settingsFormat, raw, { checkLeaves: false }).body as never;
  } catch (error) {
    return { ...whole("invalid", problemsOfError(error)), resetUnits: [...SETTINGS_UNITS] };
  }
  const problems: ValidationProblem[] = [];
  for (const key of Object.keys(stored)) {
    if (!ENVELOPE_KEYS.has(key) && !Object.hasOwn(settingsFormat.fields, key)) {
      problems.push({ path: key, message: `unknown key "${key}" (dropped)` });
    }
  }
  const assembled = defaultBody();
  const resetUnits: SettingsUnit[] = [];
  for (const unit of SETTINGS_UNITS) {
    const trial = defaultBody();
    placeUnit(trial, stored, unit);
    const found = settingsProblems(trial);
    if (found.length === 0) {
      copyUnit(assembled, trial, unit);
    } else {
      resetUnits.push(unit);
      problems.push(...found);
    }
  }
  try {
    const document = loadDocument(
      settingsFormat,
      { type: settingsFormat.type, formatVersion: settingsFormat.formatVersion, ...assembled },
      { registry: null, checkLeaves: false },
    );
    return { document, rejected: problems.length > 0 ? "invalid" : null, problems, resetUnits };
  } catch (error) {
    return {
      ...whole("invalid", [...problems, ...problemsOfError(error)]),
      resetUnits: [...SETTINGS_UNITS],
    };
  }
}

/**
 * Validates a complete candidate document (after a patch merge) and returns it frozen, or the
 * problems. Used by `settings.update`, `reset` and `setGame` (TAE9013).
 */
export function checkSettingsDocument(
  candidate: Readonly<Record<string, unknown>>,
): { readonly document: Readonly<SettingsDocument> } | { readonly problems: ValidationProblem[] } {
  try {
    return {
      document: loadDocument(settingsFormat, candidate, { registry: null, checkLeaves: false }),
    };
  } catch (error) {
    return { problems: problemsOfError(error) };
  }
}
