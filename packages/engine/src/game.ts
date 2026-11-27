/**
 * Game handles (CORE-15, CORE-16): what `createGame` returns, browser and headless.
 *
 * @module
 */

import type {
  DebugDraw,
  EventBus,
  FrameReport,
  Logger,
  RegistryView,
  SeededRandom,
  TimeControl,
  World,
} from "@toyart/core";
import type { GameInput } from "@toyart/input";
import type { Renderer } from "@toyart/render";
import type { StyleState } from "@toyart/style";
import type { ToyArtAutomation } from "./automation.ts";
import type { LevelDefinition } from "./level.ts";

export type { GameInput } from "@toyart/input";

/** Lifecycle state of a Game. */
export type GameState = "created" | "running" | "stopped";

/** What every Game has, browser or headless. */
export interface GameBase {
  readonly world: World;
  readonly registry: RegistryView;
  /** Resource "time": read, setScale, pause, resume. */
  readonly time: TimeControl;
  /** Read input and inject Actions/Axes. */
  readonly input: GameInput;
  /** Resource "style". */
  readonly style: StyleState;
  /** world.events. */
  readonly events: EventBus;
  /** new SeededRandom(deriveSeed(seed, "game")). */
  readonly random: SeededRandom;
  /** Logger, category "game". */
  readonly log: Logger;
  /** The automation API (also installed as window.__toyart in browser Games when enabled). */
  readonly automation: ToyArtAutomation;
  readonly state: GameState;
  /** Browser: mount, create the renderer, attach devices, load options.level, start the loop. Headless: load options.level. */
  start(): Promise<void>;
  /**
   * Stop the loop, detach devices, dispose GPU resources, run Plugin disposers. Later calls throw
   * TAE9003. Called from a System (a "quit" key), the stop finishes when the running step()/advance()
   * returns: the clock is paused at once, so that Frame runs no further catch-up Ticks.
   */
  stop(): void;
  /**
   * Advance exactly `ticks` Ticks (default 1, any safe integer >= 0; TAE1104 otherwise), synchronously.
   * Runs the `input` phase once, then the Ticks, then the frame phases once with `alpha` 1; resets the
   * accumulator. Works while paused and at time scale 0 (and does not change either). Throws TAE1110
   * inside a phase. Full rule: docs/architecture/m01-runtime-api.md §3.9 "Stepping contract".
   */
  step(ticks?: number): void;
  /** One Frame with this real delta in seconds, through the accumulator (tests of catch-up and time scale). */
  advance(realDeltaSeconds: number): FrameReport;
  /** Despawn every Entity, spawn the Level's entities, run its setup. Outside phases only (TAE1110). */
  loadLevel(level: LevelDefinition): Promise<void>;
  setSystemEnabled(name: string, enabled: boolean): void;
  /**
   * The resolved System order as a text table (phase, position, System, Plugin, after/before); also
   * `simulation.describeSchedule()` and `__toyart.systems()`. It returns the text (log it yourself)
   * and has no timings.
   */
  printSystems(): string;
}
/** A Game without DOM, renderer, devices or loop. */
export interface HeadlessGame extends GameBase {
  readonly kind: "headless";
}
/** A Game in a browser page. */
export interface BrowserGame extends GameBase {
  readonly kind: "browser";
  /** The renderer: backend, canvas, stats and capture. Exists from creation; draws after start(). */
  readonly renderer: Renderer;
  /** `overlay`: the F3 debug panel is shown (setting it shows/hides it). `draw`: debug drawing. */
  readonly debug: { overlay: boolean; readonly draw: DebugDraw };
  /** Dynamic import of @toyart/editor. TAE9002 when options.editor is false. */
  openEditor(): Promise<void>;
}
/** Any Game. */
export type Game = BrowserGame | HeadlessGame;
