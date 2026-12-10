/**
 * The Game test kit's TS half (M16 contract §19.1, QA-16, ADR 0107): `createTestWorld()` builds a
 * headless Game with an injected input source per Local Player slot (no devices),
 * `onSystemError: "throw"` and assets from the content folder, plus Tick stepping and event capture.
 *
 * - The Game is `createGame({ headless: true })` with the project (its Plugins, Level Scripts,
 *   input, String Tables and content folder), extra `plugins`, `levels` and the Game Seed (default
 *   1). Documents load from the project's content folder through the file loader (Deno's `fetch`
 *   of `file:` URLs), or from `contentRoot`.
 * - `localPlayers: n` joins slots 1 to n − 1 at start as injection-only Local Players
 *   (`{ kind: "none" }`); their Player Characters spawn in the first Tick (M20 §9.2) unless the
 *   Level authors them.
 * - `step(n)` runs `n` Ticks, one Frame each (as a browser at the Tick rate draws), and captures
 *   the events of every Tick. A Level switch that holds Ticks (a portal) needs `game.stepAsync`.
 * - `game.automation` is loaded before the Test World is returned (M24 §5.1), never null.
 *
 * @module
 */

import { httpAssetSource } from "@toyart/assets";
import type {
  EntityId,
  EventTypes,
  Plugin,
  SettleOptions,
  SettleReport,
  World,
} from "@toyart/core";
import type { LevelDefinition, LevelSource } from "@toyart/world";
import { createGame } from "../create_game.ts";
import { settleTestWorld } from "./test_world_settle.ts";
import type { HeadlessGame } from "../game.ts";
import type { HeadlessGameOptions } from "../game_options.ts";
import { kitErrors } from "../kit/kit_errors.ts";
import type { ProjectDefinition } from "../project.ts";
import { ENGINE_TESTING_MARKER } from "./engine_testing_marker.ts";
import { EventCapture } from "./event_capture.ts";
import { TestInputInjector } from "./input_injection.ts";

/** Options of {@link createTestWorld}. */
export interface TestWorldOptions {
  /** Its plugins, Level Scripts, input and content folder. */
  readonly project?: ProjectDefinition;
  /** Plugins added after the project's. */
  readonly plugins?: readonly Plugin[];
  /**
   * The Level to load: a key of `levels`, an Asset ID (`level.*`, loaded from the content folder)
   * or a code Level. Default: `project.startLevel`.
   */
  readonly level?: string | LevelDefinition;
  /** Code Levels by name (`level` and `levelPortal.level` may name them). */
  readonly levels?: Readonly<Record<string, LevelDefinition>>;
  /** The Game Seed; default 1. */
  readonly seed?: number;
  /** Local Players joined at start (slots 0 to n − 1, no devices); default 1. */
  readonly localPlayers?: 1 | 2 | 3 | 4;
  /**
   * The content folder (where `assets.manifest.json` lives): a URL, or a URL string resolved
   * against the project module (`project.projectUrl`). Default: the project's content folder.
   */
  readonly contentRoot?: string | URL;
}

/** A headless Game for tests, with input injection, stepping and event capture. */
export interface TestWorld {
  readonly game: HeadlessGame;
  readonly world: World;
  /** Runs `ticks` Ticks (default 1), one Frame per Tick. */
  step(ticks?: number): void;
  /** Runs as many Ticks as fit in `seconds` (60 Ticks per second at the default Tick rate). */
  stepSeconds(seconds: number): void;
  /** Holds `action` for `ticks` (default 1) Ticks of the next step(s), then releases it. */
  press(action: string, options?: { readonly slot?: number; readonly ticks?: number }): void;
  /** Holds `action` until {@link release}. */
  hold(action: string, slot?: number): void;
  /** Ends the injection of `action` now. */
  release(action: string, slot?: number): void;
  /** Sets an Axis until changed (`x` alone for a 1D Axis). */
  axis(name: string, x: number, y: number, slot?: number): void;
  /** The slot's Player Character; TAE9042 if none. */
  player(slot?: number): EntityId;
  /** The Entity with this Stable ID; TAE9042 if missing. */
  entity(stableId: string): EntityId;
  /**
   * Payload copies of `name` captured since the Test World started (or since
   * {@link clearEvents}), oldest first. Unknown names fail with TAE1204.
   */
  events<K extends keyof EventTypes>(name: K): readonly EventTypes[K][];
  /** Forgets every captured event. */
  clearEvents(): void;
  /**
   * Steps one Tick at a time until `game.work.settle()` would resolve; at most `maxTicks`
   * (default 600). Fails with TAE9051 when it does not settle (QA-24, M24 §3.6).
   *
   * A Tick is stepped for each quiet Frame only: while a queue is pending, settle awaits its
   * `whenIdle()` and steps nothing. A queue that moves forward only on Ticks (counted down by a
   * System) does not settle here; step it with `step()` first.
   */
  settle(options?: SettleOptions & { readonly maxTicks?: number }): Promise<SettleReport>;
  /** Stops the Game; later calls do nothing. */
  dispose(): Promise<void>;
}

/** A started headless Test World with its Level loaded (see the module doc). */
export function createTestWorld(options: TestWorldOptions = {}): Promise<TestWorld> {
  return startTestWorld(options, {});
}

/**
 * {@link createTestWorld} with extra `createGame` options on top (`createTestRoom` adds the
 * fake servers and clock, M24 §6.2). Internal.
 */
export async function startTestWorld(
  options: TestWorldOptions,
  extra: Omit<Partial<HeadlessGameOptions>, "headless">,
): Promise<TestWorld> {
  const game = createGame({ ...gameOptions(options), ...extra });
  await game.start();
  try {
    // M24 §5.1: tests read game.automation synchronously, so the lazy entry is loaded here.
    await game.loadAutomation();
    for (let slot = 1; slot < (options.localPlayers ?? 1); slot++) {
      game.localPlayers.join({ kind: "none" }, slot as 1 | 2 | 3);
    }
  } catch (error) {
    game.stop();
    throw error;
  }
  return new TestWorldHandle(game);
}

/** The `createGame` options of a Test World. */
function gameOptions(options: TestWorldOptions): HeadlessGameOptions {
  const { project } = options;
  const players = options.localPlayers ?? 1;
  const projectMax = project?.localPlayers?.max ?? 1;
  return {
    headless: true,
    onSystemError: "throw",
    seed: options.seed ?? 1,
    ...(project === undefined ? {} : { project }),
    ...(options.plugins === undefined ? {} : { plugins: options.plugins }),
    ...(options.levels === undefined ? {} : { levels: options.levels }),
    ...(options.level === undefined ? {} : { level: levelSource(options) }),
    ...(players > projectMax ? { localPlayers: { max: players } } : {}),
    ...(options.contentRoot === undefined ? {} : { assets: contentAssets(options) }),
  };
}

/** `level` as a Level source: a key of `levels` names that code Level. */
function levelSource(options: TestWorldOptions): LevelSource {
  const { level, levels } = options;
  if (typeof level === "string" && levels !== undefined && Object.hasOwn(levels, level)) {
    return levels[level];
  }
  return level as LevelSource;
}

/** The asset options of `contentRoot`: its manifest through the file loader. */
function contentAssets(options: TestWorldOptions): HeadlessGameOptions["assets"] {
  const root = new URL(String(options.contentRoot), options.project?.projectUrl);
  const href = root.href.endsWith("/") ? root.href : `${root.href}/`;
  return { source: httpAssetSource(href), manifest: "assets.manifest.json" };
}

/** The {@link TestWorld} of a started headless Game. */
class TestWorldHandle implements TestWorld {
  readonly game: HeadlessGame;
  readonly #input: TestInputInjector;
  readonly #capture: EventCapture;
  #disposed = false;

  constructor(game: HeadlessGame) {
    this.game = game;
    this.#input = new TestInputInjector(game);
    this.#capture = new EventCapture(game.world);
    this.#capture.start();
  }

  get world(): World {
    return this.game.world;
  }

  /** The test kit's bundle marker (M24 §2.3): `check:bundle` fails a chunk that contains it. */
  get [Symbol.toStringTag](): string {
    return ENGINE_TESTING_MARKER;
  }

  step(ticks = 1): void {
    if (!Number.isInteger(ticks) || ticks < 0) this.game.step(ticks); // TAE1104
    for (let tick = 0; tick < ticks; tick++) {
      this.game.step(1);
      this.#capture.drain();
    }
  }

  stepSeconds(seconds: number): void {
    this.step(Math.max(0, Math.floor(seconds * this.game.time.tickRate + 1e-9)));
  }

  press(action: string, options: { readonly slot?: number; readonly ticks?: number } = {}): void {
    this.#input.press(action, options.slot ?? 0, options.ticks ?? 1);
  }

  hold(action: string, slot = 0): void {
    this.#input.hold(action, slot);
  }

  release(action: string, slot = 0): void {
    this.#input.release(action, slot);
  }

  axis(name: string, x: number, y: number, slot = 0): void {
    this.#input.axis(name, x, y, slot);
  }

  player(slot = 0): EntityId {
    const id = this.game.localPlayers.character(slot);
    if (id === null) {
      throw kitErrors.testWorldLookupFailed({
        what: `Player Character of slot ${slot} (an Entity with playerInput.slot ${slot})`,
      });
    }
    return id;
  }

  entity(stableId: string): EntityId {
    const id = this.game.world.resource("stableIds").get(stableId);
    if (id === undefined || this.game.world.get(id) === undefined) {
      throw kitErrors.testWorldLookupFailed({ what: `Entity with the Stable ID "${stableId}"` });
    }
    return id;
  }

  events<K extends keyof EventTypes>(name: K): readonly EventTypes[K][] {
    return this.#capture.events(name);
  }

  clearEvents(): void {
    this.#capture.clear();
  }

  settle(options?: SettleOptions & { readonly maxTicks?: number }): Promise<SettleReport> {
    return settleTestWorld(this.game.work, () => this.step(1), options);
  }

  dispose(): Promise<void> {
    if (!this.#disposed) {
      this.#disposed = true;
      this.#capture.dispose();
      this.game.stop();
    }
    return Promise.resolve();
  }
}
