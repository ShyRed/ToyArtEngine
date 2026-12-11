/**
 * Option resolution and Plugin collection for `createGame` (§8.3 steps 1-3 of
 * docs/architecture/m01-runtime-api.md): defaults per kind of Game, URL options, build flags, and
 * the Project Definition (M04 §11.1, §14.1): its Plugins, Level Scripts, input and start Level.
 *
 * Internal module.
 *
 * @module
 */

import {
  getLogger,
  type LogLevel,
  type Plugin,
  setLogLevel,
  type SimulationOptions,
} from "@toyart/core";
import { animationPlugin } from "@toyart/animation";
import { type AudioOptions, createAudioPlugin } from "@toyart/audio";
import {
  type AssetOptions,
  type AssetSource,
  createAssetsPlugin,
  httpAssetSource,
} from "@toyart/assets";
import { createInputPlugin, type InputOptions } from "@toyart/input";
import { netSchemaPlugin } from "@toyart/net";
import { createPhysicsPlugin } from "@toyart/physics";
import {
  createProcgenPlugin,
  type GenerationPoolCapabilities,
  generationPoolSize,
  type ProcgenPluginOptions,
} from "@toyart/procgen";
import type { QualityLevel, RendererPreference, RenderPlugin } from "@toyart/render";
import { createStylePlugin, type StyleSpec } from "@toyart/style";
import { createUiPlugin, type UiDocument, type UiOptions } from "@toyart/ui";
import type { LevelScript, LevelSource } from "@toyart/world";
import { engineErrors } from "./engine_errors.ts";
import { devToolsAllowed, isDevBuild, viteBaseUrl } from "./build_flags.ts";
import { projectContentUrl } from "./project.ts";
import type { BrowserGameOptions, GameOptionsBase } from "./game_options.ts";
import { parseUrlOptions, type UrlOptions } from "./url_options.ts";
import { detectCapabilities, type PlatformEnvironment } from "./platform/platform_service.ts";
import { pickStartQuality, predictBackend } from "./quality/start_quality.ts";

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

/**
 * Engine Plugins first (style, procgen, input, assets, animation, physics, audio, render, world,
 * ui, engine), then the project's Plugins, then `options.plugins` (M04 §14.1, M05 §16.1). Browser Games
 * pass `uiDocument` (the container's document): the ui runtime then creates elements from it from
 * createGame on and attaches the Overlay in start(), never on a fake root.
 */
export function collectPlugins(
  options: GameOptionsBase,
  renderPlugin: RenderPlugin,
  worldPlugin: Plugin,
  enginePlugin: Plugin,
  devices: "browser" | "none",
  uiDocument: UiDocument | null = null,
): Plugin[] {
  return [
    createStylePlugin({
      style: options.style ?? "diorama",
      overrides: options.styleOverrides,
      presets: options.stylePresets,
      palettes: options.palettes,
      layers: options.styleLayers,
    }),
    createProcgenPlugin(resolveProcgenOptions(options, devices)),
    createInputPlugin({ ...resolveInputOptions(options), devices }),
    createAssetsPlugin(
      resolveAssetOptions(options, devices === "browser" ? "browser" : "headless"),
    ),
    animationPlugin,
    createPhysicsPlugin(options.physics),
    // M14 §16.1: after physics (its glue reads contactImpact), before render (which ignores it).
    createAudioPlugin(resolveGameAudioOptions(options), { headless: devices === "none" }),
    renderPlugin,
    worldPlugin,
    // M10 §5.1: `networked` and `editPlaced` exist in every Game, so Level documents validate offline.
    netSchemaPlugin,
    devices === "browser"
      ? createUiPlugin(resolveUiOptions(options), { document: uiDocument })
      : createUiPlugin(resolveUiOptions(options)),
    enginePlugin,
    ...(options.project?.plugins ?? []),
    ...(options.plugins ?? []),
  ];
}

/**
 * The audio options of a Game (M14 §16.1, M15 §11.1): `options.audio` (default `{}`; `false` turns
 * audio off) with the Project Definition's `sfxPresets`, `musicStyles`, `musicInstruments` and
 * `musicScores` placed before the ones of `options.audio`, so a Game option of the same name wins.
 */
export function resolveGameAudioOptions(options: GameOptionsBase): AudioOptions | false {
  if (options.audio === false) return false;
  const audio = options.audio ?? {};
  const project = options.project;
  if (project === undefined) return audio;
  const resolved: { -readonly [K in keyof AudioOptions]: AudioOptions[K] } = { ...audio };
  if (project.sfxPresets?.length) {
    resolved.sfxPresets = [...project.sfxPresets, ...(audio.sfxPresets ?? [])];
  }
  if (project.musicStyles?.length) {
    resolved.musicStyles = [...project.musicStyles, ...(audio.musicStyles ?? [])];
  }
  if (project.musicInstruments?.length) {
    resolved.musicInstruments = [...project.musicInstruments, ...(audio.musicInstruments ?? [])];
  }
  if (project.musicScores?.length) {
    resolved.musicScores = [...project.musicScores, ...(audio.musicScores ?? [])];
  }
  return resolved;
}

/**
 * The procgen Plugin options of a Game (M11 §12.1): its Generators, worker factory and pool size;
 * headless Games (`devices` "none") run generation inline unless `generationWorkers` says otherwise.
 * A browser Game without `generationWorkers` sizes its pool from the synchronous part of the
 * Capability Report (cores and device memory; M23 §9.2), read here because the procgen Plugin is
 * created before `game.platform`; `capabilities` is a test seam.
 */
export function resolveProcgenOptions(
  options: GameOptionsBase,
  devices: "browser" | "none",
  capabilities?: GenerationPoolCapabilities,
): ProcgenPluginOptions {
  const workers = options.generationWorkers ?? (devices === "none" ? 0 : generationPoolSize(
    capabilities ?? detectCapabilities(globalThis as unknown as PlatformEnvironment),
  ));
  return {
    ...(options.generators === undefined ? {} : { generators: options.generators }),
    ...(options.generationWorker === undefined
      ? {}
      : { generationWorker: options.generationWorker }),
    ...(workers === undefined ? {} : { generationWorkers: workers }),
  };
}

/**
 * The input options of a Game: `options.input` merged over `project.input` per Action and Axis
 * name (options win); scalar fields (deadzone, touchControls, ...) from options win when set.
 * Without a project input the options are returned unchanged (and vice versa), so a Game that
 * passes the same input directly or through its project resolves to equal options (TAE3006).
 */
export function resolveInputOptions(options: GameOptionsBase): InputOptions | undefined {
  const base = options.project?.input;
  const over = options.input;
  if (base === undefined) return over;
  if (over === undefined) return base;
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(over)) {
    if (value !== undefined && key !== "actions" && key !== "axes") merged[key] = value;
  }
  if (base.actions !== undefined || over.actions !== undefined) {
    merged.actions = { ...base.actions, ...over.actions };
  }
  if (base.axes !== undefined || over.axes !== undefined) {
    merged.axes = { ...base.axes, ...over.axes };
  }
  return merged as InputOptions;
}

/** The ui options of a Game: `options.ui` over `project.ui` per field (M05 §16.1). */
export function resolveUiOptions(options: GameOptionsBase): UiOptions {
  const merged: Record<string, unknown> = { ...options.project?.ui };
  for (const [key, value] of Object.entries(options.ui ?? {})) {
    if (value !== undefined) merged[key] = value;
  }
  return merged as UiOptions;
}

/**
 * The Level Scripts registered at creation, in order: the project's, then `options.levelScripts`
 * (a duplicate name throws TAE7303 when the `levelScripts` Resource is created). `projectScripts`
 * replaces the project's (the hot-replaceable forwarders of M08 §18).
 */
export function resolveLevelScripts(
  options: GameOptionsBase,
  projectScripts: Readonly<Record<string, LevelScript>> | undefined = options.project?.levelScripts,
): readonly Readonly<Record<string, LevelScript>>[] {
  const groups: Readonly<Record<string, LevelScript>>[] = [];
  if (projectScripts !== undefined) groups.push(projectScripts);
  if (options.levelScripts !== undefined) groups.push(options.levelScripts);
  return groups;
}

/** Default content URL of a project relative to Vite's BASE_URL (the content plugin's base). */
const DEFAULT_CONTENT_URL = "content/";

/**
 * The registry options of a Game (M04 §14.1): the project's registry options (budgets,
 * verifyHashes) with `options.assets` fields winning. With a project, the manifest defaults to
 * `"assets.manifest.json"` and the source to `httpAssetSource(baseUrl + contentUrl)` in browsers or
 * `httpAssetSource(projectContentUrl(project).href)` headless (Deno's fetch reads `file:` URLs).
 * Without a project a browser Game's source is `baseUrl + "content/"` and a headless Game has none;
 * without `project` and `assets` the registry stays empty (M03 behaviour).
 */
export function resolveAssetOptions(
  options: GameOptionsBase,
  kind: "browser" | "headless" = "headless",
  baseUrl: string = viteBaseUrl(),
): AssetOptions {
  const project = options.project;
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  let source: AssetSource | undefined;
  if (kind === "browser") {
    source = httpAssetSource(`${base}${project?.contentUrl ?? DEFAULT_CONTENT_URL}`);
  } else if (project !== undefined) {
    source = httpAssetSource(projectContentUrl(project).href);
  }
  return withoutUndefined({
    manifest: project === undefined ? undefined : PROJECT_MANIFEST,
    source,
    ...withoutUndefined({ ...project?.assets }),
    ...withoutUndefined({ ...options.assets }),
  });
}

/** The manifest file of a project's content folder. */
const PROJECT_MANIFEST = "assets.manifest.json";

/**
 * The Level start() loads: `options.level` › `options.startLevel` › `project.startLevel`.
 * `level` and `startLevel` both set throw TAE9011.
 */
export function resolveStartLevel(
  options: GameOptionsBase & { readonly startLevel?: string },
): LevelSource | undefined {
  if (options.level !== undefined && options.startLevel !== undefined) {
    const level = typeof options.level === "string"
      ? `"${options.level}"`
      : `Level "${"name" in options.level ? options.level.name : "?"}"`;
    throw engineErrors.levelAndStartLevel({ level, startLevel: options.startLevel });
  }
  return options.level ?? options.startLevel ?? options.project?.startLevel;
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
  /** The Quality option (or `?quality`) was "auto": the step-down monitor runs (M03 §8.7). */
  readonly autoQuality: boolean;
  /** The page URL carried a valid `?quality=`, which wins over the stored Player choice (M05 §13.2). */
  readonly qualityFromUrl: boolean;
  /** `?style` when present and valid (M03 §12.2): replaces options.style, keeps styleOverrides. */
  readonly style?: StyleSpec;
  readonly debug: boolean;
  readonly automation: boolean;
  /** `?profile` (M18 §5.2): start with profiling on ("marks": with User Timing marks). */
  readonly profile: boolean | "marks";
  /** False with `?luminanceGuard=0` (M18 §13.7, dev and automation builds): no guard readback. */
  readonly luminanceGuard: boolean;
  /** `?frozen=<s>` (M21 §16, dev and automation builds): render time frozen from the start, or null. */
  readonly frozen: number | null;
  /** False with `?nocache=1` (M21 §11.3): the Generation Cache is off for the session. */
  readonly generationCache?: boolean;
  /** `?locale=<locale>` (M22 §19.2): the locale requested at start, or null. */
  readonly locale?: string | null;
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
  const quality = url.quality ?? options.quality ?? "auto";
  const rawStyle = search === undefined ? null : new URLSearchParams(search).get("style");
  const style = url.style !== undefined && knownStyleIds(url.style, options, rawStyle ?? "")
    ? url.style
    : undefined;
  return {
    common: resolveCommon(options, {
      validate: flags.isDevBuild,
      onSystemError: "pause",
      log: { "*": "info" },
    }, { seed: url.seed, log: url.log }),
    renderer: url.renderer ?? options.renderer ?? "auto",
    quality: resolveQuality(quality, url.renderer ?? options.renderer ?? "auto"),
    autoQuality: quality === "auto",
    qualityFromUrl: url.quality !== undefined,
    ...(style === undefined ? {} : { style }),
    debug,
    automation: url.automation ?? options.automation ?? debug,
    profile: url.profile ?? false,
    luminanceGuard: url.luminanceGuard ?? true,
    frozen: url.frozen ?? null,
    generationCache: url.nocache !== true,
    locale: url.locale ?? null,
  };
}

const log = getLogger("engine");

/**
 * True when every Style Preset id `?style` names is shipped or in options.stylePresets; otherwise
 * logs TAE9004 and returns false, so the URL value is ignored (M03 §12.2).
 */
function knownStyleIds(spec: StyleSpec, options: GameOptionsBase, raw: string): boolean {
  const known = new Set<string>(["diorama", "storybook"]);
  for (const preset of options.stylePresets ?? []) known.add(preset.id);
  const ids = typeof spec === "string" ? [spec] : "blend" in spec ? Object.keys(spec.blend) : [];
  const unknown = ids.filter((id) => !known.has(id));
  if (unknown.length === 0) return true;
  const names = unknown.map((id) => `"${id}"`).join(", ");
  log.warn(engineErrors.invalidUrlOption({
    option: "style",
    value: raw,
    reason: `unknown Style Preset ${names} (known: ${[...known].join(", ")})`,
  }));
  return false;
}

/**
 * "auto" -> the start pick of M18 §8.3 from the page's capabilities and the predicted backend
 * (start() corrects it once the renderer's backend is known).
 */
function resolveQuality(
  quality: "auto" | QualityLevel,
  renderer: RendererPreference,
): QualityLevel {
  if (quality !== "auto") return quality;
  const capabilities = detectCapabilities(globalThis as unknown as PlatformEnvironment);
  return pickStartQuality({ ...capabilities, backend: predictBackend(renderer) });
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

/**
 * The document a browser Game's UI creates elements in, known at createGame (M05 §16.1): the
 * container's `ownerDocument`, or the page's document for a selector (resolved in start(), where a
 * missing container still throws TAE9001); null outside a browser.
 */
export function containerDocument(container: HTMLElement | string): UiDocument | null {
  if (typeof container !== "string") return container.ownerDocument as unknown as UiDocument;
  return typeof document === "undefined" ? null : document as unknown as UiDocument;
}
