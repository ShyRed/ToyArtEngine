/**
 * Option resolution and Plugin collection for `createGame` (§8.3 steps 1-3 of
 * docs/architecture/m01-runtime-api.md): defaults per kind of Game, URL options, build flags.
 *
 * Internal module.
 *
 * @module
 */

import { type LogLevel, type Plugin, setLogLevel, type SimulationOptions } from "@toyart/core";
import { animationPlugin } from "@toyart/animation";
import { createInputPlugin } from "@toyart/input";
import { createPhysicsPlugin } from "@toyart/physics";
import type { QualityLevel, RendererPreference, RenderPlugin } from "@toyart/render";
import { createStylePlugin } from "@toyart/style";
import { devToolsAllowed, isDevBuild } from "./build_flags.ts";
import type { BrowserGameOptions, GameOptionsBase } from "./game_options.ts";
import { parseUrlOptions, type UrlOptions } from "./url_options.ts";

/** The Simulation-level options both kinds of Game resolve. */
export interface ResolvedCommon {
  readonly simulation: SimulationOptions;
  readonly log: Readonly<Record<string, LogLevel>>;
}

/** Defaults that differ between headless and browser Games. */
interface CommonDefaults {
  readonly validate: boolean;
  readonly onSystemError: "throw" | "pause";
  readonly log: Readonly<Record<string, LogLevel>>;
}

/** Values from the URL that win over the options. */
interface CommonOverrides {
  readonly seed?: number;
  readonly log?: Readonly<Record<string, LogLevel>>;
}

/** Seed, tick rate, catch-up cap, validation, error policy and log levels. */
export function resolveCommon(
  options: GameOptionsBase,
  defaults: CommonDefaults,
  overrides: CommonOverrides,
): ResolvedCommon {
  return {
    simulation: withoutUndefined({
      seed: overrides.seed ?? options.seed ?? 1,
      tickRate: options.tickRate,
      maxCatchUpTicks: options.maxCatchUpTicks,
      validate: options.validate ?? defaults.validate,
      onSystemError: options.onSystemError ?? defaults.onSystemError,
      perspective: options.perspective,
    }),
    log: { ...(options.log ?? defaults.log), ...overrides.log },
  };
}

/** Engine Plugins first (style, input, animation, physics, render, engine), then the Game's own. */
export function collectPlugins(
  options: GameOptionsBase,
  renderPlugin: RenderPlugin,
  enginePlugin: Plugin,
  devices: "browser" | "none",
): Plugin[] {
  return [
    createStylePlugin({ style: options.style ?? "diorama", overrides: options.styleOverrides }),
    createInputPlugin({ ...options.input, devices }),
    animationPlugin,
    createPhysicsPlugin(options.physics),
    renderPlugin,
    enginePlugin,
    ...(options.plugins ?? []),
  ];
}

/** Set the process-wide log level of every listed category. */
export function applyLogLevels(levels: Readonly<Record<string, LogLevel>>): void {
  for (const [category, level] of Object.entries(levels)) setLogLevel(category, level);
}

/** Everything a browser Game resolved from its options and the URL. */
export interface ResolvedBrowser {
  readonly common: ResolvedCommon;
  readonly renderer: RendererPreference;
  readonly quality: QualityLevel;
  readonly debug: boolean;
  readonly automation: boolean;
}

/** The build flags option resolution reads. Tests pass their own; Games use {@link viteBuildFlags}. */
export interface BuildFlags {
  /** Dev build: debug, validation and automation default on. */
  readonly isDevBuild: boolean;
  /** `?debug`, `?automation` and `window.__toyart` are honored (owner decision, §8.5). */
  readonly devToolsAllowed: boolean;
}

/** The flags of this build, from Vite's `import.meta.env` (see `build_flags.ts`). */
export function viteBuildFlags(): BuildFlags {
  return { isDevBuild: isDevBuild(), devToolsAllowed: devToolsAllowed() };
}

/** The page's query string, or undefined outside a browser. */
function currentSearch(): string | undefined {
  return typeof location === "undefined" ? undefined : location.search;
}

/**
 * Resolve a browser Game's options. `urlOptions: false` ignores the URL. `?debug` and `?automation`
 * count only when `flags.devToolsAllowed`; without them, debug defaults to `flags.isDevBuild` and
 * automation to debug, so a production build exposes no `window.__toyart`.
 */
export function resolveBrowserOptions(
  options: BrowserGameOptions,
  flags: BuildFlags = viteBuildFlags(),
  search: string | undefined = currentSearch(),
): ResolvedBrowser {
  const url: UrlOptions = options.urlOptions !== false && search !== undefined
    ? parseUrlOptions(search, { allowDevTools: flags.devToolsAllowed })
    : {};
  const debug = url.debug ?? options.debug ?? flags.isDevBuild;
  return {
    common: resolveCommon(options, {
      validate: flags.isDevBuild,
      onSystemError: "pause",
      log: { "*": "info" },
    }, { seed: url.seed, log: url.log }),
    renderer: url.renderer ?? options.renderer ?? "auto",
    quality: resolveQuality(options.quality ?? "auto"),
    debug,
    automation: url.automation ?? options.automation ?? debug,
  };
}

/** "auto" -> "low" on touch devices (coarse pointer), otherwise "high". */
function resolveQuality(quality: "auto" | QualityLevel): QualityLevel {
  if (quality !== "auto") return quality;
  return isTouchDevice() ? "low" : "high";
}

/** True on devices whose primary pointer is coarse (phones, tablets). */
export function isTouchDevice(): boolean {
  return typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
}

/** A copy without undefined values, so callee defaults apply. */
function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as T;
}
