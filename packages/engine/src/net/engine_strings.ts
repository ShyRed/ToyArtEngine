/**
 * The engine's String Table keys for Game errors and the M10 Screens, with their English fallbacks
 * (M10 contract §13.2, §15.2). `game.actions.localize` uses a fallback when the Game's String
 * Tables do not have the key: engine keys (`engine.errors.*`, `engine.inventory.*`,
 * `engine.net.waitingForPlayers.*`, M16's `engine.kit.*` errors) fall back to the text here, every other key to the error's code.
 *
 * Game error parameters are strings and fill `{name}` placeholders. A Game error with a `reason`
 * parameter first looks for `<key>.<reason>` (`engine.errors.levelChangeRefused.notHost`: notInRoom,
 * serverOnly, notHost, invalidLevel, inProgress), then the key. The engine String Tables of the ui
 * package carry the same keys in English and German (I15).
 *
 * @module
 */

import type { GameErrorInfo } from "@toyart/net";
import { ENGINE_ENGLISH_STRINGS } from "@toyart/ui";

/** The engine keys a Game error or an M10 Screen uses (texts: the engine `en` String Table). */
const ENGINE_STRING_KEYS: readonly string[] = [
  "engine.errors.notInRoom",
  "engine.errors.unknownAction",
  "engine.errors.gamePayloadMalformed",
  "engine.errors.gameActionRefused",
  "engine.errors.gameActionTimeout",
  "engine.errors.gameActionFailed",
  "engine.errors.tooManyPendingActions",
  "engine.errors.levelChangeRefused",
  "engine.errors.levelChangeRefused.notInRoom",
  "engine.errors.levelChangeRefused.serverOnly",
  "engine.errors.levelChangeRefused.notHost",
  "engine.errors.levelChangeRefused.invalidLevel",
  "engine.errors.levelChangeRefused.inProgress",
  "engine.errors.unknownItem",
  "engine.errors.persistenceWriteFailed",
  "engine.errors.chunkNotLoaded",
  "engine.errors.editNotAllowed",
  "engine.errors.editRateLimited",
  "engine.errors.invalidEdit",
  "engine.openWorld.loadingHint",
  "engine.inventory.invalidSlot",
  "engine.inventory.notEnough",
  "engine.inventory.full",
  "engine.net.waitingForPlayers.title",
  "engine.net.waitingForPlayers.body",
  // M16 §18.3: the Gameplay Kit's built-in Game Action errors.
  "engine.kit.gone",
  "engine.kit.tooFar",
  "engine.kit.notCollectible",
  "engine.kit.unknownDialogue",
  "engine.kit.unknownChoice",
  "engine.kit.conditionsFailed",
  "engine.kit.notBuildable",
  "engine.kit.notRemovable",
  "engine.kit.notOwner",
];

/**
 * English text of every engine key a Game error or an M10 Screen uses: read from the engine `en`
 * String Table of `@toyart/ui` (M22 §2.3: one copy of the texts in the bundle).
 */
export const ENGINE_STRINGS: Readonly<Record<string, string>> = /* @__PURE__ */ Object.freeze(
  Object.fromEntries(ENGINE_STRING_KEYS.map((key) => [key, ENGINE_ENGLISH_STRINGS[key]])),
);

/** The lookup `localizeGameError` needs: the ui localization's `has` and `t`. */
export interface GameErrorStrings {
  has(key: string): boolean;
  t(key: string, args?: Readonly<Record<string, string>>): string;
}

/** True for the keys the engine owns (their fallback is {@link ENGINE_STRINGS}). */
export function isEngineKey(key: string): boolean {
  return key.startsWith("engine.");
}

/** `{name}` placeholders of `text` filled from `params`; unknown names stay as written. */
export function fillPlaceholders(text: string, params: Readonly<Record<string, string>>): string {
  return text.replace(
    /\{([A-Za-z0-9_]+)\}/g,
    (match, name: string) => Object.hasOwn(params, name) ? params[name] : match,
  );
}

/** The engine's English text of a Game error, or null when the key is not an engine key it knows. */
export function engineFallbackText(error: GameErrorInfo): string | null {
  if (!isEngineKey(error.key)) return null;
  const reason = error.params.reason;
  const specific = reason === undefined ? undefined : ENGINE_STRINGS[`${error.key}.${reason}`];
  const text = specific ?? ENGINE_STRINGS[error.key];
  return text === undefined ? null : fillPlaceholders(text, error.params);
}

/**
 * The Player-facing text of a Game error: the String Table message of its key with the
 * parameters; when the tables lack the key, the engine's English text for engine keys, else the
 * error's code.
 */
export function localizeGameError(strings: GameErrorStrings | null, error: GameErrorInfo): string {
  if (strings !== null) {
    const reason = error.params.reason;
    const specific = reason === undefined ? null : `${error.key}.${reason}`;
    if (specific !== null && strings.has(specific)) return strings.t(specific, error.params);
    if (strings.has(error.key)) return strings.t(error.key, error.params);
  }
  return engineFallbackText(error) ?? error.code;
}
