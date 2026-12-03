/**
 * The M13 part of the fake realtime server (contract §3, §7, §12): a test makes a Room an Open
 * World Room with `server.openWorld.enable(room, options)` (or `enableLevel(level, options)` for
 * Rooms created later), and the fake then answers `ChunkRequest` and `ChunkRelease` like the real
 * server, simplified:
 *
 * - `RoomJoined.openWorld` carries the {@link OpenWorldInfo} (defaults: home 0,0, rings 1/3/6,
 *   unbounded, slack 1, 32 queued, 10 edits/s, canEdit true); `RoomInfo.openWorld` is true and the
 *   M10 full `EditOps` on join is not sent.
 * - Wants are checked in order: bounds (`outOfBounds`, TAE8956), distance from the Player
 *   Character's Chunk (else the home Chunk) beyond `lowDetailRadius + requestSlack`
 *   (`outOfRange`, TAE8962), a refusal the test forces with `refuse` (any reason).
 * - `full`: `CriticalData` (omitted when `knownRevision` is current; outputs from
 *   `options.outputs`, default a flat 65-sample terrain at `options.height`), then `ChunkEdits`
 *   (resync from `knownEditSeq` per ADR 0089: `reset` when it is below `compactedThrough`), and the
 *   member is subscribed. `low`: one `ChunkSummary` (every 4th sample of the terrain with the
 *   summed terrain deltas, TerrainData).
 * - Answers go out at once, or wait for `answerPending()` while `autoAnswer` is false.
 * - `addEditOp(room, op)` gives the op the Chunk's next seq and sends it in `EditOps{full: false}`
 *   to the Chunk's subscribers; `compact(room, chunk)` marks the layer compacted through its last
 *   seq (ops are kept: the fake does not fold); `bumpRevision` simulates an upgrade.
 *
 * Tests only; import it by relative path.
 *
 * @module
 */

import { TERRAIN_DATA_TAG } from "../critical/critical_decode.ts";
import {
  criticalOutput,
  encodeTerrainData,
  type TerrainInput,
} from "../critical/critical_encode.ts";
import type {
  ChunkRefusalReason,
  ChunkWant,
  CriticalOutput,
  EditOp,
  OpenWorldInfo,
  ToClientMessage,
  ToServerMessage,
} from "../generated/protocol.g.ts";
import type { FakePlayer, FakeRoom } from "./fake_realtime_room.ts";

type ChunkRef = { readonly x: number; readonly z: number };

/** Options of an Open World Room of the fake server. */
export interface FakeOpenWorldOptions {
  /** Overrides of the advertised limits. */
  readonly info?: Partial<OpenWorldInfo>;
  /** Height of the default flat terrain, m (default 0). */
  readonly height?: number;
  /** The terrain of a Chunk (default flat at `height`, 65 samples). */
  readonly terrain?: (chunk: ChunkRef) => TerrainInput;
  /** Extra outputs after the terrain output (layout, placements, Game data). */
  readonly outputs?: (chunk: ChunkRef) => readonly CriticalOutput[];
  /** false: answers wait for `answerPending()`. Default true. */
  readonly autoAnswer?: boolean;
}

/** One Chunk's server-side state in the fake. */
export interface FakeOpenWorldChunk {
  revision: number;
  readonly ops: EditOp[];
  lastSeq: number;
  compactedThrough: number;
}

interface WorldState {
  readonly info: OpenWorldInfo;
  readonly options: FakeOpenWorldOptions;
  readonly chunks: Map<string, FakeOpenWorldChunk>;
  readonly subscriptions: Map<number, Set<string>>;
  readonly pending: { player: FakePlayer; want: ChunkWant }[];
}

/** What the Open World part needs from the fake server. */
export interface FakeOpenWorldContext {
  send(playerId: number, message: ToClientMessage): void;
}

const DEFAULT_INFO: OpenWorldInfo = {
  homeChunkX: 0,
  homeChunkZ: 0,
  simulateRadius: 1,
  renderRadius: 3,
  lowDetailRadius: 6,
  bounded: false,
  minChunkX: 0,
  minChunkZ: 0,
  maxChunkX: 0,
  maxChunkZ: 0,
  requestSlack: 1,
  maxQueuedRequests: 32,
  editsPerSecond: 10,
  canEdit: true,
};

const REFUSAL_CODES: Readonly<Record<ChunkRefusalReason, string>> = {
  notOpenWorld: "TAE8950",
  outOfBounds: "TAE8956",
  outOfRange: "TAE8962",
  queueFull: "TAE8963",
  unavailable: "TAE8959",
};

const chunkName = (x: number, z: number) => `${x},${z}`;

/** Open World Rooms of the fake server. */
export class FakeOpenWorld {
  readonly #context: FakeOpenWorldContext;
  readonly #worlds = new Map<FakeRoom, WorldState>();
  readonly #levels = new Map<string, FakeOpenWorldOptions>();
  /** Forces a refusal for a want (return a reason) or lets the checks decide (null). */
  refuse: ((player: FakePlayer, want: ChunkWant) => ChunkRefusalReason | null) | null = null;

  constructor(context: FakeOpenWorldContext) {
    this.#context = context;
  }

  /** Makes every Room on `level` (existing and later ones) an Open World Room. */
  enableLevel(level: string, options: FakeOpenWorldOptions = {}): void {
    this.#levels.set(level, options);
  }

  /** Makes a Room an Open World Room (before its members join). */
  enable(room: FakeRoom, options: FakeOpenWorldOptions = {}): void {
    const info = { ...DEFAULT_INFO, ...options.info };
    room.openWorld = info;
    this.#worlds.set(room, {
      info,
      options,
      chunks: new Map(),
      subscriptions: new Map(),
      pending: [],
    });
  }

  /** Internal (the fake server): a new Room; enables it when its Level was enabled. */
  roomCreated(room: FakeRoom): void {
    const options = this.#levels.get(room.level);
    if (options !== undefined) this.enable(room, options);
  }

  /** The Chunk's state (created at revision 1 with no ops). */
  chunk(room: FakeRoom, chunk: ChunkRef): FakeOpenWorldChunk {
    const world = this.#world(room);
    const name = chunkName(chunk.x, chunk.z);
    let state = world.chunks.get(name);
    if (state === undefined) {
      state = { revision: 1, ops: [], lastSeq: 0, compactedThrough: 0 };
      world.chunks.set(name, state);
    }
    return state;
  }

  /** Player ids subscribed to a Chunk. */
  subscribers(room: FakeRoom, chunk: ChunkRef): number[] {
    const name = chunkName(chunk.x, chunk.z);
    const result: number[] = [];
    for (const [playerId, set] of this.#world(room).subscriptions) {
      if (set.has(name)) result.push(playerId);
    }
    return result;
  }

  /** Appends an op (its `seq` is assigned) and sends it to the Chunk's subscribers; returns the seq. */
  addEditOp(room: FakeRoom, op: Omit<EditOp, "seq">): number {
    const state = this.chunk(room, { x: op.chunkX, z: op.chunkZ });
    const seq = state.lastSeq + 1;
    const full: EditOp = { ...op, seq };
    state.ops.push(full);
    state.lastSeq = seq;
    for (const playerId of this.subscribers(room, { x: op.chunkX, z: op.chunkZ })) {
      this.#context.send(playerId, {
        type: "EditOps",
        data: { worldId: room.worldId, full: false, ops: [full] },
      });
    }
    return seq;
  }

  /** Marks the Chunk's layer compacted through its last seq. */
  compact(room: FakeRoom, chunk: ChunkRef): void {
    const state = this.chunk(room, chunk);
    state.compactedThrough = state.lastSeq;
  }

  /** Raises the Chunk's Critical Data revision (an upgrade). */
  bumpRevision(room: FakeRoom, chunk: ChunkRef): number {
    return ++this.chunk(room, chunk).revision;
  }

  /** Wants waiting while `autoAnswer` is false. */
  pendingCount(room: FakeRoom): number {
    return this.#world(room).pending.length;
  }

  /** Answers every waiting want (in arrival order). */
  answerPending(): void {
    for (const [room, world] of this.#worlds) {
      for (const { player, want } of world.pending.splice(0)) {
        this.#answer(room, world, player, want);
      }
    }
  }

  /** Internal (the fake server's dispatch): `ChunkRequest` and `ChunkRelease`. */
  handle(player: FakePlayer, message: ToServerMessage): void {
    const room = player.room;
    const world = room === null ? undefined : this.#worlds.get(room);
    if (message.type === "ChunkRelease") {
      const set = world?.subscriptions.get(player.playerId);
      for (const ref of message.data.chunks) set?.delete(chunkName(ref.chunkX, ref.chunkZ));
      if (world !== undefined) {
        const names = new Set(message.data.chunks.map((ref) => chunkName(ref.chunkX, ref.chunkZ)));
        for (let i = world.pending.length - 1; i >= 0; i--) {
          const entry = world.pending[i];
          if (
            entry.player === player && names.has(chunkName(entry.want.chunkX, entry.want.chunkZ))
          ) {
            world.pending.splice(i, 1);
          }
        }
      }
      return;
    }
    if (message.type !== "ChunkRequest") return;
    for (const want of message.data.wants) {
      if (room === null || world === undefined) {
        this.#refused(player, want, "notOpenWorld");
        continue;
      }
      const reason = this.refuse?.(player, want) ?? this.#check(room, world, player, want);
      if (reason !== null) this.#refused(player, want, reason);
      else if (world.options.autoAnswer === false) world.pending.push({ player, want });
      else this.#answer(room, world, player, want);
    }
  }

  /** Internal: a member left; its subscriptions go. */
  memberLeft(room: FakeRoom, player: FakePlayer): void {
    const world = this.#worlds.get(room);
    world?.subscriptions.delete(player.playerId);
  }

  #world(room: FakeRoom): WorldState {
    const world = this.#worlds.get(room);
    if (world === undefined) throw new Error(`Room ${room.roomId} is not an Open World Room`);
    return world;
  }

  #check(
    room: FakeRoom,
    world: WorldState,
    player: FakePlayer,
    want: ChunkWant,
  ): ChunkRefusalReason | null {
    const info = world.info;
    if (
      info.bounded &&
      (want.chunkX < info.minChunkX || want.chunkX > info.maxChunkX ||
        want.chunkZ < info.minChunkZ || want.chunkZ > info.maxChunkZ)
    ) return "outOfBounds";
    const transform = room.entities.get(player.netId)?.transform ?? null;
    const cx = transform?.chunkX ?? info.homeChunkX;
    const cz = transform?.chunkZ ?? info.homeChunkZ;
    const distance = Math.max(Math.abs(want.chunkX - cx), Math.abs(want.chunkZ - cz));
    return distance > info.lowDetailRadius + info.requestSlack ? "outOfRange" : null;
  }

  #refused(player: FakePlayer, want: ChunkWant, reason: ChunkRefusalReason): void {
    this.#context.send(player.playerId, {
      type: "ChunkRefused",
      data: {
        chunkX: want.chunkX,
        chunkZ: want.chunkZ,
        detail: want.detail,
        reason,
        code: REFUSAL_CODES[reason],
      },
    });
  }

  #answer(room: FakeRoom, world: WorldState, player: FakePlayer, want: ChunkWant): void {
    const ref = { x: want.chunkX, z: want.chunkZ };
    const state = this.chunk(room, ref);
    const send = (message: ToClientMessage) => this.#context.send(player.playerId, message);
    if (want.detail === "low") {
      send({
        type: "ChunkSummary",
        data: {
          worldId: room.worldId,
          level: room.level,
          chunkX: ref.x,
          chunkZ: ref.z,
          revision: state.revision,
          editSeq: state.lastSeq,
          terrain: criticalOutput(
            "terrain",
            "terrain",
            TERRAIN_DATA_TAG,
            encodeTerrainData(summaryTerrain(this.#terrain(world, ref), state.ops)),
          ),
        },
      });
      return;
    }
    if (want.knownRevision !== state.revision) {
      send({
        type: "CriticalData",
        data: {
          worldId: room.worldId,
          level: room.level,
          chunkX: ref.x,
          chunkZ: ref.z,
          revision: state.revision,
          recipe: "level.recipe",
          outputs: [
            criticalOutput(
              "terrain",
              "terrain",
              TERRAIN_DATA_TAG,
              encodeTerrainData(this.#terrain(world, ref)),
            ),
            ...(world.options.outputs?.(ref) ?? []),
          ],
        },
      });
    }
    const reset = want.knownEditSeq < state.compactedThrough;
    const fromSeq = reset ? 0 : want.knownEditSeq;
    send({
      type: "ChunkEdits",
      data: {
        worldId: room.worldId,
        chunkX: ref.x,
        chunkZ: ref.z,
        reset,
        fromSeq,
        lastSeq: state.lastSeq,
        compactedThrough: state.compactedThrough,
        ops: state.ops.filter((op) => op.seq > fromSeq),
      },
    });
    let set = world.subscriptions.get(player.playerId);
    if (set === undefined) {
      set = new Set();
      world.subscriptions.set(player.playerId, set);
    }
    set.add(chunkName(ref.x, ref.z));
  }

  #terrain(world: WorldState, chunk: ChunkRef): TerrainInput {
    return world.options.terrain?.(chunk) ??
      { samples: 65, heights: new Float32Array(65 * 65).fill(world.options.height ?? 0) };
  }
}

/** Every 4th sample of a 65-sample terrain with the summed terrain deltas of the ops (17 × 17). */
function summaryTerrain(terrain: TerrainInput, ops: readonly EditOp[]): TerrainInput {
  const full = terrain.samples;
  const step = (full - 1) / 16;
  const deltas = new Float64Array(full * full);
  for (const op of ops) {
    if (op.terrain === null || op.terrain.samples !== full) continue;
    op.terrain.heightIndices.forEach((
      index,
      i,
    ) => (deltas[index] += op.terrain!.heightDeltasMm[i]));
  }
  const heights = new Float32Array(17 * 17);
  const materials = new Uint8Array(17 * 17);
  for (let z = 0; z < 17; z++) {
    for (let x = 0; x < 17; x++) {
      const index = z * step * full + x * step;
      heights[z * 17 + x] = terrain.heights[index] + deltas[index] / 1000;
      materials[z * 17 + x] = terrain.materials?.[index] ?? 0;
    }
  }
  return { samples: 17, heights, materials, materialNames: terrain.materialNames };
}
