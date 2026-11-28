/**
 * The M04 automation members (DEV-09, DEV-16, M04 §14.3): Entity inspection by EntityId or Stable
 * ID, queries by Component names, World dumps, the Asset registry, Level loads and the Level state
 * with its Tick holds, and the last hot apply. `ToyArtAutomation` stays `version: 1` (additive).
 *
 * @module
 */

import { assetRegistrySeams } from "@toyart/assets";
import type { ComponentName, EntityId } from "@toyart/core";
import type { DumpWorldOptions, LevelDocument, WorldDumpDocument } from "@toyart/world";
import type { AutomationHost } from "./automation.ts";
import type { AutomationGuard } from "./automation_style.ts";

/** The World-facing automation members (also on `window.toyart`). */
export interface WorldAutomation {
  /** Entity by EntityId or Stable ID: every Component (dump form) plus { id, uid }; null when dead. */
  inspect(entity: number | string): Record<string, unknown> | null;
  /** EntityIds having every named Component (ascending). `toyart.query("transform", "animator")`. */
  query(...components: string[]): number[];
  /** A worldDump document (JSON-safe). */
  dumpWorld(options?: DumpWorldOptions): WorldDumpDocument;
  /** Every manifest entry with its handle status and ref count. */
  assets(): readonly { id: string; type: string; status: string; refs: number; bytes: number }[];
  /** Load a Level by Asset ID, code Level name, or a Level document given as a JSON value (validated like any document); resolves when live. */
  loadLevel(level: string | Record<string, unknown>): Promise<void>;
  /** LevelControl state plus the active Tick holds (JSON-safe). */
  level(): {
    current: string | null;
    currentId: string | null;
    pending: string | null;
    phase: string;
    fade: number;
    holds: readonly string[];
  };
  /** The last hot apply (dev) or null. */
  lastHotReload(): {
    assetId: string;
    file: string;
    receivedAt: number;
    appliedAt: number;
    tick: number;
    spawned: number;
    despawned: number;
    changed: number;
  } | null;
}

/** Internal: the M04 automation members for a Game. */
export function createWorldAutomation(
  host: AutomationHost,
  guard: AutomationGuard,
): WorldAutomation {
  const { game } = host;
  const world = game.world;
  const entityOf = (entity: number | string): EntityId | undefined =>
    typeof entity === "string" ? world.resource("stableIds").get(entity) : entity as EntityId;
  return {
    inspect: (entity) =>
      guard("inspect", () => {
        const id = entityOf(entity);
        if (id === undefined || world.get(id) === undefined) return null;
        const [entry] = game.dumpWorld({ select: [id] }).entities;
        const { id: documentId, ...components } = entry as Record<string, unknown>;
        const uid = world.get(id)?.uid?.value ?? null;
        void documentId;
        return { id, uid, ...components };
      }),
    query: (...components) =>
      guard("query", () => {
        for (const name of components) {
          if (world.registry.component(name) === undefined) {
            world.query({ with: [name as ComponentName] }); // TAE1001 with did-you-mean
          }
        }
        return world.entities
          .filter((entity) => components.every((name) => world.has(entity, name as ComponentName)))
          .map((entity) => entity.id as number)
          .sort((a, b) => a - b);
      }),
    dumpWorld: (options) => guard("dumpWorld", () => game.dumpWorld(options)),
    assets: () =>
      guard("assets", () =>
        assetRegistrySeams(game.assets).assets().map((info) => ({
          id: info.id,
          type: info.type,
          status: info.status,
          refs: info.refs,
          bytes: info.bytes,
        }))),
    loadLevel: (level) => {
      try {
        host.assertUsable("__toyart.loadLevel()");
      } catch (error) {
        return Promise.reject(error);
      }
      if (typeof level === "string") {
        const code = host.levels !== undefined && Object.hasOwn(host.levels, level)
          ? host.levels[level]
          : undefined;
        return game.loadLevel(code ?? level);
      }
      // Any other JSON value is a Level document: the request validates it (D2, D16).
      return game.loadLevel(level as unknown as LevelDocument);
    },
    level: () =>
      guard("level", () => {
        const control = world.resource("level");
        return {
          current: control.current,
          currentId: control.currentId,
          pending: control.pending,
          phase: control.phase,
          fade: control.fade,
          holds: [...game.time.holds],
        };
      }),
    lastHotReload: () =>
      guard("lastHotReload", () => {
        const control = world.resource("level") as unknown as {
          readonly lastHotReload?: ReturnType<WorldAutomation["lastHotReload"]>;
        };
        const last = control.lastHotReload ?? null;
        return last === null ? null : { ...last };
      }),
  };
}
