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

import {
  criticalData,
  entityMessage,
  enumType,
  gameAction,
  gameEvent,
  message,
  type MessageDef,
  struct,
  t,
} from "./dsl.ts";

/**
 * The protocol version the handshake compares (NET-21). Bump it for a breaking change. Version 3
 * (M12) adds Critical Data: `CriticalData`, `CriticalUnavailable`, `CriticalParams`,
 * `CriticalParamsResult` and the built-in payloads of tags 200–299. Version 4 (M13) adds Open
 * Worlds: Chunk requests, refusals, summaries and Edit Layer replies, `RoomInfo.openWorld`,
 * `RoomJoined.openWorld`, terrain and Kit Piece ops and the built-in Game Actions `EditKitPiece`
 * and `EditTerrain`.
 * Version 5 (M20) adds guest seats for Local Players: `AddLocalPlayer`, `LocalPlayerAdded`,
 * `LocalPlayerRefused`, `RemoveLocalPlayer`, `Welcome.localPlayers` and a `playerId` on
 * `RequestOwnership`, `ReleaseOwnership`, `GameAction` and `EntityMessage`.
 * Version 6 (M16) adds the Gameplay Kit: the built-in Game Actions `PickUp`, `ChooseDialogue`,
 * `BuildPlace`, `BuildRemove` and `Defeat`, the Game events `FlagsChanged`,
 * `WorldTransformationStarted`, `ItemPickedUp` and `Defeated`, the engine Entity message `Damage`
 * and the Critical Data payload `WalkableData`. M17 appends, within version 6, the optional
 * `Refused.serverEngineVersion` and the message `ServerNotice` (tag 44).
 */
export const protocolVersion = 6;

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
  "shuttingDown",
]);

/** Why a create or join failed. */
export const RoomRefusalReason = enumType("RoomRefusalReason", "Why a create or join failed.", [
  "notFound",
  "full",
  "roomLimit",
  "singlePlayer",
  "invalidLevel",
  "busy",
  "levelUnavailable",
  "notInRoom",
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

/** Why an Entity's Owner changed or did not (M10 §6). */
export const OwnershipReason = enumType(
  "OwnershipReason",
  "Why an Entity's Owner changed or did not.",
  ["requested", "denied", "released", "delegated", "ownerLeft", "revoked", "levelChange", "idle"],
);

/** One Edit Layer operation (M10 §10.4); `terrain` and `kitPiece` are reserved for M12/M13. */
export const EditOpKind = enumType("EditOpKind", "One Edit Layer operation.", [
  "place",
  "remove",
  "modify",
  "terrain",
  "kitPiece",
]);

/** Why the Room changes Level (M10 §11.1). */
export const LevelChangeReason = enumType("LevelChangeReason", "Why the Room changes Level.", [
  "change",
  "restart",
  "roundEnd",
]);

/** What a Chunk request asks for (M13 §3.1). */
export const ChunkDetail = enumType("ChunkDetail", "What a Chunk request asks for.", [
  "full",
  "low",
]);

/** How urgently a Chunk is needed (M13 §3.1). */
export const ChunkPriority = enumType("ChunkPriority", "How urgently a Chunk is needed.", [
  "now",
  "ahead",
]);

/** Why a Chunk request was refused (M13 §3.1, §12.1). */
export const ChunkRefusalReason = enumType(
  "ChunkRefusalReason",
  "Why a Chunk request was refused.",
  ["notOpenWorld", "outOfBounds", "outOfRange", "queueFull", "unavailable"],
);

/** A terrain brush (M13 §3.1, §13.3). */
export const TerrainBrushMode = enumType("TerrainBrushMode", "A terrain brush.", [
  "raise",
  "lower",
  "smooth",
  "flatten",
  "paint",
]);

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
  /** True for the shared Open World Room of an Open World Level (M13 §3.2). */
  openWorld: "bool",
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
  /** "" = not bound to a Level or Edit Layer Entity (M10 §5.3). */
  stableId: t.string(128),
});

/** Changes of a known replicated Entity. */
export const EntityUpdate = struct("EntityUpdate", "Changes of a known replicated Entity.", {
  netId: t.uint32({ min: 1 }),
  transform: t.optional(NetTransform),
  velocity: t.optional(NetVector),
  level: t.optional(t.string(128)),
  components: t.array(ComponentBlob, 64),
  removedComponents: t.array(t.int32({ min: 1, max: 4096 }), 64),
  /** Set when the Owner changed (M10 §6). */
  owner: t.optional(t.int32({ min: 0 })),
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

/** The last accepted state handed to a new Owner (M10 §6). */
export const EntityState = struct("EntityState", "The last accepted state handed to a new Owner.", {
  transform: NetTransform,
  velocity: NetVector,
  components: t.array(ComponentBlob, 64),
});

/** One named parameter of a Game error. */
export const GameErrorParam = struct("GameErrorParam", "One named parameter of a Game error.", {
  name: t.string(32),
  value: t.string(256),
});

/** A Game error: stable code, String Table key, parameters (M10 §8). */
export const GameError = struct(
  "GameError",
  "A failure: stable code, String Table key, parameters.",
  {
    code: t.string(16),
    key: t.string(128),
    params: t.array(GameErrorParam, 16),
  },
);

/** One Chunk a client wants (M13 §3.2). */
export const ChunkWant = struct("ChunkWant", "One Chunk a client wants.", {
  chunkX: "int32",
  chunkZ: "int32",
  detail: ChunkDetail,
  priority: ChunkPriority,
  /** The Critical Data revision the client holds; 0 = none. */
  knownRevision: "uint32",
  /** The last Edit Layer sequence number the client applied; 0 = none. */
  knownEditSeq: "uint32",
});

/** A Chunk Key (M13 §3.2). */
export const ChunkRef = struct("ChunkRef", "A Chunk Key.", { chunkX: "int32", chunkZ: "int32" });

/** The limits the server enforces for an Open World (M13 §3.2). */
export const OpenWorldInfo = struct(
  "OpenWorldInfo",
  "The limits the server enforces for an Open World.",
  {
    homeChunkX: "int32",
    homeChunkZ: "int32",
    simulateRadius: t.int32({ min: 0, max: 16 }),
    renderRadius: t.int32({ min: 0, max: 16 }),
    lowDetailRadius: t.int32({ min: 0, max: 16 }),
    bounded: "bool",
    minChunkX: "int32",
    minChunkZ: "int32",
    maxChunkX: "int32",
    maxChunkZ: "int32",
    requestSlack: t.int32({ min: 0, max: 4 }),
    maxQueuedRequests: t.int32({ min: 1, max: 1024 }),
    editsPerSecond: t.int32({ min: 0, max: 1000 }),
    canEdit: "bool",
  },
);

/** One Chunk's part of a terrain brush (M13 §3.2, §13.3). */
export const TerrainEditDelta = struct(
  "TerrainEditDelta",
  "One Chunk's part of a terrain brush: sparse height deltas in mm and painted samples.",
  {
    /** Samples per side; 65 for 64 m at 1 m spacing. */
    samples: t.int32({ min: 2, max: 129 }),
    /** Ascending, unique sample indices (row-major). */
    heightIndices: t.array(t.int32({ min: 0, max: 16640 }), 4225),
    /** Same length as heightIndices; adds to the generated height. */
    heightDeltasMm: t.array("int32", 4225),
    /** Ascending, unique sample indices painted with material. */
    materialIndices: t.array(t.int32({ min: 0, max: 16640 }), 4225),
    /** The material painted at materialIndices ("" when none). */
    material: t.string(32),
  },
);

/** One Kit Piece cell edit in a Chunk (M13 §3.2, §13.4). */
export const KitPieceEdit = struct("KitPieceEdit", "One Kit Piece cell edit in a Chunk.", {
  /** Kit Set name (kitPiece Generator Preset). */
  kit: t.string(128),
  cellSizeMm: t.int32({ min: 250, max: 8000 }),
  layerHeightMm: t.int32({ min: 100, max: 8000 }),
  /** Cell in the Chunk (x, z ≥ 0 and < 64 m / cell size). */
  x: t.int32({ min: -4096, max: 4095 }),
  y: t.int32({ min: -4096, max: 4095 }),
  z: t.int32({ min: -4096, max: 4095 }),
  /** "auto" or a Kit Piece kind. */
  piece: t.string(16),
  rotation: t.int32({ min: 0, max: 3 }),
  remove: "bool",
});

/** One written Edit Layer op (M13 §3.2). */
export const EditOpRef = struct("EditOpRef", "One written Edit Layer op.", {
  chunkX: "int32",
  chunkZ: "int32",
  seq: t.uint32({ min: 1 }),
});

/** One Edit Layer operation in a Chunk (M10 §10.4). */
export const EditOp = struct("EditOp", "One Edit Layer operation in a Chunk.", {
  chunkX: "int32",
  chunkZ: "int32",
  seq: t.uint32({ min: 1 }),
  kind: EditOpKind,
  stableId: t.string(128),
  prefab: t.string(128),
  transform: t.optional(NetTransform),
  components: t.array(ComponentBlob, 64),
  /** Kind `terrain`: this Chunk's part of a brush (M13 §3.2). */
  terrain: t.optional(TerrainEditDelta),
  /** Kind `kitPiece`: the Kit Piece cell (M13 §3.2). */
  kitPiece: t.optional(KitPieceEdit),
});

/** One inventory slot (M10 §9; empty: itemId ""). */
export const InventorySlot = struct("InventorySlot", 'One inventory slot (empty: itemId "").', {
  itemId: t.string(64),
  count: t.int32({ min: 0 }),
});

/** Collision and interaction shape of a Gameplay Object (M12 §3.1). */
export const ProxyKind = enumType(
  "ProxyKind",
  "Collision and interaction shape of a gameplay object.",
  ["none", "box", "sphere", "capsule"],
);

/** One critical step's output in a Chunk (M12 §3.1). */
export const CriticalOutput = struct("CriticalOutput", "One critical step's output in a Chunk.", {
  stepId: t.string(32),
  generator: t.string(64),
  generatorVersion: t.int32({ min: 1 }),
  seed: "uint32",
  dataTag: t.int32({ min: 1 }),
  payload: t.bytes(65536),
});

/** One Level Recipe override: key and the JSON text of its value (M12 §3.1). */
export const CriticalOverride = struct(
  "CriticalOverride",
  "One Level Recipe override: key and JSON value.",
  { key: t.string(96), json: t.string(1024) },
);

/** A Level's `settings.recipe` (M12 §3.1, §5.1). */
export const LevelRecipeSetting = struct("LevelRecipeSetting", "A Level's settings.recipe.", {
  name: t.string(128),
  seed: "uint32",
  overrides: t.array(CriticalOverride, 256),
});

/** A proxy in millimetres (M12 §3.1). */
export const ProxyShape = struct(
  "ProxyShape",
  "A proxy in millimetres: box full sizes; sphere radius in x; capsule radius in x, full height in y.",
  {
    kind: ProxyKind,
    xMm: t.int32({ min: 0, max: 64000 }),
    yMm: t.int32({ min: 0, max: 64000 }),
    zMm: t.int32({ min: 0, max: 64000 }),
  },
);

/** A critical Gameplay Object (PROC-30, M12 §3.1). */
export const GameplayObject = struct("GameplayObject", "A critical gameplay object (PROC-30).", {
  /** Index in the step's output, stable for that output. */
  id: "uint32",
  /** "spawnPoint", "tree", "rock", "chest", "resource.ore", ... */
  type: t.string(32),
  /** Cosmetic visual Recipe ("" = none), echoed from params. */
  recipe: t.string(128),
  /** Chunk-local x in mm. */
  xMm: t.int32({ min: 0, max: 64000 }),
  /** Absolute y in mm. */
  yMm: "int32",
  /** Chunk-local z in mm. */
  zMm: t.int32({ min: 0, max: 64000 }),
  yawMdeg: t.int32({ min: 0, max: 359999 }),
  variantSeed: "uint32",
  proxy: ProxyShape,
  /** Loot table id ("" = none). */
  loot: t.string(64),
});

/** One room of a layout, in cells (M12 §3.1). */
export const LayoutRoom = struct("LayoutRoom", "One room of a layout, in cells.", {
  id: t.int32({ min: 0 }),
  x: t.int32({ min: 0 }),
  z: t.int32({ min: 0 }),
  width: t.int32({ min: 1 }),
  depth: t.int32({ min: 1 }),
  kind: t.string(32),
});

/** A guest seat of this connection (M20 §11.2): a Local Player seated as its own Player. */
export const LocalPlayerSeat = struct(
  "LocalPlayerSeat",
  "A guest seat of this connection: a Local Player seated as its own Player.",
  {
    slot: t.int32({ min: 1, max: 3 }),
    playerId: t.int32({ min: 1 }),
    playerNetId: t.uint32({ min: 1 }),
  },
);

// ---- Messages --------------------------------------------------------------

/** Every protocol message. Codegen validates ids, names and limits. */
export const messages: readonly MessageDef[] = [
  message(1, "Ping", "Latency probe and heartbeat.", "toServer", {
    clientTimeMs: "int64",
    /** The client's current RTT estimate in ms; 0 = unknown (M10 §6.3). */
    rttMs: t.int32({ min: 0, max: 60000 }),
  }),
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
    /** The connection's guest seats, kept across a resume (M20 §11.2). */
    localPlayers: t.array(LocalPlayerSeat, 3),
  }),
  message(5, "Refused", "The server refused the Hello and closes.", "toClient", {
    reason: RefusalReason,
    code: t.string(16),
    serverProtocolVersion: "int32",
    message: t.string(512),
    /** The server's engine version; set when the engine versions differ (TAE8978, M17 §4.3). */
    serverEngineVersion: t.optional(t.string(64)),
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
    /** Where the server placed the Player Character (M10 §5.4); absent = unplaced. */
    spawn: t.optional(NetTransform),
    /** The Game World id ("" when persistence is off). */
    worldId: t.string(128),
    /** The Room's host (M10 §11.1). */
    hostPlayerId: t.int32({ min: 0 }),
    /** 0 = no Level flow running. */
    levelChangeId: "uint32",
    /** Present in an Open World Room: the limits the server enforces (M13 §3.3). */
    openWorld: t.optional(OpenWorldInfo),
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
  message(19, "GameAction", "A Game Action request.", "toServer", {
    requestId: t.uint32({ min: 1 }),
    actionTag: t.int32({ min: 1 }),
    payload: t.bytes(16384),
    /** The Player of this connection the action is for; 0 = the primary Player (M20 §11.2). */
    playerId: t.int32({ min: 0 }),
  }),
  message(20, "GameActionResult", "The answer to a Game Action.", "toClient", {
    requestId: t.uint32({ min: 1 }),
    actionTag: t.int32({ min: 1 }),
    ok: "bool",
    payload: t.bytes(16384),
    error: t.optional(GameError),
  }),
  message(21, "GameEvent", "A server push of a Game event.", "toClient", {
    serverTick: "uint32",
    eventTag: t.int32({ min: 1 }),
    payload: t.bytes(16384),
  }),
  message(22, "EntityMessage", "A typed message to whoever owns an Entity.", "toServer", {
    netId: t.uint32({ min: 1 }),
    messageTag: t.int32({ min: 1 }),
    payload: t.bytes(4096),
    /** The sending Player of this connection; 0 = the primary Player (M20 §11.2). */
    playerId: t.int32({ min: 0 }),
  }),
  message(23, "EntityMessageDelivery", "An Entity message routed to its Owner.", "toClient", {
    serverTick: "uint32",
    fromPlayerId: t.int32({ min: 0 }),
    netId: t.uint32({ min: 1 }),
    messageTag: t.int32({ min: 1 }),
    payload: t.bytes(4096),
  }),
  message(24, "RequestOwnership", "Ask to own an Entity.", "toServer", {
    requestId: t.uint32({ min: 1 }),
    netId: t.uint32({ min: 1 }),
    /** The Player of this connection asking; 0 = the primary Player (M20 §11.2). */
    playerId: t.int32({ min: 0 }),
  }),
  message(
    25,
    "ReleaseOwnership",
    "Give an owned Entity back to its default authority.",
    "toServer",
    {
      requestId: t.uint32({ min: 1 }),
      netId: t.uint32({ min: 1 }),
      /** The Player of this connection releasing; 0 = the primary Player (M20 §11.2). */
      playerId: t.int32({ min: 0 }),
    },
  ),
  message(
    26,
    "OwnershipChanged",
    "An ownership answer or an assignment to this client.",
    "toClient",
    {
      /** 0 = server-initiated. */
      requestId: "uint32",
      netId: t.uint32({ min: 1 }),
      ownerPlayerId: t.int32({ min: 0 }),
      granted: "bool",
      reason: OwnershipReason,
      code: t.string(16),
      state: t.optional(EntityState),
    },
  ),
  message(27, "EditOps", "Edit Layer operations of the Room's Game World.", "toClient", {
    worldId: t.string(128),
    full: "bool",
    ops: t.array(EditOp, 4096),
  }),
  message(28, "LevelChange", "The Room changes Level; load it and answer LevelReady.", "toClient", {
    changeId: t.uint32({ min: 1 }),
    level: t.string(128),
    reason: LevelChangeReason,
    readyTimeoutMs: t.int32({ min: 0 }),
  }),
  message(29, "LevelReady", "This client loaded the Level of a Level change.", "toServer", {
    changeId: t.uint32({ min: 1 }),
    level: t.string(128),
  }),
  message(
    30,
    "LevelStart",
    "Play starts on the new Level; place the Player Character.",
    "toClient",
    {
      changeId: t.uint32({ min: 1 }),
      level: t.string(128),
      worldId: t.string(128),
      spawn: t.optional(NetTransform),
      serverTick: "uint32",
    },
  ),
  message(
    31,
    "CriticalData",
    "The Critical Data of one Chunk (all critical steps of the Level Recipe).",
    "toClient",
    {
      worldId: t.string(128),
      level: t.string(128),
      chunkX: "int32",
      chunkZ: "int32",
      revision: t.uint32({ min: 1 }),
      recipe: t.string(128),
      outputs: t.array(CriticalOutput, 16),
    },
  ),
  message(
    32,
    "CriticalUnavailable",
    "Critical Data for a Chunk could not be produced.",
    "toClient",
    {
      worldId: t.string(128),
      level: t.string(128),
      chunkX: "int32",
      chunkZ: "int32",
      revision: "uint32",
      code: t.string(16),
      message: t.string(512),
    },
  ),
  message(
    33,
    "CriticalParams",
    "Preview a Level Recipe setting in this Room (editor).",
    "toServer",
    {
      requestId: t.uint32({ min: 1 }),
      level: t.string(128),
      recipe: t.optional(LevelRecipeSetting),
    },
  ),
  message(
    34,
    "CriticalParamsResult",
    "The answer to CriticalParams once regenerated or refused.",
    "toClient",
    {
      requestId: t.uint32({ min: 1 }),
      ok: "bool",
      code: t.string(16),
      revision: "uint32",
    },
  ),
  message(35, "ChunkRequest", "Ask for Open World Chunks (M13 §3.3).", "toServer", {
    wants: t.array(ChunkWant, 32),
  }),
  message(36, "ChunkRelease", "Drop Chunk subscriptions and queued wants.", "toServer", {
    chunks: t.array(ChunkRef, 512),
  }),
  message(37, "ChunkRefused", "A Chunk want was refused.", "toClient", {
    chunkX: "int32",
    chunkZ: "int32",
    detail: ChunkDetail,
    reason: ChunkRefusalReason,
    code: t.string(16),
  }),
  message(
    38,
    "ChunkSummary",
    "The low-detail terrain of one Chunk (17 × 17 samples).",
    "toClient",
    {
      worldId: t.string(128),
      level: t.string(128),
      chunkX: "int32",
      chunkZ: "int32",
      revision: t.uint32({ min: 1 }),
      editSeq: "uint32",
      /** TerrainData (tag 200) at 17 samples with edits applied. */
      terrain: CriticalOutput,
    },
  ),
  message(39, "ChunkEdits", "The Edit Layer of one Chunk since a sequence number.", "toClient", {
    worldId: t.string(128),
    chunkX: "int32",
    chunkZ: "int32",
    /** Clear the Chunk's layer first; only on the first message of a reply. */
    reset: "bool",
    /** The client's known edit seq (0 on reset). */
    fromSeq: "uint32",
    lastSeq: "uint32",
    compactedThrough: "uint32",
    ops: t.array(EditOp, 4096),
  }),
  message(40, "AddLocalPlayer", "Seat a Local Player of this connection in its Room.", "toServer", {
    requestId: t.uint32({ min: 1 }),
    slot: t.int32({ min: 1, max: 3 }),
    /** As JoinRoom: the Component names this Character replicates. */
    components: t.array(t.string(64), 64),
  }),
  message(41, "LocalPlayerAdded", "A guest seat was granted.", "toClient", {
    requestId: t.uint32({ min: 1 }),
    slot: t.int32({ min: 1, max: 3 }),
    playerId: t.int32({ min: 1 }),
    playerNetId: t.uint32({ min: 1 }),
    /** Where the server placed the guest's Player Character; absent = unplaced. */
    spawn: t.optional(NetTransform),
  }),
  message(42, "LocalPlayerRefused", "A guest seat was refused.", "toClient", {
    requestId: t.uint32({ min: 1 }),
    slot: t.int32({ min: 1, max: 3 }),
    reason: RoomRefusalReason,
  }),
  message(43, "RemoveLocalPlayer", "A Local Player left.", "toServer", {
    slot: t.int32({ min: 1, max: 3 }),
  }),
  message(
    44,
    "ServerNotice",
    "A message from the server operator to show to the Player.",
    "toClient",
    { text: t.string(512) },
  ),
];

// ---- Built-in Game Actions and events (engine tags 100–199, M10 §8.6, §9) ----------------

/** Change the Room's Level (the host, or any Player per `Realtime:LevelChange`). */
export const ChangeLevel = gameAction(
  100,
  "ChangeLevel",
  "Change the Room's Level (host or Rule Handler).",
  { request: { level: t.string(128), reason: LevelChangeReason }, result: {} },
);

/** Save this Player and the Game World now. */
export const SaveNow = gameAction(101, "SaveNow", "Save this Player and the Game World now.", {
  request: {},
  result: { savedAtMs: "int64" },
});

/** Move, stack, split or swap inventory slots. */
export const InventoryMove = gameAction(
  110,
  "InventoryMove",
  "Move, stack, split or swap inventory slots.",
  {
    request: {
      fromSlot: t.int32({ min: 0, max: 1023 }),
      toSlot: t.int32({ min: 0, max: 1023 }),
      count: t.int32({ min: 1 }),
    },
    result: {},
  },
);

/** Remove items from a slot. */
export const InventoryDiscard = gameAction(111, "InventoryDiscard", "Remove items from a slot.", {
  request: { slot: t.int32({ min: 0, max: 1023 }), count: t.int32({ min: 1 }) },
  result: {},
});

/** Place or remove one Kit Piece cell in a Chunk (M13 §3.4). */
export const EditKitPiece = gameAction(
  112,
  "EditKitPiece",
  "Place or remove one Kit Piece cell in a Chunk.",
  {
    request: { chunkX: "int32", chunkZ: "int32", edit: KitPieceEdit },
    result: { op: EditOpRef },
  },
);

/** Run a terrain brush on the Game World (M13 §3.4, §13.3). */
export const EditTerrain = gameAction(
  113,
  "EditTerrain",
  "Run a terrain brush on the Game World.",
  {
    request: {
      mode: TerrainBrushMode,
      /** Brush centre: Chunk Key ... */
      chunkX: "int32",
      chunkZ: "int32",
      /** ... and Chunk-local position in mm. */
      xMm: t.int32({ min: 0, max: 64000 }),
      zMm: t.int32({ min: 0, max: 64000 }),
      radiusMm: t.int32({ min: 250, max: 32000 }),
      /** raise/lower: height change at the centre per application in mm; smooth/flatten: 0..1000 per mille. */
      strengthMm: t.int32({ min: 0, max: 10000 }),
      /** flatten: absolute target height in mm; ignored otherwise. */
      targetMm: "int32",
      /** paint: material name; "" otherwise. */
      material: t.string(32),
    },
    result: { ops: t.array(EditOpRef, 9) },
  },
);

/** The Player's save and the Game World were written. */
export const Saved = gameEvent(
  150,
  "Saved",
  "The Player's save and the Game World were written.",
  { savedAtMs: "int64" },
);

/** The Player's whole inventory. */
export const InventoryChanged = gameEvent(
  151,
  "InventoryChanged",
  "The Player's whole inventory.",
  {
    revision: "uint32",
    slots: t.array(InventorySlot, 1024),
  },
);

// ---- Built-in Critical Data payloads (engine tags 200–299, M12 §3.1) ----------------------

/** Heights and materials of one Chunk (PROC-21). */
export const TerrainData = criticalData(
  200,
  "TerrainData",
  "Heights and materials of one Chunk (PROC-21).",
  {
    /** Samples per side; 65 for 64 m at 1 m spacing. */
    samples: t.int32({ min: 2, max: 129 }),
    baseMm: "int32",
    stepMm: t.int32({ min: 1, max: 1000 }),
    /** samples² uint16 little-endian, row-major (z rows, x columns); y = (baseMm + h · stepMm) / 1000. */
    heights: t.bytes(33282),
    /** samples² bytes; index into materialNames. */
    materials: t.bytes(16641),
    materialNames: t.array(t.string(32), 16),
  },
);

/** A grid layout of rooms and corridors (PROC-22). */
export const LayoutData = criticalData(
  201,
  "LayoutData",
  "A grid layout of rooms and corridors (PROC-22).",
  {
    cellMm: t.int32({ min: 250, max: 16000 }),
    columns: t.int32({ min: 1, max: 256 }),
    rows: t.int32({ min: 1, max: 256 }),
    /** Chunk-local min corner x in mm. */
    originXMm: "int32",
    /** Chunk-local min corner z in mm. */
    originZMm: "int32",
    floorMm: "int32",
    wallHeightMm: t.int32({ min: 0, max: 64000 }),
    /** columns · rows, row-major (z rows, x columns); LayoutCell values. */
    cells: t.bytes(65536),
    rooms: t.array(LayoutRoom, 256),
    /** Cosmetic Kit Set for floors, echoed from params. */
    floorKit: t.string(128),
    /** Cosmetic Kit Set for walls, echoed from params. */
    wallKit: t.string(128),
  },
);

/** Spawn points, resources, loot and gameplay objects (PROC-24, PROC-30). */
export const PlacementData = criticalData(
  202,
  "PlacementData",
  "Spawn points, resources, loot and gameplay objects (PROC-24, PROC-30).",
  { objects: t.array(GameplayObject, 1024) },
);

// ---- M16 Gameplay Kit (protocol v6, M16 §18.1) ---------------------------------------------

/** Where a Flag lives (ADR 0104). */
export const FlagScope = enumType("FlagScope", "Where a Flag lives (ADR 0104).", [
  "world",
  "player",
]);

/** One Flag and its value. */
export const FlagValue = struct("FlagValue", "One Flag and its value.", {
  name: t.string(64),
  value: "int32",
});

/** Pick up a collectible on a networked Entity (M16 §5, §18.3). */
export const PickUp = gameAction(
  114,
  "PickUp",
  "Pick up a collectible on a networked Entity; the server grants its content's item.",
  {
    request: { netId: t.uint32({ min: 1 }) },
    result: { itemId: t.string(64), count: "int32" },
    errors: {
      gone: { code: "TAE8966", key: "engine.kit.gone" },
      notCollectible: { code: "TAE8968", key: "engine.kit.notCollectible" },
      tooFar: { code: "TAE8967", key: "engine.kit.tooFar" },
      inventoryFull: { code: "TAE8935", key: "engine.inventory.full" },
    },
  },
);

/** Choose a dialogue answer with conditions or effects on Flags (M16 §13.2, §18.3). */
export const ChooseDialogue = gameAction(
  115,
  "ChooseDialogue",
  "Choose a dialogue answer; the server checks it, applies its effects and answers the next node.",
  {
    request: {
      dialogue: t.string(128),
      node: t.string(64),
      choice: t.string(64),
      /** The speaker's net id; 0 = none. */
      speakerNetId: "uint32",
    },
    result: {
      /** The next node; "" = the dialogue ends. */
      next: t.string(64),
    },
    errors: {
      unknownDialogue: { code: "TAE8969", key: "engine.kit.unknownDialogue" },
      unknownChoice: { code: "TAE8970", key: "engine.kit.unknownChoice" },
      tooFar: { code: "TAE8967", key: "engine.kit.tooFar" },
      conditionsFailed: { code: "TAE8971", key: "engine.kit.conditionsFailed" },
    },
  },
);

/** Place a buildable Prefab (M16 §14, §18.3). */
export const BuildPlace = gameAction(
  116,
  "BuildPlace",
  "Place a Prefab the Game registered as buildable, with its cost.",
  {
    request: {
      prefab: t.string(128),
      xMm: "int32",
      yMm: "int32",
      zMm: "int32",
      yawMdeg: "int32",
    },
    result: { stableId: t.string(512) },
    errors: {
      notBuildable: { code: "TAE8972", key: "engine.kit.notBuildable" },
      editNotAllowed: { code: "TAE8951", key: "engine.errors.editNotAllowed" },
      tooFar: { code: "TAE8967", key: "engine.kit.tooFar" },
      editRateLimited: { code: "TAE8952", key: "engine.errors.editRateLimited" },
    },
  },
);

/** Remove a Prefab placed by Build Mode (M16 §14, §18.3). */
export const BuildRemove = gameAction(
  117,
  "BuildRemove",
  "Remove a Prefab placed by Build Mode, with its refund.",
  {
    request: { stableId: t.string(512) },
    result: {},
    errors: {
      notRemovable: { code: "TAE8973", key: "engine.kit.notRemovable" },
      editNotAllowed: { code: "TAE8951", key: "engine.errors.editNotAllowed" },
      tooFar: { code: "TAE8967", key: "engine.kit.tooFar" },
    },
  },
);

/** The Owner of a defeated Entity despawns it (M16 §8, §18.3). */
export const Defeat = gameAction(
  118,
  "Defeat",
  "The Owner reports a defeated Entity; the server despawns it and frees its Spawner slot.",
  {
    request: { netId: t.uint32({ min: 1 }) },
    result: {},
    errors: {
      gone: { code: "TAE8966", key: "engine.kit.gone" },
      notOwner: { code: "TAE8974", key: "engine.kit.notOwner" },
    },
  },
);

/** Flags of one scope changed (M16 §3.4, §18.2). */
export const FlagsChanged = gameEvent(
  152,
  "FlagsChanged",
  "Flags of one scope changed (full: the whole scope).",
  {
    scope: FlagScope,
    /** True: replace the whole scope; false: only the listed Flags changed. */
    full: "bool",
    flags: t.array(FlagValue, 256),
  },
);

/** A World Transformation Event started on the server clock (M16 §15.2, §18.2). */
export const WorldTransformationStarted = gameEvent(
  153,
  "WorldTransformationStarted",
  "A World Transformation Event started on the server clock.",
  {
    id: t.string(128),
    serverTick: "uint32",
    /** Server clock time of the start (ms). */
    startTimeMs: "int64",
  },
);

/** A collectible was picked up (M16 §5, §18.2). */
export const ItemPickedUp = gameEvent(
  154,
  "ItemPickedUp",
  "A collectible was picked up by a Player.",
  {
    netId: "uint32",
    playerId: "int32",
    itemId: t.string(64),
    count: "int32",
  },
);

/** A spawned or networked Entity was defeated and despawned (M16 §8, §18.2). */
export const Defeated = gameEvent(
  155,
  "Defeated",
  "An Entity was defeated and despawned.",
  { netId: "uint32", byPlayerId: "int32" },
);

/** Damage to an Entity, routed to its Owner (M16 §8; engine Entity message tags 100–199). */
export const Damage = entityMessage(
  160,
  "Damage",
  "Damage to an Entity, routed to its Owner.",
  {
    amount: "float32",
    kind: t.string(32),
    /** Knockback velocity (m/s). */
    kx: "float32",
    ky: "float32",
    kz: "float32",
    stunS: "float32",
    /** The source's Stable ID; "" = none. */
    source: t.string(512),
  },
);

/** The walkable grid of one Chunk (PROC-23, M16 §10.1). */
export const WalkableData = criticalData(
  203,
  "WalkableData",
  "The walkable grid of one Chunk (PROC-23).",
  {
    cellSizeMm: t.int32({ min: 250, max: 2000 }),
    width: t.int32({ min: 1, max: 256 }),
    depth: t.int32({ min: 1, max: 256 }),
    /** width · depth, row-major (z rows, x columns); 0 blocked, 1 walkable, 2–255 reserved for costs. */
    cells: t.bytes(65536),
  },
);
