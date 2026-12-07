/**
 * Test support of the kit's interaction, pickup, checkpoint, Signal, combat and enemy tests (not
 * exported): a headless Game with kit Plugins (Rapier is not loaded unless a test starts the Game,
 * so positions only change where a test or a kit System writes them), trigger events emitted by
 * hand, event capture, and a fake Room: the `gameLink` Resource is pointed at a proxy of the Game
 * whose `room` and `actions` record what the kit sends and let the test answer.
 *
 * @module
 */

import {
  createGame,
  definePlugin,
  type Entity,
  type EntityId,
  type EventName,
  type EventTypes,
  type HeadlessGame,
  type HeadlessGameOptions,
  type Logger,
  type Plugin,
  setLogLevel,
} from "../../../mod.ts";
import { NetEntity, NetRemote } from "@toyart/net";

/** Registers the replication Components a Room would (so tests can mark Remote Copies). */
export const netComponentsForTests: Plugin = definePlugin({
  name: "kitTestNet",
  doc: "netEntity and netRemote for kit tests of the online paths.",
  components: [NetEntity, NetRemote],
});

/** A headless Game with `plugins` (and the net Components); physics never loads unless started. */
export function kitGame(
  plugins: readonly Plugin[],
  options: Omit<HeadlessGameOptions, "headless" | "plugins"> = {},
): HeadlessGame {
  setLogLevel("physics", "off"); // TAE6001: Ticks run without Rapier on purpose
  setLogLevel("audio", "error"); // TAE9801: headless Games play no sound
  return createGame({ ...options, headless: true, plugins: [...plugins, netComponentsForTests] });
}

/** Records every event of `name` from now on (copies of the payloads). */
export function capture<N extends EventName>(
  game: HeadlessGame,
  name: N,
): { readonly events: EventTypes[N][]; poll(): EventTypes[N][] } {
  const reader = game.events.reader(name);
  const events: EventTypes[N][] = [];
  return {
    events,
    poll() {
      for (const event of reader.read()) events.push(structuredClone(event));
      return events;
    },
  };
}

/** Emits `triggerEntered` (as the physics step would) for the next Tick's readers. */
export function enterTrigger(game: HeadlessGame, trigger: EntityId, other: EntityId): void {
  game.events.emit("triggerEntered", { trigger, other });
}

/** Emits `triggerExited`. */
export function exitTrigger(game: HeadlessGame, trigger: EntityId, other: EntityId): void {
  game.events.emit("triggerExited", { trigger, other, reason: "left" });
}

/** A pending Game Action call of the fake Room. */
export interface FakeCall {
  readonly action: string;
  readonly request: unknown;
  readonly player: number | undefined;
  resolve(result: unknown): void;
  reject(error: unknown): void;
}

/** What the fake Room recorded. */
export interface FakeRoom {
  readonly calls: FakeCall[];
  readonly sent: { entity: EntityId; message: string; payload: unknown; player?: number }[];
  readonly ownershipRequests: { entity: EntityId; resolve(granted: boolean): void }[];
  /** The seated Local Players as [slot, playerId] (`room.localPlayers`); slot 0 = playerId. */
  readonly seats: [number, number][];
  /** Delivers an Entity message as if it came from another Player. */
  deliver(message: string, entity: EntityId, payload: unknown): void;
  /** Delivers a Game event. */
  event(name: string, payload: unknown): void;
  /** Leaves the Room (`room.info` null). */
  leave(): void;
}

/** Points the Game's `gameLink` at a proxy whose `room` and `actions` behave like a joined Room. */
export function goOnline(game: HeadlessGame, playerId = 1): FakeRoom {
  const entityHandlers = new Map<string, (...args: unknown[]) => void>();
  const eventHandlers = new Map<string, (payload: unknown, serverTick: number) => void>();
  let info: unknown = { roomId: "room-1" };
  const fake: FakeRoom = {
    calls: [],
    sent: [],
    ownershipRequests: [],
    seats: [[0, playerId]],
    deliver(message, entity, payload) {
      entityHandlers.get(message)?.(game.world, entity, payload, 2);
    },
    event(name, payload) {
      eventHandlers.get(name)?.(payload, 0);
    },
    leave() {
      info = null;
    },
  };
  const room = {
    get info() {
      return info;
    },
    playerId,
    get localPlayers() {
      return new Map<number, number>(fake.seats);
    },
    status: "connected",
    onChange: () => () => {},
    sendEntityMessage(
      entity: EntityId,
      message: { name: string },
      payload: unknown,
      options?: { player?: number },
    ) {
      fake.sent.push({ entity, message: message.name, payload, player: options?.player });
    },
    onEntityMessage(message: { name: string }, handler: (...args: unknown[]) => void) {
      entityHandlers.set(message.name, handler);
      return () => entityHandlers.delete(message.name);
    },
    requestOwnership(entity: EntityId) {
      return new Promise<boolean>((resolve) => fake.ownershipRequests.push({ entity, resolve }));
    },
  };
  const actions = {
    pending: 0,
    call(action: { name: string }, request: unknown, options?: { player?: number }) {
      return new Promise((resolve, reject) => {
        fake.calls.push({ action: action.name, request, player: options?.player, resolve, reject });
      });
    },
    onEvent(event: { name: string }, handler: (payload: unknown, serverTick: number) => void) {
      eventHandlers.set(event.name, handler);
      return () => eventHandlers.delete(event.name);
    },
    localize(error: { gameError?: { code: string }; code?: string }) {
      return `localized ${error.gameError?.code ?? error.code ?? "?"}`;
    },
    onChange: () => () => {},
  };
  const proxy = new Proxy(game, {
    get(target, property) {
      if (property === "room") return room;
      if (property === "actions") return actions;
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  game.world.resource("gameLink").game = proxy;
  return fake;
}

/** Reused empty event list of {@link handContext}. */
const NO_EVENTS: readonly never[] = Object.freeze([]);

/**
 * A System context built by hand for the allocation gates (as `kit_grid_colliders_alloc_test.ts`
 * does): the given query results, the World's Tick time, no unread events, `emit` and the Logger
 * as no-ops. Pass it to `system.run(world, context)`, so only that System is measured.
 */
export function handContext(
  game: HeadlessGame,
  queries: Readonly<Record<string, readonly Entity[]>>,
): never {
  const time = game.world.resource("time");
  const resolved: Record<string, { entities: readonly Entity[] }> = {};
  for (const [name, entities] of Object.entries(queries)) resolved[name] = { entities };
  const log: Logger = {
    category: "engine",
    enabled: () => false,
    debug() {},
    info() {},
    warn() {},
    error() {},
  };
  return {
    name: "kitGate.system",
    phase: "tick",
    time,
    dt: time.fixedDelta,
    queries: resolved,
    events: { read: () => NO_EVENTS, emit() {} },
    log,
  } as never;
}

/** Lets pending promise callbacks run (Game Action results, ownership answers). */
export function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
