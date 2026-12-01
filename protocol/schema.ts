/**
 * Wire protocol schema: the single source of truth for every realtime message (M09 contract §5).
 *
 * Edit this file, then run `deno task codegen` to regenerate:
 * - `packages/net/src/generated/protocol.g.ts` (TS types, codec, JSON debug codec, validators)
 * - `server/src/ToyArtEngine.Protocol/Generated/Protocol.g.cs` (MessagePack-CSharp classes,
 *   envelope codec, JSON codec, validators)
 * - `protocol/protocol.lock.json` (the shipped layout at `protocolVersion`)
 * - `schemas/fixtures/protocol/messages.json` (QA-06 fixtures)
 *
 * Rules (codegen enforces them with TAE8201 through the lock):
 * - Message ids are stable: never reuse or renumber an id once shipped.
 * - Fields, enum members, messages and structs are appended only. Removing, renaming, reordering
 *   or retyping anything shipped needs a `protocolVersion` bump.
 * - Field names and enum members are camelCase; C# gets PascalCase automatically.
 * - Every enum and struct a message uses is exported from this file.
 *
 * @module
 */

import { enumType, message, type MessageDef, struct, t } from "./dsl.ts";

/** The protocol version the handshake compares (NET-21). Bump it for a breaking change. */
export const protocolVersion = 1;

// ---- Enums -----------------------------------------------------------------

/** How the server hosts Rooms. */
export const ServerMode = enumType("ServerMode", "How the server hosts Rooms.", [
  "rooms",
  "singlePlayer",
]);

/** Why the server refused a Hello. */
export const RefusalReason = enumType("RefusalReason", "Why the server refused a Hello.", [
  "versionMismatch",
  "unauthorized",
  "jsonDebugDisabled",
  "helloTimeout",
  "serverFull",
  "malformed",
]);

/** Why a create or join failed. */
export const RoomRefusalReason = enumType("RoomRefusalReason", "Why a create or join failed.", [
  "notFound",
  "full",
  "roomLimit",
  "singlePlayer",
  "invalidLevel",
  "busy",
]);

/** Why a Player left a Room. */
export const LeaveReason = enumType("LeaveReason", "Why a Player left a Room.", [
  "left",
  "kicked",
  "replaced",
  "roomClosed",
  "graceExpired",
]);

/** Why the server is closing the connection. */
export const DisconnectReason = enumType(
  "DisconnectReason",
  "Why the server is closing the connection.",
  [
    "kicked",
    "replaced",
    "rateLimited",
    "slowConsumer",
    "malformedMessage",
    "timeout",
    "serverShutdown",
  ],
);

/** Which sanity check corrected an owned update. */
export const CorrectionReason = enumType(
  "CorrectionReason",
  "Which sanity check corrected an owned update.",
  ["speed", "teleport", "outOfBounds"],
);

// ---- Structs ---------------------------------------------------------------

/** Quantized transform (contract §6): Chunk Key + Chunk-local mm, `y` absolute mm, smallest-three rotation. */
export const NetTransform = struct(
  "NetTransform",
  "Quantized transform: Chunk Key, Chunk-local x and z in mm, absolute y in mm, smallest-three rotation.",
  {
    chunkX: "int32",
    chunkZ: "int32",
    x: "int32",
    y: "int32",
    z: "int32",
    rotation: "uint32",
  },
);

/** Velocity in mm/s. */
export const NetVector = struct("NetVector", "Velocity in mm/s.", {
  x: "int32",
  y: "int32",
  z: "int32",
});

/** One opaque replicated Component. */
export const ComponentBlob = struct("ComponentBlob", "One opaque replicated Component.", {
  componentId: t.int32({ min: 1, max: 4096 }),
  data: t.bytes(4096),
});

/** One entry of a Room's Component name table. */
export const ComponentName = struct(
  "ComponentName",
  "One entry of a Room's Component name table.",
  {
    componentId: t.int32({ min: 1, max: 4096 }),
    name: t.string(64),
  },
);

/** A Room as clients see it. */
export const RoomInfo = struct("RoomInfo", "A Room as clients see it.", {
  roomId: t.string(32),
  joinCode: t.string(8),
  level: t.string(128),
  players: t.int32({ min: 0 }),
  maxPlayers: t.int32({ min: 1 }),
  isPrivate: "bool",
});

/** A replicated Entity new to this connection. */
export const EntitySpawn = struct("EntitySpawn", "A replicated Entity new to this connection.", {
  netId: t.uint32({ min: 1 }),
  ownerPlayerId: t.int32({ min: 0 }),
  prefab: t.string(128),
  level: t.string(128),
  transform: NetTransform,
  velocity: NetVector,
  components: t.array(ComponentBlob, 64),
});

/** Changes of a known replicated Entity. */
export const EntityUpdate = struct("EntityUpdate", "Changes of a known replicated Entity.", {
  netId: t.uint32({ min: 1 }),
  transform: t.optional(NetTransform),
  velocity: t.optional(NetVector),
  level: t.optional(t.string(128)),
  components: t.array(ComponentBlob, 64),
  removedComponents: t.array(t.int32({ min: 1, max: 4096 }), 64),
});

/** An Owner's state of one owned Entity. */
export const OwnedEntityState = struct(
  "OwnedEntityState",
  "An Owner's state of one owned Entity.",
  {
    netId: t.uint32({ min: 1 }),
    transform: NetTransform,
    velocity: NetVector,
    /** Moved by a teleport since the last update. */
    teleport: "bool",
    /** Sent on the first update and on change. */
    level: t.optional(t.string(128)),
    /** Sent on the first update. */
    prefab: t.optional(t.string(128)),
    /** Changed blobs only. */
    components: t.array(ComponentBlob, 64),
    removedComponents: t.array(t.int32({ min: 1, max: 4096 }), 64),
  },
);

// ---- Messages --------------------------------------------------------------

/** Every protocol message. Codegen validates ids, names and limits. */
export const messages: readonly MessageDef[] = [
  message(1, "Ping", "Latency probe and heartbeat.", "toServer", { clientTimeMs: "int64" }),
  message(2, "Pong", "Reply to a Ping.", "toClient", {
    clientTimeMs: "int64",
    serverTimeMs: "int64",
  }),
  message(3, "Hello", "First message of a connection.", "toServer", {
    protocolVersion: "int32",
    schemaHash: t.string(32),
    engineVersion: t.string(64),
    accessToken: t.string(2048),
    resumeToken: t.string(128),
    clientTimeMs: "int64",
  }),
  message(4, "Welcome", "The server accepted the Hello.", "toClient", {
    connectionId: t.string(64),
    playerId: t.int32({ min: 1 }),
    accountId: t.string(64),
    displayName: t.string(64),
    mode: ServerMode,
    protocolVersion: "int32",
    engineVersion: t.string(64),
    serverTimeMs: "int64",
    tickRateHz: t.int32({ min: 1, max: 240 }),
    chunkSizeMeters: t.int32({ min: 1 }),
    heartbeatMs: t.int32({ min: 100 }),
    timeoutMs: t.int32({ min: 1000 }),
    resumeToken: t.string(128),
    resumeGraceMs: t.int32({ min: 0 }),
    resumed: "bool",
    room: t.optional(RoomInfo),
    /** 0 when not in a Room. */
    playerNetId: t.uint32(),
    maxMessageBytes: t.int32({ min: 1024 }),
    maxComponentBytes: t.int32({ min: 1 }),
  }),
  message(5, "Refused", "The server refused the Hello and closes.", "toClient", {
    reason: RefusalReason,
    code: t.string(16),
    serverProtocolVersion: "int32",
    message: t.string(512),
  }),
  message(6, "ListRooms", "List open public Rooms.", "toServer", {
    requestId: "uint32",
    level: t.string(128),
  }),
  message(7, "RoomList", "Answer to ListRooms.", "toClient", {
    requestId: "uint32",
    rooms: t.array(RoomInfo, 256),
  }),
  message(8, "CreateRoom", "Create a Room and join it.", "toServer", {
    requestId: "uint32",
    level: t.string(128),
    isPrivate: "bool",
    components: t.array(t.string(64), 64),
  }),
  message(9, "JoinRoom", "Join a Room by id or Join Code.", "toServer", {
    requestId: "uint32",
    roomId: t.string(32),
    joinCode: t.string(8),
    components: t.array(t.string(64), 64),
  }),
  message(
    10,
    "QuickJoin",
    "Join the fullest open public Room of a Level, or create one.",
    "toServer",
    {
      requestId: "uint32",
      level: t.string(128),
      components: t.array(t.string(64), 64),
    },
  ),
  message(11, "RoomJoined", "The Player is in the Room.", "toClient", {
    requestId: "uint32",
    room: RoomInfo,
    playerId: t.int32({ min: 1 }),
    playerNetId: t.uint32({ min: 1 }),
    serverTick: "uint32",
    componentNames: t.array(ComponentName, 4096),
  }),
  message(12, "RoomRefused", "A create, join or quick join failed.", "toClient", {
    requestId: "uint32",
    reason: RoomRefusalReason,
    code: t.string(16),
  }),
  message(13, "LeaveRoom", "Leave the current Room.", "toServer", { requestId: "uint32" }),
  message(14, "RoomLeft", "The Player is no longer in the Room.", "toClient", {
    /** 0: server-initiated. */
    requestId: "uint32",
    reason: LeaveReason,
    code: t.string(16),
  }),
  message(
    15,
    "Snapshot",
    "Replicated state at one server Tick (delta unless full).",
    "toClient",
    {
      serverTick: "uint32",
      serverTimeMs: "int64",
      full: "bool",
      players: t.int32({ min: 0 }),
      /** Table entries new to this connection. */
      componentNames: t.array(ComponentName, 4096),
      spawns: t.array(EntitySpawn, 4096),
      updates: t.array(EntityUpdate, 4096),
      despawns: t.array(t.uint32({ min: 1 }), 4096),
    },
  ),
  message(16, "OwnedUpdate", "The Owner's state of its Entities.", "toServer", {
    clientSeq: "uint32",
    playerId: t.int32({ min: 1 }),
    entities: t.array(OwnedEntityState, 32),
  }),
  message(
    17,
    "Correction",
    "The server rejected an owned update; here is the accepted state.",
    "toClient",
    {
      netId: t.uint32({ min: 1 }),
      clientSeq: "uint32",
      reason: CorrectionReason,
      transform: NetTransform,
      velocity: NetVector,
    },
  ),
  message(18, "Disconnect", "The server closes the connection after this message.", "toClient", {
    reason: DisconnectReason,
    code: t.string(16),
    message: t.string(512),
  }),
];
