/**
 * `game.actions` over the realtime client (M10 contract §13.2): Game Actions go through
 * `RealtimeClient.callAction`, events through `onEvent`, and `localize` through the ui String
 * Tables with the engine's English fallbacks (`engine_strings.ts`). The pending count is the
 * engine's own (the calls made through `game.actions` and the engine's built-in calls of
 * `game.room`); `onChange` fires whenever it changes.
 *
 * While the room is offline (no realtime client, or it went offline) every call rejects with
 * TAE8111 and `onEvent` handlers wait: they are registered on the client and never fire.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import {
  type GameActionDescriptor,
  GameActionError,
  type GameErrorInfo,
  type GameEventDescriptor,
  type RealtimeClient,
  realtimeErrors,
} from "@toyart/net";
import type { LocalPlayerSlot } from "@toyart/input";
import { type GameErrorStrings, localizeGameError } from "./engine_strings.ts";
import type { GameActions } from "./game_actions.ts";

/** What {@link RealtimeGameActions} needs: the client, whether it is usable, the String Tables. */
export interface RealtimeGameActionsOptions {
  /** The Game's realtime client (kept, closed, after the room went offline). */
  readonly client: RealtimeClient;
  /** False while `game.room` is offline: calls reject with TAE8111. */
  readonly online: () => boolean;
  /** The String Tables (`ui.localization`), or null before the ui exists (headless tests). */
  readonly strings: () => GameErrorStrings | null;
}

/** `game.actions` of a Game with a realtime client. */
export class RealtimeGameActions implements GameActions {
  readonly #options: RealtimeGameActionsOptions;
  readonly #listeners = new Set<(actions: GameActions) => void>();
  readonly #log = getLogger("net");
  #pending = 0;

  constructor(options: RealtimeGameActionsOptions) {
    this.#options = options;
  }

  get pending(): number {
    return this.#pending;
  }

  call<Req, Res>(
    action: GameActionDescriptor<Req, Res>,
    request: Req,
    options?: { readonly timeoutMs?: number; readonly player?: LocalPlayerSlot },
  ): Promise<Res> {
    const client = this.#options.client;
    if (!this.#options.online()) {
      return Promise.reject(
        realtimeErrors.notConnected({
          site: `game.actions.call(${action.name})`,
          status: "offline",
        }),
      );
    }
    let result: Promise<Res>;
    try {
      result = client.callAction(action, request, options);
    } catch (error) {
      return Promise.reject(error);
    }
    this.#setPending(this.#pending + 1);
    const settle = () => this.#setPending(this.#pending - 1);
    result.then(settle, settle);
    return result;
  }

  onEvent<T>(
    event: GameEventDescriptor<T>,
    handler: (payload: T, serverTick: number) => void,
  ): () => void {
    return this.#options.client.onEvent(event, handler);
  }

  localize(error: GameActionError | GameErrorInfo): string {
    const info = error instanceof GameActionError ? error.gameError : error;
    return localizeGameError(this.#options.strings(), info);
  }

  onChange(listener: (actions: GameActions) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #setPending(pending: number): void {
    this.#pending = pending;
    for (const listener of [...this.#listeners]) {
      try {
        listener(this);
      } catch (error) {
        this.#log.error(
          `a game.actions.onChange listener threw: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }
}
