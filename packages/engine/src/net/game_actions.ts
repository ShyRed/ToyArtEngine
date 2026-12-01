/**
 * `game.actions` and `game.tables` (M10 contract §13.2, §13.3): the Game's Game Actions, events
 * and data tables. This file holds the types and the implementations a Game has before the realtime
 * side is wired: offline every call rejects with TAE8111, events never fire, and `localize` uses the
 * code.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import {
  type DataTableDescriptor,
  type GameActionDescriptor,
  GameActionError,
  type GameErrorInfo,
  type GameEventDescriptor,
  realtimeErrors,
} from "@toyart/net";

/** `game.actions`: call Game Actions, listen to Game events, localize Game errors. */
export interface GameActions {
  /**
   * Calls a Game Action in the Room. Rejects with `GameActionError` (TAE8112), TAE8113 on timeout,
   * TAE8111 when offline, TAE8114 for an invalid payload.
   */
  call<Req, Res>(
    action: GameActionDescriptor<Req, Res>,
    request: Req,
    options?: { readonly timeoutMs?: number },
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

/** `game.actions` without a realtime connection: calls reject with TAE8111. */
export function offlineGameActions(): GameActions {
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
    localize: (error) => (error instanceof GameActionError ? error.gameError : error).code,
    onChange: () => () => {},
  };
  return actions;
}

/**
 * `game.tables` before the Asset-backed loader is wired: every table rejects with TAE8118. The
 * rows of a table never depend on the connection; the loader replaces this.
 */
export function unavailableGameTables(): GameTables {
  return {
    get: (table) =>
      Promise.reject(
        realtimeErrors.dataTableInvalid(
          { table: table.name, assetId: table.assetId, reason: "tables are not loaded yet" },
          [] as ValidationProblem[],
        ),
      ),
  };
}
