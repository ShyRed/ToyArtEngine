/**
 * An in-memory fake of the Game server's realtime endpoint (M09 contract §7–§9, §15), for tests of
 * the realtime client, replication and the engine: the Hello handshake (version mismatch,
 * unauthorized, JSON refusal, Resume Tokens with a grace window), Pings, Rooms (list, create, join
 * by Room id or Join Code, quick join, full, single-player mode, leave, replaced), owned updates
 * with the ownership check, Corrections, Disconnects and Snapshots that the test drives with
 * `tick()` (one 20 Hz server Tick per call). Since M10 (`server.authority`,
 * `fake_realtime_authority.ts`): networked Entities with ownership requests, releases and
 * delegation by RTT, Entity messages, Game Actions with a pluggable handler, Edit ops, the Level
 * flow, and `RoomJoined.spawn` from `FakeRoom.spawnPoint`. Since M12 (`server.critical`,
 * `fake_realtime_critical.ts`): `CriticalData` and `CriticalUnavailable` pushed by the test and
 * answers to `CriticalParams`.
 *
 * Pass `server.webSocket` as `createRealtimeClient({ webSocket })` and the same fake clock to both.
 * No network permission is needed.
 *
 * Tests only; import it by relative path.
 *
 * @module
 */

import {
  type CorrectionReason,
  type CriticalOutput,
  type DisconnectReason,
  type Hello,
  messageDirection,
  PROTOCOL_VERSION,
  type ProtocolMessage,
  type RefusalReason,
  type RoomRefusalReason,
  type ServerMode,
  type ToClientMessage,
  type ToServerMessage,
  type Welcome,
} from "../generated/protocol.g.ts";
import {
  decodeMessage,
  decodeMessageJson,
  encodeMessage,
  encodeMessageJson,
} from "../generated/protocol_codec.g.ts";
import type { WebSocketFactory } from "../realtime/realtime_types.ts";
import { FakeAuthority } from "./fake_realtime_authority.ts";
import { markNetTesting } from "./net_testing_marker.ts";
import { FakeCritical, type FakeCriticalDataOptions } from "./fake_realtime_critical.ts";
import { FakeOpenWorld } from "./fake_realtime_open_world.ts";
import { FakeGuestSeats } from "./fake_realtime_local_players.ts";
import { type FakePlayer, FakeRoom, type FakeValidator } from "./fake_realtime_room.ts";
import {
  createFakeWebSocketFactory,
  type FakeServerSocket,
  type FakeWebSocket,
} from "./fake_websocket.ts";

export { FakeRoom } from "./fake_realtime_room.ts";
export type { FakeEntity, FakeNetworked, FakePlayer, FakeValidator } from "./fake_realtime_room.ts";
export { FakeAuthority } from "./fake_realtime_authority.ts";
export { FakeCritical } from "./fake_realtime_critical.ts";
export { FakeOpenWorld } from "./fake_realtime_open_world.ts";
export type { FakeOpenWorldChunk, FakeOpenWorldOptions } from "./fake_realtime_open_world.ts";
export type {
  FakeCriticalDataOptions,
  FakeCriticalParamsHandler,
} from "./fake_realtime_critical.ts";
export type {
  FakeEntityMessageVerdict,
  FakeGameActionAnswer,
  FakeGameActionHandler,
} from "./fake_realtime_authority.ts";

/** Options of `createFakeRealtimeServer`. */
export interface FakeRealtimeServerOptions {
  /** The clocks the server reads (use the client's fake clock). Default: performance.now / Date.now. */
  readonly clock?: { now(): number; wallClock(): number };
  /** The server's protocol version. Default `PROTOCOL_VERSION`. */
  readonly protocolVersion?: number;
  /**
   * The server's engine version (`Welcome.engineVersion`). When set, a Hello with another non-empty
   * engine version (ignoring `+build`) is refused with `versionMismatch` TAE8978, as the real
   * server does (M17 §4.3). Default: unset, "fake" in the Welcome and no check.
   */
  readonly engineVersion?: string;
  readonly mode?: ServerMode;
  readonly maxPlayers?: number;
  readonly maxRooms?: number;
  readonly tickRateHz?: number;
  readonly chunkSizeMeters?: number;
  readonly heartbeatMs?: number;
  readonly timeoutMs?: number;
  readonly resumeGraceMs?: number;
  readonly maxComponentBytes?: number;
  /** Allow the JSON debug encoding. Default true. */
  readonly allowJson?: boolean;
  /** The Account of an Access Token, or null. Default: a non-empty token is its own Account id. */
  readonly authenticate?: (
    accessToken: string,
  ) => { accountId: string; displayName: string } | null;
  /** Judges owned updates of placed Entities; a reason sends a Correction. Default: accept all. */
  readonly validate?: FakeValidator;
  /** false: new sockets stay connecting until `acceptPending()`. Default true. */
  readonly autoAccept?: boolean;
}

/** One connection of the fake server. */
export interface FakeConnection {
  readonly id: string;
  readonly socket: FakeServerSocket;
  readonly encoding: "msgpack" | "json";
  player: FakePlayer | null;
  closed: boolean;
}

/** The fake realtime server. */
export interface FakeRealtimeServer {
  /** The WebSocketFactory clients connect with. */
  readonly webSocket: WebSocketFactory;
  /** Every client socket ever opened. */
  readonly sockets: readonly FakeWebSocket[];
  /** Every connection, open or closed. */
  readonly connections: readonly FakeConnection[];
  readonly rooms: readonly FakeRoom[];
  /** Every decoded client message in arrival order. */
  readonly received: readonly {
    readonly connectionId: string;
    readonly message: ToServerMessage;
  }[];
  /** Received messages of one type. */
  receivedOf<T extends ToServerMessage["type"]>(
    type: T,
  ): Extract<ToServerMessage, { type: T }>["data"][];
  /** Refuses every Hello with this reason while set (`serverFull`, `helloTimeout`, …). */
  refuse: RefusalReason | null;
  /** Sees client messages first; returning true swallows one (e.g. to let a request time out). */
  intercept: ((connection: FakeConnection, message: ToServerMessage) => boolean | void) | null;
  /** Opens sockets held by `autoAccept: false`. */
  acceptPending(): void;
  /**
   * M10: ownership, delegation, Entity messages, Game Actions (`authority.onGameAction`), Edit ops
   * (`authority.addEditOp`) and the Level flow (`authority.changeLevel`).
   */
  readonly authority: FakeAuthority;
  /** M12: Critical Data delivery and the answers to `CriticalParams` (`critical.onCriticalParams`). */
  readonly critical: FakeCritical;
  /**
   * M13: Open World Rooms (`openWorld.enable(room)` / `openWorld.enableLevel(level)`), answers
   * to `ChunkRequest` and `ChunkRelease`, per-Chunk Edit ops (`openWorld.addEditOp`).
   */
  readonly openWorld: FakeOpenWorld;
  /** M12: `critical.sendCriticalData`: one Chunk's outputs to every member; returns the revision. */
  sendCriticalData(
    chunk: { readonly x: number; readonly z: number },
    outputs: readonly CriticalOutput[],
    options?: FakeCriticalDataOptions,
  ): number;
  /**
   * One server Tick: expires grace windows, delegates networked Entities (M10), then sends every
   * connected member its Snapshot.
   */
  tick(): void;
  /** Sends a message on a Player's open connection. */
  send(playerId: number, message: ToClientMessage): void;
  /** Sends a Correction with the Entity's last accepted state to its Owner. */
  correct(netId: number, reason: CorrectionReason, clientSeq?: number): void;
  /** Sends `Disconnect` and closes the Player's connection. */
  disconnect(playerId: number, reason: DisconnectReason): void;
  /** Closes every open socket from the server side (code 1006, as a network failure). */
  dropAll(): void;
  /**
   * Closes one Player's open connection from the server side (code 1006, as a network failure):
   * the Player enters the grace window and may resume (M24 §6.2 `TestRoom.dropConnection`).
   */
  drop(playerId: number): void;
  /** A Player by id. */
  player(playerId: number): FakePlayer | undefined;
  /** The Room with this id. */
  room(roomId: string): FakeRoom | undefined;
}

const JOIN_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const LEVEL_PATTERN = /^[a-z0-9][a-z0-9._/-]{0,127}$/;
const REFUSAL_CODES: Readonly<Record<RoomRefusalReason, string>> = {
  notFound: "TAE8909",
  full: "TAE8908",
  roomLimit: "TAE8910",
  singlePlayer: "TAE8911",
  invalidLevel: "TAE8909",
  busy: "TAE8910",
  levelUnavailable: "TAE8909",
  notInRoom: "TAE8909",
};

/** The Join Code of the n-th Room (deterministic for tests). */
function joinCodeOf(n: number): string {
  let code = "";
  for (let i = 0; i < 4; i++) {
    code = JOIN_CODE_ALPHABET[n % 32] + code;
    n = Math.floor(n / 32);
  }
  return code;
}

interface PlayerSession {
  readonly player: FakePlayer;
  connection: FakeConnection | null;
  resumeToken: string;
  droppedAt: number | null;
}

/** Creates the fake realtime server. */
export function createFakeRealtimeServer(
  options: FakeRealtimeServerOptions = {},
): FakeRealtimeServer {
  const clock = options.clock ?? { now: () => performance.now(), wallClock: Date.now };
  const mode = options.mode ?? "rooms";
  const resumeGraceMs = options.resumeGraceMs ?? 60_000;
  const maxComponentBytes = options.maxComponentBytes ?? 4096;
  const authenticate = options.authenticate ??
    ((token: string) => token === "" ? null : { accountId: token, displayName: `Player ${token}` });
  const connections: FakeConnection[] = [];
  const rooms: FakeRoom[] = [];
  const sessions = new Map<number, PlayerSession>();
  const received: { connectionId: string; message: ToServerMessage }[] = [];
  const held: FakeServerSocket[] = [];
  let nextPlayerId = 1;
  let nextConnection = 1;
  let nextToken = 1;
  let roomCount = 0;

  const guests = new FakeGuestSeats();
  /** A Player's open connection; a guest seat's is its primary's (M20 §11.3). */
  const openConnection = (playerId: number): FakeConnection | null => {
    const connection = sessions.get(guests.connectionPlayerOf(playerId))?.connection;
    return connection === null || connection === undefined || connection.closed ? null : connection;
  };
  const authority = new FakeAuthority({
    send: (playerId, message) => {
      const connection = openConnection(playerId);
      if (connection !== null) write(connection, message);
    },
    connected: (playerId) => openConnection(playerId) !== null,
    serverTick: (room) => room.serverTick,
    beforeLevelChange: (room) => guests.removeIn(room),
  });
  const critical = new FakeCritical({
    rooms: () => rooms,
    send: (playerId, message) => {
      const connection = openConnection(playerId);
      if (connection !== null) write(connection, message);
    },
  });

  const openWorld = new FakeOpenWorld({
    send: (playerId, message) => {
      const connection = openConnection(playerId);
      if (connection !== null) write(connection, message);
    },
  });

  const write = (connection: FakeConnection, message: ToClientMessage) => {
    if (connection.closed) return;
    connection.socket.send(
      connection.encoding === "json" ? encodeMessageJson(message) : encodeMessage(message).slice(),
    );
  };

  const closeConnection = (connection: FakeConnection, code: number) => {
    if (connection.closed) return;
    connection.closed = true;
    connection.socket.close(code);
    dropped(connection);
  };

  /** The connection is gone: its Player enters the grace window. */
  const dropped = (connection: FakeConnection) => {
    connection.closed = true;
    const session = connection.player === null
      ? undefined
      : sessions.get(connection.player.playerId);
    if (session !== undefined && session.connection === connection) {
      session.connection = null;
      session.droppedAt = clock.now();
    }
  };

  const removePlayer = (session: PlayerSession) => {
    guests.removeAll(session.player);
    session.player.room?.leave(session.player);
    sessions.delete(session.player.playerId);
  };

  const expireGrace = () => {
    for (const session of [...sessions.values()]) {
      if (session.droppedAt !== null && clock.now() - session.droppedAt > resumeGraceMs) {
        removePlayer(session);
      }
    }
  };

  const welcome = (connection: FakeConnection, session: PlayerSession, resumed: boolean) => {
    session.resumeToken = `resume-${nextToken++}`;
    const room = session.player.room;
    const data: Welcome = {
      connectionId: connection.id,
      playerId: session.player.playerId,
      accountId: session.player.accountId,
      displayName: session.player.displayName,
      mode,
      protocolVersion: options.protocolVersion ?? PROTOCOL_VERSION,
      engineVersion: options.engineVersion ?? "fake",
      serverTimeMs: Math.round(clock.wallClock()),
      tickRateHz: options.tickRateHz ?? 20,
      chunkSizeMeters: options.chunkSizeMeters ?? 64,
      heartbeatMs: options.heartbeatMs ?? 5000,
      timeoutMs: options.timeoutMs ?? 15_000,
      resumeToken: session.resumeToken,
      resumeGraceMs,
      resumed,
      room: resumed && room !== null ? room.info() : null,
      playerNetId: resumed && room !== null ? session.player.netId : 0,
      localPlayers: resumed && room !== null ? guests.seatsOf(session.player) : [],
      maxMessageBytes: 65_536,
      maxComponentBytes,
    };
    write(connection, { type: "Welcome", data });
  };

  const refuse = (
    connection: FakeConnection,
    reason: RefusalReason,
    code: string,
    serverEngineVersion: string | null = null,
  ) => {
    write(connection, {
      type: "Refused",
      data: {
        reason,
        code,
        serverProtocolVersion: options.protocolVersion ?? PROTOCOL_VERSION,
        message: "",
        serverEngineVersion,
      },
    });
    closeConnection(connection, 1008);
  };

  const hello = (connection: FakeConnection, data: Hello) => {
    expireGrace();
    if (data.protocolVersion !== (options.protocolVersion ?? PROTOCOL_VERSION)) {
      return refuse(connection, "versionMismatch", "TAE8902");
    }
    const clientEngineVersion = data.engineVersion.split("+")[0];
    const serverEngineVersion = options.engineVersion?.split("+")[0];
    if (
      serverEngineVersion !== undefined && clientEngineVersion !== "" &&
      clientEngineVersion !== serverEngineVersion
    ) {
      return refuse(connection, "versionMismatch", "TAE8978", serverEngineVersion);
    }
    if (connection.encoding === "json" && options.allowJson === false) {
      return refuse(connection, "jsonDebugDisabled", "TAE8915");
    }
    if (server.refuse !== null) return refuse(connection, server.refuse, "TAE8903");
    const resumed = data.resumeToken === ""
      ? undefined
      : [...sessions.values()].find((session) => session.resumeToken === data.resumeToken);
    if (resumed !== undefined) {
      if (resumed.connection !== null) closeConnection(resumed.connection, 1000);
      resumed.connection = connection;
      resumed.droppedAt = null;
      connection.player = resumed.player;
      resumed.player.room?.resync(resumed.player);
      return welcome(connection, resumed, true);
    }
    const account = authenticate(data.accessToken);
    if (account === null) return refuse(connection, "unauthorized", "TAE8903");
    const player: FakePlayer = { playerId: nextPlayerId++, ...account, room: null, netId: 0 };
    const session: PlayerSession = { player, connection, resumeToken: "", droppedAt: null };
    sessions.set(player.playerId, session);
    connection.player = player;
    welcome(connection, session, false);
  };

  const roomRefused = (connection: FakeConnection, requestId: number, reason: RoomRefusalReason) =>
    write(connection, {
      type: "RoomRefused",
      data: { requestId, reason, code: REFUSAL_CODES[reason] },
    });

  const createRoom = (level: string, isPrivate: boolean): FakeRoom | null => {
    if (rooms.length >= (options.maxRooms ?? 100)) return null;
    roomCount += 1;
    const room = new FakeRoom({
      roomId: `room${roomCount}`,
      joinCode: joinCodeOf(roomCount),
      level,
      isPrivate: mode === "singlePlayer" || isPrivate,
      maxPlayers: mode === "singlePlayer" ? 1 : options.maxPlayers ?? 8,
      openWorld: false,
    });
    rooms.push(room);
    openWorld.roomCreated(room);
    return room;
  };

  const enter = (
    connection: FakeConnection,
    requestId: number,
    room: FakeRoom,
    components: readonly string[],
  ) => {
    const player = connection.player!;
    guests.removeAll(player);
    if (player.room !== null) player.room.leave(player);
    // Another tab of the same Account in this Room is replaced.
    for (const other of [...room.members]) {
      if (other.accountId !== player.accountId) continue;
      const session = sessions.get(other.playerId)!;
      if (session.connection !== null) {
        write(session.connection, {
          type: "RoomLeft",
          data: { requestId: 0, reason: "replaced", code: "TAE8916" },
        });
        write(session.connection, {
          type: "Disconnect",
          data: { reason: "replaced", code: "TAE8916", message: "" },
        });
        closeConnection(session.connection, 1000);
      }
      removePlayer(session);
    }
    room.declare(components);
    room.join(player);
    // M10 §5.4: the server places the Player Character at the Room's spawn point.
    const spawn = room.levelChanging ? null : room.spawnPoint;
    if (spawn !== null) room.move(player.netId, spawn);
    write(connection, {
      type: "RoomJoined",
      data: {
        requestId,
        room: room.info(),
        playerId: player.playerId,
        playerNetId: player.netId,
        serverTick: room.serverTick,
        componentNames: room.componentNames(),
        spawn: spawn === null ? null : { ...spawn },
        worldId: room.worldId,
        hostPlayerId: room.members[0]?.playerId ?? 0,
        levelChangeId: room.levelChanging ? room.levelChangeId : 0,
        openWorld: room.openWorld === null ? null : { ...room.openWorld },
      },
    });
    if (room.openWorld === null && !room.levelChanging && room.editOps.length > 0) {
      authority.sendFullEditOps(room, player);
    }
  };

  const openRooms = (level: string) =>
    rooms.filter((room) => !room.isPrivate && (level === "" || room.level === level))
      .sort((a, b) => b.members.length - a.members.length);

  const dispatch = (connection: FakeConnection, message: ToServerMessage) => {
    received.push({ connectionId: connection.id, message });
    if (server.intercept?.(connection, message) === true) return;
    if (message.type === "Hello") {
      return connection.player === null ? hello(connection, message.data) : undefined;
    }
    if (connection.player === null) return malformed(connection);
    const player = connection.player;
    switch (message.type) {
      case "Ping":
        authority.rtt.set(player.playerId, message.data.rttMs);
        return write(connection, {
          type: "Pong",
          data: {
            clientTimeMs: message.data.clientTimeMs,
            serverTimeMs: Math.round(clock.wallClock()),
          },
        });
      case "ListRooms":
        return write(connection, {
          type: "RoomList",
          data: {
            requestId: message.data.requestId,
            rooms: mode === "singlePlayer"
              ? []
              : openRooms(message.data.level).map((room) => room.info()),
          },
        });
      case "CreateRoom":
      case "QuickJoin": {
        const { requestId, level, components } = message.data;
        if (!LEVEL_PATTERN.test(level)) return roomRefused(connection, requestId, "invalidLevel");
        let room = message.type === "QuickJoin" && mode === "rooms"
          ? openRooms(level).find((candidate) => candidate.members.length < candidate.maxPlayers)
          : undefined;
        room ??= createRoom(level, message.type === "CreateRoom" && message.data.isPrivate) ??
          undefined;
        if (room === undefined) return roomRefused(connection, requestId, "roomLimit");
        return enter(connection, requestId, room, components);
      }
      case "JoinRoom": {
        const { requestId, roomId, joinCode, components } = message.data;
        if (mode === "singlePlayer") return roomRefused(connection, requestId, "singlePlayer");
        const room = rooms.find((candidate) =>
          roomId !== ""
            ? candidate.roomId === roomId
            : candidate.joinCode === joinCode.toUpperCase()
        );
        if (room === undefined) return roomRefused(connection, requestId, "notFound");
        if (room.members.length >= room.maxPlayers) {
          return roomRefused(connection, requestId, "full");
        }
        return enter(connection, requestId, room, components);
      }
      case "LeaveRoom":
        guests.removeAll(player);
        player.room?.leave(player);
        return write(connection, {
          type: "RoomLeft",
          data: { requestId: message.data.requestId, reason: "left", code: "" },
        });
      case "AddLocalPlayer": {
        const answer = guests.add(
          player,
          message.data,
          nextPlayerId++,
          (room) => mode === "singlePlayer" ? 4 : room.maxPlayers,
        );
        return answer === null ? malformed(connection) : write(connection, answer);
      }
      case "RemoveLocalPlayer":
        return guests.remove(player, message.data.slot);
      case "OwnedUpdate": {
        const room = player.room;
        const acting = guests.acting(player, message.data.playerId);
        if (acting === null) return malformed(connection);
        if (room === null) return;
        for (const state of message.data.entities) {
          const refused = room.applyOwned(
            acting,
            state,
            maxComponentBytes,
            options.validate ?? null,
          );
          if (refused !== null) {
            correctEntity(room, refused.entity.netId, refused.reason, message.data.clientSeq);
          }
        }
        return;
      }
      case "CriticalParams":
        return critical.handleParams(player, message.data);
      case "ChunkRequest":
      case "ChunkRelease":
        return openWorld.handle(player, message);
      default: {
        // M20 §11.3: Game Actions, Entity messages and ownership requests name their Player.
        const acting = "playerId" in message.data
          ? guests.acting(player, message.data.playerId)
          : player;
        if (acting === null) return malformed(connection);
        if (player.room !== null) authority.handle(acting, message);
        else if (message.type === "GameAction") {
          write(connection, {
            type: "GameActionResult",
            data: {
              requestId: message.data.requestId,
              actionTag: message.data.actionTag,
              ok: false,
              payload: new Uint8Array(0),
              error: { code: "TAE8919", key: "engine.errors.notInRoom", params: [] },
            },
          });
        }
      }
    }
  };

  const malformed = (connection: FakeConnection) => {
    write(connection, {
      type: "Disconnect",
      data: { reason: "malformedMessage", code: "TAE8905", message: "" },
    });
    closeConnection(connection, 1008);
  };

  const correctEntity = (
    room: FakeRoom,
    netId: number,
    reason: CorrectionReason,
    clientSeq: number,
  ) => {
    const entity = room.entities.get(netId);
    if (entity === undefined) return;
    const owner = sessions.get(entity.ownerPlayerId)?.connection;
    if (owner === null || owner === undefined) return;
    write(owner, {
      type: "Correction",
      data: {
        netId,
        clientSeq,
        reason,
        transform: {
          ...(entity.transform ?? { chunkX: 0, chunkZ: 0, x: 0, y: 0, z: 0, rotation: 0 }),
        },
        velocity: { ...entity.velocity },
      },
    });
  };

  const connect = (socket: FakeServerSocket) => {
    const encoding = socket.offeredProtocol === "toyart-json" ? "json" : "msgpack";
    const connection: FakeConnection = {
      id: `c${nextConnection++}`,
      socket,
      encoding,
      player: null,
      closed: false,
    };
    connections.push(connection);
    socket.onclose = () => dropped(connection);
    socket.onmessage = (data) => {
      let message: ProtocolMessage;
      try {
        message = typeof data === "string" ? decodeMessageJson(data) : decodeMessage(data);
      } catch {
        return malformed(connection);
      }
      if (messageDirection(message.type) !== "toServer") return malformed(connection);
      dispatch(connection, message as ToServerMessage);
    };
    if (options.autoAccept === false) held.push(socket);
    else socket.accept();
  };

  const { factory, sockets } = createFakeWebSocketFactory(connect);

  const server: FakeRealtimeServer = {
    webSocket: factory,
    sockets,
    connections,
    rooms,
    received,
    receivedOf: (type) =>
      received.filter((entry) => entry.message.type === type).map((entry) =>
        entry.message.data as never
      ),
    refuse: null,
    intercept: null,
    acceptPending() {
      for (const socket of held.splice(0)) socket.accept();
    },
    authority,
    critical,
    openWorld,
    sendCriticalData: (chunk, outputs, options) =>
      critical.sendCriticalData(chunk, outputs, options),
    tick() {
      expireGrace();
      for (const room of rooms) {
        authority.delegate(room);
        for (const player of room.members) {
          const connection = sessions.get(player.playerId)?.connection;
          if (connection === null || connection === undefined) continue;
          const snapshot = room.snapshotFor(player, Math.round(clock.wallClock()));
          if (snapshot !== null) write(connection, { type: "Snapshot", data: snapshot });
        }
        room.serverTick += 1;
      }
    },
    send(playerId, message) {
      const connection = sessions.get(playerId)?.connection;
      if (connection !== null && connection !== undefined) write(connection, message);
    },
    correct(netId, reason, clientSeq = 0) {
      for (const room of rooms) {
        if (room.entities.has(netId)) return correctEntity(room, netId, reason, clientSeq);
      }
    },
    disconnect(playerId, reason) {
      const session = sessions.get(playerId);
      if (session?.connection === null || session === undefined) return;
      const connection = session.connection;
      write(connection, { type: "Disconnect", data: { reason, code: "", message: "" } });
      closeConnection(connection, 1000);
      if (reason === "kicked" || reason === "replaced") removePlayer(session);
    },
    dropAll() {
      for (const connection of connections) closeConnection(connection, 1006);
    },
    drop(playerId) {
      const connection = openConnection(playerId);
      if (connection !== null) closeConnection(connection, 1006);
    },
    player: (playerId) => sessions.get(playerId)?.player,
    room: (roomId) => rooms.find((room) => room.roomId === roomId),
  };
  return markNetTesting(server);
}
