/**
 * @toyart/engine: the umbrella package a game imports.
 *
 * Exposes {@link createGame} and re-exports the public API of the other engine packages.
 * `@toyart/editor` is never imported statically; it is loaded with a dynamic `import()`.
 *
 * Status: stub. `createGame()` returns an object of the intended shape but does nothing yet.
 *
 * @example
 * ```ts
 * import { createGame } from "@toyart/engine";
 *
 * const game = createGame({ container: "#game", style: "diorama" });
 * await game.start();
 * ```
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";
import { coreInfo } from "@toyart/core";
import { renderInfo } from "@toyart/render";
import { styleInfo } from "@toyart/style";
import { physicsInfo } from "@toyart/physics";
import { inputInfo } from "@toyart/input";
import { audioInfo } from "@toyart/audio";
import { animationInfo } from "@toyart/animation";
import { assetsInfo } from "@toyart/assets";
import { procgenInfo } from "@toyart/procgen";
import { worldInfo } from "@toyart/world";
import { netInfo } from "@toyart/net";
import { uiInfo } from "@toyart/ui";

export type { PackageInfo };
export {
  animationInfo,
  assetsInfo,
  audioInfo,
  coreInfo,
  inputInfo,
  netInfo,
  physicsInfo,
  procgenInfo,
  renderInfo,
  styleInfo,
  uiInfo,
  worldInfo,
};

/** Placeholder describing this package until real features land. */
export const engineInfo: PackageInfo = {
  name: "@toyart/engine",
  version: "0.0.0",
  dependsOn: [
    coreInfo.name,
    renderInfo.name,
    styleInfo.name,
    physicsInfo.name,
    inputInfo.name,
    audioInfo.name,
    animationInfo.name,
    assetsInfo.name,
    procgenInfo.name,
    worldInfo.name,
    netInfo.name,
    uiInfo.name,
  ],
};

/** Name of a shipped art-style preset (see `docs/art-style/`). */
export type StylePresetName = "diorama" | "storybook";

/** Camera/gameplay mode. 2.5D modes use the 3D world with axis locks. */
export type GameMode = "3d" | "top-down" | "side-scroller";

/** Options for {@link createGame}. Every field except `container` is optional. */
export interface GameOptions {
  /** Element (or CSS selector) the canvas and the HTML UI overlay are mounted into. */
  container: HTMLElement | string;
  /** Art-style preset to start from. Default: `"diorama"`. */
  style?: StylePresetName;
  /** Camera/gameplay mode. Default: `"3d"`. */
  mode?: GameMode;
  /**
   * URL of the ToyArtEngine server (always present, even in single-player). Default: same origin.
   */
  serverUrl?: string;
  /** Asset id of the level or world to load first. */
  startLevel?: string;
  /**
   * Whether the in-game editor can be opened with F1. Intended default: `true` in dev builds only
   * (stub default: `false`).
   */
  editor?: boolean;
  /** Rendering quality preset. Default: `"auto"` (`"low"` on mobile). */
  quality?: "auto" | "low" | "medium" | "high";
}

/** Lifecycle state of a {@link Game}. */
export type GameState = "created" | "running" | "stopped";

/** Handle returned by {@link createGame}. */
export interface Game {
  /** The options the game was created with, after defaults were applied. */
  readonly options: Readonly<Required<Omit<GameOptions, "startLevel">>> & {
    readonly startLevel?: string;
  };
  /** Current lifecycle state. */
  readonly state: GameState;
  /** Connect to the server, load the start level and begin the app loop. Stub: only sets state. */
  start(): Promise<void>;
  /** Stop the app loop and release resources. Stub: only sets state. */
  stop(): void;
  /** Lazily load and open the in-game editor. Throws when `options.editor` is false. */
  openEditor(): Promise<void>;
}

/**
 * Create a game. Stub: applies defaults and returns a {@link Game} handle without
 * starting any engine systems. Real wiring arrives in milestone M01.
 */
export function createGame(options: GameOptions): Game {
  const resolved: Game["options"] = {
    container: options.container,
    style: options.style ?? "diorama",
    mode: options.mode ?? "3d",
    serverUrl: options.serverUrl ?? "",
    startLevel: options.startLevel,
    editor: options.editor ?? false,
    quality: options.quality ?? "auto",
  };
  let state: GameState = "created";

  return {
    options: resolved,
    get state() {
      return state;
    },
    start() {
      state = "running";
      return Promise.resolve();
    },
    stop() {
      state = "stopped";
    },
    async openEditor() {
      if (!resolved.editor) {
        throw new Error("The editor is disabled for this game (GameOptions.editor is false).");
      }
      // Dynamic import keeps the editor out of the main bundle.
      const { editorInfo } = await import("@toyart/editor");
      console.info(`${editorInfo.name} loaded (stub).`);
    },
  };
}
