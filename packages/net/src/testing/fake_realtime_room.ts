/**
 * One Room of the fake realtime server (M09 contract §8, §9.6–§9.8, simplified): members, the
 * Entity store with a Player Character record per member, the Component name table, owned updates
 * with the ownership check, and delta Snapshots per member against what it was last sent. M10:
 * networked Entities (`stableId`, `networked`, `heldBy`), Owner changes in `EntityUpdate.owner`,
 * owned non-character Entities in their Owner's Snapshots, the Level, Game World id, spawn point,
 * Level change state and Edit ops of the Room (`fake_realtime_authority.ts` drives them).
 *
 * Simplifications against the real server: answers come at once (not on the next Tick), there is
 * no speed or teleport check (tests send Corrections through `FakeRealtimeServer.correct` or the
 * `validate` option), and an update carries transform, velocity and Level together.
 *
 * Tests only; import it by relative path.
 *
 * @module
 */

import type {
  ComponentBlob,
  ComponentName,
  CorrectionReason,
  EditOp,
  EntitySpawn,
  EntityUpdate,
  NetTransform,
  NetVector,
  OpenWorldInfo,
  OwnedEntityState,
  RoomInfo,
  Snapshot,
} from "../generated/protocol.g.ts";

/** A Player of the fake server. */
export interface FakePlayer {
  readonly playerId: number;
  readonly accountId: string;
  readonly displayName: string;
  room: FakeRoom | null;
  /** The net id of its Player Character record in `room` (0 when not in a Room). */
  netId: number;
}

/** M10 settings of a networked Level Entity in a fake Room (`networked` on the server). */
export interface FakeNetworked {
  readonly delegated: boolean;
  readonly transferable: boolean;
}

/** A replicated Entity in a fake Room. */
export interface FakeEntity {
  readonly netId: number;
  ownerPlayerId: number;
  /** M10: the Stable ID of a networked Entity ("" for Player Characters). */
  readonly stableId: string;
  /** M10: networked settings, or null for Player Characters. */
  readonly networked: FakeNetworked | null;
  /** M10: the Player holding it by request (0 = none). */
  heldBy: number;
  /** Change counter value of the last Owner change. */
  ownerRevision: number;
  prefab: string;
  level: string;
  /** null: not placed yet (a Player Character before its first owned update). */
  transform: NetTransform | null;
  velocity: NetVector;
  /** Change counter value of the last transform, velocity or Level change. */
  revision: number;
  readonly components: Map<number, { data: Uint8Array; revision: number }>;
  readonly removed: Map<number, number>;
}

/** What one member was sent last. */
interface Baseline {
  full: boolean;
  readonly known: Set<number>;
  sentAt: number;
  namesSent: number;
}

/** A judgement on one owned state: null accepts it. */
export type FakeValidator = (
  entity: FakeEntity,
  state: OwnedEntityState,
) => CorrectionReason | null;

const ZERO_VECTOR: NetVector = Object.freeze({ x: 0, y: 0, z: 0 });
const COMPONENT_NAME = /^[a-z][A-Za-z0-9]{0,63}$/;

/** One Room. */
export class FakeRoom {
  readonly roomId: string;
  readonly joinCode: string;
  /** The Room's Level (changes with a Level change, M10 §11). */
  level: string;
  /** M10: the Game World id (the Level key, as `Persistence:Scope = Level`). */
  worldId: string;
  /** M10: the transform `RoomJoined.spawn` / `LevelStart.spawn` carry (null: unplaced). */
  spawnPoint: NetTransform | null = null;
  /** M10: the Level change running (0 = none). */
  levelChangeId = 0;
  /** M10: a Level change waits for `LevelReady` from every member. */
  levelChanging = false;
  /** M13: the Open World limits of an Open World Room (`server.openWorld.enable`), else null. */
  openWorld: OpenWorldInfo | null = null;
  /** M10: members that answered `LevelReady` for {@link levelChangeId}. */
  readonly ready = new Set<number>();
  /** M10: the Edit Layer ops of the Room's Game World, in order. */
  readonly editOps: EditOp[] = [];
  readonly isPrivate: boolean;
  readonly maxPlayers: number;
  readonly members: FakePlayer[] = [];
  readonly entities = new Map<number, FakeEntity>();
  /** The Component name table: index + 1 is the id. */
  readonly names: string[] = [];
  /** Players with ownership violations, in order (TAE8906 on the real server). */
  readonly rejected: { playerId: number; netId: number; ownerPlayerId: number }[] = [];
  serverTick = 0;
  #changes = 0;
  #nextNetId = 1;
  readonly #baselines = new Map<number, Baseline>();

  constructor(init: Omit<RoomInfo, "players">) {
    this.roomId = init.roomId;
    this.joinCode = init.joinCode;
    this.level = init.level;
    this.worldId = init.level;
    this.isPrivate = init.isPrivate;
    this.maxPlayers = init.maxPlayers;
  }

  /** The RoomInfo clients see. */
  info(): RoomInfo {
    return {
      roomId: this.roomId,
      joinCode: this.joinCode,
      level: this.level,
      players: this.members.length,
      maxPlayers: this.maxPlayers,
      isPrivate: this.isPrivate,
      openWorld: this.openWorld !== null,
    };
  }

  /** The table entries as sent in RoomJoined. */
  componentNames(from = 0): ComponentName[] {
    return this.names.slice(from).map((name, index) => ({
      componentId: from + index + 1,
      name,
    }));
  }

  /** Adds declared names to the table (invalid names are skipped). */
  declare(names: readonly string[]): void {
    for (const name of names) {
      if (COMPONENT_NAME.test(name) && !this.names.includes(name) && this.names.length < 4096) {
        this.names.push(name);
      }
    }
  }

  /** Adds a member with an unplaced Player Character record; its next Snapshot is full. */
  join(player: FakePlayer): void {
    player.room = this;
    player.netId = this.spawn({ ownerPlayerId: player.playerId, transform: null });
    this.members.push(player);
    this.#baselines.set(player.playerId, {
      full: true,
      known: new Set(),
      sentAt: 0,
      namesSent: this.names.length,
    });
  }

  /**
   * Removes a member and despawns its Entities; networked Entities it owned or held go back to the
   * server (Owner 0) and are delegated again on the next Tick.
   */
  leave(player: FakePlayer): void {
    const index = this.members.indexOf(player);
    if (index >= 0) this.members.splice(index, 1);
    this.ready.delete(player.playerId);
    for (const entity of [...this.entities.values()]) {
      if (entity.heldBy === player.playerId) entity.heldBy = 0;
      if (entity.ownerPlayerId !== player.playerId) continue;
      if (entity.networked === null) this.entities.delete(entity.netId);
      else this.setOwner(entity.netId, 0);
    }
    this.#baselines.delete(player.playerId);
    player.room = null;
    player.netId = 0;
  }

  /** The member's next Snapshot is full and resends the whole name table (after a resume). */
  resync(player: FakePlayer): void {
    this.#baselines.set(player.playerId, { full: true, known: new Set(), sentAt: 0, namesSent: 0 });
  }

  /** Spawns an Entity (default Owner: the server); returns its net id. */
  spawn(init: {
    readonly ownerPlayerId?: number;
    readonly stableId?: string;
    readonly networked?: FakeNetworked;
    readonly prefab?: string;
    readonly level?: string;
    readonly transform: NetTransform | null;
    readonly velocity?: NetVector;
    readonly components?: readonly ComponentBlob[];
  }): number {
    const netId = this.#nextNetId++;
    const entity: FakeEntity = {
      netId,
      ownerPlayerId: init.ownerPlayerId ?? 0,
      stableId: init.stableId ?? "",
      networked: init.networked ?? null,
      heldBy: 0,
      ownerRevision: 0,
      prefab: init.prefab ?? "",
      level: init.level ?? this.level,
      transform: init.transform === null ? null : { ...init.transform },
      velocity: { ...(init.velocity ?? ZERO_VECTOR) },
      revision: ++this.#changes,
      components: new Map(),
      removed: new Map(),
    };
    for (const blob of init.components ?? []) {
      entity.components.set(blob.componentId, { data: blob.data, revision: this.#changes });
    }
    this.entities.set(netId, entity);
    return netId;
  }

  /** Moves an Entity (server side), as a server-owned Entity would move. */
  move(netId: number, transform: NetTransform, velocity: NetVector = ZERO_VECTOR): void {
    const entity = this.entities.get(netId);
    if (entity === undefined) return;
    entity.transform = { ...transform };
    entity.velocity = { ...velocity };
    entity.revision = ++this.#changes;
  }

  /** Removes an Entity. */
  despawn(netId: number): void {
    this.entities.delete(netId);
  }

  /** M10: sets an Entity's Owner; members see it as `EntityUpdate.owner` in their next Snapshot. */
  setOwner(netId: number, ownerPlayerId: number): void {
    const entity = this.entities.get(netId);
    if (entity === undefined || entity.ownerPlayerId === ownerPlayerId) return;
    entity.ownerPlayerId = ownerPlayerId;
    entity.ownerRevision = ++this.#changes;
  }

  /** M10: every member's next Snapshot is full (a Level change resets baselines). */
  resetBaselines(): void {
    for (const baseline of this.#baselines.values()) {
      baseline.full = true;
      baseline.known.clear();
    }
  }

  /**
   * Applies one owned state of `player`; returns the Correction reason when `validate` refuses
   * it, else null. Unknown and non-owned net ids are dropped (non-owned ones recorded).
   */
  applyOwned(
    player: FakePlayer,
    state: OwnedEntityState,
    maxComponentBytes: number,
    validate: FakeValidator | null,
  ): { entity: FakeEntity; reason: CorrectionReason } | null {
    const entity = this.entities.get(state.netId);
    if (entity === undefined) return null;
    if (entity.ownerPlayerId !== player.playerId) {
      this.rejected.push({
        playerId: player.playerId,
        netId: state.netId,
        ownerPlayerId: entity.ownerPlayerId,
      });
      return null;
    }
    const reason = entity.transform === null || validate === null ? null : validate(entity, state);
    if (reason !== null) return { entity, reason };
    const revision = ++this.#changes;
    entity.transform = { ...state.transform };
    entity.velocity = { ...state.velocity };
    if (state.level !== null) entity.level = state.level;
    if (state.prefab !== null && entity.prefab === "") entity.prefab = state.prefab;
    entity.revision = revision;
    for (const blob of state.components) {
      if (blob.componentId > this.names.length || blob.data.byteLength > maxComponentBytes) {
        continue;
      }
      entity.components.set(blob.componentId, { data: blob.data, revision });
      entity.removed.delete(blob.componentId);
    }
    for (const id of state.removedComponents) {
      if (entity.components.delete(id)) entity.removed.set(id, revision);
    }
    return null;
  }

  /** The Snapshot for `player` at this Tick, or null when it is not a member. */
  snapshotFor(player: FakePlayer, serverTimeMs: number): Snapshot | null {
    const baseline = this.#baselines.get(player.playerId);
    if (baseline === undefined) return null;
    const spawns: EntitySpawn[] = [];
    const updates: EntityUpdate[] = [];
    const despawns: number[] = [];
    const visible = new Set<number>();
    for (const entity of this.entities.values()) {
      // Every placed Entity but the member's own Player Character (M10: owned ones included).
      if (entity.transform === null || entity.netId === player.netId) continue;
      visible.add(entity.netId);
      if (baseline.full || !baseline.known.has(entity.netId)) {
        spawns.push(spawnOf(entity));
        continue;
      }
      const update = updateOf(entity, baseline.sentAt);
      if (update !== null) updates.push(update);
    }
    if (!baseline.full) {
      for (const netId of baseline.known) if (!visible.has(netId)) despawns.push(netId);
    }
    const snapshot: Snapshot = {
      serverTick: this.serverTick,
      serverTimeMs,
      full: baseline.full,
      players: this.members.length,
      componentNames: this.componentNames(baseline.namesSent),
      spawns,
      updates,
      despawns,
    };
    baseline.full = false;
    baseline.known.clear();
    for (const netId of visible) baseline.known.add(netId);
    baseline.sentAt = this.#changes;
    baseline.namesSent = this.names.length;
    return snapshot;
  }
}

function spawnOf(entity: FakeEntity): EntitySpawn {
  return {
    netId: entity.netId,
    ownerPlayerId: entity.ownerPlayerId,
    prefab: entity.prefab,
    level: entity.level,
    transform: { ...entity.transform! },
    velocity: { ...entity.velocity },
    components: [...entity.components].map(([componentId, blob]) => ({
      componentId,
      data: blob.data,
    })),
    stableId: entity.stableId,
  };
}

function updateOf(entity: FakeEntity, sentAt: number): EntityUpdate | null {
  const moved = entity.revision > sentAt;
  const components = [...entity.components]
    .filter(([, blob]) => blob.revision > sentAt)
    .map(([componentId, blob]) => ({ componentId, data: blob.data }));
  const removedComponents = [...entity.removed]
    .filter(([, revision]) => revision > sentAt)
    .map(([id]) => id);
  const ownerChanged = entity.ownerRevision > sentAt;
  if (!moved && !ownerChanged && components.length === 0 && removedComponents.length === 0) {
    return null;
  }
  return {
    netId: entity.netId,
    transform: moved ? { ...entity.transform! } : null,
    velocity: moved ? { ...entity.velocity } : null,
    level: moved ? entity.level : null,
    components,
    removedComponents,
    owner: ownerChanged ? entity.ownerPlayerId : null,
  };
}
