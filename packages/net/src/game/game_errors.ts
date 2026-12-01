/**
 * The client's view of a Game error (M10 contract §12.1): `GameErrorInfo` (code, String Table key,
 * parameters) and `GameActionError` (TAE8112), which `callAction` rejects with when the server
 * answers `GameActionResult{ ok: false }`.
 *
 * @module
 */

import { ToyArtError } from "@toyart/core";
import type { GameError } from "../generated/protocol.g.ts";
import { realtimeErrorTemplates } from "../realtime/realtime_errors.ts";

/** A Game error as the server sent it. */
export interface GameErrorInfo {
  /** Stable code, e.g. "TOY1001" or an engine "TAE89xx". */
  readonly code: string;
  /** String Table key, e.g. "game.errors.notInReach". */
  readonly key: string;
  /** Named parameters for the localized text. */
  readonly params: Readonly<Record<string, string>>;
}

/** The info of a wire `GameError` (later duplicates of a parameter name win). */
export function gameErrorInfoOf(error: GameError): GameErrorInfo {
  const params: Record<string, string> = {};
  for (const param of error.params) params[param.name] = param.value;
  return Object.freeze({ code: error.code, key: error.key, params: Object.freeze(params) });
}

/** TAE8112: a Game Action failed on the server; `gameError` says how. */
export class GameActionError extends ToyArtError {
  /** The Game Action's name. */
  readonly action: string;
  /** The server's code, key and parameters. */
  readonly gameError: GameErrorInfo;

  constructor(action: string, gameError: GameErrorInfo) {
    const template = realtimeErrorTemplates.gameActionFailed;
    const params = { action, code: gameError.code, key: gameError.key, params: gameError.params };
    super({
      code: template.code,
      title: template.title,
      what: template.what(params),
      why: template.why(params),
      fix: template.fix(params),
      details: {
        action,
        code: gameError.code,
        key: gameError.key,
        params: { ...gameError.params },
      },
    });
    this.name = "GameActionError";
    this.action = action;
    this.gameError = gameError;
  }
}
