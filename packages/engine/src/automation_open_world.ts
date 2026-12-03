/**
 * Automation additions of M13 (contract §8.6; `ToyArtAutomation` stays `version: 1`):
 * `__toyart.openWorld.*` mirrors `game.openWorld` with JSON-safe results, plus `withhold(key, on)`,
 * which makes the connection ignore replies for a Chunk (a stall on purpose, WLD-17). Like all of
 * `window.__toyart`, it exists only in dev and automation builds.
 *
 * @module
 */

import type { EntityId, Vec3 } from "@toyart/core";
import type { ChunkKey } from "@toyart/world";
import type { AutomationHost } from "./automation.ts";
import type { AutomationGuard } from "./automation_style.ts";
import { openWorldSourcesOf } from "./open_world/open_world_sources.ts";
import type {
  GameActionOutcome,
  KitPieceEditInput,
  OpenWorldChunkInfo,
  OpenWorldStats,
  TerrainBrushInput,
} from "./open_world/open_world_types.ts";
import type { EditOpRefData } from "@toyart/net";

/** `__toyart.openWorld` (M13 §8.6). */
export interface OpenWorldAutomation {
  /** `game.openWorld.active`. */
  readonly active: boolean;
  /** `game.openWorld.center` (a copy). */
  readonly center: ChunkKey;
  /** `game.openWorld.focus`, read and written like the facade's property. */
  focus: EntityId | null;
  /** `game.openWorld.chunk(key)`. */
  chunk(key: ChunkKey): OpenWorldChunkInfo | null;
  /** `game.openWorld.chunks()`. */
  chunks(): OpenWorldChunkInfo[];
  /** `game.openWorld.onChunk(listener)`: each changed Chunk's info (a copy); returns the unsubscribe. */
  onChunk(listener: (info: OpenWorldChunkInfo) => void): () => void;
  /** `game.openWorld.teleport(position)`. */
  teleport(position: Vec3): void;
  /** `game.openWorld.whenSettled(options)`. */
  whenSettled(options?: { readonly timeoutMs?: number }): Promise<void>;
  /** `game.openWorld.editKitPiece(key, edit)`. */
  editKitPiece(key: ChunkKey, edit: KitPieceEditInput): Promise<GameActionOutcome<EditOpRefData>>;
  /** `game.openWorld.editTerrain(brush)`. */
  editTerrain(
    brush: TerrainBrushInput,
  ): Promise<GameActionOutcome<{ readonly ops: readonly EditOpRefData[] }>>;
  /** `game.openWorld.stats()`. */
  stats(): OpenWorldStats;
  /** Ignore the connection's replies for a Chunk while on (simulates a stall); false without one. */
  withhold(key: ChunkKey, on: boolean): boolean;
}

/** The M13 automation member (merged into ToyArtAutomation). */
export interface OpenWorldAutomationMember {
  readonly openWorld: OpenWorldAutomation;
}

/** Builds `__toyart.openWorld` for a Game. */
export function createOpenWorldAutomation(
  host: AutomationHost,
  guard: AutomationGuard,
): OpenWorldAutomationMember {
  const facade = () => host.game.openWorld;
  return {
    openWorld: {
      get active() {
        return guard("openWorld.active", () => facade().active);
      },
      get center() {
        return guard("openWorld.center", () => ({ ...facade().center }));
      },
      get focus() {
        return guard("openWorld.focus", () => facade().focus);
      },
      set focus(entity: EntityId | null) {
        guard("openWorld.focus", () => {
          facade().focus = entity ?? null;
        });
      },
      chunk: (key) => guard("openWorld.chunk", () => facade().chunk(key)),
      chunks: () => guard("openWorld.chunks", () => facade().chunks()),
      onChunk: (listener) =>
        guard(
          "openWorld.onChunk",
          () => facade().onChunk((info) => listener(structuredClone(info))),
        ),
      teleport: (position) => guard("openWorld.teleport", () => facade().teleport(position)),
      whenSettled: (options) => guard("openWorld.whenSettled", () => facade()).whenSettled(options),
      editKitPiece: (key, edit) =>
        guard("openWorld.editKitPiece", () => facade()).editKitPiece(key, edit),
      editTerrain: (brush) => guard("openWorld.editTerrain", () => facade()).editTerrain(brush),
      stats: () => guard("openWorld.stats", () => facade().stats()),
      withhold: (key, on) =>
        guard("openWorld.withhold", () => {
          const link = openWorldSourcesOf(host.game.world).link(host.game.world);
          if (link === null) return false;
          link.withhold(key, on);
          return true;
        }),
    },
  };
}
