/**
 * The replication state of one World (M09 contract §10): the queue the client callbacks fill, the
 * records of remote and owned replicated Entities, the pending Correction, and the read-only
 * {@link ReplicationView} that `replicationOf` returns.
 *
 * @module
 */

import {
  type EntityId,
  getLogger,
  type Logger,
  type Quat,
  type RegisteredComponent,
  type Vec3,
  type World,
} from "@toyart/core";
import type { Correction, Snapshot } from "../generated/protocol.g.ts";
import type { RealtimeClient } from "../realtime/realtime_types.ts";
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
  type ReplicatedEntityInfo,
  type ReplicationOptions,
  type ReplicationView,
} from "./replication_types.ts";

/** A message the client delivered, waiting for `net.receive` (arrival order is kept). */
export type QueuedMessage =
  | { readonly kind: "snapshot"; readonly snapshot: Snapshot }
  | { readonly kind: "correction"; readonly correction: Correction }
  /** RoomJoined or RoomLeft: everything replicated so far belongs to the old Room. */
  | { readonly kind: "roomChanged" }
  /** A Welcome: the server's baseline of this client was reset (resume or new connection). */
  | { readonly kind: "welcome" };

/** A replicated Entity this client does not own. */
export interface RemoteRecord {
  readonly netId: number;
  owner: number;
  prefab: string;
  level: string;
  /** The Remote Copy, or null while not materialized (another Level). */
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

/** The local Player Character as this client sends it. */
export interface OwnedRecord {
  readonly netId: number;
  readonly entity: EntityId;
  /** Level and Prefab were sent since the last Welcome or Room change. */
  sentOnce: boolean;
  lastLevel: string;
  hasLastPosition: boolean;
  readonly lastPosition: Vec3;
  /** Simulated seconds of the last send (derived velocity). */
  lastSentElapsed: number;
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

/** Options with every default applied. */
export interface ResolvedReplicationOptions {
  readonly client: RealtimeClient;
  readonly replicate: readonly string[];
  readonly findPlayerCharacter: (world: World) => EntityId | null;
  readonly currentLevel: (world: World) => string;
  readonly playerPrefab: string;
  readonly spawnRemote: ((world: World, spawn: RemoteSpawn) => EntityId) | null;
  readonly strip: readonly string[];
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
    currentLevel: options.currentLevel,
    playerPrefab: options.playerPrefab ?? "",
    spawnRemote: options.spawnRemote ?? null,
    strip: [...new Set([...DEFAULT_REMOTE_STRIP, ...(options.remoteStrip ?? [])])],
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
  readonly queue: QueuedMessage[] = [];
  /** Snapshots in {@link queue} (capped while no Tick drains it). */
  queuedSnapshots = 0;
  /** Snapshots were dropped: the next `net.receive` drops the remote state and resumes. */
  needsResync = false;
  readonly remotes = new Map<number, RemoteRecord>();
  readonly remotesByEntity = new Map<EntityId, RemoteRecord>();
  owned: OwnedRecord | null = null;
  readonly ownedNetIds: number[] = [];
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
  createRemote(netId: number): RemoteRecord {
    const record: RemoteRecord = {
      netId,
      owner: 0,
      prefab: "",
      level: "",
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

/** The replication state of a World (for engine glue, overlay and automation), or null. */
export function replicationOf(world: World): ReplicationView | null {
  const state = states.get(world);
  return state === undefined ? null : createView(world, state);
}

function createView(world: World, state: ReplicationState): ReplicationView {
  return {
    get ownedNetIds() {
      return state.ownedNetIds;
    },
    get remoteCount() {
      return state.remotes.size;
    },
    entities(): readonly ReplicatedEntityInfo[] {
      const result: ReplicatedEntityInfo[] = [];
      const owned = state.owned;
      if (owned !== null) {
        const transform = world.get(owned.entity)?.transform;
        result.push({
          netId: owned.netId,
          owner: state.options.client.room?.playerId ?? 0,
          remote: false,
          entity: world.get(owned.entity) === undefined ? null : owned.entity,
          level: state.options.currentLevel(world),
          position: { ...(transform?.position ?? owned.lastPosition) },
          rotation: { ...(transform?.rotation ?? { x: 0, y: 0, z: 0, w: 1 }) },
        });
      }
      for (const record of state.remotes.values()) {
        const transform = record.entity === null ? undefined : world.get(record.entity)?.transform;
        result.push({
          netId: record.netId,
          owner: record.owner,
          remote: true,
          entity: record.entity,
          level: record.level,
          position: { ...(transform?.position ?? record.position) },
          rotation: { ...(transform?.rotation ?? record.rotation) },
        });
      }
      return result;
    },
  };
}
