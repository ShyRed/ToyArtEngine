/**
 * The replication state of one World (M09 contract §10, M10 §12.3): the queue the client callbacks
 * fill, the records of remote and owned replicated Entities (many owned ones since M10), the
 * pending Correction, Spawn and Edit ops, and the Entity message handlers. `replicationOf`
 * (`replication_view.ts`) reads it.
 *
 * @module
 */

import {
  type ComponentName,
  type EntityId,
  getLogger,
  type Logger,
  type Quat,
  type Query,
  type RegisteredComponent,
  type Vec3,
  type World,
} from "@toyart/core";
import type {
  ChunkEdits,
  Correction,
  EditOps,
  EntityMessageDelivery,
  EntityState,
  LevelStart,
  NetTransform,
  OwnershipChanged,
  Snapshot,
} from "../generated/protocol.g.ts";
import type { EntityMessageDescriptor } from "../game/descriptors.ts";
import type { LocalPlayerSeatInfo, RealtimeClient } from "../realtime/realtime_types.ts";
import { MessagePackWriter } from "../wire/msgpack_writer.ts";
import { InterpolationBuffer } from "./interpolation_buffer.ts";
import {
  DEFAULT_CORRECTION_SMOOTHING_MS,
  DEFAULT_CORRECTION_SNAP_DISTANCE,
  DEFAULT_EXTRAPOLATION_LIMIT_MS,
  DEFAULT_INTERPOLATION_DELAY_MS,
  DEFAULT_MAX_CATCH_UP_TICKS,
  DEFAULT_REMOTE_STRIP,
  type RemoteSpawn,
  type ReplicationOptions,
} from "./replication_types.ts";

/** A message the client delivered, waiting for `net.receive` (arrival order is kept). */
export type QueuedMessage =
  | { readonly kind: "snapshot"; readonly snapshot: Snapshot }
  | { readonly kind: "correction"; readonly correction: Correction }
  /**
   * RoomJoined (with its spawn) or RoomLeft (spawn null): everything replicated so far belongs to
   * the old Room.
   */
  | { readonly kind: "roomChanged"; readonly spawn: NetTransform | null }
  /** A Welcome: the server's baseline of this client was reset (resume or new connection). */
  | { readonly kind: "welcome" }
  | { readonly kind: "ownership"; readonly changed: OwnershipChanged }
  | { readonly kind: "editOps"; readonly editOps: EditOps | ChunkEdits }
  | { readonly kind: "entityMessage"; readonly delivery: EntityMessageDelivery }
  | { readonly kind: "levelChange" }
  | { readonly kind: "levelStart"; readonly start: LevelStart };

/** A replicated Entity this client does not own. */
export interface RemoteRecord {
  readonly netId: number;
  owner: number;
  prefab: string;
  level: string;
  /**
   * M10: the Stable ID of the networked Level or Edit Layer Entity this record binds ("" for a
   * Remote Copy built by replication, such as another Player's Character).
   */
  stableId: string;
  /** The Remote Copy (or the bound Entity), or null while not materialized or not bound. */
  entity: EntityId | null;
  /** Built by a custom `spawnRemote`: no strip; markers are added once it is live. */
  custom: boolean;
  /** `netEntity`/`netRemote` still to add to a custom copy (it is live from the next Tick). */
  markersPending: boolean;
  readonly buffer: InterpolationBuffer;
  /** Latest received pose and velocity. */
  readonly position: Vec3;
  readonly rotation: Quat;
  readonly velocity: Vec3;
  /** Latest decoded data per replicated Component name (re-materialization writes it again). */
  readonly components: Map<string, Record<string, unknown>>;
}

/** An Entity this client owns and sends: its Player Character, or a granted or delegated Entity. */
export interface OwnedRecord {
  readonly netId: number;
  /**
   * M20 §11.5: the owning Player of this connection (the primary's Player id, or a guest seat's);
   * its `OwnedUpdate` carries the record.
   */
  ownerPlayerId: number;
  /** The Entity, or null while a networked Entity is not bound (another Level, not spawned yet). */
  entity: EntityId | null;
  /** "" for the Player Character; else the Stable ID of the networked Entity. */
  readonly stableId: string;
  /** Level and Prefab were sent since the last Welcome or Room change. */
  sentOnce: boolean;
  lastLevel: string;
  hasLastPosition: boolean;
  readonly lastPosition: Vec3;
  /** Simulated seconds of the last send (derived velocity). */
  lastSentElapsed: number;
  /** The next update carries the teleport hint (M10 §12.3: ownership arrived). */
  teleportNext: boolean;
  /** The server's state to apply once the Entity is bound (ownership arrived before binding). */
  pendingState: EntityState | null;
  /** Last sent bytes per replicated Component name. */
  readonly blobs: Map<string, Uint8Array>;
  /**
   * The next update lists every replicated Component the Entity lacks as removed (after a
   * Correction, a Welcome or a new Player Character, when the server may have missed a removal).
   */
  resendRemovals: boolean;
  /** Component names already warned about (TAE8109 once per Component and Entity). */
  readonly warned: Set<string>;
}

/** A Correction being spread over several Ticks (or one step for a snap). */
export interface PendingCorrection {
  readonly entity: EntityId;
  readonly step: Vec3;
  readonly rotation: Quat;
  remaining: number;
}

/** One registered Entity message handler (M10 §12.3). */
export interface EntityMessageEntry {
  readonly message: EntityMessageDescriptor<unknown>;
  readonly handler: (
    world: World,
    entity: EntityId,
    payload: unknown,
    fromPlayerId: number,
  ) => void;
}

/** Options with every default applied. */
export interface ResolvedReplicationOptions {
  readonly client: RealtimeClient;
  readonly replicate: readonly string[];
  readonly findPlayerCharacter: (world: World) => EntityId | null;
  readonly findLocalPlayerCharacter: ((world: World, slot: number) => EntityId | null) | null;
  readonly currentLevel: (world: World) => string;
  readonly playerPrefab: string;
  readonly spawnRemote: ((world: World, spawn: RemoteSpawn) => EntityId) | null;
  readonly strip: readonly string[];
  readonly networkedStrip: readonly string[];
  readonly applyCorrection: (
    world: World,
    entity: EntityId,
    position: Vec3,
    rotation: Quat,
  ) => void;
  readonly interpolationDelayMs: number;
  readonly extrapolationLimitMs: number;
  readonly correctionSmoothingMs: number;
  readonly correctionSnapDistance: number;
  readonly maxCatchUpTicks: number;
}

/** Fills the defaults of {@link ReplicationOptions}. */
export function resolveReplicationOptions(options: ReplicationOptions): ResolvedReplicationOptions {
  return {
    client: options.client,
    replicate: options.replicate.filter((name) => name !== "transform"),
    findPlayerCharacter: options.findPlayerCharacter,
    findLocalPlayerCharacter: options.findLocalPlayerCharacter ?? null,
    currentLevel: options.currentLevel,
    playerPrefab: options.playerPrefab ?? "",
    spawnRemote: options.spawnRemote ?? null,
    strip: [...new Set([...DEFAULT_REMOTE_STRIP, ...(options.remoteStrip ?? [])])],
    networkedStrip: [...new Set(options.networkedStrip ?? [])],
    applyCorrection: options.applyCorrection ?? writeTransform,
    interpolationDelayMs: options.interpolationDelayMs ?? DEFAULT_INTERPOLATION_DELAY_MS,
    extrapolationLimitMs: options.extrapolationLimitMs ?? DEFAULT_EXTRAPOLATION_LIMIT_MS,
    correctionSmoothingMs: options.correctionSmoothingMs ?? DEFAULT_CORRECTION_SMOOTHING_MS,
    correctionSnapDistance: options.correctionSnapDistance ?? DEFAULT_CORRECTION_SNAP_DISTANCE,
    maxCatchUpTicks: options.maxCatchUpTicks ?? DEFAULT_MAX_CATCH_UP_TICKS,
  };
}

/** Default `applyCorrection`: writes the pose into `transform`. */
function writeTransform(world: World, entity: EntityId, position: Vec3, rotation: Quat): void {
  const transform = world.get(entity)?.transform;
  if (transform === undefined) return;
  transform.position.x = position.x;
  transform.position.y = position.y;
  transform.position.z = position.z;
  transform.rotation.x = rotation.x;
  transform.rotation.y = rotation.y;
  transform.rotation.z = rotation.z;
  transform.rotation.w = rotation.w;
}

/** Everything replication keeps for one World. */
export class ReplicationState {
  readonly options: ResolvedReplicationOptions;
  readonly log: Logger = getLogger("net");
  /** Registered definitions of `options.replicate`, in order (filled by setup). */
  replicated: readonly RegisteredComponent[] = [];
  /** True when the `prefabs` Resource exists (the world Plugin is installed). */
  hasPrefabs = false;
  /** Networked Entities not bound and not held (null when `networked` is not registered). */
  unheldNetworked: Query<ComponentName> | null = null;
  /** Networked Entities with `netRemote`: held or bound remote (released when the Room ends). */
  heldNetworked: Query<ComponentName> | null = null;
  /**
   * Networked Entities made remote by `makeRemote`, with the body kind `makeLocal` restores ("" to
   * keep the kind). Kept here, not read from `netRemote`, because inside a phase the Component's
   * presence lags behind queued adds and removals.
   */
  readonly remoteKinds = new Map<EntityId, string>();
  /** Entities an Edit op placed (null when `editPlaced` is not registered). */
  editPlaced: Query<ComponentName> | null = null;
  readonly queue: QueuedMessage[] = [];
  /** Snapshots in {@link queue} (capped while no Tick drains it). */
  queuedSnapshots = 0;
  /** Snapshots applied to the World since the Game started; never decreases (M23 §3.3). */
  snapshotsApplied = 0;
  /**
   * Room entries `net.receive` processed: a `RoomJoined` or `RoomLeft` (the queued `roomChanged`)
   * and a `LevelStart`, in arrival order with the Snapshots; never decreases (M23 §3.3).
   */
  roomEntries = 0;
  /** Snapshots applied since the last of {@link roomEntries}: the entered Room's or Level's own. */
  snapshotsSinceRoomEntry = 0;
  /**
   * Ms Snapshots waited in the queue without a Tick, as `countBacklogFrame` counts them: the whole
   * gap between two Frames while the Game stops its Ticks on purpose, else at most
   * `BACKLOG_STALL_GAP_MS` per Frame, so a stall (no Frame at all) does not count. Grows in
   * `net.clock`, starts again from 0 when the queue is drained.
   */
  backlogActiveMs = 0;
  /** `clock.serverNow()` when the last Frame's `net.clock` ran; NaN before the first one. */
  backlogLastFrameMs = NaN;
  /** Snapshots were dropped: the next `net.receive` drops the remote state and resumes. */
  needsResync = false;
  readonly remotes = new Map<number, RemoteRecord>();
  readonly remotesByEntity = new Map<EntityId, RemoteRecord>();
  /** Every owned Entity by Net Id (the Player Character included). */
  readonly owned = new Map<number, OwnedRecord>();
  /** Owned records by their bound Entity. */
  readonly ownedByEntity = new Map<EntityId, OwnedRecord>();
  /** The Player Character's record, or null. */
  character: OwnedRecord | null = null;
  /** M20 §11.5: the Player Character records of guest seats, by Local Player slot (1–3). */
  readonly guestCharacters = new Map<number, OwnedRecord>();
  /** Guest seats whose `spawn` placed their Character already. */
  readonly appliedSeatSpawns = new WeakSet<LocalPlayerSeatInfo>();
  /** Owned records besides the Player Characters, in the order they are sent in turn. */
  readonly ownedOthers: OwnedRecord[] = [];
  /** Where the next OwnedUpdate starts in {@link ownedOthers} (more than fit are sent in turn). */
  sendCursor = 0;
  readonly ownedNetIds: number[] = [];
  /** Ownership granted before the Snapshot spawn named the Entity's Stable ID. */
  readonly pendingOwnership = new Map<number, OwnershipChanged>();
  /** `RoomJoined.spawn` / `LevelStart.spawn` waiting for the Player Character. */
  pendingSpawn: NetTransform | null = null;
  /** Between `LevelChange` and `LevelStart`: no owned updates (M10 §11.2). */
  levelPaused = false;
  /** EditOps (and, M13, ChunkEdits) waiting until the Room's Level is the current one. */
  readonly pendingEditOps: (EditOps | ChunkEdits)[] = [];
  /** Stable IDs warned about with TAE8115. */
  readonly warnedStableIds = new Set<string>();
  /** Edit ops warned about with TAE8116 (world, Chunk and seq). */
  readonly warnedEditOps = new Set<string>();
  /** Entity message handlers by message tag. */
  readonly messageHandlers = new Map<number, Set<EntityMessageEntry>>();
  correction: PendingCorrection | null = null;
  /** True while the World holds replication state of a Room (cleanup pending when it ends). */
  active = false;
  /** `time.tick` when this Frame's `net.clock` ran: the in-Frame progress of interpolation. */
  frameStartTick = 0;
  /** The server time of the last Frame (`followServerClock`); NaN outside a Room. */
  frameServerNowMs = NaN;
  /** Ms from `netTime.renderTimeMs` to this Frame's first Tick (`tick_render_time.ts`). */
  frameFirstTickOffsetMs = 0;
  /** Simulated ms since the last OwnedUpdate (send rate limit). */
  sendAccumulatorMs = 0;
  clientSeq = 0;
  /** TAE8110 was logged (once per World). */
  warnedNoAppearance = false;
  /** Reused for every blob. */
  readonly writer = new MessagePackWriter(1024);
  /** Scratch values for the Systems (never kept by callees). */
  readonly scratchPosition: Vec3 = { x: 0, y: 0, z: 0 };
  readonly scratchRotation: Quat = { x: 0, y: 0, z: 0, w: 1 };
  readonly scratchVelocity: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(options: ResolvedReplicationOptions) {
    this.options = options;
  }

  /** A new record for a remote Net Id. */
  createRemote(netId: number, stableId = ""): RemoteRecord {
    const record: RemoteRecord = {
      netId,
      owner: 0,
      prefab: "",
      level: "",
      stableId,
      entity: null,
      custom: false,
      markersPending: false,
      buffer: new InterpolationBuffer(),
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      velocity: { x: 0, y: 0, z: 0 },
      components: new Map(),
    };
    this.remotes.set(netId, record);
    return record;
  }

  /**
   * A new owned record (not yet in the maps: see {@link addOwned}); `ownerPlayerId` defaults to
   * the primary Player's.
   */
  createOwned(
    netId: number,
    entity: EntityId | null,
    stableId = "",
    ownerPlayerId = this.options.client.room?.playerId ?? 0,
  ): OwnedRecord {
    return {
      netId,
      ownerPlayerId,
      entity,
      stableId,
      sentOnce: false,
      lastLevel: "",
      hasLastPosition: false,
      lastPosition: { x: 0, y: 0, z: 0 },
      lastSentElapsed: 0,
      teleportNext: false,
      pendingState: null,
      blobs: new Map(),
      resendRemovals: false,
      warned: new Set(),
    };
  }

  /** Adds an owned record (replacing one with the same Net Id); the Player Character's when `character`. */
  addOwned(record: OwnedRecord, character: boolean): void {
    this.removeOwned(record.netId);
    this.owned.set(record.netId, record);
    if (record.entity !== null) this.ownedByEntity.set(record.entity, record);
    if (character) this.character = record;
    else this.ownedOthers.push(record);
    this.#syncOwnedNetIds();
  }

  /** Adds the Player Character record of the guest seat in `slot` (replacing one with the same Net Id). */
  addGuestCharacter(slot: number, record: OwnedRecord): void {
    this.removeOwned(record.netId);
    this.owned.set(record.netId, record);
    if (record.entity !== null) this.ownedByEntity.set(record.entity, record);
    this.guestCharacters.set(slot, record);
    this.#syncOwnedNetIds();
  }

  /** Forgets the owned record of `netId` (if any) and returns it. */
  removeOwned(netId: number): OwnedRecord | undefined {
    const record = this.owned.get(netId);
    if (record === undefined) return undefined;
    this.owned.delete(netId);
    if (record.entity !== null && this.ownedByEntity.get(record.entity) === record) {
      this.ownedByEntity.delete(record.entity);
    }
    if (this.character === record) this.character = null;
    for (const [slot, guest] of this.guestCharacters) {
      if (guest === record) this.guestCharacters.delete(slot);
    }
    const index = this.ownedOthers.indexOf(record);
    if (index >= 0) this.ownedOthers.splice(index, 1);
    this.#syncOwnedNetIds();
    return record;
  }

  /** Points an owned record at another Entity (or none). */
  setOwnedEntity(record: OwnedRecord, entity: EntityId | null): void {
    if (record.entity !== null && this.ownedByEntity.get(record.entity) === record) {
      this.ownedByEntity.delete(record.entity);
    }
    record.entity = entity;
    if (entity !== null) this.ownedByEntity.set(entity, record);
  }

  /** The Player Character first, then the guest seats' Characters, then the others in send order. */
  #syncOwnedNetIds(): void {
    this.ownedNetIds.length = 0;
    if (this.character !== null) this.ownedNetIds.push(this.character.netId);
    for (const record of this.guestCharacters.values()) this.ownedNetIds.push(record.netId);
    for (const record of this.ownedOthers) this.ownedNetIds.push(record.netId);
  }
}

const states = new WeakMap<World, ReplicationState>();

/** Internal: attaches the state of a World (plugin setup) or detaches it (dispose). */
export function attachReplicationState(world: World, state: ReplicationState | null): void {
  if (state === null) states.delete(world);
  else states.set(world, state);
}

/** Internal: the state of a World, if replication is installed. */
export function replicationStateOf(world: World): ReplicationState | undefined {
  return states.get(world);
}
