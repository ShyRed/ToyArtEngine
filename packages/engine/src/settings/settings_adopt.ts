/**
 * Reading the Account's copy of the settings document (M06 contract §13.3): the same pipeline as
 * a local load (`readSettingsText`: parse, migrate, validate per unit), except that a unit the
 * Account copy gets wrong keeps its **current local** value instead of its default. Pure: the
 * store applies the result and logs the rejection (TAE8004).
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import type { SettingsDocument } from "./settings_format.ts";
import {
  checkSettingsDocument,
  readSettingsText,
  SETTINGS_UNITS,
  type SettingsUnit,
} from "./settings_read.ts";

/** What {@link readAccountSettings} made of the Account's text. */
export type AccountSettingsRead =
  | { readonly document: Readonly<SettingsDocument> }
  | { readonly reason: string; readonly problems: readonly ValidationProblem[] };

/** Copies one unit of `local` into `body` (a mutable JSON copy of a settings document). */
function keepLocalUnit(
  body: Record<string, unknown>,
  local: Readonly<SettingsDocument>,
  unit: SettingsUnit,
): void {
  const input = body.input as Record<string, unknown>;
  switch (unit) {
    case "input.bindings":
      input.bindings = local.input.bindings;
      return;
    case "input":
      body.input = { ...local.input, bindings: input.bindings };
      return;
    case "locale":
    case "quality":
      if (local[unit] === undefined) delete body[unit];
      else body[unit] = local[unit];
      return;
    default:
      body[unit] = local[unit];
  }
}

/**
 * The document to adopt from the Account's `text`, or why nothing can be used: unparsable text,
 * a newer `formatVersion` than this build, or no valid unit. Invalid units keep `local`'s values.
 */
export function readAccountSettings(
  text: string,
  local: Readonly<SettingsDocument>,
): AccountSettingsRead {
  const result = readSettingsText(text);
  if (result.rejected === "parse") {
    return { reason: "it is not a JSON object", problems: result.problems };
  }
  if (result.rejected === "newer") {
    return { reason: "its formatVersion is newer than this build", problems: result.problems };
  }
  if (result.resetUnits.length === SETTINGS_UNITS.length) {
    return { reason: "no unit is valid", problems: result.problems };
  }
  const body = JSON.parse(JSON.stringify(result.document)) as Record<string, unknown>;
  for (const unit of result.resetUnits) keepLocalUnit(body, local, unit);
  const checked = checkSettingsDocument(body);
  if ("problems" in checked) return { reason: "the merged document is invalid", ...checked };
  return checked;
}
