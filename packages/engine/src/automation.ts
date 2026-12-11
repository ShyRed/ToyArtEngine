/**
 * The automation API (DEV-17): `game.automation` and, in browser Games with automation on,
 * `window.__toyart`. Everything that crosses it is JSON.
 *
 * Gating (owner decision, §8.5): `window.__toyart` and the `?debug`/`?automation` URL options are
 * honored only in dev builds (`import.meta.env.DEV`) or when the build sets
 * `VITE_TOYART_AUTOMATION=true` (the e2e build does). Production builds ignore them by default.
 *
 * @module
 */

import type { GenerationLoadReport } from "./generation/load_report.ts";
import { type PageLoadReport, pageLoadReport } from "./automation/page_load_report.ts";
import {
  type ComponentName,
  coreErrors,
  createData,
  type DeepPartial,
  type Entity,
  type EntityId,
  type Fields,
  type FieldsData,
  isToyArtError,
  type LogLevel,
  type LogRecord,
  mergeData,
  setLogLevel,
  validateData,
  type World,
} from "@toyart/core";
import type { ActionName, AxisName, AxisValue, InjectOptions, InputRecording } from "@toyart/input";
import type { CollisionLayer } from "@toyart/physics";
// Automation raises render's TAE2002 for headless Games, which have no renderer to raise it.
import {
  type CapturedPixels,
  type CaptureOptions,
  encodePng,
  type Renderer,
  renderErrors,
} from "@toyart/render";
import { createStyleAutomation, type StyleAutomation } from "./automation_style.ts";
import { createWorldAutomation, type WorldAutomation } from "./automation_world.ts";
import { createUiAutomation, type UiAutomation } from "./automation_ui.ts";
import { createNetAutomation, type NetAutomation } from "./automation_net.ts";
import {
  createRoomAutomation,
  type RoomAutomationMember,
  type RoomAutomationState,
  roomAutomationState,
} from "./automation_room.ts";
import {
  createEditorAutomation,
  type EditorAutomationMember,
  type EditorAutomationState,
  editorAutomationState,
} from "./automation_editor.ts";
import {
  createGenerationAutomation,
  type GenerationAutomationMember,
} from "./automation_generation.ts";
import { createCriticalAutomation, type CriticalAutomationMember } from "./automation_critical.ts";
import {
  createOpenWorldAutomation,
  type OpenWorldAutomationMember,
} from "./automation_open_world.ts";
import { type AudioAutomationMember, createAudioAutomation } from "./audio/automation_audio.ts";
import {
  createLocalPlayersAutomation,
  type LocalPlayersAutomationMember,
} from "./local_coop/automation_local.ts";
import { createPerfAutomation, type PerfAutomationMember, withMeanMs } from "./automation_perf.ts";
import { createWorkAutomation, type WorkAutomationMember } from "./automation_work.ts";
import type { EditorControlInternal } from "./editor/editor_control.ts";
import { engineErrors } from "./engine_errors.ts";
import type { GameBase, GameState } from "./game.ts";
import type { LogBook } from "./log_book.ts";
import type { LevelDefinition } from "@toyart/world";

/** A JSON snapshot of the Game's state. */
export interface AutomationState {
  /** start() finished. */
  readonly ready: boolean;
  readonly state: GameState;
  readonly paused: boolean;
  readonly tick: number;
  readonly frame: number;
  readonly timeScale: number;
  readonly backend: "webgpu" | "webgl2" | "none";
  readonly entityCount: number;
  readonly fps: number;
  /** The in-game editor (M08 §3.3): policy and build allow it, Edit Mode or not, chunk loaded. */
  readonly editor: EditorAutomationState;
  /** The Game's Room and realtime connection (M09 §11.6): `__toyart.room.state()`. */
  readonly room: RoomAutomationState;
  /** ms from navigation start to the first playable Frame (M18 §5.2); null until measured. */
  readonly firstPlayableMs: number | null;
}
/** A capture as a data URL plus pixel statistics. */
export interface CaptureResult {
  /** "data:image/png;base64,..." */
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
  /** From the raw pixels. distinctColors counts 5-bit-per-channel colors, capped at 4096. */
  readonly stats: {
    readonly meanLuma: number;
    readonly lumaStdDev: number;
    readonly distinctColors: number;
  };
}
/**
 * The automation API. Entity ids are plain numbers; every result is a copy. The M03 additions
 * (style, quality, renderInfo, capturePixels, frameTimes, screenRect) live in automation_style.ts.
 */
export interface ToyArtAutomation
  extends
    StyleAutomation,
    WorldAutomation,
    UiAutomation,
    NetAutomation,
    RoomAutomationMember,
    EditorAutomationMember,
    GenerationAutomationMember,
    CriticalAutomationMember,
    OpenWorldAutomationMember,
    AudioAutomationMember,
    LocalPlayersAutomationMember,
    PerfAutomationMember,
    WorkAutomationMember {
  /** API version; bumps on breaking changes. */
  readonly version: 1;
  /** A JSON snapshot: ready, lifecycle state, paused, Tick, Frame, time scale, backend, Entity count, fps. */
  state(): AutomationState;
  /** game.time.pause(): no Ticks accumulate; Frames (input, rendering) keep running; step() still works. */
  pause(): void;
  /** game.time.resume(). */
  resume(): void;
  /** game.time.setScale(). TAE1106 outside 0..4. */
  setTimeScale(scale: number): void;
  /**
   * game.step(ticks): exactly `ticks` Ticks (default 1), synchronously, also while paused; then the
   * frame phases once with `alpha` 1. Returns the state afterwards. Full rule:
   * docs/architecture/m01-runtime-api.md §3.9 "Stepping contract".
   */
  step(ticks?: number): AutomationState;
  /** Ids of matching Entities in ascending id (spawn) order. Unknown Component names throw TAE1001. */
  find(
    filter?: {
      readonly with?: readonly string[];
      readonly without?: readonly string[];
      readonly name?: string;
    },
  ): number[];
  /** JSON copy of one Component, or null if the Entity lacks it. An id that is not alive throws TAE9005. */
  get(entity: number, component: string): unknown;
  /** JSON copy of the whole Entity (`id` plus every Component), or null if the id is not alive. */
  entity(entity: number): Record<string, unknown> | null;
  /** Deep-merge `patch` into a Component (adds it if missing); validated (TAE1003). Applied immediately (outside phases). */
  set(entity: number, component: string, patch: Record<string, unknown>): void;
  /** Same signatures as game.input (names checked at runtime: TAE3001). */
  readonly input: {
    press(action: ActionName, options?: InjectOptions): void;
    release(action: ActionName): void;
    setAxis<K extends AxisName>(axis: K, value: AxisValue<K>, options?: InjectOptions): void;
    clear(): void;
    /** game.input.startRecording(meta). */
    startRecording(meta?: Record<string, unknown>): void;
    /** game.input.stopRecording(): the recording as JSON. */
    stopRecording(): InputRecording;
    /** game.input.replay(recording). */
    replay(recording: InputRecording): void;
    /** game.input.replaying. */
    replaying(): boolean;
  };
  /** game.stateHash(); `components` restricts it (unknown names: TAE1001). */
  stateHash(components?: string[]): number;
  /** physics.raycast with JSON in and out (World Positions); unknown layers: TAE6101. */
  raycast(
    origin: [number, number, number],
    direction: [number, number, number],
    maxDistance: number,
    layers?: string[],
  ): {
    entity: number;
    distance: number;
    point: [number, number, number];
    normal: [number, number, number];
  } | null;
  /** Sets physics.debugView when `on` is given; returns the current value. */
  physicsDebug(on?: boolean): boolean;
  readonly haptics: {
    /** haptics.lastPlay (tests of "rumble on landing"); `slot` is the `{ slot }` option or null (M20 §6). */
    lastPlay(): { effect: string; tick: number; slot: number | null } | null;
  };
  /**
   * `pixels = await renderer.capturePixels(options)`, stats from `pixels`, then `encodePng(pixels)`
   * as a data URL: one render, the same path as `renderer.capture()`. Headless or not ready: rejects
   * with TAE2002.
   */
  capture(options?: CaptureOptions): Promise<CaptureResult>;
  /** The System order table: game.printSystems() / simulation.describeSchedule(). */
  systems(): string;
  /** Registry snapshot: Components with schemas, Systems in order, Resources, events, Behaviors. */
  registry(): unknown;
  /** Recent log records (ring buffer of 500), oldest first. */
  logs(
    filter?: { readonly level?: LogLevel; readonly category?: string; readonly code?: string },
  ): LogRecord[];
  /**
   * Since createGame: every log record at warn/error that carries a code (System failures under
   * "pause"/"log", TAE1105, TAE2003, ...) plus every ToyArtError thrown by an automation method.
   */
  errors(): {
    readonly code: string;
    readonly level: "warn" | "error";
    readonly message: string;
    readonly details: Record<string, unknown>;
  }[];
  /** Set a log category's level (process-wide), like `?log=category:level`. */
  setLogLevel(category: string, level: LogLevel): void;
  /**
   * The page's First Playable Set (M22 §18): the document's path and every same-origin resource
   * path fetched before the first playable Frame; null before that Frame and in headless Games.
   */
  loadReport(): PageLoadReport | null;
}

declare global {
  interface Window {
    /** Present in browser Games with automation on. */
    __toyart?: ToyArtAutomation;
    /** The same object as `__toyart`, for the browser console (M04 §14.3); same gating. */
    toyart?: ToyArtAutomation;
  }
}

/** What automation needs from the Game that owns it (internal). */
export interface AutomationHost {
  readonly game: GameBase;
  /** Browser Games only. */
  readonly renderer?: Renderer;
  /** True once start() finished. */
  isReady(): boolean;
  /** Throws TAE9003 once the Game is stopped. */
  assertUsable(method: string): void;
  readonly logBook: LogBook;
  /** Code Levels by name (`createGame({ levels })`), for `loadLevel(name)`. */
  readonly levels?: Readonly<Record<string, LevelDefinition>>;
  /** Browser Games: `game.editor` (M08 §3.3); absent or null without an editor. */
  readonly editor?: () => EditorControlInternal | null;
  /** ms from navigation start to the first playable Frame (M18 §5.2); null until measured. */
  readonly firstPlayableMs?: () => number | null;
  /** An automation call counts as activity: an idle Edit Mode renders again (M18 §7). */
  readonly activity?: () => void;
  /** Browser Games: the generation load report of the last Level load (M21 §18.1), or null. */
  readonly generationLoadReport?: () => GenerationLoadReport | null;
}

const LEVEL_RANK: Readonly<Record<LogLevel, number>> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
  off: 4,
};
/** distinctColors stops counting here. */
const DISTINCT_COLOR_CAP = 4096;

/** Internal: build the automation API for a Game (createGame calls it once). */
export function createAutomation(host: AutomationHost): ToyArtAutomation {
  const { game, renderer, logBook } = host;
  const world = game.world;

  /** Runs `fn` as `method`: TAE9003 after stop, and every ToyArtError lands in errors(). */
  const guard = <T>(method: string, fn: () => T): T => {
    try {
      host.assertUsable(`__toyart.${method}()`);
      host.activity?.();
      return fn();
    } catch (error) {
      if (isToyArtError(error)) logBook.recordThrown(error);
      throw error;
    }
  };

  const state = (): AutomationState => {
    const time = game.time;
    return {
      ready: host.isReady(),
      state: game.state,
      paused: time.paused,
      tick: time.tick,
      frame: time.frame,
      timeScale: time.scale,
      backend: renderer?.backend ?? "none",
      entityCount: world.size,
      fps: renderer?.stats.fps ?? 0,
      editor: editorAutomationState(host),
      room: roomAutomationState(host),
      firstPlayableMs: host.firstPlayableMs?.() ?? null,
    };
  };

  const automation: ToyArtAutomation = {
    version: 1,
    state: () => guard("state", state),
    pause: () => guard("pause", () => game.time.pause()),
    resume: () => guard("resume", () => game.time.resume()),
    setTimeScale: (scale) => guard("setTimeScale", () => game.time.setScale(scale)),
    step: (ticks) =>
      guard("step", () => {
        game.step(ticks);
        return state();
      }),
    find: (filter) => guard("find", () => findEntities(world, filter ?? {})),
    get: (id, component) =>
      guard("get", () => {
        const entity = liveEntity(world, "__toyart.get", id);
        assertComponent(world, component, "__toyart.get()");
        return component in entity ? toJson((entity as Record<string, unknown>)[component]) : null;
      }),
    entity: (id) =>
      guard("entity", () => {
        const entity = world.get(id as EntityId);
        return entity === undefined ? null : toJson(entity) as Record<string, unknown>;
      }),
    set: (id, component, patch) => guard("set", () => setComponent(world, id, component, patch)),
    input: {
      press: (action, options) => guard("input.press", () => game.input.press(action, options)),
      release: (action) => guard("input.release", () => game.input.release(action)),
      setAxis: (axis, value, options) =>
        guard("input.setAxis", () => game.input.setAxis(axis, value, options)),
      clear: () => guard("input.clear", () => game.input.clear()),
      startRecording: (meta) =>
        guard(
          "input.startRecording",
          () => game.input.startRecording(meta as InputRecording["meta"] | undefined),
        ),
      stopRecording: () => guard("input.stopRecording", () => game.input.stopRecording()),
      replay: (recording) => guard("input.replay", () => game.input.replay(recording)),
      replaying: () => guard("input.replaying", () => game.input.replaying),
    },
    stateHash: (components) =>
      guard(
        "stateHash",
        () =>
          game.stateHash(
            components === undefined ? undefined : { components: components as ComponentName[] },
          ),
      ),
    raycast: (origin, direction, maxDistance, layers) =>
      guard("raycast", () => {
        const hit = game.physics.raycast(
          { x: origin[0], y: origin[1], z: origin[2] },
          { x: direction[0], y: direction[1], z: direction[2] },
          maxDistance,
          layers === undefined ? undefined : { layers: layers as CollisionLayer[] },
        );
        if (hit === null) return null;
        return {
          entity: hit.entity,
          distance: hit.distance,
          point: [hit.point.x, hit.point.y, hit.point.z],
          normal: [hit.normal.x, hit.normal.y, hit.normal.z],
        };
      }),
    physicsDebug: (on) =>
      guard("physicsDebug", () => {
        if (on !== undefined) game.physics.debugView = on;
        return game.physics.debugView;
      }),
    haptics: {
      lastPlay: () =>
        guard("haptics.lastPlay", () => {
          const last = game.haptics.lastPlay;
          return last === null ? null : { effect: last.effect, tick: last.tick, slot: last.slot };
        }),
    },
    async capture(options) {
      // Synchronous checks first, so their errors are recorded like every other method's.
      const target = guard("capture", () => {
        if (renderer === undefined) {
          throw renderErrors.rendererUnavailable({
            method: "__toyart.capture()",
            reason: "headless",
          });
        }
        if (!host.isReady() || renderer.backend === "none") {
          throw renderErrors.rendererUnavailable({
            method: "__toyart.capture()",
            reason: "notStarted",
          });
        }
        return renderer;
      });
      try {
        const pixels = await target.capturePixels(options);
        const png = await encodePng(pixels);
        return {
          dataUrl: `data:image/png;base64,${toBase64(new Uint8Array(await png.arrayBuffer()))}`,
          width: pixels.width,
          height: pixels.height,
          stats: pixelStats(pixels),
        };
      } catch (error) {
        if (isToyArtError(error)) logBook.recordThrown(error);
        throw error;
      }
    },
    systems: () => guard("systems", () => withMeanMs(game.printSystems(), game.profiler)),
    registry: () => guard("registry", () => registrySnapshot(game)),
    logs: (filter) =>
      guard("logs", () => {
        const minimum = filter?.level === undefined ? 0 : LEVEL_RANK[filter.level];
        return logBook.records().filter((record) =>
          LEVEL_RANK[record.level] >= minimum &&
          (filter?.category === undefined || record.category === filter.category) &&
          (filter?.code === undefined || record.code === filter.code)
        );
      }),
    errors: () => guard("errors", () => logBook.errors()),
    setLogLevel: (category, level) => guard("setLogLevel", () => setLogLevel(category, level)),
    loadReport: () => guard("loadReport", () => pageLoadReport(host.firstPlayableMs?.() ?? null)),
    ...createStyleAutomation(host, guard),
    ...createWorldAutomation(host, guard),
    ...createUiAutomation(host, guard),
    ...createNetAutomation(host),
    ...createRoomAutomation(host),
    ...createEditorAutomation(host),
    ...createGenerationAutomation(host, guard),
    ...createCriticalAutomation(host, guard),
    ...createOpenWorldAutomation(host, guard),
    ...createAudioAutomation(host, guard),
    ...createLocalPlayersAutomation(host, guard),
    ...createPerfAutomation(host),
    ...createWorkAutomation(host),
  };
  return automation;
}

/** Statistics of captured pixels (alpha ignored): Rec. 709 luma in 0..255 and distinct colors. */
export function pixelStats(pixels: CapturedPixels): CaptureResult["stats"] {
  const { rgba } = pixels;
  const count = Math.floor(rgba.length / 4);
  if (count === 0) return { meanLuma: 0, lumaStdDev: 0, distinctColors: 0 };
  const seen = new Uint8Array(1 << 15);
  let distinct = 0;
  let sum = 0;
  let sumOfSquares = 0;
  for (let i = 0; i < count; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sum += luma;
    sumOfSquares += luma * luma;
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    if (seen[key] === 0 && distinct < DISTINCT_COLOR_CAP) {
      seen[key] = 1;
      distinct++;
    }
  }
  const mean = sum / count;
  const variance = Math.max(0, sumOfSquares / count - mean * mean);
  return { meanLuma: mean, lumaStdDev: Math.sqrt(variance), distinctColors: distinct };
}

/** Ids of the Entities matching the filter, ascending. */
function findEntities(
  world: World,
  filter: {
    readonly with?: readonly string[];
    readonly without?: readonly string[];
    readonly name?: string;
  },
): number[] {
  const withNames = filter.with ?? [];
  const withoutNames = filter.without ?? [];
  for (const name of [...withNames, ...withoutNames]) {
    assertComponent(world, name, "__toyart.find()");
  }
  const ids: number[] = [];
  for (const entity of world.entities) {
    const record = entity as Record<string, unknown>;
    if (!withNames.every((name) => name in record)) continue;
    if (withoutNames.some((name) => name in record)) continue;
    if (filter.name !== undefined) {
      const name = record.name as { readonly value?: unknown } | undefined;
      if (name?.value !== filter.name) continue;
    }
    ids.push(entity.id);
  }
  return ids.sort((a, b) => a - b);
}

/** The live Entity with this id, or TAE9005. */
function liveEntity(world: World, method: string, id: number): Entity {
  const entity = world.get(id as EntityId);
  if (entity === undefined) throw engineErrors.unknownEntity({ method, entity: id });
  return entity;
}

/** The registered Component's fields, or TAE1001 with did-you-mean. */
function assertComponent(world: World, name: string, site: string): Fields {
  const registered = world.registry.component(name);
  if (registered === undefined) {
    throw coreErrors.unknownComponent({
      name,
      site,
      candidates: world.registry.similarNames("component", name),
    });
  }
  return registered.fields;
}

/** __toyart.set: validate the merged result on a copy, then write it into the live data. */
function setComponent(
  world: World,
  id: number,
  component: string,
  patch: Record<string, unknown>,
): void {
  const entity = liveEntity(world, "__toyart.set", id);
  const fields = assertComponent(world, component, "__toyart.set()");
  if (world.phase !== null) {
    throw coreErrors.calledInsidePhase({ method: "__toyart.set()", phase: world.phase });
  }
  const typedPatch = patch as DeepPartial<FieldsData<Fields>>;
  const current = (entity as Record<string, unknown>)[component] as
    | FieldsData<Fields>
    | undefined;
  const merged = current === undefined
    ? createData(fields, typedPatch)
    : mergedCopy(fields, current, typedPatch);
  const problems = validateData(fields, merged, component);
  if (problems.length > 0) {
    throw coreErrors.invalidComponentData({ site: "__toyart.set()" }, problems);
  }
  if (current === undefined) {
    // Outside phases add() applies at once (and runs query hooks).
    world.add(entity, component as never, merged as never);
  } else {
    // Merge into the live object so references held by Systems and render stay valid.
    mergeData(fields, current, typedPatch);
  }
}

function mergedCopy(
  fields: Fields,
  current: FieldsData<Fields>,
  patch: DeepPartial<FieldsData<Fields>>,
): FieldsData<Fields> {
  const copy = structuredClone(current);
  mergeData(fields, copy, patch);
  return copy;
}

/** Registry snapshot as JSON. */
function registrySnapshot(game: GameBase): unknown {
  const registry = game.registry;
  return toJson({
    plugins: registry.plugins(),
    components: registry.components(),
    systems: registry.systems(),
    resources: registry.resources(),
    events: registry.events(),
    behaviors: registry.behaviors(),
  });
}

function toJson(value: unknown): unknown {
  return value === undefined ? null : JSON.parse(JSON.stringify(value));
}

/** Standard base64 of bytes (chunked, so large PNGs do not overflow the argument list). */
function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
