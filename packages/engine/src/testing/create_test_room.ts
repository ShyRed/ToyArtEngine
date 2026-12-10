/**
 * `createTestRoom` (M24 §6.2, QA-25): headless client Games in one Room of the fake realtime
 * server of `@toyart/net/testing`, on one fake clock, with seeded network conditions per client.
 * Network logic (interpolation, prediction, resume, ownership) is tested here on a stepped clock
 * instead of in a browser on the wall clock.
 *
 * - One fake clock drives the fake realtime server, every fake socket, every realtime client
 *   (`now`, `wallClock`, `timers`, the network simulator) and so every client's estimated server
 *   clock; nothing on the network path reads `performance.now()` or `Date.now()`.
 * - Each client is a {@link TestWorld} (`createTestWorld` with `world`) signed in as its own guest
 *   on a fake Game server (`createFakeServer`, one cookie jar per client) with `multiplayer.mode`
 *   "auto": it quick joins the Room of its Level. `createTestRoom` resolves once every client is
 *   in that one Room.
 * - `step(n)` runs `n` server Ticks: within each, the clients step their own Ticks (60 Hz by
 *   default) at their times on the clock, then the server sends its Snapshots.
 *
 * @module
 */

import {
  createFakeRealtimeClock,
  createFakeRealtimeServer,
  createFakeServer,
  type FakeRealtimeClock,
  type FakeRealtimeServer,
  type FakeServer,
} from "@toyart/net/testing";
import type { HeadlessGameOptions } from "../game_options.ts";
import { createFastTurn, type FastTurn } from "./fast_turn.ts";
import { startTestWorld, type TestWorld, type TestWorldOptions } from "./create_test_world.ts";
import {
  conditionsOf,
  DEFAULT_NETWORK_SEED,
  type NetworkConditions,
  simulationSettings,
} from "./test_room_network.ts";

export type { NetworkConditions } from "./test_room_network.ts";

/** Options of {@link createTestRoom}. */
export interface TestRoomOptions {
  /** Number of headless client Games, 1–8; default 2. */
  readonly clients?: number;
  /** Options for every client's `createTestWorld`. */
  readonly world?: TestWorldOptions;
  /** Per client or one for all. */
  readonly network?: NetworkConditions | readonly NetworkConditions[];
  /** Server Tick rate; default 20 Hz. */
  readonly tickRateHz?: number;
}

/** Headless clients in one Room of a fake realtime server, on one fake clock. */
export interface TestRoom {
  readonly clients: readonly TestWorld[];
  /** The fake realtime server of `@toyart/net/testing`. */
  readonly server: FakeRealtimeServer;
  /** Advances the shared clock by one server Tick and steps every client by the Ticks that fit. */
  step(ticks?: number): Promise<void>;
  /** Changes one client's conditions from the next message on. */
  setNetwork(client: number, conditions: NetworkConditions): void;
  /** Drops the client's socket; it resumes on the next steps (M09 resume). */
  dropConnection(client: number): void;
  dispose(): Promise<void>;
}

/** Most clients one Test Room holds. */
const MAX_CLIENTS = 8;
/** Clock turns `createTestRoom` waits for one client's sign-in and join before it fails. */
const JOIN_TURNS = 2_000;
/** Clock time per turn of that wait once the first turns did not join, ms. */
const JOIN_TURN_MS = 5;
/** Float slack when a client Tick falls on the end of a server Tick, ms. */
const TICK_EPSILON_MS = 1e-6;

/** Starts the clients and resolves once all of them are in one Room (see the module doc). */
export async function createTestRoom(options: TestRoomOptions = {}): Promise<TestRoom> {
  const count = options.clients ?? 2;
  if (!Number.isInteger(count) || count < 1 || count > MAX_CLIENTS) {
    throw new RangeError(`createTestRoom({ clients }) must be 1–${MAX_CLIENTS}, got ${count}`);
  }
  const tickRateHz = options.tickRateHz ?? 20;
  if (!Number.isFinite(tickRateHz) || tickRateHz <= 0) {
    throw new RangeError(`createTestRoom({ tickRateHz }) must be positive, got ${tickRateHz}`);
  }
  const turns = createFastTurn();
  const clock = createFakeRealtimeClock({ settle: turns.turn });
  const server = createFakeRealtimeServer({ clock, tickRateHz });
  const http = createFakeServer();
  const clients: TestWorld[] = [];
  try {
    for (let index = 0; index < count; index++) {
      const conditions = conditionsOf(options.network, index);
      const world = await startTestWorld(
        options.world ?? {},
        clientOptions(clock, server, http, conditions),
      );
      clients.push(world);
      await joined(clock, world, index);
    }
    const roomId = clients[0].game.room.info?.roomId;
    if (clients.some((client) => client.game.room.info?.roomId !== roomId)) {
      throw new Error("createTestRoom: the clients joined different Rooms");
    }
  } catch (error) {
    for (const client of clients) await client.dispose();
    turns.close();
    throw error;
  }
  return new TestRoomHandle(clients, server, clock, tickRateHz, turns);
}

/** The `createGame` options that put a client on the fake servers and the shared clock. */
function clientOptions(
  clock: FakeRealtimeClock,
  server: FakeRealtimeServer,
  http: FakeServer,
  conditions: NetworkConditions,
): Omit<Partial<HeadlessGameOptions>, "headless"> {
  return {
    serverUrl: http.url,
    account: { enabled: true },
    multiplayer: { mode: "auto" },
    net: {
      fetch: withHealth(http.browser().fetch),
      webSocket: server.webSocket,
      realtime: {
        now: clock.now,
        wallClock: clock.wallClock,
        timers: clock.timers,
        simulation: simulationSettings(conditions),
        simulationSeed: conditions.seed ?? DEFAULT_NETWORK_SEED,
      },
    },
  };
}

/** The fake Game server's `fetch`, plus the `/healthz` answer the engine's join asks for first. */
function withHealth(fetchFn: typeof fetch): typeof fetch {
  return (input, init) =>
    new URL(input instanceof Request ? input.url : String(input)).pathname === "/healthz"
      ? Promise.resolve(Response.json({ status: "ok" }))
      : fetchFn(input, init);
}

/** Turns the clock until `world` signed in and joined a Room; fails after {@link JOIN_TURNS}. */
async function joined(clock: FakeRealtimeClock, world: TestWorld, index: number): Promise<void> {
  const room = world.game.room;
  for (let turn = 0; turn < JOIN_TURNS; turn++) {
    if (room.info !== null && room.playerId !== null) return;
    await clock.advance(turn < 100 ? 0 : JOIN_TURN_MS);
  }
  throw new Error(
    `createTestRoom: client ${index} did not join a Room (status ${room.status}, error ${
      room.realtime?.lastError?.code ?? "none"
    })`,
  );
}

/** The {@link TestRoom} of started, joined clients. */
class TestRoomHandle implements TestRoom {
  readonly clients: readonly TestWorld[];
  readonly server: FakeRealtimeServer;
  readonly #clock: FakeRealtimeClock;
  readonly #turns: FastTurn;
  readonly #serverTickMs: number;
  /** Client Ticks stepped since the room started, per client (their times on the clock). */
  readonly #clientTicks: number[];
  /** Clock time at which the room started stepping, ms. */
  readonly #startMs: number;
  #serverTicks = 0;
  #disposed = false;

  constructor(
    clients: readonly TestWorld[],
    server: FakeRealtimeServer,
    clock: FakeRealtimeClock,
    tickRateHz: number,
    turns: FastTurn,
  ) {
    this.clients = clients;
    this.server = server;
    this.#clock = clock;
    this.#turns = turns;
    this.#serverTickMs = 1000 / tickRateHz;
    this.#clientTicks = clients.map(() => 0);
    this.#startMs = clock.now();
  }

  async step(ticks = 1): Promise<void> {
    if (!Number.isInteger(ticks) || ticks < 0) {
      throw new RangeError(`TestRoom.step(ticks) needs a whole number ≥ 0, got ${ticks}`);
    }
    for (let tick = 0; tick < ticks; tick++) await this.#serverTick();
  }

  setNetwork(client: number, conditions: NetworkConditions): void {
    this.#realtimeOf(client).simulation.set(simulationSettings(conditions));
  }

  dropConnection(client: number): void {
    const playerId = this.#client(client).game.room.playerId;
    if (playerId === null) throw new Error(`TestRoom: client ${client} is not in a Room`);
    this.server.drop(playerId);
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const client of this.clients) await client.dispose();
    await this.#clock.advance(0);
    this.#turns.close();
  }

  /** One server Tick: every client Tick due within it at its time, then the Snapshots. */
  async #serverTick(): Promise<void> {
    const end = this.#startMs + (this.#serverTicks + 1) * this.#serverTickMs;
    for (;;) {
      const next = this.#nextClientTick();
      if (next === null || next.at > end + TICK_EPSILON_MS) break;
      await this.#advanceTo(next.at);
      this.clients[next.index].step(1);
      this.#clientTicks[next.index] += 1;
    }
    await this.#advanceTo(end);
    this.server.tick();
    this.#serverTicks += 1;
    await this.#clock.advance(0); // the Snapshots arrive (or enter their delay line)
  }

  /** The client whose next Tick comes first, and when. */
  #nextClientTick(): { index: number; at: number } | null {
    let best: { index: number; at: number } | null = null;
    for (let index = 0; index < this.clients.length; index++) {
      const tickMs = 1000 / this.clients[index].game.time.tickRate;
      const at = this.#startMs + (this.#clientTicks[index] + 1) * tickMs;
      if (best === null || at < best.at) best = { index, at };
    }
    return best;
  }

  async #advanceTo(at: number): Promise<void> {
    const delta = at - this.#clock.now();
    await this.#clock.advance(delta > 0 ? delta : 0);
  }

  #client(index: number): TestWorld {
    const client = this.clients[index];
    if (client === undefined) {
      throw new RangeError(`TestRoom: no client ${index} (it has ${this.clients.length})`);
    }
    return client;
  }

  #realtimeOf(index: number) {
    const realtime = this.#client(index).game.room.realtime;
    if (realtime === null) throw new Error(`TestRoom: client ${index} has no realtime client`);
    return realtime;
  }
}
