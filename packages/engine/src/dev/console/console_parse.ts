/**
 * Parsing one Console Command line (M05 contract §15.1): whitespace-separated tokens, `"…"`
 * quotes with `\"` and `\\` escapes, and the argument kinds (`number` finite decimals, `boolean`
 * `on|off|true|false|1|0`, `assetId` through `isAssetId`, `entity` an EntityId or a Stable ID).
 *
 * Internal module of the Console Command registry.
 *
 * @module
 */

import { type EntityId, isStableId, type World } from "@toyart/core";
import { isAssetId } from "@toyart/assets";

/** The kinds a Console Command argument may declare. */
export type ConsoleArgKind = "string" | "number" | "boolean" | "assetId" | "entity";

/** A line split into tokens, or why it could not be split. */
export type TokenizeResult =
  | { readonly ok: true; readonly tokens: readonly string[] }
  | { readonly ok: false; readonly reason: string };

/** Splits a line into tokens; a quoted token may contain spaces and escaped quotes. */
export function tokenizeLine(line: string): TokenizeResult {
  const tokens: string[] = [];
  let current = "";
  let inToken = false;
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted) {
      if (char === "\\" && (line[i + 1] === '"' || line[i + 1] === "\\")) {
        current += line[i + 1];
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
      inToken = true;
    } else if (/\s/.test(char)) {
      if (inToken) tokens.push(current);
      current = "";
      inToken = false;
    } else {
      current += char;
      inToken = true;
    }
  }
  if (quoted) return { ok: false, reason: "unterminated quote" };
  if (inToken) tokens.push(current);
  return { ok: true, tokens };
}

const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const ENTITY_ID = /^\d+$/;

/**
 * The value of `token` for an argument of `kind`, or undefined when it does not parse. `entity`
 * resolves an EntityId of a live Entity or the Stable ID of one to its EntityId.
 */
export function parseConsoleArgument(
  kind: ConsoleArgKind,
  token: string,
  world: World,
): string | number | boolean | undefined {
  switch (kind) {
    case "number": {
      const value = Number(token);
      return DECIMAL.test(token) && Number.isFinite(value) ? value : undefined;
    }
    case "boolean":
      if (token === "on" || token === "true" || token === "1") return true;
      if (token === "off" || token === "false" || token === "0") return false;
      return undefined;
    case "assetId":
      return isAssetId(token) ? token : undefined;
    case "entity":
      return parseEntity(token, world);
    case "string":
      return token;
  }
}

/** A live Entity by EntityId or Stable ID. */
function parseEntity(token: string, world: World): number | undefined {
  if (ENTITY_ID.test(token)) {
    const id = Number(token) as EntityId;
    return Number.isSafeInteger(id) && world.get(id) !== undefined ? id : undefined;
  }
  if (!isStableId(token)) return undefined;
  const hasIndex = world.registry.resources().some((resource) => resource.name === "stableIds");
  return hasIndex ? world.resource("stableIds").get(token) : undefined;
}
