/**
 * Test support for the replication tests (not shipped API, not exported): a small in-memory
 * {@link RealtimeClient}. Tests set its status, Welcome, Room and clock directly, deliver server
 * messages with `deliver`, and read what replication sent from `sent`. The Component name table
 * assigns ids from 1 in the order names are declared, like a Room does.
 *
 * @module
 */

import type {
  EntityMessageDescriptor,
  GameActionDescriptor,
  GameEventDescriptor,
} from "../game/descriptors.ts";
import { notImplemented } from "../realtime/m10_stubs.ts";
import type { ToyArtError } from "@toyart/core";
import type {
  ProtocolMessage,
  ProtocolMessageType,
  RoomInfo,
  ToServerMessage,
} from "../generated/protocol.g.ts";
import type {
  ClockSync,
  ComponentNameTable,
  JoinedRoom,
  NetStats,
  NetworkSimulation,
  OwnershipOutcome,
  RealtimeClient,
  RealtimeEncoding,
  RealtimeStatus,
  WelcomeInfo,
} from "../realtime/realtime_types.ts";

type Handler = (data: unknown) => void;

/** The Welcome the fake uses unless a test overrides fields. */
export const FAKE_WELCOME: WelcomeInfo = Object.freeze({
  connectionId: "c-test",
  playerId: 1,
  accountId: "a-test",
  displayName: "Tester",
  mode: "rooms",
  serverEngineVersion: "0.0.0",
  tickRateHz: 20,
  chunkSizeMeters: 64,
  heartbeatMs: 5000,
  timeoutMs: 15000,
  resumeGraceMs: 60000,
  resumed: false,
  maxMessageBytes: 65536,
  maxComponentBytes: 4096,
});

/** The Room the fake joins unless a test passes another one. */
export const FAKE_ROOM_INFO: RoomInfo = Object.freeze({
  roomId: "r-test",
  joinCode: "ABCD",
  level: "level.test",
  players: 2,
  maxPlayers: 8,
  isPrivate: false,
});

/** A fake {@link RealtimeClient} driven by the test. */
export class FakeRealtimeClient implements RealtimeClient {
  status: RealtimeStatus = "idle";
  encoding: RealtimeEncoding = "msgpack";
  welcome: WelcomeInfo | null = null;
  room: JoinedRoom | null = null;
  lastError: ToyArtError | null = null;
  nextAttemptInMs: number | null = null;
  attempt = 0;
  /** Messages replication sent, in order. */
  readonly sent: ToServerMessage[] = [];
  /** Names passed to setDeclaredComponents. */
  declared: readonly string[] = [];
  /** The estimated server time `clock.serverNow()` returns. */
  serverNowMs = 0;
  readonly #handlers = new Map<string, Set<Handler>>();
  readonly #ids = new Map<string, number>();
  readonly #names = new Map<number, string>();

  readonly clock: ClockSync = {
    rttMs: NaN,
    jitterMs: 0,
    offsetMs: 0,
    samples: 0,
    serverNow: () => this.serverNowMs,
  };

  readonly stats: NetStats = {
    inBytesPerSecond: 0,
    outBytesPerSecond: 0,
    lossPercent: 0,
    snapshotsPerSecond: 0,
    byType: () => [],
  };

  readonly simulation: NetworkSimulation = {
    settings: { latencyMs: 0, jitterMs: 0, lossPercent: 0 },
    enabled: false,
    set: () => {},
    reset: () => {},
  };

  readonly components: ComponentNameTable = {
    idOf: (name) => this.#ids.get(name),
    nameOf: (id) => this.#names.get(id),
    get size() {
      return 0;
    },
  };

  /** Connected with a Welcome (fields overridable), not in a Room. */
  connectNow(welcome: Partial<WelcomeInfo> = {}): void {
    this.status = "connected";
    this.welcome = { ...FAKE_WELCOME, ...welcome };
    this.#emit("Welcome", {});
  }

  /** Joins a Room as `playerId` with the Player Character record `playerNetId`. */
  enterRoom(playerId = 1, playerNetId = 1, info: RoomInfo = FAKE_ROOM_INFO): void {
    if (this.welcome === null) this.connectNow({ playerId });
    this.room = { info, playerId, playerNetId, joinedServerTick: 0 };
    for (const name of this.declared) this.declareName(name);
    this.#emit("RoomJoined", {});
  }

  /** Leaves the Room (server-initiated). */
  leaveRoomNow(): void {
    this.room = null;
    this.#emit("RoomLeft", {});
  }

  /** Adds a name to the Room's Component name table (ids from 1 in order). */
  declareName(name: string): number {
    const known = this.#ids.get(name);
    if (known !== undefined) return known;
    const id = this.#ids.size + 1;
    this.#ids.set(name, id);
    this.#names.set(id, name);
    return id;
  }

  /** Delivers a server message to the registered handlers (as the real client does). */
  deliver<T extends ProtocolMessageType>(
    type: T,
    data: Extract<ProtocolMessage, { type: T }>["data"],
  ): void {
    this.#emit(type, data);
  }

  /** The OwnedUpdate messages sent so far. */
  ownedUpdates() {
    return this.sent.flatMap((message) => message.type === "OwnedUpdate" ? [message.data] : []);
  }

  connect(): Promise<WelcomeInfo> {
    this.connectNow();
    return Promise.resolve(this.welcome!);
  }
  close(): void {
    this.status = "closed";
  }
  setEncoding(encoding: RealtimeEncoding): Promise<void> {
    this.encoding = encoding;
    return Promise.resolve();
  }
  dropConnection(): void {
    this.status = "reconnecting";
  }
  setDeclaredComponents(names: readonly string[]): void {
    this.declared = [...names];
  }
  listRooms(): Promise<readonly RoomInfo[]> {
    return Promise.resolve([]);
  }
  createRoom(): Promise<JoinedRoom> {
    this.enterRoom();
    return Promise.resolve(this.room!);
  }
  joinRoom(): Promise<JoinedRoom> {
    this.enterRoom();
    return Promise.resolve(this.room!);
  }
  quickJoin(): Promise<JoinedRoom> {
    this.enterRoom();
    return Promise.resolve(this.room!);
  }
  leaveRoom(): Promise<void> {
    this.leaveRoomNow();
    return Promise.resolve();
  }
  send(message: ToServerMessage): void {
    if (this.status !== "connected") throw new Error(`fake client not connected: ${this.status}`);
    this.sent.push(message);
  }
  readonly on: RealtimeClient["on"] = (type, handler) => {
    let set = this.#handlers.get(type);
    if (set === undefined) {
      set = new Set();
      this.#handlers.set(type, set);
    }
    const entry = handler as Handler;
    set.add(entry);
    return () => set.delete(entry);
  };
  onStatus(): () => void {
    return () => {};
  }

  // ---- M10 §12.2 (placeholders until the client side lands) ----------------------------------

  callAction<Req, Res>(
    _action: GameActionDescriptor<Req, Res>,
    _request: Req,
    _options?: { readonly timeoutMs?: number },
  ): Promise<Res> {
    return Promise.reject(notImplemented("FakeRealtimeClient.callAction"));
  }

  get pendingActions(): number {
    return 0;
  }

  onEvent<T>(
    _event: GameEventDescriptor<T>,
    _handler: (payload: T, serverTick: number) => void,
  ): () => void {
    return () => {};
  }

  sendEntityMessage<T>(_netId: number, _message: EntityMessageDescriptor<T>, _payload: T): void {
    throw notImplemented("FakeRealtimeClient.sendEntityMessage");
  }

  requestOwnership(_netId: number): Promise<OwnershipOutcome> {
    return Promise.reject(notImplemented("FakeRealtimeClient.requestOwnership"));
  }

  releaseOwnership(_netId: number): Promise<OwnershipOutcome> {
    return Promise.reject(notImplemented("FakeRealtimeClient.releaseOwnership"));
  }

  /** Number of handlers registered (dispose test). */
  get handlerCount(): number {
    let count = 0;
    for (const set of this.#handlers.values()) count += set.size;
    return count;
  }

  #emit(type: string, data: unknown): void {
    for (const handler of this.#handlers.get(type) ?? []) handler(data);
  }
}
