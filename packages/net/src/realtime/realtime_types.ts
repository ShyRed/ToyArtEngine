/**
 * Types of the realtime client (M09 contract §7.1); `createRealtimeClient` in
 * `realtime_client.ts` implements them.
 *
 * @module
 */

import type { ToyArtError } from "@toyart/core";
import type { LevelRecipeSetting } from "@toyart/world";
import type { CriticalParamsOutcome } from "../critical/realtime_critical.ts";
import type { CriticalDataSource } from "../critical/critical_store.ts";
import type { RealtimeChunks } from "../open_world/realtime_chunks.ts";
import type {
  CriticalDataDescriptor,
  EntityMessageDescriptor,
  GameActionDescriptor,
  GameEventDescriptor,
} from "../game/descriptors.ts";
import type {
  NetTransform,
  OwnershipReason,
  ProtocolMessage,
  ProtocolMessageType,
  RoomInfo,
  ServerMode,
  ToServerMessage,
} from "../generated/protocol.g.ts";

/** The connection state of a {@link RealtimeClient}. */
export type RealtimeStatus = "idle" | "connecting" | "connected" | "reconnecting" | "closed";

/** The wire encoding: MessagePack (default) or the JSON debug form (NET-04). */
export type RealtimeEncoding = "msgpack" | "json";

/** The minimal WebSocket the client needs (browser and Deno globals satisfy it). */
export interface WebSocketLike {
  binaryType: "arraybuffer" | "blob";
  readonly readyState: number;
  readonly protocol: string;
  readonly bufferedAmount: number;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: string | Uint8Array): void;
  close(code?: number, reason?: string): void;
}

/** Opens a WebSocket with exactly one subprotocol. */
export type WebSocketFactory = (url: string, protocols: string) => WebSocketLike;

/** The timers the client uses (fake timers in tests). */
export interface RealtimeTimers {
  setTimeout(callback: () => void, ms: number): number;
  clearTimeout(handle: number): void;
}

/** Options of `createRealtimeClient`. */
export interface RealtimeClientOptions {
  /** Game server origin (http/https) or the ws/wss URL of `/ws`. Default: the page origin. TAE8006 if invalid. */
  readonly serverUrl?: string;
  /** Current Access Token or null. Called before every connect; null still allows a resume. */
  readonly accessToken: () => string | null | Promise<string | null>;
  /** Default "msgpack". */
  readonly encoding?: RealtimeEncoding;
  /** Default `globalThis.WebSocket`. */
  readonly webSocket?: WebSocketFactory;
  /** Monotonic ms; default `performance.now`. */
  readonly now?: () => number;
  /** Unix ms for `clientTimeMs`; default `Date.now`. */
  readonly wallClock?: () => number;
  /** Default: the global timers. */
  readonly timers?: RealtimeTimers;
  /** Sent in Hello, logged by the server. */
  readonly engineVersion?: string;
  /** Default [1000, 2000, 4000, 8000, 16000]. */
  readonly reconnectDelaysMs?: readonly number[];
  /** Default 30000 (used after the list). */
  readonly maxReconnectDelayMs?: number;
  /** Default 10000 (Room requests). */
  readonly requestTimeoutMs?: number;
  readonly simulation?: Partial<NetworkSimulationSettings>;
  /**
   * Seed of the network simulator's random draws (jitter, loss); default 0x7e7 (`SIMULATION_SEED`,
   * M24 §6.1). Tests give each simulated link its own seed.
   */
  readonly simulationSeed?: number;
}

/** What the server said in its Welcome. */
export interface WelcomeInfo {
  readonly connectionId: string;
  readonly playerId: number;
  readonly accountId: string;
  readonly displayName: string;
  readonly mode: ServerMode;
  readonly serverEngineVersion: string;
  readonly tickRateHz: number;
  readonly chunkSizeMeters: number;
  readonly heartbeatMs: number;
  readonly timeoutMs: number;
  readonly resumeGraceMs: number;
  readonly resumed: boolean;
  readonly maxMessageBytes: number;
  readonly maxComponentBytes: number;
}

/** The Room the client is in. */
export interface JoinedRoom {
  readonly info: RoomInfo;
  readonly playerId: number;
  readonly playerNetId: number;
  readonly joinedServerTick: number;
  /**
   * M10: the Room's Game World id ("" when persistence is off); from `RoomJoined`, then each
   * `LevelStart`. A resume keeps the last value.
   */
  readonly worldId: string;
  /** M10 §11.1: the host's Player id from `RoomJoined` (0 when none). */
  readonly hostPlayerId: number;
}

/**
 * Where the Room's Level flow stands for this client (M10 §11): "idle" (playing), "loading"
 * (a `LevelChange` arrived; the Level is loading) or "waiting" (`LevelReady` sent, waiting for
 * `LevelStart`).
 */
export interface RealtimeLevelFlow {
  readonly phase: "idle" | "loading" | "waiting";
  /** The running change's id (0 while idle). */
  readonly changeId: number;
  /** The Level the running change loads ("" while idle). */
  readonly level: string;
}

/** The client's estimate of the server clock (NET-14). */
export interface ClockSync {
  /** Smoothed round-trip time (EWMA α = 1/8 over samples), ms; NaN before the first Pong. */
  readonly rttMs: number;
  /** Smoothed |rtt − srtt| (EWMA α = 1/4), ms. */
  readonly jitterMs: number;
  /** serverTime − localTime estimate, ms (median of the 3 lowest-RTT of the last 8 samples). */
  readonly offsetMs: number;
  readonly samples: number;
  /** Estimated server Unix ms now. */
  serverNow(): number;
}

/** Traffic of one message type in one direction. */
export interface NetTypeStats {
  readonly type: ProtocolMessageType;
  readonly direction: "in" | "out";
  readonly messagesPerSecond: number;
  readonly bytesPerSecond: number;
  readonly totalBytes: number;
  /** Bytes of the last message of this type and direction (M12 §17: the F2 panel's CriticalData). */
  readonly lastBytes: number;
}

/** Traffic counters of the client (before the simulator). */
export interface NetStats {
  /** Over the last 2 s window, TUNED. */
  readonly inBytesPerSecond: number;
  readonly outBytesPerSecond: number;
  /** Percentage of messages the simulator marked lost over the last 10 s (0 without simulation). */
  readonly lossPercent: number;
  readonly snapshotsPerSecond: number;
  byType(): readonly NetTypeStats[];
}

/** Settings of the development network simulator (NET-20). */
export interface NetworkSimulationSettings {
  /** Added one way, each direction (RTT + 2×latency). */
  readonly latencyMs: number;
  /** Uniform 0..jitter extra, order kept. */
  readonly jitterMs: number;
  /** 0..100: share of messages delayed by LOSS_RETRANSMIT_MS. */
  readonly lossPercent: number;
}

/** The development network simulator of a client. */
export interface NetworkSimulation {
  readonly settings: NetworkSimulationSettings;
  /** Any setting non-zero. */
  readonly enabled: boolean;
  set(settings: Partial<NetworkSimulationSettings>): void;
  reset(): void;
}

/** The realtime client: one WebSocket to the Game server, Rooms, typed messages. */
export interface RealtimeClient {
  readonly status: RealtimeStatus;
  readonly encoding: RealtimeEncoding;
  readonly welcome: WelcomeInfo | null;
  readonly room: JoinedRoom | null;
  readonly clock: ClockSync;
  readonly stats: NetStats;
  readonly simulation: NetworkSimulation;
  /** The Room's Component name table (id ↔ name), from RoomJoined and Snapshots. */
  readonly components: ComponentNameTable;
  /** Last error that changed the status (refusal, kick, failed resume), else null. */
  readonly lastError: ToyArtError | null;
  /** Milliseconds until the next reconnect attempt while "reconnecting" and waiting, else null. */
  readonly nextAttemptInMs: number | null;
  /** Reconnect attempts since the last Welcome (0 while connected). */
  readonly attempt: number;

  /**
   * Opens the socket and completes the handshake. Rejects with TAE8101/8102/8103. A TAE8101
   * leaves the client "reconnecting" (it keeps trying); while "reconnecting" it retries at once.
   */
  connect(): Promise<WelcomeInfo>;
  /** Closes for good (status "closed"); no reconnect. */
  close(): void;
  /** Reconnects with the other subprotocol and resumes. */
  setEncoding(encoding: RealtimeEncoding): Promise<void>;
  /** Development/tests: closes the socket abruptly (code 4000) so the reconnect path runs. */
  dropConnection(): void;
  /** Names sent with create/join/quick join (the replicated Components this client knows). */
  setDeclaredComponents(names: readonly string[]): void;

  listRooms(level?: string): Promise<readonly RoomInfo[]>;
  createRoom(
    options: { readonly level: string; readonly isPrivate?: boolean },
  ): Promise<JoinedRoom>;
  joinRoom(
    target: { readonly joinCode: string } | { readonly roomId: string },
  ): Promise<JoinedRoom>;
  quickJoin(level: string): Promise<JoinedRoom>;
  leaveRoom(): Promise<void>;

  /** Queues a toServer message (TAE8111 when not connected; refuses toClient types). */
  send(message: ToServerMessage): void;
  on<T extends ProtocolMessageType>(
    type: T,
    handler: (data: Extract<ProtocolMessage, { type: T }>["data"]) => void,
  ): () => void;
  onStatus(listener: (client: RealtimeClient) => void): () => void;

  // ---- M10 §12.2: Game Actions, events, Entity messages, ownership ----------------------------

  /**
   * Calls a Game Action in the current Room. Rejects with `GameActionError` (TAE8112) for
   * `ok: false`, TAE8113 after `timeoutMs` (default 15 s), TAE8111 when not connected, TAE8114
   * when the result payload does not decode; a lost connection rejects it like other requests.
   */
  callAction<Req, Res>(
    action: GameActionDescriptor<Req, Res>,
    request: Req,
    options?: { readonly timeoutMs?: number } & LocalPlayerOption,
  ): Promise<Res>;
  /** Game Actions waiting for their result. */
  readonly pendingActions: number;
  /** Calls `handler` for every `GameEvent` of this tag (unregistered tags are ignored). */
  onEvent<T>(
    event: GameEventDescriptor<T>,
    handler: (payload: T, serverTick: number) => void,
  ): () => void;
  /**
   * Sends an Entity message to the Owner of `netId` through the server; `{ player: slot }` sends
   * it as that Local Player (M20 §11.5; TAE8007 `notSeated` for a slot without a guest seat).
   */
  sendEntityMessage<T>(
    netId: number,
    message: EntityMessageDescriptor<T>,
    payload: T,
    options?: LocalPlayerOption,
  ): void;
  /** Asks to own the Entity `netId` (NET-09) for the Local Player `options.player` (default 0); resolves with the server's answer. */
  requestOwnership(netId: number, options?: LocalPlayerOption): Promise<OwnershipOutcome>;
  /** Gives an owned Entity back to its default authority (as the Local Player `options.player`, default 0). */
  releaseOwnership(netId: number, options?: LocalPlayerOption): Promise<OwnershipOutcome>;
  /**
   * True when one of this connection's Players owns `netId` by the server's messages: the Player
   * Characters, granted and delegated Entities (ownership answers, Snapshot spawns and
   * `EntityUpdate.owner`).
   */
  ownsNetId(netId: number): boolean;
  /**
   * The Player id of this connection's Player that owns `netId` (the primary's or a guest seat's),
   * or null when none of them does.
   */
  ownerOf(netId: number): number | null;

  // ---- M20 §11.5: guest seats of Local Players ------------------------------------------------

  /** The guest seats of Local Players 1–3 on this connection (ADR 0102). */
  readonly localPlayers: RealtimeLocalPlayers;

  // ---- M10 §11: the Room's Level flow ---------------------------------------------------------

  /**
   * The Level flow (M10 §11): a `LevelChange` makes it "loading" (owned updates stop until
   * `LevelStart`), `sendLevelReady` "waiting", `LevelStart` "idle" again. A `RoomJoined` with a
   * `levelChangeId` starts as "loading". The engine listens with `on("LevelChange")` and
   * `on("LevelStart")`.
   */
  readonly levelFlow: RealtimeLevelFlow;
  /** Tells the server this client loaded the Level of change `changeId` (`LevelReady`); TAE8111 when not connected. */
  sendLevelReady(changeId: number, level: string): void;

  // ---- M12 §11.2: Critical Data -----------------------------------------------------------------

  /**
   * The decoded Critical Data of the Room's Level (the `criticalData` Resource reads it while the
   * `net` Plugin is set up). Stale revisions and messages for another Level or Game World are
   * dropped; cleared on Room join and leave and on `LevelChange`.
   */
  readonly critical: CriticalDataSource;
  /**
   * Registers a Game's Critical Data descriptors (`<Name>Descriptor` of its `game_protocol.g.ts`)
   * so their outputs decode; an unknown tag is TAE8119 once and keeps `data: undefined`. Returns
   * a function that unregisters them.
   */
  registerCriticalData(...descriptors: readonly CriticalDataDescriptor<unknown>[]): () => void;
  /**
   * Previews a Level Recipe setting in the current Room (`CriticalParams`; null ends the preview).
   * Resolves with the server's answer (refusals have `ok: false`); rejects with TAE8120 when not in
   * a Room, after 10 s or when the Room is left.
   */
  sendCriticalParams(
    level: string,
    setting: LevelRecipeSetting | null,
  ): Promise<CriticalParamsOutcome>;

  // ---- M13 §7.1: Open World Chunks ------------------------------------------------------------

  /**
   * Chunk requests of this connection in an Open World Room (`ChunkRequest`, `ChunkRelease`), the
   * server's Open World limits (`info`), the received Chunk Summaries and the applied Edit Layers.
   * `ChunkRefused`, `ChunkSummary` and `ChunkEdits` reach it before the `on` handlers.
   */
  readonly chunks: RealtimeChunks;
}

/** M20 §11.5: which Local Player acts; slot 0 (the primary Player) when absent. */
export interface LocalPlayerOption {
  /** The Local Player slot (0–3); slots 1–3 need a guest seat (TAE8007 `notSeated`). */
  readonly player?: number;
}

/** A guest seat of a Local Player (from `LocalPlayerAdded`, or a resumed `Welcome.localPlayers`). */
export interface LocalPlayerSeatInfo {
  /** The Local Player slot (1–3). */
  readonly slot: number;
  /** The guest seat's Player id in the Room. */
  readonly playerId: number;
  /** The Net Id of the guest seat's Player Character record. */
  readonly playerNetId: number;
  /** Where the server placed the Player Character (null: keep its pose, and after a resume). */
  readonly spawn: NetTransform | null;
}

/**
 * The guest seats of one connection (M20 §11.5, ADR 0102): Local Players 1–3 join the Room as
 * Players of their own that share this connection. The server removes every guest seat when the
 * Room is left or changed and when the Level changes, so the seats are forgotten on `RoomJoined`,
 * `RoomLeft` and `LevelChange` (seat them again after `RoomJoined` and `LevelStart`); a resume
 * keeps them (`Welcome.localPlayers`).
 */
export interface RealtimeLocalPlayers {
  /** The seats by slot (1–3). */
  readonly seats: ReadonlyMap<number, LocalPlayerSeatInfo>;
  /** Slots whose `add` waits for the server. */
  readonly pendingSlots: ReadonlySet<number>;
  /** The Player id of a slot (slot 0: `room.playerId`), or null without a Room or seat. */
  playerIdOf(slot: number): number | null;
  /** The slot of one of this connection's Players (0 for the primary), or null. */
  slotOf(playerId: number): number | null;
  /** True when `netId` is the Player Character record of one of this connection's Players. */
  isCharacterNetId(netId: number): boolean;
  /**
   * Seats Local Player `slot` (1–3) in the current Room with `components` (default: the declared
   * Component names). Resolves with the seat (at once when already seated); rejects with TAE8007
   * on `LocalPlayerRefused` (logged at info) or without a Room, TAE8104 `timeout`, TAE8111 when
   * not connected, and a RangeError for a slot outside 1–3.
   */
  add(slot: number, components?: readonly string[]): Promise<LocalPlayerSeatInfo>;
  /** Gives the seat of `slot` back (`RemoveLocalPlayer`); nothing when it has none. */
  remove(slot: number): void;
  /** Calls `listener` after every seat change; returns the removal. */
  onChange(listener: (localPlayers: RealtimeLocalPlayers) => void): () => void;
}

/** The server's answer to an ownership request or release (M10 §12.2). */
export interface OwnershipOutcome {
  readonly granted: boolean;
  /** The Owner after the answer (a Player id, or 0 for the server). */
  readonly ownerPlayerId: number;
  readonly reason: OwnershipReason;
  /** The denial code (TAE8926-TAE8930); "" when granted. */
  readonly code: string;
}

/** A Room's Component name table. */
export interface ComponentNameTable {
  idOf(name: string): number | undefined;
  nameOf(id: number): string | undefined;
  readonly size: number;
}
