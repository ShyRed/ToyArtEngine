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

/** English text of every engine key a Game error or an M10 Screen uses. */
export const ENGINE_STRINGS: Readonly<Record<string, string>> = Object.freeze({
  "engine.errors.notInRoom": "Join a Room first.",
  "engine.errors.unknownAction": "The server does not know this action.",
  "engine.errors.gamePayloadMalformed": "The server could not read the request.",
  "engine.errors.gameActionRefused": "Not possible right now.",
  "engine.errors.gameActionTimeout": "The server took too long to answer.",
  "engine.errors.gameActionFailed": "Something went wrong on the server.",
  "engine.errors.tooManyPendingActions": "Too many requests at once; wait a moment.",
  "engine.errors.levelChangeRefused": "The Level cannot change now.",
  "engine.errors.levelChangeRefused.notInRoom": "Join a Room before changing the Level.",
  "engine.errors.levelChangeRefused.serverOnly": "Only the server changes the Level.",
  "engine.errors.levelChangeRefused.notHost": "Only the host can change the Level.",
  "engine.errors.levelChangeRefused.invalidLevel": "There is no Level {level}.",
  "engine.errors.levelChangeRefused.inProgress": "The Level is already changing.",
  "engine.errors.unknownItem": "This item does not exist.",
  "engine.errors.persistenceWriteFailed": "Saving failed; try again.",
  "engine.errors.chunkNotLoaded": "That area is still loading; try again in a moment.",
  "engine.errors.editNotAllowed": "You cannot build or sculpt here.",
  "engine.errors.editRateLimited": "Too many edits at once; slow down a little.",
  "engine.errors.invalidEdit": "That edit is not possible.",
  "engine.openWorld.loadingHint": "Loading the area ahead…",
  "engine.inventory.invalidSlot": "That inventory slot does not exist.",
  "engine.inventory.notEnough": "Not enough items.",
  "engine.inventory.full": "The inventory is full.",
  "engine.net.waitingForPlayers.title": "Loading the next Level",
  "engine.net.waitingForPlayers.body": "Waiting for other players…",
  // M16 §18.3: the Gameplay Kit's built-in Game Action errors.
  "engine.kit.gone": "That is no longer there.",
  "engine.kit.tooFar": "Too far away; move closer.",
  "engine.kit.notCollectible": "That cannot be picked up.",
  "engine.kit.unknownDialogue": "This conversation is not available.",
  "engine.kit.unknownChoice": "That answer is not available.",
  "engine.kit.conditionsFailed": "That answer is not possible right now.",
  "engine.kit.notBuildable": "That cannot be built here.",
  "engine.kit.notRemovable": "That cannot be removed.",
  "engine.kit.notOwner": "Someone else controls that right now.",
});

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
