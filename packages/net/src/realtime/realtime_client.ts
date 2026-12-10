/**
 * `createRealtimeClient` (M09 contract §7, NET-01, NET-05, NET-14, NET-15, NET-30): one WebSocket
 * to the Game server's `/ws`, the Hello/Welcome handshake with refusals, heartbeat and clock sync,
 * the reconnect and resume state machine, typed messages, the development network simulator and
 * the Room requests.
 *
 * Status: `idle` → `connecting` (first attempt) → `connected` (Welcome). An unexpected close goes
 * to `reconnecting`: attempts follow `reconnectDelaysMs`, then `maxReconnectDelayMs` forever, each
 * Hello carrying the latest Resume Token. A final refusal (version mismatch, unauthorized without a
 * resume to retry, kicked or replaced) and `close()` go to `closed`.
 *
 * Every timer goes through `options.timers` and every clock through `options.now` /
 * `options.wallClock`, so tests drive the client with fake time.
 *
 * @module
 */

import { getLogger, type ToyArtError } from "@toyart/core";
import type { LevelRecipeSetting } from "@toyart/world";
import type { CriticalDataSource } from "../critical/critical_store.ts";
import { type CriticalParamsOutcome, RealtimeCritical } from "../critical/realtime_critical.ts";
import { RealtimeChunks } from "../open_world/realtime_chunks.ts";
import {
  messageDirection,
  PROTOCOL_SCHEMA_HASH,
  PROTOCOL_VERSION,
  type ProtocolMessageType,
  type Refused,
  type ToClientMessage,
  type ToServerMessage,
  type Welcome,
} from "../generated/protocol.g.ts";
import type {
  CriticalDataDescriptor,
  EntityMessageDescriptor,
  GameActionDescriptor,
  GameEventDescriptor,
} from "../game/descriptors.ts";
import { ClockEstimator } from "./clock_sync.ts";
import { MutableComponentNameTable } from "./component_name_table.ts";
import { Heartbeat } from "./heartbeat.ts";
import { NetStatsRecorder } from "./net_stats.ts";
import { NetworkSimulator } from "./network_simulation.ts";
import { type RealtimeConnectionStage, realtimeErrors } from "./realtime_errors.ts";
import { RealtimeGameplay } from "./realtime_gameplay.ts";
import { RealtimeLocalPlayersImpl } from "./realtime_local_players.ts";
import { RealtimeRooms } from "./realtime_rooms.ts";
import { RequestCounter, type RoomRequestKind } from "./room_requests.ts";
import type {
  ClockSync,
  ComponentNameTable,
  JoinedRoom,
  LocalPlayerOption,
  NetStats,
  NetworkSimulation,
  OwnershipOutcome,
  RealtimeClient,
  RealtimeClientOptions,
  RealtimeEncoding,
  RealtimeLevelFlow,
  RealtimeLocalPlayers,
  RealtimeStatus,
  RealtimeTimers,
  WebSocketFactory,
  WelcomeInfo,
} from "./realtime_types.ts";
import {
  CLIENT_CLOSE_CODES,
  DEFAULT_MAX_RECONNECT_DELAY_MS,
  DEFAULT_RECONNECT_DELAYS_MS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  defaultTimers,
  type Deferred,
  deferred,
  globalWebSocket,
  HANDSHAKE_TIMEOUT_MS,
  welcomeInfo,
} from "./realtime_client_support.ts";
import { REALTIME_SUBPROTOCOLS, resolveRealtimeUrl } from "./realtime_url.ts";
import { RealtimeTransport } from "./transport.ts";

/** `Refused.code` of a Hello whose engine version differs from the server's (M17 §4.3). */
const ENGINE_VERSION_REFUSAL_CODE = "TAE8978";

/** Creates a realtime client. Throws TAE8006 for an invalid `serverUrl`. Nothing opens before `connect()`. */
export function createRealtimeClient(options: RealtimeClientOptions): RealtimeClient {
  return new RealtimeClientImpl(options);
}

class RealtimeClientImpl implements RealtimeClient {
  readonly #log = getLogger("net");
  readonly #url: string;
  readonly #options: RealtimeClientOptions;
  readonly #factory: WebSocketFactory;
  readonly #now: () => number;
  readonly #wallClock: () => number;
  readonly #timers: RealtimeTimers;
  readonly #delays: readonly number[];
  readonly #maxDelay: number;
  readonly #clock: ClockEstimator;
  readonly #stats: NetStatsRecorder;
  readonly #simulator: NetworkSimulator;
  readonly #components = new MutableComponentNameTable();
  readonly #rooms: RealtimeRooms;
  readonly #gameplay: RealtimeGameplay;
  readonly #localPlayers: RealtimeLocalPlayersImpl;
  readonly #critical: RealtimeCritical;
  readonly #chunks: RealtimeChunks;
  readonly #handlers = new Map<ProtocolMessageType, Set<(data: unknown) => void>>();
  readonly #statusListeners = new Set<(client: RealtimeClient) => void>();

  #status: RealtimeStatus = "idle";
  #encoding: RealtimeEncoding;
  #welcome: WelcomeInfo | null = null;
  #room: JoinedRoom | null = null;
  #lastError: ToyArtError | null = null;
  #attempt = 0;
  #reconnectAt: number | null = null;
  #reconnectTimer: number | null = null;
  #resumeToken = "";
  #transport: RealtimeTransport | null = null;
  #handshakeTimer: number | null = null;
  #heartbeat: Heartbeat | null = null;
  #helloSentAt = 0;
  #helloWallAt = 0;
  #resumeSent = false;
  #unauthorizedRetried = false;
  #pendingConnect: Deferred<WelcomeInfo> | null = null;

  constructor(options: RealtimeClientOptions) {
    this.#options = options;
    this.#url = resolveRealtimeUrl(options.serverUrl);
    this.#encoding = options.encoding ?? "msgpack";
    this.#factory = options.webSocket ?? globalWebSocket();
    this.#now = options.now ?? (() => performance.now());
    this.#wallClock = options.wallClock ?? Date.now;
    this.#timers = options.timers ?? defaultTimers;
    this.#delays = options.reconnectDelaysMs ?? DEFAULT_RECONNECT_DELAYS_MS;
    this.#maxDelay = options.maxReconnectDelayMs ?? DEFAULT_MAX_RECONNECT_DELAY_MS;
    this.#clock = new ClockEstimator({ now: this.#now, wallClock: this.#wallClock });
    this.#stats = new NetStatsRecorder(this.#now);
    this.#simulator = new NetworkSimulator(options.simulation, options.simulationSeed);
    const ids = new RequestCounter();
    const requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.#rooms = new RealtimeRooms({
      timers: this.#timers,
      timeoutMs: requestTimeoutMs,
      ids,
      status: () => this.#status,
      room: () => this.#room,
      send: (message) => this.send(message),
    });
    this.#localPlayers = new RealtimeLocalPlayersImpl({
      timers: this.#timers,
      ids,
      requestTimeoutMs,
      status: () => this.#status,
      room: () => this.#room,
      declared: () => this.#rooms.declared,
      send: (message) => this.send(message),
      seatRemoved: (seat) => this.#gameplay.forgetGuestSeat(seat.playerNetId, seat.playerId),
    });
    this.#gameplay = new RealtimeGameplay({
      timers: this.#timers,
      ids,
      requestTimeoutMs,
      status: () => this.#status,
      room: () => this.#room,
      send: (message) => this.send(message),
      emit: (message) => this.#emit(message),
      localPlayers: this.#localPlayers,
    });
    this.#critical = new RealtimeCritical({
      timers: this.#timers,
      ids,
      status: () => this.#status,
      room: () => this.#room,
      levelFlow: () => this.#gameplay.levelFlow,
      send: (message) => this.send(message),
    });
    this.#chunks = new RealtimeChunks({
      timers: this.#timers,
      now: this.#now,
      status: () => this.#status,
      room: () => this.#room,
      critical: this.#critical.store,
      send: (message) => this.send(message),
    });
  }

  get status(): RealtimeStatus {
    return this.#status;
  }
  get encoding(): RealtimeEncoding {
    return this.#encoding;
  }
  get welcome(): WelcomeInfo | null {
    return this.#welcome;
  }
  get room(): JoinedRoom | null {
    return this.#room;
  }
  get clock(): ClockSync {
    return this.#clock;
  }
  get stats(): NetStats {
    return this.#stats;
  }
  get simulation(): NetworkSimulation {
    return this.#simulator;
  }
  get components(): ComponentNameTable {
    return this.#components;
  }
  get lastError(): ToyArtError | null {
    return this.#lastError;
  }
  get nextAttemptInMs(): number | null {
    if (this.#status !== "reconnecting" || this.#reconnectAt === null) return null;
    return Math.max(0, this.#reconnectAt - this.#now());
  }
  get attempt(): number {
    return this.#attempt;
  }

  connect(): Promise<WelcomeInfo> {
    if (this.#status === "connected" && this.#welcome !== null) {
      return Promise.resolve(this.#welcome);
    }
    this.#pendingConnect ??= deferred<WelcomeInfo>();
    const promise = this.#pendingConnect.promise;
    if (this.#status === "idle" || this.#status === "closed") {
      this.#attempt = 0;
      this.#lastError = null;
      this.#setStatus("connecting");
      this.#openAttempt();
    } else if (this.#status === "reconnecting" && this.#transport === null) {
      this.#openAttempt(); // "Retry now": skip the rest of the backoff delay
    }
    return promise;
  }

  close(): void {
    const stage = this.#stage();
    this.#teardown();
    this.#clearReconnect();
    this.#resumeToken = "";
    this.#room = null;
    this.#critical.store.clear();
    this.#chunks.closed();
    this.#welcome = null;
    this.#lastError = null;
    this.#components.clear();
    this.#rejectRequests((kind) =>
      realtimeErrors.notConnected({ site: `${kind}()`, status: "closed" })
    );
    this.#rejectConnect(
      realtimeErrors.connectionFailed({ url: this.#url, reason: "close() was called", stage }),
    );
    this.#setStatus("closed");
  }

  setEncoding(encoding: RealtimeEncoding): Promise<void> {
    if (encoding === this.#encoding) return Promise.resolve();
    this.#encoding = encoding;
    if (this.#status === "idle" || this.#status === "closed") {
      this.#notify();
      return Promise.resolve();
    }
    this.#pendingConnect ??= deferred<WelcomeInfo>();
    const promise = this.#pendingConnect.promise.then(() => undefined);
    // Reconnect at once with the other subprotocol; the Resume Token keeps the Player and Room.
    this.#teardown(CLIENT_CLOSE_CODES.normal, "encoding switch");
    this.#clearReconnect();
    this.#rejectRequests((kind) => this.#connectionLostError(kind));
    this.#setStatus("reconnecting");
    this.#openAttempt();
    return promise;
  }

  dropConnection(): void {
    if (this.#transport === null) return;
    this.#transport.close(CLIENT_CLOSE_CODES.dropped, "dropped");
    this.#connectionLost(
      realtimeErrors.connectionFailed({
        url: this.#url,
        reason: "dropConnection() was called",
        stage: this.#stage(),
      }),
    );
  }

  setDeclaredComponents(names: readonly string[]): void {
    this.#rooms.declared = [...names];
  }

  listRooms(level?: string) {
    return this.#rooms.listRooms(level ?? "");
  }
  createRoom(options: { readonly level: string; readonly isPrivate?: boolean }) {
    return this.#rooms.createRoom(options);
  }
  joinRoom(target: { readonly joinCode: string } | { readonly roomId: string }) {
    return this.#rooms.joinRoom(target);
  }
  quickJoin(level: string) {
    return this.#rooms.quickJoin(level);
  }
  leaveRoom() {
    return this.#rooms.leaveRoom();
  }

  send(message: ToServerMessage): void {
    if (messageDirection(message.type) !== "toServer") {
      throw realtimeErrors.invalidMessage({
        path: message.type,
        offset: null,
        reason: "a toClient message cannot be sent by the client",
      });
    }
    if (this.#status !== "connected" || this.#transport === null) {
      throw realtimeErrors.notConnected({ site: `send(${message.type})`, status: this.#status });
    }
    this.#transport.send(message);
  }

  readonly on: RealtimeClient["on"] = (type, handler) => {
    let set = this.#handlers.get(type);
    if (set === undefined) {
      set = new Set();
      this.#handlers.set(type, set);
    }
    const entry = handler as (data: unknown) => void;
    set.add(entry);
    return () => void set.delete(entry);
  };

  onStatus(listener: (client: RealtimeClient) => void): () => void {
    this.#statusListeners.add(listener);
    return () => void this.#statusListeners.delete(listener);
  }

  // ---- M10 §11, §12.2 (realtime_gameplay.ts) -------------------------------------------------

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

  // ---- M20 §11.5 (realtime_local_players.ts) -------------------------------------------------

  get localPlayers(): RealtimeLocalPlayers {
    return this.#localPlayers;
  }

  get levelFlow(): RealtimeLevelFlow {
    return this.#gameplay.levelFlow;
  }

  sendLevelReady(changeId: number, level: string): void {
    this.#gameplay.sendLevelReady(changeId, level);
  }

  // ---- M12 §11.2 (critical/realtime_critical.ts) --------------------------------------------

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

  // ---- M13 §7.1 (open_world/realtime_chunks.ts) ----------------------------------------------

  get chunks(): RealtimeChunks {
    return this.#chunks;
  }

  // ---- Connection attempts -------------------------------------------------------------------

  #openAttempt(): void {
    this.#clearReconnect();
    let socket;
    try {
      socket = this.#factory(this.#url, REALTIME_SUBPROTOCOLS[this.#encoding]);
    } catch (error) {
      this.#connectionLost(realtimeErrors.connectionFailed({
        url: this.#url,
        reason: error instanceof Error ? error.message : String(error),
        stage: "open",
      }));
      return;
    }
    const transport: RealtimeTransport = new RealtimeTransport(socket, {
      encoding: this.#encoding,
      now: this.#now,
      timers: this.#timers,
      simulator: this.#simulator,
      stats: this.#stats,
    }, {
      onOpen: () => void this.#sendHello(transport),
      onReceive: () => this.#heartbeat?.received(),
      onMessage: (message) => this.#handle(transport, message),
      onInvalid: (error) => {
        this.#log.error(error);
        transport.close(CLIENT_CLOSE_CODES.invalidMessage, "invalid message");
        this.#connectionLost(error);
      },
      onClose: (code, reason) =>
        this.#connectionLost(realtimeErrors.connectionFailed({
          url: this.#url,
          reason: `the socket closed (${code}${reason === "" ? "" : ` ${reason}`})`,
          stage: transport.opened ? "handshake" : "open",
        })),
    });
    this.#transport = transport;
    this.#handshakeTimer = this.#timers.setTimeout(() => {
      this.#handshakeTimer = null;
      const stage = transport.opened ? "handshake" : "open";
      transport.close(CLIENT_CLOSE_CODES.timeout, "no Welcome");
      this.#connectionLost(realtimeErrors.connectionFailed({
        url: this.#url,
        reason: `no Welcome within ${HANDSHAKE_TIMEOUT_MS} ms`,
        stage,
      }));
    }, HANDSHAKE_TIMEOUT_MS);
    this.#notify();
  }

  async #sendHello(transport: RealtimeTransport): Promise<void> {
    let accessToken: string | null = null;
    try {
      accessToken = await this.#options.accessToken();
    } catch (error) {
      this.#log.warn("the accessToken callback failed; sending Hello without a token", error);
    }
    if (transport !== this.#transport || transport.closed) return;
    this.#resumeSent = this.#resumeToken !== "";
    this.#helloSentAt = this.#now();
    this.#helloWallAt = this.#wallClock();
    try {
      transport.send({
        type: "Hello",
        data: {
          protocolVersion: PROTOCOL_VERSION,
          schemaHash: PROTOCOL_SCHEMA_HASH,
          engineVersion: this.#options.engineVersion ?? "",
          accessToken: accessToken ?? "",
          resumeToken: this.#resumeToken,
          clientTimeMs: Math.round(this.#helloWallAt),
        },
      });
    } catch (error) {
      transport.close(CLIENT_CLOSE_CODES.normal, "invalid Hello");
      this.#connectionLost(realtimeErrors.connectionFailed({
        url: this.#url,
        reason: error instanceof Error ? error.message : String(error),
        stage: "handshake",
      }));
    }
  }

  /** TAE8101's `stage` for the current socket: "handshake" once it opened, else "open". */
  #stage(): RealtimeConnectionStage {
    return this.#transport?.opened === true ? "handshake" : "open";
  }

  /** Closes the current socket (if any) and stops its timers. */
  #teardown(code: number = CLIENT_CLOSE_CODES.normal, reason = "closed"): void {
    this.#transport?.close(code, reason);
    this.#transport = null;
    this.#heartbeat?.stop();
    this.#heartbeat = null;
    if (this.#handshakeTimer !== null) this.#timers.clearTimeout(this.#handshakeTimer);
    this.#handshakeTimer = null;
  }

  #clearReconnect(): void {
    if (this.#reconnectTimer !== null) this.#timers.clearTimeout(this.#reconnectTimer);
    this.#reconnectTimer = null;
    this.#reconnectAt = null;
  }

  #connectionLostError(kind: string): ToyArtError {
    return realtimeErrors.roomRequestFailed({ request: kind, reason: "connectionLost", code: "" });
  }

  /** A non-final failure: the reconnect path. */
  #connectionLost(error: ToyArtError): void {
    if (this.#status === "closed" || this.#status === "idle") return;
    this.#teardown();
    this.#rejectRequests((kind) => this.#connectionLostError(kind));
    this.#lastError = error;
    this.#rejectConnect(error);
    const delay = this.#attempt < this.#delays.length
      ? this.#delays[this.#attempt]
      : this.#maxDelay;
    this.#attempt += 1;
    this.#reconnectAt = this.#now() + delay;
    this.#reconnectTimer = this.#timers.setTimeout(() => {
      this.#reconnectTimer = null;
      this.#openAttempt();
    }, delay);
    this.#log.debug(`realtime connection lost; attempt ${this.#attempt} in ${delay} ms`, error);
    this.#setStatus("reconnecting");
  }

  /** A final failure: `closed`, no reconnect. */
  #fail(error: ToyArtError): void {
    this.#teardown();
    this.#clearReconnect();
    this.#resumeToken = "";
    this.#room = null;
    this.#critical.store.clear();
    this.#chunks.closed();
    this.#welcome = null;
    this.#components.clear();
    this.#rejectRequests((kind) =>
      realtimeErrors.notConnected({ site: `${kind}()`, status: "closed" })
    );
    this.#lastError = error;
    this.#log.error(error);
    this.#rejectConnect(error);
    this.#setStatus("closed");
  }

  /** Rejects every waiting Room request, Game Action and ownership request. */
  #rejectRequests(error: (kind: RoomRequestKind) => ToyArtError): void {
    this.#rooms.rejectAll(error);
    this.#gameplay.rejectAll(error);
    this.#localPlayers.rejectAll(error);
    this.#critical.rejectAll("the connection was lost");
  }

  #rejectConnect(error: ToyArtError): void {
    const pending = this.#pendingConnect;
    this.#pendingConnect = null;
    pending?.reject(error);
  }

  // ---- Incoming messages ---------------------------------------------------------------------

  #handle(transport: RealtimeTransport, message: ToClientMessage): void {
    if (transport !== this.#transport) return;
    switch (message.type) {
      case "Welcome":
        this.#onWelcome(transport, message.data);
        break;
      case "Refused":
        this.#onRefused(transport, message.data);
        break;
      case "Pong":
        this.#heartbeat?.pong(message.data);
        break;
      case "RoomJoined":
        this.#room = this.#rooms.joined(message.data);
        this.#components.clear();
        this.#components.add(message.data.componentNames);
        this.#rooms.answered("RoomJoined", message.data.requestId, this.#room);
        this.#notify();
        break;
      case "RoomLeft":
        this.#room = null;
        this.#components.clear();
        this.#rooms.answered("RoomLeft", message.data.requestId, undefined);
        this.#notify();
        break;
      case "RoomList":
        this.#rooms.answered("RoomList", message.data.requestId, message.data.rooms);
        break;
      case "RoomRefused":
        this.#rooms.refused(message.data);
        break;
      case "Snapshot":
        this.#components.add(message.data.componentNames);
        break;
      case "Disconnect":
        if (message.data.reason === "kicked" || message.data.reason === "replaced") {
          this.#fail(realtimeErrors.disconnected(message.data));
        } else {
          this.#connectionLost(realtimeErrors.connectionFailed({
            url: this.#url,
            reason: `the server disconnected (${message.data.reason})`,
            stage: "handshake",
          }));
        }
        break;
      case "LevelChange":
        this.#room = this.#room === null ? null : Object.freeze({
          ...this.#room,
          info: { ...this.#room.info, level: message.data.level },
        });
        break;
      case "LevelStart":
        this.#room = this.#room === null ? null : Object.freeze({
          ...this.#room,
          info: { ...this.#room.info, level: message.data.level },
          worldId: message.data.worldId,
        });
        break;
    }
    if (this.#chunks.handle(message)) return; // withheld (M13 §7.1, debug)
    this.#localPlayers.handle(message); // before gameplay: it reads the seats
    this.#gameplay.handle(message);
    this.#critical.handle(message);
    this.#emit(message);
  }

  #onWelcome(transport: RealtimeTransport, welcome: Welcome): void {
    if (this.#handshakeTimer !== null) this.#timers.clearTimeout(this.#handshakeTimer);
    this.#handshakeTimer = null;
    this.#attempt = 0;
    this.#unauthorizedRetried = false;
    this.#resumeToken = welcome.resumeToken;
    this.#welcome = welcomeInfo(welcome);
    const previous = this.#room;
    this.#lastError = null;
    if (welcome.resumed && welcome.room !== null) {
      this.#room = Object.freeze({
        info: welcome.room,
        playerId: welcome.playerId,
        playerNetId: welcome.playerNetId,
        joinedServerTick: previous?.joinedServerTick ?? 0,
        worldId: previous?.worldId ?? "",
        hostPlayerId: previous?.hostPlayerId ?? 0,
      });
    } else {
      this.#room = null;
      this.#components.clear();
      if (previous !== null) {
        this.#lastError = realtimeErrors.resumeMissed({
          roomId: previous.info.roomId,
          graceMs: welcome.resumeGraceMs,
        });
        this.#log.warn(this.#lastError);
      }
    }
    this.#clock.seed(welcome.serverTimeMs, this.#helloWallAt, this.#now() - this.#helloSentAt);
    this.#heartbeat = new Heartbeat(
      {
        now: this.#now,
        wallClock: this.#wallClock,
        timers: this.#timers,
        clock: this.#clock,
        sendPing: (ping) => transport.send({ type: "Ping", data: ping }),
        onTimeout: (silentMs) => {
          transport.close(CLIENT_CLOSE_CODES.timeout, "timeout");
          this.#connectionLost(realtimeErrors.connectionFailed({
            url: this.#url,
            reason: `no message for ${Math.round(silentMs)} ms`,
            stage: "handshake",
          }));
        },
      },
      welcome.heartbeatMs,
      welcome.timeoutMs,
    );
    this.#setStatus("connected");
    this.#heartbeat.start();
    const pending = this.#pendingConnect;
    this.#pendingConnect = null;
    pending?.resolve(this.#welcome);
  }

  #onRefused(transport: RealtimeTransport, refused: Refused): void {
    transport.close(CLIENT_CLOSE_CODES.normal, "refused");
    switch (refused.reason) {
      case "versionMismatch":
        // M17 §4.4: the same protocol but another engine release (TAE8978 on the server).
        if (refused.code === ENGINE_VERSION_REFUSAL_CODE) {
          this.#fail(realtimeErrors.engineVersionMismatch({
            clientEngineVersion: this.#options.engineVersion ?? "",
            serverEngineVersion: refused.serverEngineVersion ?? "",
          }));
          return;
        }
        this.#fail(realtimeErrors.versionMismatch({
          clientProtocolVersion: PROTOCOL_VERSION,
          serverProtocolVersion: refused.serverProtocolVersion,
        }));
        return;
      case "unauthorized":
        if (this.#resumeSent && !this.#unauthorizedRetried) {
          // The Resume Token expired or was used: retry once with the Access Token alone.
          this.#unauthorizedRetried = true;
          this.#resumeToken = "";
          this.#teardown();
          this.#openAttempt();
          return;
        }
        this.#fail(realtimeErrors.handshakeRefused({
          reason: refused.reason,
          message: refused.message,
        }));
        return;
      case "jsonDebugDisabled":
        this.#log.warn("the server does not allow the JSON debug encoding; using MessagePack");
        this.#encoding = "msgpack";
        this.#teardown();
        this.#openAttempt();
        return;
      default:
        this.#connectionLost(realtimeErrors.connectionFailed({
          url: this.#url,
          reason: `the server refused the Hello (${refused.reason}${
            refused.message === "" ? "" : `: ${refused.message}`
          })`,
          stage: "handshake",
        }));
    }
  }

  #emit(message: ToClientMessage): void {
    const set = this.#handlers.get(message.type);
    if (set === undefined || set.size === 0) return;
    for (const handler of [...set]) {
      try {
        handler(message.data);
      } catch (error) {
        this.#log.error(`a ${message.type} handler threw`, error);
      }
    }
  }

  #setStatus(status: RealtimeStatus): void {
    this.#status = status;
    this.#notify();
  }

  #notify(): void {
    for (const listener of [...this.#statusListeners]) {
      try {
        listener(this);
      } catch (error) {
        this.#log.error("a realtime status listener threw", error);
      }
    }
  }
}
