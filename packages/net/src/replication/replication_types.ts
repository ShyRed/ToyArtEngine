/**
 * Public types and tuned constants of client replication (M09 contract §10.2, §10.6, §10.7).
 *
 * @module
 */

import type { EntityId, Quat, Vec3, World } from "@toyart/core";
import type { RealtimeClient } from "../realtime/realtime_types.ts";

/** What the default or a custom `spawnRemote` gets for a new Remote Copy. */
export interface RemoteSpawn {
  readonly netId: number;
  readonly ownerPlayerId: number;
  /** "" when the Owner reported none. */
  readonly prefab: string;
  readonly level: string;
  readonly position: Readonly<Vec3>;
  readonly rotation: Readonly<Quat>;
}

/** Options of {@link createReplicationPlugin}. */
export interface ReplicationOptions {
  readonly client: RealtimeClient;
  /** Replicated Component names besides `transform` (each must be registered: TAE8108). */
  readonly replicate: readonly string[];
  /** The local Player Character, or null (engine: the Entity with `playerInput` and `transform`). */
  readonly findPlayerCharacter: (world: World) => EntityId | null;
  /**
   * M20 §11.5: the Player Character of Local Player `slot` (1–3), or null. Each one whose slot has
   * a guest seat (`client.localPlayers`) is replicated as owned by that seat. Default: none.
   */
  readonly findLocalPlayerCharacter?: (world: World, slot: number) => EntityId | null;
  /** The current Level key ("" when none). */
  readonly currentLevel: (world: World) => string;
  /** Prefab reported for the Player Character: its `prefabInstance.prefab`, else this, else "". */
  readonly playerPrefab?: string;
  /** Builds a Remote Copy; default: §10.3 (Prefab, else a clone of the local Player Character). */
  readonly spawnRemote?: (world: World, spawn: RemoteSpawn) => EntityId;
  /** Components removed from default Remote Copies, added to {@link DEFAULT_REMOTE_STRIP}. */
  readonly remoteStrip?: readonly string[];
  /**
   * M10 §13.4: Components removed from bound remote networked Entities besides the body switch to
   * kinematic (`multiplayer.networkedStrip`). Default none.
   */
  readonly networkedStrip?: readonly string[];
  /** Moves an owned Entity to a corrected pose (engine: physics teleport). Default: writes transform. */
  readonly applyCorrection?: (
    world: World,
    entity: EntityId,
    position: Vec3,
    rotation: Quat,
  ) => void;
  /** Default {@link DEFAULT_INTERPOLATION_DELAY_MS}. */
  readonly interpolationDelayMs?: number;
  /** Default {@link DEFAULT_EXTRAPOLATION_LIMIT_MS}. */
  readonly extrapolationLimitMs?: number;
  /** Default {@link DEFAULT_CORRECTION_SMOOTHING_MS}. */
  readonly correctionSmoothingMs?: number;
  /** Metres; default {@link DEFAULT_CORRECTION_SNAP_DISTANCE}. */
  readonly correctionSnapDistance?: number;
  /**
   * The Simulation's `maxCatchUpTicks` (default {@link DEFAULT_MAX_CATCH_UP_TICKS}, the core
   * default): with it each Tick of a catch-up Frame shows Remote Copies at the time it stands for.
   */
  readonly maxCatchUpTicks?: number;
}

/** The replication state of a World (engine glue, the diagnostics overlay, automation). */
export interface ReplicationView {
  /** Net Ids of the Entities this client owns and sends. */
  readonly ownedNetIds: readonly number[];
  /** Remote replicated Entities known (materialized or not). */
  readonly remoteCount: number;
  /**
   * Snapshots applied to the World since the Game started; never decreases (M23 §3.3). The
   * `room-content` Work Queue reads {@link roomEntries} and {@link snapshotsSinceRoomEntry}.
   */
  readonly snapshotsApplied: number;
  /**
   * Room entries the `net.receive` System processed (a `RoomJoined`, a `RoomLeft` or a
   * `LevelStart`, in arrival order with the Snapshots); never decreases. Since M23 (§3.3): the
   * `room-content` Work Queue waits for an entry after its join started.
   */
  readonly roomEntries: number;
  /**
   * Snapshots applied since the last of {@link roomEntries}: Snapshots of a previous Room or Level
   * still queued before the entry never count (M23 §3.3).
   */
  readonly snapshotsSinceRoomEntry: number;
  /** Every owned and remote replicated Entity, newly built on each call. */
  entities(): readonly ReplicatedEntityInfo[];
}

/** One replicated Entity as {@link ReplicationView.entities} reports it. */
export interface ReplicatedEntityInfo {
  readonly netId: number;
  readonly owner: number;
  readonly remote: boolean;
  /** M10: the Stable ID of a bound networked Entity ("" for Player Characters and unbound copies). */
  readonly stableId: string;
  /** null while not materialized (another Level) or not bound. */
  readonly entity: EntityId | null;
  readonly level: string;
  readonly position: Vec3;
  readonly rotation: Quat;
}

/**
 * Components removed from default Remote Copies: local-only control, spawn placement and the
 * Style Anchor (Style Zones follow the own Player Character, never another Player's copy).
 */
export const DEFAULT_REMOTE_STRIP: readonly string[] = Object.freeze([
  "playerInput",
  "characterIntent",
  "characterController",
  "atSpawnPoint",
  "styleAnchor",
]);

/** Components replicated by default besides `transform`. */
export const DEFAULT_REPLICATED: readonly string[] = Object.freeze(["characterState"]);

/** TUNED: Remote Copies are shown this far behind the estimated server time (two Ticks at 20 Hz). */
export const DEFAULT_INTERPOLATION_DELAY_MS = 100;
/** TUNED: extrapolation by velocity past the newest sample stops after this long, then holds. */
export const DEFAULT_EXTRAPOLATION_LIMIT_MS = 250;
/** TUNED: a small Correction is spread over this much time worth of Ticks. */
export const DEFAULT_CORRECTION_SMOOTHING_MS = 100;
/** TUNED: a Correction farther than this (m) snaps at once. */
export const DEFAULT_CORRECTION_SNAP_DISTANCE = 2;
/** TUNED: an owned Entity that moved farther than this (m) since the last update is flagged `teleport`. */
export const TELEPORT_HINT_DISTANCE_M = 5;
/** The core Simulation's default `maxCatchUpTicks` (Ticks a Frame runs at most). */
export const DEFAULT_MAX_CATCH_UP_TICKS = 5;
/** States kept per Remote Copy for interpolation. */
export const INTERPOLATION_BUFFER_SIZE = 32;
