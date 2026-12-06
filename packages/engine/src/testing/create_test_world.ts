/**
 * The Game test kit's TS half (M16 contract §19.1, QA-16, ADR 0107): `createTestWorld()` builds a
 * headless Game with an injected input source per Local Player slot (no devices),
 * `onSystemError: "throw"` and assets from the content folder, plus Tick stepping and event capture.
 *
 * @module
 */

import type { EntityId, EventTypes, Plugin, World } from "@toyart/core";
import type { LevelDefinition } from "@toyart/world";
import type { HeadlessGame } from "../game.ts";
import type { ProjectDefinition } from "../project.ts";

/** Options of {@link createTestWorld}. */
export interface TestWorldOptions {
  /** Its plugins, Level Scripts, input and content folder. */
  readonly project?: ProjectDefinition;
  readonly plugins?: readonly Plugin[];
  /** Default: `project.startLevel`. */
  readonly level?: string | LevelDefinition;
  readonly levels?: Readonly<Record<string, LevelDefinition>>;
  /** Default 1. */
  readonly seed?: number;
  /** Local Players joined at start; default 1. */
  readonly localPlayers?: 1 | 2 | 3 | 4;
  /** Default: the project's content folder. */
  readonly contentRoot?: string | URL;
}

/** A headless Game for tests, with input injection, stepping and event capture. */
export interface TestWorld {
  readonly game: HeadlessGame;
  readonly world: World;
  /** Runs `ticks` Ticks (default 1). */
  step(ticks?: number): void;
  /** Runs as many Ticks as fit in `seconds`. */
  stepSeconds(seconds: number): void;
  /** Holds `action` for `ticks` (default 1) Ticks of the next step(s), then releases it. */
  press(action: string, options?: { readonly slot?: number; readonly ticks?: number }): void;
  /** Holds `action` until {@link release}. */
  hold(action: string, slot?: number): void;
  release(action: string, slot?: number): void;
  /** Sets an Axis until changed. */
  axis(name: string, x: number, y: number, slot?: number): void;
  /** The slot's Player Character; TAE9042 if none. */
  player(slot?: number): EntityId;
  /** The Entity with this Stable ID; TAE9042 if missing. */
  entity(stableId: string): EntityId;
  /** Payload copies of `name` captured since the first call for it (or since {@link clearEvents}). */
  events<K extends keyof EventTypes>(name: K): readonly EventTypes[K][];
  clearEvents(): void;
  dispose(): Promise<void>;
}

/** A started headless Test World with its Level loaded. */
export function createTestWorld(_options?: TestWorldOptions): Promise<TestWorld> {
  return Promise.reject(new Error("not implemented: createTestWorld"));
}
