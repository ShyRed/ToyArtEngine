/**
 * Test support for the replication tests (not shipped API, not exported): a small in-memory
 * {@link RealtimeClient}. Tests set its status, Welcome, Room and clock directly, deliver server
 * messages with `deliver`, and read what replication sent from `sent`. The Component name table
 * assigns ids from 1 in the order names are declared, like a Room does.
 *
 * The M10 surface (Game Actions, events, Entity messages, ownership, Level flow) and the M12
 * Critical Data surface are the real client's (`RealtimeGameplay`, `RealtimeCritical`): delivered messages reach it before the `on` handlers, and its
 * timers are the fake's manual timers (`advanceTimers`).
 *
 * @module
 */

import type { LevelRecipeSetting } from "@toyart/world";
import type { CriticalDataSource } from "../critical/critical_store.ts";
import { type CriticalParamsOutcome, RealtimeCritical } from "../critical/realtime_critical.ts";
import { RealtimeChunks } from "../open_world/realtime_chunks.ts";
import type {
  CriticalDataDescriptor,
  EntityMessageDescriptor,
  GameActionDescriptor,
  GameEventDescriptor,
} from "../game/descriptors.ts";
import type { ToyArtError } from "@toyart/core";
import type {
  NetTransform,
  OpenWorldInfo,
  ProtocolMessage,
  ProtocolMessageType,
  RoomInfo,
  RoomJoined,
  ToClientMessage,
  ToServerMessage,
} from "../generated/protocol.g.ts";
import { RealtimeGameplay } from "../realtime/realtime_gameplay.ts";
import { RealtimeLocalPlayersImpl } from "../realtime/realtime_local_players.ts";
import type {
  ClockSync,
  ComponentNameTable,
  JoinedRoom,
  LocalPlayerOption,
  LocalPlayerSeatInfo,
  NetStats,
  NetworkSimulation,
  OwnershipOutcome,
  RealtimeClient,
  RealtimeEncoding,
  RealtimeLevelFlow,
  RealtimeLocalPlayers,
  RealtimeStatus,
  RealtimeTimers,
  WelcomeInfo,
} from "../realtime/realtime_types.ts";
import { RequestCounter } from "../realtime/room_requests.ts";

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
  openWorld: false,
});

/** M10 fields of the `RoomJoined` the fake delivers in {@link FakeRealtimeClient.enterRoom}. */
export interface FakeRoomJoinExtras {
  readonly spawn?: NetTransform | null;
  readonly worldId?: string;
  readonly hostPlayerId?: number;
  readonly levelChangeId?: number;
  /** M13: `RoomJoined.openWorld` (an Open World Room); default null. */
  readonly openWorld?: OpenWorldInfo | null;
}

/** Manual timers: `advance(ms)` runs what became due, in order. */
class ManualTimers implements RealtimeTimers {
  #now = 0;
  #next = 1;
  readonly #due = new Map<number, { at: number; callback: () => void }>();

  setTimeout(callback: () => void, ms: number): number {
    const handle = this.#next++;
    this.#due.set(handle, { at: this.#now + ms, callback });
    return handle;
  }
  clearTimeout(handle: number): void {
    this.#due.delete(handle);
  }
  advance(ms: number): void {
    const end = this.#now + ms;
    for (;;) {
      let first: [number, { at: number; callback: () => void }] | null = null;
      for (const entry of this.#due) {
        if (entry[1].at <= end && (first === null || entry[1].at < first[1].at)) first = entry;
      }
      if (first === null) break;
      this.#due.delete(first[0]);
      this.#now = first[1].at;
      first[1].callback();
    }
    this.#now = end;
  }
}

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
  readonly #timers = new ManualTimers();
  readonly #gameplay: RealtimeGameplay;
  readonly #localPlayers: RealtimeLocalPlayersImpl;
  readonly #critical: RealtimeCritical;
  /** M13: the real client's Chunk requests (`flush()` sends; its timers are the manual ones). */
  readonly chunks: RealtimeChunks;

  constructor() {
    const ids = new RequestCounter();
    this.#localPlayers = new RealtimeLocalPlayersImpl({
      timers: this.#timers,
      ids,
      requestTimeoutMs: 10_000,
      status: () => this.status,
      room: () => this.room,
      declared: () => this.declared,
      send: (message) => this.send(message),
      seatRemoved: (seat) => this.#gameplay.forgetGuestSeat(seat.playerNetId, seat.playerId),
    });
    this.#gameplay = new RealtimeGameplay({
      timers: this.#timers,
      ids,
      requestTimeoutMs: 10_000,
      status: () => this.status,
      room: () => this.room,
      send: (message) => this.send(message),
      emit: (message) => this.#emit(message.type, message.data),
      localPlayers: this.#localPlayers,
    });
    this.#critical = new RealtimeCritical({
      timers: this.#timers,
      ids: new RequestCounter(),
      status: () => this.status,
      room: () => this.room,
      levelFlow: () => this.#gameplay.levelFlow,
      send: (message) => this.send(message),
    });
    this.chunks = new RealtimeChunks({
      timers: this.#timers,
      now: () => this.serverNowMs,
      status: () => this.status,
      room: () => this.room,
      critical: this.#critical.store,
      send: (message) => this.send(message),
    });
  }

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
    this.#receive("Welcome", { resumed: false, room: null, playerNetId: 0 });
  }

  /** Joins a Room as `playerId` with the Player Character record `playerNetId`. */
  enterRoom(
    playerId = 1,
    playerNetId = 1,
    info: RoomInfo = FAKE_ROOM_INFO,
    extras: FakeRoomJoinExtras = {},
  ): void {
    if (this.welcome === null) this.connectNow({ playerId });
    const worldId = extras.worldId ?? "";
    const hostPlayerId = extras.hostPlayerId ?? 0;
    this.room = { info, playerId, playerNetId, joinedServerTick: 0, worldId, hostPlayerId };
    for (const name of this.declared) this.declareName(name);
    const joined: RoomJoined = {
      requestId: 0,
      room: info,
      playerId,
      playerNetId,
      serverTick: 0,
      componentNames: [...this.#names].map(([componentId, name]) => ({ componentId, name })),
      spawn: extras.spawn ?? null,
      worldId,
      hostPlayerId,
      levelChangeId: extras.levelChangeId ?? 0,
      openWorld: extras.openWorld ?? null,
    };
    this.#receive("RoomJoined", joined);
  }

  /**
   * M20: seats Local Player `slot` as the guest seat `playerId` with the Player Character record
   * `playerNetId` (sends `AddLocalPlayer`, then delivers the server's `LocalPlayerAdded`).
   */
  seatLocalPlayer(
    slot: number,
    playerId: number,
    playerNetId: number,
    spawn: NetTransform | null = null,
  ): Promise<LocalPlayerSeatInfo> {
    const seated = this.#localPlayers.add(slot);
    const request = this.sentOf("AddLocalPlayer").at(-1);
    if (request !== undefined && request.slot === slot) {
      this.deliver("LocalPlayerAdded", {
        requestId: request.requestId,
        slot,
        playerId,
        playerNetId,
        spawn,
      });
    }
    return seated;
  }

  /** Leaves the Room (server-initiated). */
  leaveRoomNow(): void {
    this.room = null;
    this.#receive("RoomLeft", { requestId: 0, reason: "left", code: "" });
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

  /**
   * Delivers a server message to the M10 state and the registered handlers (as the real client
   * does). `LevelChange` and `LevelStart` also update `room` like the real client.
   */
  deliver<T extends ProtocolMessageType>(
    type: T,
    data: Extract<ProtocolMessage, { type: T }>["data"],
  ): void {
    const message = { type, data } as ToClientMessage;
    if (this.room !== null && message.type === "LevelStart") {
      this.room = {
        ...this.room,
        info: { ...this.room.info, level: message.data.level },
        worldId: message.data.worldId,
      };
    } else if (this.room !== null && message.type === "LevelChange") {
      this.room = { ...this.room, info: { ...this.room.info, level: message.data.level } };
    }
    this.#receive(type, data);
  }

  /** Runs the timers (Game Action and ownership timeouts) that are due within `ms`. */
  advanceTimers(ms: number): void {
    this.#timers.advance(ms);
  }

  /** The OwnedUpdate messages sent so far. */
  ownedUpdates() {
    return this.sent.flatMap((message) => message.type === "OwnedUpdate" ? [message.data] : []);
  }

  /** The sent messages of one type. */
  sentOf<T extends ToServerMessage["type"]>(
    type: T,
  ): Extract<ToServerMessage, { type: T }>["data"][] {
    return this.sent.filter((message) => message.type === type).map((message) =>
      message.data as never
    );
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

  // ---- M10 §11, §12.2: the real client's implementation ---------------------------------------

  callAction<Req, Res>(
    action: GameActionDescriptor<Req, Res>,
    request: Req,
    options?: { readonly timeoutMs?: number } & LocalPlayerOption,
  ): Promise<Res> {
    return this.#gameplay.callAction(action, request, options);
  }

  get pendingActions(): number {
    return this.#gameplay.pendingActions;
  }

  onEvent<T>(
    event: GameEventDescriptor<T>,
    handler: (payload: T, serverTick: number) => void,
  ): () => void {
    return this.#gameplay.onEvent(event, handler);
  }

  sendEntityMessage<T>(
    netId: number,
    message: EntityMessageDescriptor<T>,
    payload: T,
    options?: LocalPlayerOption,
  ): void {
    this.#gameplay.sendEntityMessage(netId, message, payload, options);
  }

  requestOwnership(netId: number, options?: LocalPlayerOption): Promise<OwnershipOutcome> {
    return this.#gameplay.requestOwnership(netId, options);
  }

  releaseOwnership(netId: number, options?: LocalPlayerOption): Promise<OwnershipOutcome> {
    return this.#gameplay.releaseOwnership(netId, options);
  }

  ownsNetId(netId: number): boolean {
    return this.#gameplay.ownsNetId(netId);
  }

  ownerOf(netId: number): number | null {
    return this.#gameplay.ownerOf(netId);
  }

  // ---- M20 §11.5: the real client's implementation ---------------------------------------------

  get localPlayers(): RealtimeLocalPlayers {
    return this.#localPlayers;
  }

  get levelFlow(): RealtimeLevelFlow {
    return this.#gameplay.levelFlow;
  }

  sendLevelReady(changeId: number, level: string): void {
    this.#gameplay.sendLevelReady(changeId, level);
  }

  // ---- M12 §11.2: the real client's implementation ---------------------------------------------

  get critical(): CriticalDataSource {
    return this.#critical.store;
  }

  registerCriticalData(...descriptors: readonly CriticalDataDescriptor<unknown>[]): () => void {
    return this.#critical.registerCriticalData(descriptors);
  }

  sendCriticalParams(
    level: string,
    setting: LevelRecipeSetting | null,
  ): Promise<CriticalParamsOutcome> {
    return this.#critical.sendCriticalParams(level, setting);
  }

  /** Number of handlers registered (dispose test). */
  get handlerCount(): number {
    let count = 0;
    for (const set of this.#handlers.values()) count += set.size;
    return count;
  }

  #receive(type: string, data: unknown): void {
    if (this.chunks.handle({ type, data } as ToClientMessage)) return;
    this.#localPlayers.handle({ type, data } as ToClientMessage);
    this.#gameplay.handle({ type, data } as ToClientMessage);
    this.#critical.handle({ type, data } as ToClientMessage);
    this.#emit(type, data);
  }

  #emit(type: string, data: unknown): void {
    for (const handler of [...(this.#handlers.get(type) ?? [])]) handler(data);
  }
}
