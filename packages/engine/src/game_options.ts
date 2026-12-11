/**
 * Options of `createGame` (CORE-15, CORE-16).
 *
 * @module
 */

import type { LogLevel, Perspective, Plugin, Seed, SystemErrorPolicy } from "@toyart/core";
import type { GamepadLike, InputOptions } from "@toyart/input";
import type { PhysicsOptions } from "@toyart/physics";
import type { Generator } from "@toyart/procgen";
import type { QualityLevel, RendererPreference } from "@toyart/render";
import type { StyleOverride, StylePalette, StylePreset, StyleSpec } from "@toyart/style";
import type { AssetOptions } from "@toyart/assets";
import type { AudioOptions } from "@toyart/audio";
import type {
  FloatingOriginOptions,
  LevelDefinition,
  LevelScript,
  LevelSource,
} from "@toyart/world";
import type { UiOptions } from "@toyart/ui";
import type { ProjectDefinition } from "./project.ts";
import type { SettingsStorage } from "./settings/settings_store.ts";
import type { EditorPolicy } from "./editor/editor_policy.ts";
import type { RealtimeClientOptions, WebSocketFactory } from "@toyart/net";
import type { MultiplayerOptions } from "./net/realtime_options.ts";
import type { LocalPlayersOptions } from "./local_coop/local_players_options.ts";
import type { FrameRateCap } from "./frame_rate/frame_rate_cap.ts";
import type { TargetAssistOptions } from "./touch/target_assist.ts";

/** Where Local Settings live (M05 §13.2). */
export interface SettingsOptions {
  /** Default: "local" in browser Games, "memory" headless. */
  readonly storage?: "local" | "memory" | SettingsStorage;
  /** Storage key. Default "toyart.<project.name or 'game'>.settings". */
  readonly key?: string;
}

/** Accounts on the Game server (M06 §13.2): session restore and the settings mirror. */
export interface AccountOptions {
  /** Create the net client. Default: true for browser Games, false for headless Games. */
  readonly enabled?: boolean;
  /** Restore the session through the refresh cookie in start(). Default true. */
  readonly restore?: boolean;
  /** Mirror the settings document to the Account. Default true. */
  readonly syncSettings?: boolean;
  /** Longest wait in start() for restore + Account settings. Default 1500 (TUNED). */
  readonly restoreTimeoutMs?: number;
}

/** Options shared by browser and headless Games. */
export interface GameOptionsBase {
  /** Your Plugins. Engine Plugins are always registered first, then the project's Plugins. */
  readonly plugins?: readonly Plugin[];
  /** The app's Project Definition (M04 §11.1): Plugins, Level Scripts, input, start Level and content location. */
  readonly project?: ProjectDefinition;
  /** Level loaded by start(): code Level, Level document or Asset ID. Wins over project.startLevel; setting both `level` and `startLevel` is TAE9011. */
  readonly level?: LevelSource;
  /** Code Levels by name (levelPortal.level may name them). */
  readonly levels?: Readonly<Record<string, LevelDefinition>>;
  /** Level Scripts by name (Level documents' "script"); appended after project.levelScripts. */
  readonly levelScripts?: Readonly<Record<string, LevelScript>>;
  /** Asset registry options (manifest, source, budgets); fields given here win over the project's defaults. */
  readonly assets?: AssetOptions;
  /** Game Seed. Default 1, so runs are reproducible unless you choose otherwise. `?seed=` overrides in browsers. */
  readonly seed?: Seed;
  /** Default 60. */
  readonly tickRate?: number;
  /** Default 5. */
  readonly maxCatchUpTicks?: number;
  /** Default "full3d". Also settable per Level (LevelDefinition.perspective). Core's type; an unknown value throws TAE1112. */
  readonly perspective?: Perspective;
  /** Rapier options (gravity, layers, ignored pairs, camera blocking layers, event cap, solver iterations). */
  readonly physics?: PhysicsOptions;
  /**
   * Floating Origin Recenters (M13 §6.2): `threshold` (m, default 1000, > 0 and at least half the
   * tile) and `tile` (m, default 1024, a positive multiple of 64). Invalid values throw TAE9024.
   */
  readonly floatingOrigin?: FloatingOriginOptions;
  /** Default "diorama". A preset id, a full preset, or { blend, overrides } (STY-04). */
  readonly style?: StyleSpec;
  /** M01; applied after the spec's own overrides. */
  readonly styleOverrides?: readonly StyleOverride[];
  /** Extra Style Presets usable in blends by id. */
  readonly stylePresets?: readonly StylePreset[];
  /** Extra named palettes ("myGame/night"). */
  readonly palettes?: Readonly<Record<string, StylePalette>>;
  /** Named Style Layers for Style Zones and style.push(id). */
  readonly styleLayers?: Readonly<Record<string, StyleOverride>>;
  /** Extra Cosmetic Generators for the "generators" Resource. */
  readonly generators?: readonly Generator[];
  /**
   * Worker factory for Games with their own Generators (M11 §7): `() => new Worker(new
   * URL("./generation_worker.ts", import.meta.url), { type: "module" })`, where that module calls
   * `serveGenerationWorker({ generators })` from `@toyart/procgen/worker`.
   */
  readonly generationWorker?: () => Worker;
  /**
   * Generation Pool size override; 0 runs generation inline (the headless default). A browser
   * Game without it sizes the pool from the Capability Report's cores and device memory
   * (`generationPoolSize`, M23 §9.2).
   */
  readonly generationWorkers?: number;
  /**
   * Audio (M14 §16.1): voice cap, ducking rules, Mix Snapshots, Game SFX Presets (appended after
   * `project.sfxPresets`), the worklet switch and the lifecycle test seam. Default `{}` in browser
   * Games; `false` turns audio off (`game.audio.state` "unavailable"). Headless Games ignore it:
   * their audio is always unavailable.
   */
  readonly audio?: AudioOptions | false;
  /** Actions, Axes and Bindings; merged over project.input per Action/Axis name (options win). */
  readonly input?: InputOptions;
  /** Default: "throw" headless, "pause" in browsers. */
  readonly onSystemError?: SystemErrorPolicy;
  /**
   * Schema validation of spawn/add/emit. Default: true headless and in dev builds, false in production builds.
   * A dev build is one where `import.meta.env?.DEV !== false` (Vite sets it; outside Vite it counts as dev).
   */
  readonly validate?: boolean;
  /** Initial log levels, e.g. { "*": "info", render: "debug" }. Default { "*": "info" } (headless: { "*": "warn" }). */
  readonly log?: Readonly<Record<string, LogLevel>>;
  /** UI options (M05 §16.1): locales, String Tables, Glyph Set, loading screen; merged over project.ui per field. */
  readonly ui?: UiOptions;
  /** Local Settings storage (M05 §13.2). */
  readonly settings?: SettingsOptions;
  /** Game server origin (since M01, live since M06). Default: same origin. */
  readonly serverUrl?: string;
  /** Accounts on the Game server (M06): session restore and the settings mirror. */
  readonly account?: AccountOptions;
  /**
   * Realtime multiplayer (M09 §11.1): Rooms, replication, connection Screens. Merged over
   * `project.multiplayer` key by key (these win). Default mode: "auto" in browser Games (start once
   * the Game server answered), "off" headless.
   */
  readonly multiplayer?: MultiplayerOptions;
  /**
   * Local co-op (M20 §12.1): `max` Local Players (1–4; default 1 turns it off and loads nothing),
   * drop-in `joining`, `keyboardSplit`, the `deviceLost` policy, the Player Character `prefab`,
   * off-screen `arrows` and Player `badges`. Merged over `project.localPlayers` field by field
   * (these win); invalid values throw TAE9030. With `max > 1`, start() awaits the lazy co-op
   * runtime before the first Frame.
   */
  readonly localPlayers?: LocalPlayersOptions;
  /**
   * Target Assist (INP-16, M18 §12.6): sticky aim and auto-face. Default: sticky aim on (48 px,
   * slowdown 0.5), auto-face within 6 m with no Actions. Invalid values throw TAE9048.
   */
  readonly targetAssist?: TargetAssistOptions;
}

/** Options of a browser Game. */
export interface BrowserGameOptions extends GameOptionsBase {
  readonly headless?: false;
  /** Element or CSS selector for the canvas and the Overlay. TAE9001 if not found. */
  readonly container: HTMLElement | string;
  /** Default "auto". `?renderer=` overrides. */
  readonly renderer?: RendererPreference;
  /**
   * M01; "auto" = the start pick from the Capability Report, then Adaptive Quality. Since M21
   * `"ultra"` is accepted too (never picked by "auto").
   */
  readonly quality?: "auto" | QualityLevel;
  /**
   * Debug overlay (F3) and debug drawing. Default: dev builds (Vite import.meta.env.DEV).
   * `?debug=1|0` overrides only in dev builds or builds with VITE_TOYART_AUTOMATION=true (§8.5).
   */
  readonly debug?: boolean;
  /**
   * Install window.__toyart. Default: `debug`. `?automation=1` forces it on only in dev builds or
   * builds with VITE_TOYART_AUTOMATION=true (§8.5); production builds ignore it.
   */
  readonly automation?: boolean;
  /** Read ?renderer ?seed ?log ?debug ?automation. Default true. */
  readonly urlOptions?: boolean;
  /** Asset ID of the first Level (live since M04). TAE9011 when `level` is also set. Default: project.startLevel. */
  readonly startLevel?: string;
  /**
   * Who may open the in-game editor (F1). "dev" (default): dev builds and automation builds only.
   * "ship": also production builds made with `toyartVite({ editor: true })`; entering Edit Mode then
   * needs the `editor` or `admin` role on the signed-in Account (EDT-14). false: never.
   * `true` is accepted as "dev" (M01 compatibility).
   */
  readonly editor?: EditorPolicy | boolean;
  /**
   * Platform services (CORE-17, M18 §6): `autoPause` holds Ticks while the page is hidden in
   * offline Games (default true); `orientation` is locked on fullscreen entry (default "any").
   */
  readonly platform?: {
    readonly autoPause?: boolean;
    readonly orientation?: "any" | "landscape" | "portrait";
  };
  /**
   * Frame Rate Cap (REN-31, M18 §7). Default "auto"; the Player's `graphics.frameRateCap` setting
   * wins once the Player chose one. Invalid values throw TAE9047.
   */
  readonly frameRateCap?: FrameRateCap;
}

/**
 * The realtime client options a headless Game's tests may set (M24 §6.2): `now` and `wallClock`
 * (also the access token's expiry clock), `timers`, and the simulated link (`simulation`,
 * `simulationSeed`).
 */
export type RealtimeClientSeams = Pick<
  RealtimeClientOptions,
  "now" | "wallClock" | "timers" | "simulation" | "simulationSeed"
>;

/** Options of a headless Game. */
export interface HeadlessGameOptions extends GameOptionsBase {
  /** No DOM, renderer, devices or animation frame: deno test, workers, tools and AI agents. */
  readonly headless: true;
  /**
   * Net client options of a headless Game with `account: { enabled: true }`: `fetch` (tests pass
   * the fake server's) and, with `multiplayer.mode` "auto", the realtime `webSocket` factory
   * (default: the global WebSocket; M09 §11.1). `realtime` is a test seam (M24 §6.2): the realtime
   * client's clocks, timers and simulated link, which `createTestRoom` drives from one fake clock.
   */
  readonly net?: {
    readonly fetch?: typeof fetch;
    readonly webSocket?: WebSocketFactory;
    readonly realtime?: RealtimeClientSeams;
  };
  /**
   * Device sources of a headless Game (M20 §12.1, a test seam): `getGamepads` stands in for
   * `navigator.getGamepads`. Only gamepad adapters attach (slot 0's, and with `localPlayers.max >
   * 1` the Local Player driver's); headless Games never read a keyboard, mouse or touch.
   */
  readonly devices?: { readonly getGamepads?: () => readonly (GamepadLike | null)[] };
}
