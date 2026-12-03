/**
 * `game.openWorld` types (M13 §8.6): the Open World facade, per-Chunk info, stats and the inputs of
 * the built-in Game Actions `EditKitPiece` and `EditTerrain`.
 *
 * @module
 */

import type { EntityId, Vec3 } from "@toyart/core";
import type { BundleProgress } from "@toyart/assets";
import type { EditOpRefData } from "@toyart/net";
import type {
  ChunkBounds,
  ChunkKey,
  ChunkState,
  FrameBudgetStats,
  StreamingRingRadii,
} from "@toyart/world";

/** What the client holds of a Chunk's data. */
export type OpenWorldChunkData = "none" | "requested" | "low" | "full" | "failed" | "refused";

/** One Chunk of the Open World on this client. */
export interface OpenWorldChunkInfo {
  readonly key: ChunkKey;
  /** The built state. */
  readonly state: ChunkState;
  /** The state the Streaming Rings want. */
  readonly desired: ChunkState;
  readonly data: OpenWorldChunkData;
  /** Critical Data revision (0 = none). */
  readonly revision: number;
  /** Last applied Edit Layer seq (0 = none). */
  readonly editSeq: number;
  /** Ops in its Edit Layer. */
  readonly editOps: number;
  /** True while its colliders exist (simulate ring). */
  readonly colliders: boolean;
  /** True while an owned Entity is held at its border (WLD-17). */
  readonly stalled: boolean;
  /** Cosmetic generation of its Recipe Entity on a worker, ms; null before. */
  readonly generationMs: number | null;
}

/** What `game.openWorld.stats()` reports. */
export interface OpenWorldStats {
  /** The Floating Origin (World Position). */
  readonly origin: Readonly<Vec3>;
  /** Recenters since the Game started. */
  readonly recenters: number;
  /** The per-Frame activation budget (PERF-10). */
  readonly activation: Readonly<FrameBudgetStats>;
  /**
   * Worker time of the Chunks' Recipe Entity jobs (PERF-10, M13 §8.6): `p95Ms` over the last 64
   * jobs; `warmMaxMs` leaves out each Recipe's first job on a worker (JIT warm-up).
   */
  readonly generation: {
    readonly jobs: number;
    readonly lastMs: number;
    readonly maxMs: number;
    readonly p95Ms: number;
    readonly warmMaxMs: number;
  };
  /** Chunks per built state. */
  readonly chunks: Readonly<Record<ChunkState, number>>;
  readonly outstandingRequests: number;
  /** Stalls since the Game started. */
  readonly stalls: number;
  /** True while an owned Entity is held. */
  readonly holding: boolean;
  /** All bundles queued since the asset queue was last idle. */
  readonly assets: Readonly<BundleProgress>;
}

/** One Kit Piece cell edit (`EditKitPiece`), in metres. */
export interface KitPieceEditInput {
  /** Kit Set name (kitPiece Generator Preset). */
  readonly kit: string;
  /** Cell edge, m (0.25..8). */
  readonly cellSize: number;
  /** Layer height, m (0.1..8). */
  readonly layerHeight: number;
  /** Cell in the Chunk (0 ≤ x, z < 64 m / cell size). */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** "auto" (default) or a Kit Piece kind. */
  readonly piece?: string;
  /** Quarter turns 0..3 (default 0). */
  readonly rotation?: number;
  /** True clears the cell. */
  readonly remove?: boolean;
}

/** A terrain brush (`EditTerrain`), in metres. */
export interface TerrainBrushInput {
  readonly mode: "raise" | "lower" | "smooth" | "flatten" | "paint";
  /** World Position of the brush centre (y ignored). */
  readonly center: Readonly<Vec3>;
  /** Radius, m (0.25..32). */
  readonly radius: number;
  /** raise/lower: height change at the centre, m; smooth/flatten: 0..1 of the way to the target. */
  readonly strength: number;
  /** flatten: absolute target height, m. */
  readonly target?: number;
  /** paint: material name. */
  readonly material?: string;
}

/** The answer of a built-in edit action: its result, or the Game error's code and String Table key. */
export type GameActionOutcome<T> =
  | { readonly ok: true; readonly result: T }
  | { readonly ok: false; readonly code: string; readonly key: string };

/** `game.openWorld`: the Open World on this client (inactive outside Open World Rooms). */
export interface GameOpenWorldFacade {
  /** True in an Open World Room. */
  readonly active: boolean;
  readonly rings: StreamingRingRadii;
  readonly bounds: ChunkBounds | null;
  /** The ring centre Chunk. */
  readonly center: ChunkKey;
  /** The Entity rings and Recenters follow; null = the local Player Character (§6.2). */
  focus: EntityId | null;
  /** One Chunk's info, or null when the client knows nothing of it. */
  chunk(key: ChunkKey): OpenWorldChunkInfo | null;
  /** Every known Chunk, written into out (cleared first) and returned. */
  chunks(out?: OpenWorldChunkInfo[]): OpenWorldChunkInfo[];
  /** Calls listener whenever a Chunk's info changes; returns the unsubscribe function. */
  onChunk(listener: (info: OpenWorldChunkInfo) => void): () => void;
  /** Moves the focus (World Position), flags the move as a teleport, resets the ring centre; TAE9026 outside bounds. */
  teleport(position: Readonly<Vec3>): void;
  /** Resolves when every simulate and render Chunk is built (colliders included). */
  whenSettled(options?: { readonly timeoutMs?: number }): Promise<void>;
  /** Places or clears one Kit Piece cell (`EditKitPiece`). */
  editKitPiece(key: ChunkKey, edit: KitPieceEditInput): Promise<GameActionOutcome<EditOpRefData>>;
  /** Runs a terrain brush (`EditTerrain`). */
  editTerrain(
    brush: TerrainBrushInput,
  ): Promise<GameActionOutcome<{ readonly ops: readonly EditOpRefData[] }>>;
  /** Origin, Recenters, activation and generation timing, Chunk counts, requests, stalls, assets. */
  stats(): OpenWorldStats;
}
