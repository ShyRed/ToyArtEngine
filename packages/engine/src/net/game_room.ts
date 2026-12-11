/**
 * `game.room` (M09 contract §11.2, §11.3): the Game's view of its Room over the realtime client,
 * and the start-up, auto-join and rejoin rules.
 *
 * Start-up (§11.3): `begin()` runs once `game.start()` finished (the first Level is loaded). It
 * waits for the session restore; without a Game server (TAE8001) the room is "offline" (one
 * information log). With one, an Account must be signed in: the restore's, else a guest the engine
 * signs in once `/healthz` proved a Game server (a restore turned off waits for the Game's own
 * sign-in). Then the client connects; a
 * first connection whose socket never opens (a server without `/ws`, TAE8101 with
 * `details.stage: "open"`) is closed and the room goes "offline" (`realtime` becomes null).
 * After the first Welcome, `join: "quick"` joins `#join=CODE` or quick joins the current Level. A
 * Welcome with `resumed: false` after a drop (or a reconnect after a kick, or a sign-in as another
 * Account) rejoins the last Room by id, falling back to a quick join.
 *
 * Internal module (the `GameRoom` type is public through `@toyart/engine`).
 *
 * @module
 */

import {
  type EntityId,
  getLogger,
  isToyArtError,
  type ToyArtError,
  type World,
} from "@toyart/core";
import {
  type AccountInfo,
  type EntityMessageDescriptor,
  type NetClient,
  type RealtimeClient,
  realtimeErrors,
  type RealtimeStatus,
  type RoomInfo,
} from "@toyart/net";
import type { LocalPlayerSlot } from "@toyart/input";
import type { RestoreOutcome } from "./net_glue.ts";
import {
  type GameRoomExtras,
  type InventoryView,
  type LevelFlowState,
  type LocalPlayerOptions,
  offlineRoomExtras,
} from "./room_extras.ts";

/** `game.room`: the Game's Room (M09 §11.2; M10 §13.1 adds {@link GameRoomExtras}). */
export interface GameRoom extends GameRoomExtras {
  /** "offline": no realtime (mode off, no server, or headless without one). */
  readonly status: RealtimeStatus | "offline";
  /** The joined Room, or null. */
  readonly info: RoomInfo | null;
  /** This connection's Player id in the Room, or null. */
  readonly playerId: number | null;
  /** The realtime client (stats, clock, simulation), or null without realtime. */
  readonly realtime: RealtimeClient | null;
  /**
   * M20 §11.5: the Player id of each seated Local Player (slot 0 = {@link playerId}, slots 1–3
   * their guest seats); empty outside a Room. A new Map on each read.
   */
  readonly localPlayers: ReadonlyMap<LocalPlayerSlot, number>;
  /** Open public Rooms (of one Level when given). TAE8111 while offline. */
  list(level?: string): Promise<readonly RoomInfo[]>;
  /** Creates a Room (default: of the current Level, public) and joins it. */
  create(options?: { readonly level?: string; readonly isPrivate?: boolean }): Promise<RoomInfo>;
  /** Joins a Room by Join Code or Room id. */
  join(target: { readonly joinCode: string } | { readonly roomId: string }): Promise<RoomInfo>;
  /** Joins the fullest open public Room of a Level (default: the current Level), or creates one. */
  quickJoin(level?: string): Promise<RoomInfo>;
  /** Leaves the Room (no rejoin follows). */
  leave(): Promise<void>;
  /** Calls `listener` after every change of status, Room, Player or connection state. */
  onChange(listener: (room: GameRoom) => void): () => void;
  /** Calls `listener` for each Server Notice; returns the unsubscribe function. */
  onNotice(listener: (notice: ServerNotice) => void): () => void;
}

/** A Server Notice: a message the server operator sent to every Player (admin broadcast). */
export interface ServerNotice {
  readonly text: string;
  /** performance.now() when it arrived. */
  readonly receivedAtMs: number;
}

/** What a join that the engine started was aimed at (the `roomFull` Screen's "Try again"). */
export type JoinTarget =
  | { readonly kind: "quick"; readonly level: string }
  | { readonly kind: "code"; readonly joinCode: string }
  | { readonly kind: "id"; readonly roomId: string };

/** What the connection Screens read (§11.4). */
export interface ConnectionState {
  readonly status: RealtimeStatus | "offline";
  /** A Welcome arrived on this client at least once. */
  readonly everWelcomed: boolean;
  /** The engine's own join was refused because the Room is full. */
  readonly roomFull: boolean;
  /** The code of `realtime.lastError`, or null. */
  readonly lastErrorCode: string | null;
  /** TAE8106: "kicked" or "replaced"; "" otherwise. */
  readonly kickedReason: string;
  readonly attempt: number;
  readonly nextAttemptInMs: number | null;
  /** M10 §11.2: a Level change runs (loading or waiting for `LevelStart`). */
  readonly levelChanging: boolean;
  /**
   * M17 §4.4: the server's engine version, from the TAE8123 refusal or the current Welcome; null
   * before either.
   */
  readonly serverEngineVersion: string | null;
}

/**
 * True when `/healthz` answers like a Game server: a JSON body or a problem answer. An HTML page or
 * no answer is TAE8001: false. The request also accepts HTML, so a Vite server answers with its
 * index page instead of a 404 (which the browser would log as an error).
 */
async function isGameServer(net: NetClient): Promise<boolean> {
  try {
    await net.http.request("GET", "/healthz", {
      headers: { Accept: "application/json, text/html;q=0.9" },
    });
    return true;
  } catch (error) {
    return !isToyArtError(error, "TAE8001");
  }
}

/** M17 §4.4: the server's engine version from a TAE8123 refusal, else from the current Welcome. */
function serverEngineVersionOf(
  error: ToyArtError | null,
  client: Pick<RealtimeClient, "welcome">,
): string | null {
  if (error !== null && error.code === "TAE8123") {
    const version = error.details.serverEngineVersion;
    return typeof version === "string" ? version : null;
  }
  return client.welcome?.serverEngineVersion ?? null;
}

/** `game.room` without realtime: status "offline", every request rejects with TAE8111. */
export function offlineGameRoom(): GameRoom {
  const offline = <T>(site: string): Promise<T> =>
    Promise.reject(realtimeErrors.notConnected({ site, status: "offline" }));
  return {
    ...offlineRoomExtras(),
    status: "offline",
    info: null,
    playerId: null,
    realtime: null,
    localPlayers: new Map(),
    list: () => offline("game.room.list()"),
    create: () => offline("game.room.create()"),
    join: () => offline("game.room.join()"),
    quickJoin: () => offline("game.room.quickJoin()"),
    leave: () => offline("game.room.leave()"),
    onChange: () => () => {},
    onNotice: () => () => {},
  };
}

/** What a {@link RealtimeGameRoom} needs besides its client. */
export interface RealtimeGameRoomOptions {
  readonly client: RealtimeClient;
  /** §11.1 `join`. */
  readonly join: "quick" | "manual";
  /** `#join=CODE` from the URL fragment, or null. */
  readonly joinCode: string | null;
  /** The current Level's key (the default Level of create and quick join). */
  readonly currentLevel: () => string;
  /**
   * M10 §11.3: called once the engine's join through `joinCode` succeeded or found the Room gone
   * (the browser glue removes `join=…` from the URL fragment).
   */
  readonly joinCodeUsed?: () => void;
}

/** The join events `game.room` reports to the `room-content` Work Queue (M23 §3.3). */
export interface RoomJoinEvents {
  /** A join starts: pending until its first Snapshot is applied. */
  joinStarted(): void;
  /** The join failed or was cancelled: no content follows. */
  joinEnded(): void;
}

/** `game.room` of a Game with a realtime client. */
export class RealtimeGameRoom implements GameRoom {
  /** The realtime client; kept (closed) after the room went offline. */
  readonly #client: RealtimeClient;
  readonly #options: RealtimeGameRoomOptions;
  readonly #log = getLogger("net");
  readonly #listeners = new Set<(room: GameRoom) => void>();
  readonly #noticeListeners = new Set<(notice: ServerNotice) => void>();
  readonly #unsubscribe: (() => void)[] = [];
  #offline = false;
  #everWelcomed = false;
  #autoJoined = false;
  /** The Room to rejoin after a missed resume; null after leave(). */
  #lastRoomId: string | null = null;
  /** The engine's join that found the Room full, or null. */
  #fullTarget: JoinTarget | null = null;
  /** The Account the connection was opened for. */
  #accountId: string | null = null;
  #disposed = false;
  /** The M10 members (§13.1): offline until the glue sets the realtime ones. */
  #extras: GameRoomExtras = offlineRoomExtras();
  /** M23 §3.3: the `room-content` queue's join events (none until the glue sets them). */
  #content: RoomJoinEvents | null = null;

  constructor(options: RealtimeGameRoomOptions) {
    this.#client = options.client;
    this.#options = options;
    const client = options.client;
    this.#unsubscribe.push(
      client.onStatus(() => {
        const joined = client.room;
        if (joined !== null) this.#lastRoomId = joined.info.roomId;
        // M23 §3.3: closed for good (a refused handshake, a kick, close()): no content follows.
        if (client.status === "closed") this.#content?.joinEnded();
        this.#notify();
      }),
      // M20 §11.5: guest seats change game.room.localPlayers.
      client.localPlayers.onChange(() => this.#notify()),
      client.on("Welcome", (welcome) => {
        this.#everWelcomed = true;
        if (!welcome.resumed) void this.#afterFreshWelcome();
      }),
      client.on("RoomLeft", (left) => {
        // Left on purpose or the Room closed: nothing to rejoin. A kick, a replacement or a
        // missed grace window keeps the Room, so "Reconnect" and a missed resume rejoin it.
        if (left.reason === "left" || left.reason === "roomClosed") this.#lastRoomId = null;
      }),
      // M17 §5.3: an operator's broadcast.
      client.on("ServerNotice", (notice) => {
        this.#emitNotice({ text: notice.text, receivedAtMs: performance.now() });
      }),
    );
  }

  /** The realtime client, or null once the room is offline (§11.2). */
  get realtime(): RealtimeClient | null {
    return this.#offline ? null : this.#client;
  }

  get status(): RealtimeStatus | "offline" {
    return this.#offline ? "offline" : this.#client.status;
  }

  get info(): RoomInfo | null {
    return this.#offline ? null : this.#client.room?.info ?? null;
  }

  get playerId(): number | null {
    return this.#offline ? null : this.#client.room?.playerId ?? null;
  }

  get localPlayers(): ReadonlyMap<LocalPlayerSlot, number> {
    const seats = new Map<LocalPlayerSlot, number>();
    const playerId = this.playerId;
    if (playerId === null) return seats;
    seats.set(0, playerId);
    for (const seat of this.#client.localPlayers.seats.values()) {
      seats.set(seat.slot as LocalPlayerSlot, seat.playerId);
    }
    return seats;
  }

  /** Reconnect attempts since the drop (the `reconnecting` Screen). */
  get attempt(): number {
    return this.#client.attempt;
  }

  /** Milliseconds until the next reconnect attempt, or null (the `reconnecting` Screen). */
  get nextAttemptInMs(): number | null {
    return this.#client.nextAttemptInMs;
  }

  /** What the connection Screens read. */
  connectionState(): ConnectionState {
    const client = this.#client;
    const error: ToyArtError | null = client.lastError;
    const reason = error !== null && error.code === "TAE8106" ? error.details.reason : "";
    return {
      status: this.status,
      everWelcomed: this.#everWelcomed,
      roomFull: this.#fullTarget !== null,
      lastErrorCode: error?.code ?? null,
      kickedReason: typeof reason === "string" ? reason : "",
      attempt: client.attempt,
      nextAttemptInMs: client.nextAttemptInMs,
      levelChanging: !this.#offline && client.room !== null && client.levelFlow.phase !== "idle",
      serverEngineVersion: serverEngineVersionOf(error, client),
    };
  }

  /** Sets the M10 members (the realtime glue, once; §13.1). */
  setExtras(extras: GameRoomExtras): void {
    this.#extras = extras;
  }

  /** M23 §3.3: where joins are reported (the realtime glue, once). */
  setContentQueue(content: RoomJoinEvents): void {
    this.#content = content;
  }

  /** Tells the `onChange` listeners that something they read changed (the Level flow). */
  changed(): void {
    this.#notify();
  }

  list(level?: string): Promise<readonly RoomInfo[]> {
    return this.#request("list", () => this.#client.listRooms(level));
  }

  create(options: { readonly level?: string; readonly isPrivate?: boolean } = {}) {
    return this.#request("create", () =>
      this.#tracked(async () => {
        const level = options.level ?? this.#options.currentLevel();
        return (await this.#client.createRoom({ level, isPrivate: options.isPrivate })).info;
      }));
  }

  join(target: { readonly joinCode: string } | { readonly roomId: string }) {
    return this.#request(
      "join",
      () => this.#tracked(async () => (await this.#client.joinRoom(target)).info),
    );
  }

  quickJoin(level?: string) {
    return this.#request("quickJoin", () =>
      this.#tracked(async () => {
        return (await this.#client.quickJoin(level ?? this.#options.currentLevel())).info;
      }));
  }

  leave(): Promise<void> {
    return this.#request("leave", () => {
      this.#lastRoomId = null;
      this.#content?.joinEnded(); // a join still waiting for content is cancelled
      return this.#client.leaveRoom();
    });
  }

  /** M23 §3.3: a Game's own join is pending in `room-content` until its content or its failure. */
  async #tracked<T>(join: () => Promise<T>): Promise<T> {
    this.#content?.joinStarted();
    try {
      return await join();
    } catch (error) {
      this.#content?.joinEnded();
      throw error;
    }
  }

  onChange(listener: (room: GameRoom) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  onNotice(listener: (notice: ServerNotice) => void): () => void {
    this.#noticeListeners.add(listener);
    return () => this.#noticeListeners.delete(listener);
  }

  // ---- M10 §13.1: the extras the realtime glue sets (offline answers before) --------------------

  get worldId(): string | null {
    return this.#extras.worldId;
  }

  get hostPlayerId(): number | null {
    return this.#extras.hostPlayerId;
  }

  get isHost(): boolean {
    return this.#extras.isHost;
  }

  get levelFlow(): LevelFlowState {
    return this.#extras.levelFlow;
  }

  get inventory(): InventoryView {
    return this.#extras.inventory;
  }

  inviteLink(): string | null {
    return this.#extras.inviteLink();
  }

  changeLevel(level: string, reason?: "change" | "restart" | "roundEnd"): Promise<void> {
    return this.#extras.changeLevel(level, reason);
  }

  saveNow(): Promise<void> {
    return this.#extras.saveNow();
  }

  requestOwnership(entity: EntityId, options?: LocalPlayerOptions): Promise<boolean> {
    return this.#extras.requestOwnership(entity, options);
  }

  releaseOwnership(entity: EntityId, options?: LocalPlayerOptions): Promise<void> {
    return this.#extras.releaseOwnership(entity, options);
  }

  sendEntityMessage<T>(
    entity: EntityId,
    message: EntityMessageDescriptor<T>,
    payload: T,
    options?: LocalPlayerOptions,
  ): void {
    this.#extras.sendEntityMessage(entity, message, payload, options);
  }

  onEntityMessage<T>(
    message: EntityMessageDescriptor<T>,
    handler: (world: World, entity: EntityId, payload: T, fromPlayerId: number) => void,
  ): () => void {
    return this.#extras.onEntityMessage(message, handler);
  }

  /**
   * Start-up (§11.3 step 1), after `game.start()`: wait for the restore, make sure an Account is
   * signed in, connect. Never rejects.
   */
  async begin(net: NetClient, outcome: Promise<RestoreOutcome>): Promise<void> {
    const result = await outcome;
    if (this.#disposed) return;
    if (result === "unavailable") {
      this.#goOffline("no Game server answered the session restore");
      return;
    }
    this.#unsubscribe.push(net.auth.onChange((account) => this.#accountChanged(account)));
    if (net.auth.account !== null) {
      this.#accountChanged(net.auth.account);
      return;
    }
    if (result === "skipped") {
      // account.restore is false: the Game signs in itself, and the join waits for that.
      this.#content?.joinEnded();
      return;
    }
    // "No session" (204) also comes from servers that are not a Game server (vite preview answers
    // a POST so): ask /healthz first, which only a Game server answers with JSON.
    if (!(await isGameServer(net))) {
      if (!this.#disposed) this.#goOffline("no Game server answered /healthz");
      return;
    }
    if (this.#disposed) return;
    try {
      await net.auth.guest(); // onChange connects
    } catch (error) {
      if (this.#disposed) return;
      this.#goOffline(
        `the guest sign-in failed (${error instanceof Error ? error.message : String(error)})`,
      );
    }
  }

  /** `roomFull` "Try again": the engine's last join once more. */
  retryJoin(): void {
    const target = this.#fullTarget;
    if (target === null) return;
    void this.#engineJoin(target);
  }

  /** `roomFull` "New Room": a new public Room of the current Level. */
  newRoom(): void {
    this.#setFull(null);
    void this.create().catch((error) => this.#warn("game.room.create()", error));
  }

  /** `kicked` "Reconnect" and `reconnecting` "Retry now": connect (the Welcome rejoins). */
  reconnect(): void {
    if (this.#offline || this.#disposed) return;
    this.#client.connect().catch(() => {
      // The status (reconnecting, closed) and the Screens tell the Player.
    });
  }

  /** Stops listening and closes the connection (game.stop()). */
  dispose(): void {
    this.#disposed = true;
    for (const unsubscribe of this.#unsubscribe.splice(0)) unsubscribe();
    this.#listeners.clear();
    this.#noticeListeners.clear();
    this.#client.close();
  }

  /** A signed-in Account appeared or changed: (re)connect for it; signed out: close. */
  #accountChanged(account: AccountInfo | null): void {
    if (this.#disposed || this.#offline) return;
    if (account === null) {
      this.#accountId = null;
      this.#content?.joinEnded(); // signed out: a join still waiting is cancelled
      if (this.#client.status !== "idle") this.#client.close();
      return;
    }
    if (account.id === this.#accountId) return; // a refresh or an upgrade: the same Account
    const switching = this.#accountId !== null;
    this.#accountId = account.id;
    if (switching && this.#client.status !== "idle") this.#client.close();
    void this.#connect();
  }

  async #connect(): Promise<void> {
    try {
      await this.#client.connect();
    } catch (error) {
      if (this.#disposed) return;
      // The first connection never got a Welcome, its socket never opened and it keeps
      // retrying: a server without /ws. A refusal or a handshake timeout after the socket opened
      // (stage "handshake": server full, slow) keeps reconnecting with backoff (§7.3, §7.5).
      if (
        !this.#everWelcomed && this.#client.status === "reconnecting" &&
        isToyArtError(error, "TAE8101") && error.details.stage === "open"
      ) {
        this.#goOffline(`the realtime connection failed (${error.message})`);
      }
    }
  }

  /** After a Welcome that did not resume: rejoin the last Room, or the first auto-join. */
  async #afterFreshWelcome(): Promise<void> {
    if (this.#lastRoomId !== null) {
      await this.#engineJoin({ kind: "id", roomId: this.#lastRoomId });
      return;
    }
    if (this.#autoJoined || this.#options.join !== "quick") return;
    this.#autoJoined = true;
    const code = this.#options.joinCode;
    await this.#engineJoin(
      code !== null
        ? { kind: "code", joinCode: code }
        : { kind: "quick", level: this.#options.currentLevel() },
    );
  }

  /** A join the engine starts: a full Room shows `roomFull`; a missing one falls back to quick. */
  async #engineJoin(target: JoinTarget): Promise<void> {
    this.#content?.joinStarted();
    try {
      switch (target.kind) {
        case "quick":
          await this.#client.quickJoin(target.level);
          break;
        case "code":
          await this.#client.joinRoom({ joinCode: target.joinCode });
          this.#joinCodeUsed(target.joinCode);
          break;
        case "id":
          await this.#client.joinRoom({ roomId: target.roomId });
          break;
      }
      this.#setFull(null);
    } catch (error) {
      if (this.#disposed) return;
      const reason = isToyArtError(error, "TAE8104") ? error.details.reason : null;
      const fallsBack = reason === "notFound" && target.kind !== "quick";
      if (!fallsBack) this.#content?.joinEnded(); // the fallback's quick join starts its own
      if (reason === "full") {
        this.#setFull(target);
      } else if (fallsBack) {
        if (target.kind === "code") this.#joinCodeUsed(target.joinCode);
        this.#log.info(`The Room to join is gone; quick joining the current Level instead.`);
        await this.#engineJoin({ kind: "quick", level: this.#options.currentLevel() });
      } else {
        this.#warn("the automatic join", error);
      }
    }
  }

  /** §11.3: the fragment's Join Code did its job (only the fragment's own code counts). */
  #joinCodeUsed(joinCode: string): void {
    if (joinCode !== this.#options.joinCode) return;
    try {
      this.#options.joinCodeUsed?.();
    } catch (error) {
      this.#warn("removing join= from the URL fragment", error);
    }
  }

  #setFull(target: JoinTarget | null): void {
    if (target === this.#fullTarget) return;
    this.#fullTarget = target;
    this.#notify();
  }

  #goOffline(reason: string): void {
    if (this.#offline) return;
    this.#offline = true;
    this.#content?.joinEnded();
    this.#log.info(`No realtime connection: ${reason}; the Game runs offline.`);
    this.#client.close();
    this.#notify();
  }

  /** TAE8111 while offline, else `run()`. */
  #request<T>(method: string, run: () => Promise<T>): Promise<T> {
    if (this.#offline) {
      return Promise.reject(
        realtimeErrors.notConnected({ site: `game.room.${method}()`, status: "offline" }),
      );
    }
    try {
      return run();
    } catch (error) {
      return Promise.reject(error);
    }
  }

  #warn(site: string, error: unknown): void {
    if (isToyArtError(error)) this.#log.warn(error);
    else this.#log.warn(`${site} failed: ${error instanceof Error ? error.message : error}`);
  }

  #emitNotice(notice: ServerNotice): void {
    for (const listener of [...this.#noticeListeners]) {
      try {
        listener(notice);
      } catch (error) {
        this.#log.error(
          `a game.room.onNotice listener threw: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }

  #notify(): void {
    for (const listener of [...this.#listeners]) {
      try {
        listener(this);
      } catch (error) {
        this.#log.error(
          `a game.room.onChange listener threw: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }
}
