/**
 * The deferred realtime client (PERF-21, M24 §5.2, ADR 0135): a {@link RealtimeClient} whose
 * implementation (`createRealtimeClient`, transport, clock sync, heartbeat, Rooms, Game Actions,
 * guest seats) loads from `@toyart/net/realtime` on first use, so a Game that never joins a Room
 * does not ship that code in its first request.
 *
 * Until the implementation is loaded the client is idle: `status` is "idle" (or "closed" after
 * `close()`), there is no Welcome, Room, owned Net Id or guest seat, and the nested readers
 * (`clock`, `stats`, `components`, `levelFlow`, `critical`, `chunks`) are empty stand-ins.
 * Listeners (`on`, `onStatus`, `onEvent`, `localPlayers.onChange`) and Critical Data
 * registrations made before the load move to the loaded client; the declared Components, the
 * encoding and the network simulation settings carry over.
 *
 * `load()` starts the load; `connect()`, the Room requests and every other member that returns a
 * Promise load first and then forward, so they answer exactly as the loaded client does. The
 * synchronous senders (`send`, `sendEntityMessage`, `sendLevelReady`) fail with TAE8111 before the
 * load, as the loaded client does while not connected.
 *
 * Stand-in objects are replaced by the loaded client's own once it is in: read `client.critical`
 * and `client.chunks` again after a status change (the replication Plugin does).
 *
 * @module
 */

import type { ToyArtError } from "@toyart/core";
import type { LevelRecipeSetting } from "@toyart/world";
import { CriticalChunkStore, type CriticalDataSource } from "../critical/critical_store.ts";
import type { CriticalParamsOutcome } from "../critical/realtime_critical.ts";
import type {
  CriticalDataDescriptor,
  EntityMessageDescriptor,
  GameActionDescriptor,
  GameEventDescriptor,
} from "../game/descriptors.ts";
import type { RoomInfo, ToServerMessage } from "../generated/protocol.g.ts";
import { RealtimeChunks } from "../open_world/realtime_chunks.ts";
import { NetworkSimulator } from "./network_simulation.ts";
import { realtimeErrors } from "./realtime_errors.ts";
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
  RealtimeClientOptions,
  RealtimeEncoding,
  RealtimeLevelFlow,
  RealtimeLocalPlayers,
  RealtimeStatus,
  WelcomeInfo,
} from "./realtime_types.ts";
import { resolveRealtimeUrl } from "./realtime_url.ts";

/** What the deferred client loads: the `@toyart/net/realtime` entry. */
export interface RealtimeImplementation {
  createRealtimeClient(options: RealtimeClientOptions): RealtimeClient;
}

/** A {@link RealtimeClient} whose implementation loads on first use (M24 §5.2). */
export interface DeferredRealtimeClient extends RealtimeClient {
  /** The implementation is loaded and every call goes to it. */
  readonly loaded: boolean;
  /** Loads the implementation once (a failed load may be retried) and returns it. */
  load(): Promise<RealtimeClient>;
}

/**
 * Creates a {@link DeferredRealtimeClient}. Throws TAE8006 for an invalid `serverUrl`, as
 * `createRealtimeClient` does. `load` defaults to `import("@toyart/net/realtime")`; tests pass
 * their own.
 */
export function createDeferredRealtimeClient(
  options: RealtimeClientOptions,
  load: () => Promise<RealtimeImplementation> = () => import("../../realtime.ts"),
): DeferredRealtimeClient {
  resolveRealtimeUrl(options.serverUrl);
  return new DeferredClient(options, load);
}

/** A subscription made before the load: attached to the loaded client once it is in. */
interface PendingSubscription {
  readonly attach: (client: RealtimeClient) => () => void;
  detach: (() => void) | null;
}

const IDLE_FLOW: RealtimeLevelFlow = Object.freeze({ phase: "idle", changeId: 0, level: "" });
const NO_COMPONENTS: ComponentNameTable = Object.freeze({
  idOf: () => undefined,
  nameOf: () => undefined,
  size: 0,
});
const NO_STATS: NetStats = Object.freeze({
  inBytesPerSecond: 0,
  outBytesPerSecond: 0,
  lossPercent: 0,
  snapshotsPerSecond: 0,
  byType: () => [],
});
const NO_SEATS: ReadonlyMap<number, LocalPlayerSeatInfo> = new Map();
const NO_SLOTS: ReadonlySet<number> = new Set();

class DeferredClient implements DeferredRealtimeClient {
  readonly #options: RealtimeClientOptions;
  readonly #load: () => Promise<RealtimeImplementation>;
  #client: RealtimeClient | null = null;
  #loading: Promise<RealtimeClient> | null = null;
  #encoding: RealtimeEncoding;
  #declared: readonly string[] | null = null;
  /** close() was called before the load; counts the calls so a connect() can see a later one. */
  #closes = 0;
  readonly #pending = new Set<PendingSubscription>();
  readonly #statusListeners = new Set<(client: RealtimeClient) => void>();
  readonly #simulator: NetworkSimulator;
  readonly #clock: ClockSync;
  readonly #critical = new CriticalChunkStore();
  #chunks: RealtimeChunks | null = null;
  readonly localPlayers: RealtimeLocalPlayers;

  constructor(options: RealtimeClientOptions, load: () => Promise<RealtimeImplementation>) {
    this.#options = options;
    this.#load = load;
    this.#encoding = options.encoding ?? "msgpack";
    this.#simulator = new NetworkSimulator(options.simulation, options.simulationSeed);
    const wallClock = options.wallClock ?? Date.now;
    this.#clock = Object.freeze({
      rttMs: Number.NaN,
      jitterMs: 0,
      offsetMs: 0,
      samples: 0,
      serverNow: () => wallClock(),
    });
    this.localPlayers = deferredLocalPlayers(this);
  }

  get loaded(): boolean {
    return this.#client !== null;
  }

  /** The loaded client, or null (for the members of this module). */
  get loadedClient(): RealtimeClient | null {
    return this.#client;
  }

  load(): Promise<RealtimeClient> {
    this.#loading ??= this.#load().then(
      (implementation) => this.#install(implementation),
      (error: unknown) => {
        this.#loading = null;
        throw error;
      },
    );
    return this.#loading;
  }

  #install(implementation: RealtimeImplementation): RealtimeClient {
    if (this.#client !== null) return this.#client;
    const client = implementation.createRealtimeClient({
      ...this.#options,
      encoding: this.#encoding,
      simulation: this.#simulator.settings,
    });
    this.#client = client;
    if (this.#declared !== null) client.setDeclaredComponents(this.#declared);
    client.onStatus(() => this.#emitStatus());
    for (const subscription of this.#pending) subscription.detach = subscription.attach(client);
    this.#pending.clear();
    if (this.#closes > 0) client.close();
    return client;
  }

  /** Subscribes on the loaded client now, or once it is loaded. */
  subscribe(attach: (client: RealtimeClient) => () => void): () => void {
    if (this.#client !== null) return attach(this.#client);
    const subscription: PendingSubscription = { attach, detach: null };
    this.#pending.add(subscription);
    return () => {
      this.#pending.delete(subscription);
      subscription.detach?.();
      subscription.detach = null;
    };
  }

  /** Loads, then runs `call` on the loaded client. */
  #then<T>(call: (client: RealtimeClient) => Promise<T>): Promise<T> {
    return this.load().then(call);
  }

  #emitStatus(): void {
    for (const listener of [...this.#statusListeners]) listener(this);
  }

  #notConnected(site: string): ToyArtError {
    return realtimeErrors.notConnected({ site, status: this.status });
  }

  get status(): RealtimeStatus {
    return this.#client?.status ?? (this.#closes > 0 ? "closed" : "idle");
  }
  get encoding(): RealtimeEncoding {
    return this.#client?.encoding ?? this.#encoding;
  }
  get welcome(): WelcomeInfo | null {
    return this.#client?.welcome ?? null;
  }
  get room(): JoinedRoom | null {
    return this.#client?.room ?? null;
  }
  get clock(): ClockSync {
    return this.#client?.clock ?? this.#clock;
  }
  get stats(): NetStats {
    return this.#client?.stats ?? NO_STATS;
  }
  get simulation(): NetworkSimulation {
    return this.#client?.simulation ?? this.#simulator;
  }
  get components(): ComponentNameTable {
    return this.#client?.components ?? NO_COMPONENTS;
  }
  get lastError(): ToyArtError | null {
    return this.#client?.lastError ?? null;
  }
  get nextAttemptInMs(): number | null {
    return this.#client?.nextAttemptInMs ?? null;
  }
  get attempt(): number {
    return this.#client?.attempt ?? 0;
  }
  get pendingActions(): number {
    return this.#client?.pendingActions ?? 0;
  }
  get levelFlow(): RealtimeLevelFlow {
    return this.#client?.levelFlow ?? IDLE_FLOW;
  }
  get critical(): CriticalDataSource {
    return this.#client?.critical ?? this.#critical;
  }
  get chunks(): RealtimeChunks {
    if (this.#client !== null) return this.#client.chunks;
    this.#chunks ??= new RealtimeChunks({
      timers: { setTimeout: () => 0, clearTimeout: () => {} },
      now: () => 0,
      status: () => this.status,
      room: () => null,
      critical: this.#critical,
      send: (message) => this.send(message),
    });
    return this.#chunks;
  }

  connect(): Promise<WelcomeInfo> {
    const closes = this.#closes;
    return this.#then((client) => {
      if (this.#closes !== closes && client.status === "closed") {
        return Promise.reject(realtimeErrors.connectionFailed({
          url: resolveRealtimeUrl(this.#options.serverUrl),
          reason: "close() was called",
          stage: "open",
        }));
      }
      return client.connect();
    });
  }

  close(): void {
    if (this.#client !== null) {
      this.#client.close();
      return;
    }
    const wasClosed = this.#closes > 0;
    this.#closes++;
    if (!wasClosed) this.#emitStatus();
  }

  setEncoding(encoding: RealtimeEncoding): Promise<void> {
    if (this.#client !== null) return this.#client.setEncoding(encoding);
    if (encoding !== this.#encoding) {
      this.#encoding = encoding;
      this.#emitStatus();
    }
    return Promise.resolve();
  }

  dropConnection(): void {
    this.#client?.dropConnection();
  }

  setDeclaredComponents(names: readonly string[]): void {
    this.#declared = [...names];
    this.#client?.setDeclaredComponents(names);
  }

  listRooms(level?: string): Promise<readonly RoomInfo[]> {
    return this.#then((client) => client.listRooms(level));
  }
  createRoom(
    options: { readonly level: string; readonly isPrivate?: boolean },
  ): Promise<JoinedRoom> {
    return this.#then((client) => client.createRoom(options));
  }
  joinRoom(target: { readonly joinCode: string } | { readonly roomId: string }) {
    return this.#then((client) => client.joinRoom(target));
  }
  quickJoin(level: string): Promise<JoinedRoom> {
    return this.#then((client) => client.quickJoin(level));
  }
  leaveRoom(): Promise<void> {
    return this.#then((client) => client.leaveRoom());
  }

  send(message: ToServerMessage): void {
    if (this.#client === null) throw this.#notConnected(`send(${message.type})`);
    this.#client.send(message);
  }

  readonly on: RealtimeClient["on"] = (type, handler) =>
    this.subscribe((client) => client.on(type, handler));

  onStatus(listener: (client: RealtimeClient) => void): () => void {
    this.#statusListeners.add(listener);
    return () => void this.#statusListeners.delete(listener);
  }

  callAction<Req, Res>(
    action: GameActionDescriptor<Req, Res>,
    request: Req,
    options?: { readonly timeoutMs?: number } & LocalPlayerOption,
  ): Promise<Res> {
    return this.#then((client) => client.callAction(action, request, options));
  }

  onEvent<T>(
    event: GameEventDescriptor<T>,
    handler: (payload: T, serverTick: number) => void,
  ): () => void {
    return this.subscribe((client) => client.onEvent(event, handler));
  }

  sendEntityMessage<T>(
    netId: number,
    message: EntityMessageDescriptor<T>,
    payload: T,
    options?: LocalPlayerOption,
  ): void {
    if (this.#client === null) throw this.#notConnected("send(EntityMessage)");
    this.#client.sendEntityMessage(netId, message, payload, options);
  }

  requestOwnership(netId: number, options?: LocalPlayerOption): Promise<OwnershipOutcome> {
    return this.#then((client) => client.requestOwnership(netId, options));
  }

  releaseOwnership(netId: number, options?: LocalPlayerOption): Promise<OwnershipOutcome> {
    return this.#then((client) => client.releaseOwnership(netId, options));
  }

  ownsNetId(netId: number): boolean {
    return this.#client?.ownsNetId(netId) ?? false;
  }

  ownerOf(netId: number): number | null {
    return this.#client?.ownerOf(netId) ?? null;
  }

  sendLevelReady(changeId: number, level: string): void {
    if (this.#client === null) throw this.#notConnected("send(LevelReady)");
    this.#client.sendLevelReady(changeId, level);
  }

  registerCriticalData(...descriptors: readonly CriticalDataDescriptor<unknown>[]): () => void {
    return this.subscribe((client) => client.registerCriticalData(...descriptors));
  }

  sendCriticalParams(
    level: string,
    setting: LevelRecipeSetting | null,
  ): Promise<CriticalParamsOutcome> {
    return this.#then((client) => client.sendCriticalParams(level, setting));
  }
}

/** `client.localPlayers` of a deferred client: empty until loaded, then the loaded client's. */
function deferredLocalPlayers(owner: DeferredClient): RealtimeLocalPlayers {
  const loaded = () => owner.loadedClient?.localPlayers ?? null;
  return {
    get seats() {
      return loaded()?.seats ?? NO_SEATS;
    },
    get pendingSlots() {
      return loaded()?.pendingSlots ?? NO_SLOTS;
    },
    playerIdOf: (slot) => loaded()?.playerIdOf(slot) ?? null,
    slotOf: (playerId) => loaded()?.slotOf(playerId) ?? null,
    isCharacterNetId: (netId) => loaded()?.isCharacterNetId(netId) ?? false,
    add: (slot, components) =>
      owner.load().then((client) => client.localPlayers.add(slot, components)),
    remove: (slot) => loaded()?.remove(slot),
    onChange(listener) {
      return owner.subscribe((client) => client.localPlayers.onChange(() => listener(this)));
    },
  };
}
