/**
 * `game.actions` and `game.tables` (M10 contract §13.2, §13.3): the Game's Game Actions, events
 * and data tables. This file holds the types and the offline implementation: every call rejects
 * with TAE8111, events never fire, and `localize` reads the String Tables with the engine's
 * fallbacks. `realtime_actions.ts` is the online one, `game_tables.ts` the Asset-backed tables.
 *
 * @module
 */

import {
  type DataTableDescriptor,
  type GameActionDescriptor,
  GameActionError,
  type GameErrorInfo,
  type GameEventDescriptor,
  realtimeErrors,
} from "@toyart/net";
import type { LocalPlayerSlot } from "@toyart/input";
import { type GameErrorStrings, localizeGameError } from "./engine_strings.ts";

/** `game.actions`: call Game Actions, listen to Game events, localize Game errors. */
export interface GameActions {
  /**
   * Calls a Game Action in the Room. Rejects with `GameActionError` (TAE8112), TAE8113 on timeout,
   * TAE8111 when offline, TAE8114 for an invalid payload. `options.player` (M20 §11.5) calls it
   * for that Local Player's guest seat (default slot 0; a slot without a seat: TAE8007).
   */
  call<Req, Res>(
    action: GameActionDescriptor<Req, Res>,
    request: Req,
    options?: { readonly timeoutMs?: number; readonly player?: LocalPlayerSlot },
  ): Promise<Res>;
  /** Game Actions waiting for their result. */
  readonly pending: number;
  /** Calls `handler` for every event of this kind; returns the unsubscribe function. */
  onEvent<T>(
    event: GameEventDescriptor<T>,
    handler: (payload: T, serverTick: number) => void,
  ): () => void;
  /** Localizes a Game error through the String Tables: key with params; fallback: engine text for engine keys, else the code. */
  localize(error: GameActionError | GameErrorInfo): string;
  /** Calls `listener` when the pending count changes. */
  onChange(listener: (actions: GameActions) => void): () => void;
}

/** `game.tables`: the Game's data tables. */
export interface GameTables {
  /** Loads the `dataTable` Asset, validates every row and caches it per Asset; TAE8118 lists the problems. */
  get<Row>(table: DataTableDescriptor<Row>): Promise<ReadonlyMap<string, Row>>;
}

/**
 * `game.actions` without a realtime connection: calls reject with TAE8111; `localize` reads
 * `strings` (the ui String Tables) with the engine's fallbacks.
 */
export function offlineGameActions(
  strings: () => GameErrorStrings | null = () => null,
): GameActions {
  const actions: GameActions = {
    call: (action) =>
      Promise.reject(
        realtimeErrors.notConnected({
          site: `game.actions.call(${action.name})`,
          status: "offline",
        }),
      ),
    pending: 0,
    onEvent: () => () => {},
    localize: (error) =>
      localizeGameError(strings(), error instanceof GameActionError ? error.gameError : error),
    onChange: () => () => {},
  };
  return actions;
}
