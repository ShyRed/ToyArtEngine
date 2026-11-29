/**
 * Hot reload of the current Level (AST-09, M04 §6.9): when a document the Level uses changes (the
 * Level itself, a Prefab of it, any dependency), the Level is re-resolved from the loaded documents
 * and the diff by Stable ID is applied at the next Tick boundary. A document that does not load logs
 * TAE7307 with its problems and keeps the running Level. Internal module, driven by LevelControl.
 *
 * @module
 */

import { getLogger, type ToyArtError, type World } from "@toyart/core";
import type { ResolvedLevel } from "../seams.ts";
import { worldErrors } from "../world_errors.ts";
import { applyLevelDiff, diffResolvedLevels } from "./hot_apply.ts";
import type { TickBoundaryScheduler } from "./level_control.ts";
import type { LevelDocument } from "./level_document.ts";
import { type LevelLease, type PreparedLevel, prepareLevelAsync } from "./level_request.ts";

const levelLog = getLogger("level");

/** The last applied hot reload (automation `lastHotReload()`, e2e timing). */
export interface HotReloadRecord {
  readonly assetId: string;
  readonly file: string;
  /** Date.now() when the change was received. */
  readonly receivedAt: number;
  /** Date.now() when the diff was applied. */
  readonly appliedAt: number;
  /** The Tick boundary it was applied at. */
  readonly tick: number;
  readonly spawned: number;
  readonly despawned: number;
  readonly changed: number;
}

/** What hot reload needs from LevelControl. */
export interface HotReloadHost {
  /** The current resolved Level, or null for code Levels. */
  current(): ResolvedLevel | null;
  /** Make `level` current with its new lease (the old lease is released after). */
  replace(level: ResolvedLevel, lease: LevelLease, source: Readonly<LevelDocument>): void;
}

/** One change notification. */
export interface HotReloadChange {
  readonly assetId: string;
  readonly file?: string;
  readonly receivedAt?: number;
}

/** Re-resolves and applies the current Level after document changes. */
export class LevelHotReload {
  /** The current Level's document as loaded (before Component migrations), or null. */
  source: Readonly<LevelDocument> | null = null;
  /** The last applied reload, or null. */
  last: HotReloadRecord | null = null;

  constructor(
    readonly world: World,
    readonly scheduler: TickBoundaryScheduler,
    readonly host: HotReloadHost,
  ) {}

  /** Resolves true once applied; false when the change is unrelated, failed or superseded. */
  async apply(change: HotReloadChange): Promise<boolean> {
    const current = this.host.current();
    const source = this.source;
    if (current === null || source === null) return false;
    const levelId = current.document.id;
    if (change.assetId !== levelId && !current.dependencies.includes(change.assetId)) return false;
    const receivedAt = change.receivedAt ?? Date.now();
    let prepared: PreparedLevel;
    try {
      const assets = this.world.resource("assets");
      // A failed reload keeps the previous value in the registry; its `ready` carries the error.
      const changed = assets.acquire(change.assetId);
      try {
        await changed.ready;
      } finally {
        changed.release();
      }
      const byId = assets.has(levelId) && assets.entry(levelId)?.type === "level";
      prepared = await prepareLevelAsync(this.world, byId ? levelId : source);
    } catch (error) {
      this.#reportFailure(change.assetId, error);
      return false;
    }
    return await new Promise<boolean>((resolve) => {
      this.scheduler.afterTick(() => {
        if (this.host.current() !== current) {
          prepared.lease.release();
          resolve(false);
          return;
        }
        const after = prepared.resolution.level;
        try {
          const diff = diffResolvedLevels(current, after);
          applyLevelDiff(this.world, after, diff);
          this.host.replace(after, prepared.lease, prepared.source);
          this.last = {
            assetId: change.assetId,
            file: change.file ?? this.world.resource("assets").entry(change.assetId)?.file ?? "",
            receivedAt,
            appliedAt: Date.now(),
            tick: this.world.resource("time").tick,
            spawned: diff.spawn.length,
            despawned: diff.despawn.length,
            changed: Object.keys(diff.change).length,
          };
          resolve(true);
        } catch (error) {
          prepared.lease.release();
          this.#reportFailure(change.assetId, error);
          resolve(false);
        }
      }, levelId);
    });
  }

  /** TAE7307 with the load error's problems; the running Level stays. */
  #reportFailure(assetId: string, error: unknown): void {
    const problems = (error as Partial<ToyArtError>)?.problems ?? [];
    const list = problems.length > 0
      ? problems
      : [{ path: "", message: error instanceof Error ? error.message : String(error) }];
    levelLog.warn(worldErrors.hotReloadFailed({ asset: assetId, count: list.length }, list));
  }
}
