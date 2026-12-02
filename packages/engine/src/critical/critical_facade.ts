/**
 * `game.critical` (M12 contract §13.5): the Level's decoded Critical Data, World-space terrain
 * heights and spawn points, waiting until its colliders exist, previewing a Level Recipe setting
 * in the Room (the editor's live preview) and counters.
 *
 * @module
 */

import {
  type CriticalChunk,
  findOutput,
  terrainHeightAt,
  type Vec3,
  type World,
} from "@toyart/core";
import { engineErrors } from "../engine_errors.ts";
import { realtimeGlueOf } from "../net/realtime_glue.ts";
import {
  criticalConnectivityOf,
  criticalRuntimeOf,
  criticalStoreOf,
  type LevelRecipeSettingData,
  whenCriticalReady,
} from "./critical_runtime.ts";

/** The answer of a preview: `ok`, the TAE code of a refusal ("" when ok) and the new revision. */
export interface CriticalPreviewResult {
  readonly ok: boolean;
  readonly code: string;
  readonly revision: number;
}

/** What `game.critical.stats()` reports. */
export interface CriticalStats {
  /** Revision of the dressed Critical Data; 0 when none. */
  readonly revision: number;
  /** Gameplay Object Entities (spawn points excluded). */
  readonly objects: number;
  /** Runtime collider Entities (terrain, proxies, walls). */
  readonly colliders: number;
  /** Characters currently held (§13.4). */
  readonly held: number;
  /** Date.now() of the last build; 0 before. */
  readonly lastApplyMs: number;
}

/** A spawn point of the Level's Critical Data, in World space. */
export interface CriticalSpawnPoint {
  readonly position: Vec3;
  /** Radians. */
  readonly yaw: number;
}

/** `game.critical`: the Level's Critical Data on this client. */
export interface GameCriticalFacade {
  /** The Level's Critical Data, or undefined (offline, not yet arrived, no Level Recipe). */
  current(): CriticalChunk | undefined;
  /** World-space terrain height; undefined without terrain at x, z. */
  heightAt(x: number, z: number): number | undefined;
  /** Spawn points (World space), in id order. */
  spawnPoints(): readonly CriticalSpawnPoint[];
  /** Resolves when the Level's Critical Data is applied and its colliders exist (or it is unavailable). */
  whenReady(): Promise<void>;
  /** Preview a Level Recipe setting in the Room (editor). Rejects offline with TAE9023. */
  preview(setting: LevelRecipeSettingData | null): Promise<CriticalPreviewResult>;
  /** Revision, objects, colliders, held characters and the last build time. */
  stats(): CriticalStats;
}

/** The RealtimeClient method of M12 §11.2 the preview calls. */
interface CriticalParamsSender {
  sendCriticalParams(
    level: string,
    setting: LevelRecipeSettingData | null,
  ): Promise<CriticalPreviewResult>;
}

/** Creates `game.critical` for `world`. */
export function createCriticalFacade(world: World): GameCriticalFacade {
  const current = (): CriticalChunk | undefined => {
    const runtime = criticalRuntimeOf(world);
    if (runtime.setting === null || !runtime.hasCriticalSteps) return undefined;
    return criticalStoreOf(world)?.get(runtime.chunk);
  };
  return {
    current,
    heightAt(x, z) {
      const data = current();
      const terrain = data === undefined ? undefined : findOutput(data, "terrain");
      if (data === undefined || terrain === undefined) return undefined;
      const localX = x - data.chunk.x * 64;
      const localZ = z - data.chunk.z * 64;
      if (!(localX >= 0 && localX <= 64 && localZ >= 0 && localZ <= 64)) return undefined;
      return terrainHeightAt(terrain.data, localX, localZ);
    },
    spawnPoints() {
      const data = current();
      if (data === undefined) return [];
      const points: { id: number; position: Vec3; yaw: number }[] = [];
      for (const step of data.outputs) {
        if (step.output.kind !== "placements") continue;
        for (const object of step.output.data.objects) {
          if (object.type !== "spawnPoint") continue;
          points.push({
            id: object.id,
            position: {
              x: data.chunk.x * 64 + object.position.x,
              y: object.position.y,
              z: data.chunk.z * 64 + object.position.z,
            },
            yaw: object.yaw,
          });
        }
      }
      points.sort((a, b) => a.id - b.id);
      return points.map(({ position, yaw }) => ({ position, yaw }));
    },
    whenReady: () => whenCriticalReady(world),
    preview(setting) {
      const room = realtimeGlueOf(world)?.room;
      const client = room?.realtime as unknown as Partial<CriticalParamsSender> | null | undefined;
      if (
        criticalConnectivityOf(world) !== "inRoom" || room?.info == null ||
        typeof client?.sendCriticalParams !== "function"
      ) {
        return Promise.reject(engineErrors.previewNeedsRoom({}));
      }
      return client.sendCriticalParams(room.info.level, setting);
    },
    stats() {
      const runtime = criticalRuntimeOf(world);
      return {
        revision: runtime.revision,
        objects: runtime.objects,
        colliders: runtime.colliders,
        held: runtime.holding ? runtime.held.size : 0,
        lastApplyMs: runtime.lastApplyMs,
      };
    },
  };
}
