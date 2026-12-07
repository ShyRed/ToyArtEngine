/**
 * A fake online Game for kit tests (M16 contract §2.2): replaces the `gameLink` handle of a
 * headless Game with an object whose `room` and `actions` the test drives (join, leave, server
 * events, Game Action answers). Kit code only reaches the Game through that handle.
 *
 * Test support; not part of the public API.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { GameActionDescriptor, GameEventDescriptor } from "@toyart/net";
import type { GameBase } from "../../game.ts";

/** One recorded Game Action call. */
export interface FakeCall {
  readonly action: string;
  readonly request: unknown;
  /** The `player` call option (a Local Player slot), when one was given. */
  readonly player?: number;
}

/** The fake Game's controls. */
export interface FakeOnlineGame {
  /** Joins (true) or leaves (false) the fake Room; listeners run. */
  setOnline(online: boolean): void;
  /** Delivers a server Game event to `onEvent` handlers. */
  emit<T>(event: GameEventDescriptor<T>, payload: T, serverTick?: number): void;
  /** Every Game Action call so far. */
  readonly calls: FakeCall[];
  /** Answers Game Action calls by name (default: rejects). */
  answer(action: string, handler: (request: unknown) => unknown): void;
  /** What `room.realtime.clock.serverNow()` answers while online (the shared clock, Unix ms). */
  serverTimeMs: number;
}

/**
 * Puts a fake online Game behind `world`'s `gameLink` (keeping the real Game's other members) and
 * returns its controls. Starts offline.
 */
export function installFakeOnlineGame(world: World, base: GameBase): FakeOnlineGame {
  const roomListeners = new Set<(room: unknown) => void>();
  const eventHandlers = new Map<string, Set<(payload: unknown, tick: number) => void>>();
  const answers = new Map<string, (request: unknown) => unknown>();
  let info: { roomId: string; level: string } | null = null;
  const fake: FakeOnlineGame = {
    calls: [],
    serverTimeMs: 0,
    setOnline(online) {
      info = online ? { roomId: "room-1", level: "level.test" } : null;
      for (const listener of [...roomListeners]) listener(room);
    },
    emit(event, payload, serverTick = 0) {
      for (const handler of [...(eventHandlers.get(event.name) ?? [])]) {
        handler(payload, serverTick);
      }
    },
    answer(action, handler) {
      answers.set(action, handler);
    },
  };
  const room = Object.create(base.room, {
    info: { get: () => info },
    realtime: {
      get: () => info === null ? null : { clock: { serverNow: () => fake.serverTimeMs } },
    },
    onChange: {
      value: (listener: (room: unknown) => void) => {
        roomListeners.add(listener);
        return () => roomListeners.delete(listener);
      },
    },
  });
  const actions = Object.create(base.actions, {
    onEvent: {
      value: (event: GameEventDescriptor<unknown>, handler: (p: unknown, t: number) => void) => {
        let set = eventHandlers.get(event.name);
        if (set === undefined) eventHandlers.set(event.name, set = new Set());
        set.add(handler);
        return () => set!.delete(handler);
      },
    },
    call: {
      value: (
        action: GameActionDescriptor<unknown, unknown>,
        request: unknown,
        options?: { readonly player?: number },
      ) => {
        const player = options?.player;
        fake.calls.push(
          player === undefined
            ? { action: action.name, request }
            : { action: action.name, request, player },
        );
        const handler = answers.get(action.name);
        if (handler === undefined) return Promise.reject(new Error(`no answer for ${action.name}`));
        try {
          return Promise.resolve(handler(request));
        } catch (error) {
          return Promise.reject(error);
        }
      },
    },
  });
  const game = Object.create(base, {
    room: { value: room },
    actions: { value: actions },
  }) as GameBase;
  world.resource("gameLink").game = game;
  return fake;
}
