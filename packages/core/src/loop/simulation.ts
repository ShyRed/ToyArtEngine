/**
 * The Simulation (CORE-05, CORE-06): registry + World + scheduler + fixed-step loop, DOM-free.
 * Headless and browser Games both run on it.
 *
 * Frame algorithm (`advance`) and stepping contract (`step`): §3.9 of the M01 contract. Every phase
 * run is followed by the World's flush; the System error policy is §3.8's `onSystemError` table.
 *
 * @module
 */

import { corePlugin } from "../core_plugin.ts";
import { createDebugDraw, type DebugDrawInternal } from "../debug/debug_draw.ts";
import type { Query } from "../ecs/query.ts";
import { createWorld, type World, type WorldInternals } from "../ecs/world.ts";
import { coreErrors } from "../errors/core_errors.ts";
import type { ToyArtError, ValidationProblem } from "../errors/toyart_error.ts";
import { createEventBus } from "../events/event_bus.ts";
import { getLogger } from "../log/logger.ts";
import { deriveSeed, type Seed } from "../random/derive_seed.ts";
import { SeededRandom } from "../random/seeded_random.ts";
import { type Phase, PHASES } from "../schedule/phase.ts";
import type { AnySystemDefinition, Plugin, PluginContext } from "../schedule/plugin.ts";
import { isDevBuild } from "../build_env.ts";
import {
  fillAddedFields,
  type HotReplaceReport,
  replaceSystemFunctions,
} from "../schedule/hot_replace.ts";
import { Registry, type RegistryView, type SystemRecord } from "../schedule/registry.ts";
import { describeSchedule as formatSchedule, resolveSchedule } from "../schedule/scheduler.ts";
import type { SystemContext, SystemFunction } from "../schedule/system.ts";
import type { DebugDraw } from "../debug/debug_draw.ts";
import type { Logger } from "../log/logger.ts";
import type { ComponentName } from "../../mod.ts";
import { isPerspective, type Perspective, PERSPECTIVES } from "../perspective.ts";
import { provideSimulationServices } from "./simulation_services.ts";
import { type FrameTime, SimulationClock, type TickTime, type TimeControl } from "./time.ts";
import {
  PHASE_INDEX,
  RingSimulationProfiler,
  type SimulationProfiler,
} from "../profiling/system_profiler.ts";
import { DRAW_MEASURE, measure } from "../profiling/user_timing.ts";
import { workQueuesSeams } from "../work/work_queues.ts";

/** What happens when a System throws (§3.8). */
export type SystemErrorPolicy = "throw" | "pause" | "log";
/** Reused object; read it, do not keep it. */
export interface FrameReport {
  readonly ticksRun: number;
  readonly ticksDropped: number;
}

/** Options for {@link createSimulation}. */
export interface SimulationOptions {
  /** Default 1. */
  readonly seed?: Seed;
  /** Default 60. */
  readonly tickRate?: number;
  /** Default 5. */
  readonly maxCatchUpTicks?: number;
  /** Registered after corePlugin, in order. */
  readonly plugins?: readonly Plugin[];
  /** Validate spawn/add/emit data against schemas. Default true. */
  readonly validate?: boolean;
  /** Default "throw". */
  readonly onSystemError?: SystemErrorPolicy;
  /** Default 1024. */
  readonly maxEventBacklog?: number;
  /** Debug drawing records commands. Default false. */
  readonly debugDraw?: boolean;
  /** Start value of the `perspective` Resource. Default "full3d"; a value not in PERSPECTIVES is a TAE1112 problem. */
  readonly perspective?: Perspective;
  /**
   * Since M18 (DEV-10, §5.1): start with the profiler enabled; "marks" also writes User Timing
   * marks. Default false. Another value is a TAE1112 problem.
   */
  readonly profile?: boolean | "marks";
  /** Since M18 (§5.1): the clock profiling reads, ms. Default performance.now; tests inject a clock. */
  readonly now?: () => number;
}

/** The DOM-free kernel: registry + World + scheduler + fixed-step loop. Headless and browser Games both use it. */
export interface Simulation {
  readonly world: World;
  readonly registry: RegistryView;
  readonly time: TimeControl;
  /** new SeededRandom(deriveSeed(seed, "game")). */
  readonly random: SeededRandom;
  /** Since M18 (DEV-10, §5.1): per-System timings, off by default (one branch per System when off). */
  readonly profiler: SimulationProfiler;
  /**
   * Advance exactly `ticks` Ticks (default 1, any safe integer >= 0; TAE1104 otherwise), synchronously.
   * Runs the `input` phase once, then the Ticks, then the frame phases once with `alpha` 1; resets the
   * accumulator. Works while paused and at time scale 0 (and does not change either). Throws TAE1110
   * inside a phase. Full rule: docs/architecture/m01-runtime-api.md §3.9 "Stepping contract".
   */
  step(ticks?: number): void;
  /**
   * Run one Frame with this real delta (seconds) through the fixed-step accumulator: `input`, up to
   * `maxCatchUpTicks` Ticks (fewer when paused mid-Frame), then the frame phases. The rAF loop calls it.
   */
  advance(realDeltaSeconds: number): FrameReport;
  /**
   * The resolved System order as a text table: one row per System with phase, position, name, Plugin
   * and declared after/before references. The same table is `game.printSystems()` and
   * `__toyart.systems()`. It has no timings.
   */
  describeSchedule(): string;
  /** Full System name; unknown names throw TAE1113 with did-you-mean. */
  setSystemEnabled(name: string, enabled: boolean): void;
  /**
   * Run every registered Plugin's `load` once, in registration order. Later calls return the same
   * promise. Rejects with the first failing Plugin's error (the remaining loads do not run); a call
   * after that rejection retries, starting again with the Plugin whose load failed (loads that
   * succeeded do not run again), so a failed `start()` (for example a network hiccup while Rapier
   * loads) can be retried on the same Game.
   * Outside phases only (TAE1110). After dispose(): TAE1111. A dispose() while loads are pending
   * starts no further load; the promise then resolves with `loaded` still false.
   */
  load(): Promise<void>;
  /** True once load() resolved (true at once when no Plugin has `load`). */
  readonly loaded: boolean;
  /**
   * Run `callback` once, outside phases, right after the current Tick finished (postTick flush done,
   * `time.tick` already incremented) and before the next Tick starts, also between the Ticks of one
   * step(n) or advance() call. Called outside a phase, the callback runs after the next Tick that
   * runs. Callbacks run in the order they were queued; structural changes inside apply immediately.
   * A callback that throws is handled by the `onSystemError` policy as if it were a postTick System
   * named `core.afterTick`. After dispose(): TAE1111.
   */
  afterTick(callback: () => void): void;
  /** Run Plugin disposers (reverse order); afterwards every method throws TAE1111. */
  dispose(): void;
  /**
   * Internal seam (M04 §4.6, §18.2): called before every Tick that step() runs; may throw (engine
   * uses it for TAE7305 while a Level switch holds Ticks). null removes it.
   */
  setStepGuard(guard: (() => void) | null): void;
  /**
   * Behavior hot reload (M08 §18, dev builds only): `Registry.hotReplace(plugins)`, then every
   * Entity with a changed Component gets the added fields' defaults (removed fields stay in its
   * data and are reported). Outside phases only (TAE1110); TAE1115 outside dev builds.
   */
  hotReplace(plugins: readonly Plugin[]): HotReplaceReport;
  /**
   * Swaps System functions in place, keyed by full System name ("hello.move"); phases, queries,
   * reads and order stay as registered. Unknown names throw TAE1113 (nothing is replaced);
   * TAE1115 outside dev builds.
   */
  replaceSystems(systems: Readonly<Record<string, SystemFunction | AnySystemDefinition>>): void;
}

/** Defaults of {@link SimulationOptions}. */
const DEFAULTS = {
  seed: 1,
  tickRate: 60,
  maxCatchUpTicks: 5,
  validate: true,
  onSystemError: "throw",
  maxEventBacklog: 1024,
  debugDraw: false,
  perspective: "full3d",
  profile: false,
} as const;
/** Largest accepted maxCatchUpTicks. */
const MAX_CATCH_UP_TICKS_LIMIT = 60;
/** Seconds; absorbs float error in sums of 1/60. */
const ACCUMULATOR_EPSILON = 1e-9;
/** Rate limit of the TAE1105 warning and of "log"-policy TAE1107 records, in milliseconds. */
const RATE_LIMIT_MS = 1000;

const ERROR_POLICIES: readonly SystemErrorPolicy[] = ["throw", "pause", "log"];
const TICK_PHASES = ["preTick", "tick", "postTick"] as const;
const FRAME_PHASES_AFTER_TICKS = ["preRender", "render", "postRender"] as const;

const log = getLogger("core");

/** The name afterTick callback failures are reported under (§3.3 of the M02 contract). */
const AFTER_TICK_SYSTEM_NAME = "core.afterTick";

/** A System as the loop runs it: its record plus its context, created once. */
interface SystemRuntime {
  readonly record: SystemRecord;
  readonly context: SystemContext;
  /** performance.now() of the latest "log"-policy record (rate limit). */
  lastLoggedAt: number;
  /** This System's slot in the profiler's accumulators (M18 §5.1). */
  readonly profileIndex: number;
}

/**
 * One System's context. Nothing in it is rewritten per run: `time` is a live view of the clock and
 * `dt` reads `time.delta` (fixedDelta in Tick phases, the scaled Frame delta in frame phases).
 */
class Context implements SystemContext {
  readonly name: string;
  readonly phase: Phase;
  readonly time: TickTime | FrameTime;
  readonly queries: SystemContext["queries"];
  readonly events: SystemContext["events"];
  readonly random: SeededRandom;
  readonly log: Logger;
  readonly debug: DebugDraw;

  constructor(parts: Omit<SystemContext, "dt">) {
    this.name = parts.name;
    this.phase = parts.phase;
    this.time = parts.time;
    this.queries = parts.queries;
    this.events = parts.events;
    this.random = parts.random;
    this.log = parts.log;
    this.debug = parts.debug;
  }

  get dt(): number {
    return this.time.delta;
  }
}

/**
 * Registers corePlugin + plugins, freezes the registry, resolves the schedule, creates Resources,
 * runs Plugin setups. Invalid options (tickRate not finite and > 0, maxCatchUpTicks not an integer
 * in 1..60, maxEventBacklog not a positive integer, seed not a finite number) throw TAE1112.
 */
export function createSimulation(options: SimulationOptions = {}): Simulation {
  const settings = resolveOptions(options);

  // 1. Registry: corePlugin first, then the given Plugins (each one's `plugins` depth-first).
  const registry = new Registry();
  registry.register(corePlugin);
  for (const plugin of settings.plugins) registry.register(plugin);

  // 2. Schedule, then freeze (also checks every `reads` names a registered event).
  const schedule = resolveSchedule(registry.systemRecords());
  registry.setSystemOrder(schedule.order);
  registry.freeze();

  // 3. Services, event bus and World; the World creates the Resources in registration order.
  const clock = new SimulationClock(settings.tickRate);
  const debugDraw = createDebugDraw({ enabled: settings.debugDraw });
  provideSimulationServices(registry, { clock, debugDraw, perspective: settings.perspective });
  const events = createEventBus({
    events: registry.events(),
    validate: settings.validate,
    maxEventBacklog: settings.maxEventBacklog,
    similarNames: (name) => registry.similarNames("event", name),
  });
  const world = createWorld({
    seed: settings.seed,
    registry,
    events,
    validate: settings.validate,
    resources: registry.resourceRecords().map((record) => record.definition),
  });

  // 4. One runtime per System, in resolved order: declared queries and event cursors exist now.
  const runtimesByPhase = {} as Record<Phase, SystemRuntime[]>;
  const profiled: { name: string; phase: Phase }[] = [];
  for (const phase of PHASES) {
    const isTickPhase = (TICK_PHASES as readonly Phase[]).includes(phase);
    runtimesByPhase[phase] = schedule.byPhase[phase].map((record): SystemRuntime => ({
      record,
      lastLoggedAt: Number.NEGATIVE_INFINITY,
      profileIndex: profiled.push({ name: record.name, phase }) - 1,
      context: new Context({
        name: record.name,
        phase,
        time: isTickPhase ? clock.tickTime : clock,
        queries: resolveQueries(world, record),
        events: events.createSystemEvents(record.name, record.reads),
        random: new SeededRandom(deriveSeed(settings.seed, "system", record.name)),
        log: getLogger(record.plugin),
        debug: debugDraw,
      }),
    }));
  }

  // 5. Plugin setups, in registration order; disposers run in reverse on dispose(). Each Plugin's
  // context is created once and shared by its setup and its load (run later by load()).
  const disposers: (() => void)[] = [];
  const runDisposers = (): void => {
    while (disposers.length > 0) disposers.pop()!();
  };
  const loaders: PluginLoader[] = [];
  try {
    for (const { name, plugin } of registry.pluginRecords()) {
      if (plugin.setup === undefined && plugin.load === undefined) continue;
      const context: PluginContext = {
        registry,
        log: getLogger(name),
        random: new SeededRandom(deriveSeed(settings.seed, "plugin", name)),
      };
      if (plugin.load !== undefined) loaders.push({ load: plugin.load, context });
      if (plugin.setup === undefined) continue;
      const disposer = plugin.setup(world, context);
      if (typeof disposer === "function") disposers.push(disposer);
    }
  } catch (error) {
    runDisposers();
    throw error;
  }

  return new Loop({
    settings,
    registry,
    world,
    clock,
    debugDraw,
    runtimesByPhase,
    profiler: new RingSimulationProfiler(
      profiled,
      settings.now,
      workQueuesSeams(world.resource("workQueues")).liveQueues,
    ),
    describe: () => formatSchedule(schedule.rows) + unreadEventsNote(events),
    runDisposers,
    loaders,
  });
}

/** One Plugin's load hook with the context its setup got. */
interface PluginLoader {
  readonly load: NonNullable<Plugin["load"]>;
  readonly context: PluginContext;
}

/** Options with defaults applied, after validation. */
interface Settings {
  readonly seed: Seed;
  readonly tickRate: number;
  readonly maxCatchUpTicks: number;
  readonly plugins: readonly Plugin[];
  readonly validate: boolean;
  readonly onSystemError: SystemErrorPolicy;
  readonly maxEventBacklog: number;
  readonly debugDraw: boolean;
  readonly perspective: Perspective;
  readonly profile: boolean | "marks";
  readonly now: () => number;
}

/** Apply defaults; throw one TAE1112 listing every invalid option. */
function resolveOptions(options: SimulationOptions): Settings {
  const settings: Settings = {
    seed: options.seed ?? DEFAULTS.seed,
    tickRate: options.tickRate ?? DEFAULTS.tickRate,
    maxCatchUpTicks: options.maxCatchUpTicks ?? DEFAULTS.maxCatchUpTicks,
    plugins: options.plugins ?? [],
    validate: options.validate ?? DEFAULTS.validate,
    onSystemError: options.onSystemError ?? DEFAULTS.onSystemError,
    maxEventBacklog: options.maxEventBacklog ?? DEFAULTS.maxEventBacklog,
    debugDraw: options.debugDraw ?? DEFAULTS.debugDraw,
    perspective: options.perspective ?? DEFAULTS.perspective,
    profile: options.profile ?? DEFAULTS.profile,
    now: options.now ?? (() => performance.now()),
  };
  const problems: ValidationProblem[] = [];
  const problem = (path: string, expected: string, value: unknown): void => {
    problems.push({
      path,
      message: `expected ${expected}, received ${String(value)}`,
      expected,
      received: String(value),
    });
  };
  if (typeof settings.seed !== "number" || !Number.isFinite(settings.seed)) {
    problem("seed", "a finite number", settings.seed);
  }
  if (
    typeof settings.tickRate !== "number" || !Number.isFinite(settings.tickRate) ||
    settings.tickRate <= 0
  ) {
    problem("tickRate", "a finite number > 0", settings.tickRate);
  }
  if (
    !Number.isInteger(settings.maxCatchUpTicks) || settings.maxCatchUpTicks < 1 ||
    settings.maxCatchUpTicks > MAX_CATCH_UP_TICKS_LIMIT
  ) {
    problem(
      "maxCatchUpTicks",
      `an integer in 1..${MAX_CATCH_UP_TICKS_LIMIT}`,
      settings.maxCatchUpTicks,
    );
  }
  if (!Number.isSafeInteger(settings.maxEventBacklog) || settings.maxEventBacklog < 1) {
    problem("maxEventBacklog", "a positive integer", settings.maxEventBacklog);
  }
  if (!ERROR_POLICIES.includes(settings.onSystemError)) {
    problem("onSystemError", `one of ${ERROR_POLICIES.join(", ")}`, settings.onSystemError);
  }
  if (!isPerspective(settings.perspective)) {
    problem("perspective", `one of ${PERSPECTIVES.join(", ")}`, settings.perspective);
  }
  if (![true, false, "marks"].includes(settings.profile)) {
    problem("profile", 'true, false or "marks"', settings.profile);
  }
  if (typeof settings.now !== "function") problem("now", "a function", settings.now);
  if (problems.length > 0) {
    throw coreErrors.invalidSimulationOptions({ site: "createSimulation()" }, problems);
  }
  return settings;
}

/** ctx.queries: each declared spec resolved to the World's cached Query. */
function resolveQueries(world: World, record: SystemRecord): SystemContext["queries"] {
  const queries: Record<string, Query<ComponentName>> = {};
  for (const [name, spec] of Object.entries(record.querySpecs)) queries[name] = world.query(spec);
  return queries as SystemContext["queries"];
}

/** The describeSchedule() suffix naming event types that were emitted with no reader at all. */
function unreadEventsNote(events: ReturnType<typeof createEventBus>): string {
  const unread = events.typesEmittedWithoutReader();
  return unread.length === 0 ? "" : `\nevents emitted with no reader: ${unread.join(", ")}\n`;
}

/** Everything the loop needs from createSimulation. */
interface LoopParts {
  readonly settings: Settings;
  readonly registry: Registry;
  readonly world: WorldInternals;
  readonly clock: SimulationClock;
  readonly debugDraw: DebugDrawInternal;
  readonly runtimesByPhase: Readonly<Record<Phase, readonly SystemRuntime[]>>;
  /** Per-System timings (M18 §5.1), created disabled. */
  readonly profiler: RingSimulationProfiler;
  readonly describe: () => string;
  readonly runDisposers: () => void;
  readonly loaders: readonly PluginLoader[];
}

/** The Simulation implementation: the fixed-step loop around one World. */
class Loop implements Simulation {
  readonly world: World;
  readonly registry: RegistryView;
  readonly time: TimeControl;
  readonly random: SeededRandom;
  readonly profiler: SimulationProfiler;
  readonly #parts: LoopParts;
  /** True while the current Frame is profiled (read once per Frame, M18 §5.1). */
  #profiling = false;
  readonly #report = { ticksRun: 0, ticksDropped: 0 };
  #accumulator = 0;
  /** The phase being run, or null between phases. */
  #phase: Phase | null = null;
  #disposed = false;
  /** performance.now() of the latest TAE1105 warning. */
  #lastCatchUpWarningAt = Number.NEGATIVE_INFINITY;
  /** Callbacks queued by afterTick(), run after the next Tick (FIFO). */
  readonly #afterTickQueue: (() => void)[] = [];
  /** performance.now() of the latest "log"-policy record of a failing afterTick callback. */
  #afterTickLoggedAt = Number.NEGATIVE_INFINITY;
  /** The promise of the running or finished load(), or null before it and after a rejection. */
  #loadPromise: Promise<void> | null = null;
  /** How many Plugin loads resolved (a retry starts after them). */
  #loadsDone = 0;
  #loaded: boolean;
  /** Called before every Tick of step() (M04 §4.6); null when none. */
  #stepGuard: (() => void) | null = null;

  constructor(parts: LoopParts) {
    this.#parts = parts;
    this.world = parts.world;
    this.registry = parts.registry;
    this.time = parts.clock;
    this.random = new SeededRandom(deriveSeed(parts.settings.seed, "game"));
    this.#loaded = parts.loaders.length === 0;
    const profiler = parts.profiler;
    const profile = parts.settings.profile;
    if (profile !== false) profiler.enable({ marks: profile === "marks" });
    this.profiler = profiler;
  }

  get loaded(): boolean {
    return this.#loaded;
  }

  load(): Promise<void> {
    this.#assertUsable("load()");
    this.#assertOutsidePhase("load()");
    if (this.#loadPromise === null) {
      const promise = this.#runLoads();
      this.#loadPromise = promise;
      // A rejected load may be retried: forget the promise (the caller still gets the rejection).
      promise.catch(() => {
        if (this.#loadPromise === promise) this.#loadPromise = null;
      });
    }
    return this.#loadPromise;
  }

  afterTick(callback: () => void): void {
    this.#assertUsable("afterTick()");
    this.#afterTickQueue.push(callback);
  }

  step(ticks = 1): void {
    this.#assertUsable("step()");
    if (!Number.isSafeInteger(ticks) || ticks < 0) throw coreErrors.invalidStepCount({ ticks });
    this.#assertOutsidePhase("step()");
    const clock = this.#parts.clock;
    // M23 §7.2: a step() Frame is driven by hand, so neither the gap before it nor the one after
    // it is judged as a Long Frame.
    this.#parts.profiler.resetLongFrameClock();
    this.#profiling = this.#parts.profiler.beginFrame(this.#parts.clock.frame);
    clock.beginStepFrame(ticks);
    this.#runPhase("input");
    for (let i = 0; i < ticks; i++) {
      if (this.#stepGuard !== null) this.#stepGuard();
      this.#runTick();
    }
    this.#accumulator = 0;
    clock.alpha = 1;
    this.#runFramePhases();
    if (this.#profiling) this.#parts.profiler.endFrame();
    this.#parts.profiler.resetLongFrameClock();
  }

  advance(realDeltaSeconds: number): FrameReport {
    this.#assertUsable("advance()");
    this.#assertOutsidePhase("advance()");
    const { clock, settings } = this.#parts;
    const realDelta = Number.isFinite(realDeltaSeconds) && realDeltaSeconds > 0
      ? realDeltaSeconds
      : 0;
    // The scale is read once per Frame, so setScale() inside this Frame applies to the next one.
    // The Game Speed assist multiplies it (M18 §13.6).
    const scale = clock.scale * clock.assistScale;
    this.#profiling = this.#parts.profiler.beginFrame(this.#parts.clock.frame);
    clock.beginAdvanceFrame(realDelta, scale);
    this.#runPhase("input");
    // Tick holds (M04 §4.6): a hold active when the Frame starts stops its accumulation. The last
    // release clears the accumulator.
    if (clock.takeAccumulatorClear()) this.#accumulator = 0;
    const held = clock.held;
    if (!clock.paused && !held) this.#accumulator += realDelta * scale;

    const fixedDelta = clock.fixedDelta;
    let ticksRun = 0;
    // A pause or a hold taken during a catch-up Tick (time.pause(), the "pause" error policy, a
    // Level switch's hold) ends the catch-up at once, so the state stops at that Tick whatever the
    // Frame timing (the switch Tick of a Level does not depend on leftover catch-up Ticks).
    while (
      !held && this.#accumulator + ACCUMULATOR_EPSILON >= fixedDelta &&
      ticksRun < settings.maxCatchUpTicks && !clock.paused && !clock.held
    ) {
      this.#runTick();
      this.#accumulator -= fixedDelta;
      ticksRun += 1;
    }
    let ticksDropped = 0;
    // Held: nothing accumulated, nothing dropped, alpha keeps its last value (render holds the pose).
    if (held) {
      ticksDropped = 0;
    } else if (clock.paused || clock.held) {
      // Whole Ticks still due when the Game paused or a hold began are discarded, not dropped.
      this.#accumulator %= fixedDelta;
    } else if (this.#accumulator + ACCUMULATOR_EPSILON >= fixedDelta) {
      ticksDropped = Math.floor((this.#accumulator + ACCUMULATOR_EPSILON) / fixedDelta);
      this.#accumulator -= ticksDropped * fixedDelta;
      clock.droppedTicks += ticksDropped;
      this.#warnCatchUp(ticksDropped);
    }
    if (this.#accumulator < 0) this.#accumulator = 0;
    if (!held) clock.alpha = Math.min(this.#accumulator / fixedDelta, 1);
    this.#runFramePhases();
    if (this.#profiling) this.#parts.profiler.endFrame();

    this.#report.ticksRun = ticksRun;
    this.#report.ticksDropped = ticksDropped;
    return this.#report;
  }

  describeSchedule(): string {
    this.#assertUsable("describeSchedule()");
    return this.#parts.describe();
  }

  setSystemEnabled(name: string, enabled: boolean): void {
    this.#assertUsable("setSystemEnabled()");
    const record = this.#parts.registry.systemRecord(name);
    if (record === undefined) {
      throw coreErrors.unknownSystem({
        name,
        candidates: this.#parts.registry.similarNames("system", name),
      });
    }
    record.enabled = enabled;
  }

  setStepGuard(guard: (() => void) | null): void {
    this.#stepGuard = guard;
  }

  hotReplace(plugins: readonly Plugin[]): HotReplaceReport {
    this.#assertUsable("hotReplace()");
    this.#assertOutsidePhase("hotReplace()");
    const report = this.#parts.registry.hotReplace(plugins);
    if (report.components.length > 0) {
      this.#parts.world.forgetSchemas();
      fillAddedFields(this.world, report);
    }
    return report;
  }

  replaceSystems(systems: Readonly<Record<string, SystemFunction | AnySystemDefinition>>): void {
    this.#assertUsable("replaceSystems()");
    replaceSystemFunctions(this.#parts.registry, systems, isDevBuild());
  }

  dispose(): void {
    this.#assertUsable("dispose()");
    this.#assertOutsidePhase("dispose()");
    this.#disposed = true;
    this.#parts.runDisposers();
  }

  /** Await every Plugin's load in registration order; start no further load after dispose(). */
  async #runLoads(): Promise<void> {
    const loaders = this.#parts.loaders;
    while (this.#loadsDone < loaders.length) {
      if (this.#disposed) return;
      const { load, context } = loaders[this.#loadsDone];
      await load(this.world, context);
      this.#loadsDone += 1;
    }
    if (!this.#disposed) this.#loaded = true;
  }

  #assertUsable(method: string): void {
    if (this.#disposed) throw coreErrors.simulationDisposed({ method });
  }

  #assertOutsidePhase(method: string): void {
    if (this.#phase !== null) throw coreErrors.calledInsidePhase({ method, phase: this.#phase });
  }

  /** One Tick: clear Tick-lifetime debug shapes, run preTick, tick, postTick (each flushed). */
  #runTick(): void {
    const { clock, debugDraw } = this.#parts;
    debugDraw.clear("tick");
    for (let i = 0; i < TICK_PHASES.length; i++) this.#runPhase(TICK_PHASES[i]);
    clock.tick += 1;
    if (this.#afterTickQueue.length > 0) this.#runAfterTickCallbacks();
  }

  /**
   * Run the callbacks queued before this point, outside phases. Callbacks they queue stay in the
   * queue for the next Tick. A throw follows the onSystemError policy (`core.afterTick`).
   */
  #runAfterTickCallbacks(): void {
    const queue = this.#afterTickQueue;
    const count = queue.length;
    let ran = 0;
    let failure: ToyArtError | undefined;
    while (ran < count && failure === undefined) {
      const callback = queue[ran];
      ran += 1;
      try {
        callback();
      } catch (cause) {
        failure = this.#handleAfterTickError(cause);
      }
    }
    queue.splice(0, ran);
    if (failure !== undefined) throw failure;
  }

  /** The onSystemError policy for a throwing afterTick callback; returns the error to throw, if any. */
  #handleAfterTickError(cause: unknown): ToyArtError | undefined {
    const { settings, clock } = this.#parts;
    const error = coreErrors.systemFailed({
      system: AFTER_TICK_SYSTEM_NAME,
      phase: "postTick",
      tick: clock.tick - 1,
      cause,
    });
    switch (settings.onSystemError) {
      case "throw":
        return error;
      case "pause":
        log.error(error);
        clock.pause();
        return undefined;
      case "log": {
        const now = performance.now();
        if (now - this.#afterTickLoggedAt >= RATE_LIMIT_MS) {
          this.#afterTickLoggedAt = now;
          log.error(error);
        }
        return undefined;
      }
    }
  }

  /** preRender, render, postRender, then clear Frame-lifetime debug shapes. */
  #runFramePhases(): void {
    for (let i = 0; i < FRAME_PHASES_AFTER_TICKS.length; i++) {
      this.#runPhase(FRAME_PHASES_AFTER_TICKS[i]);
    }
    this.#parts.debugDraw.clear("frame");
    this.#parts.debugDraw.endFrame();
  }

  /** Run every enabled System of `phase` in resolved order, then flush the World. */
  #runPhase(phase: Phase): void {
    const { world, debugDraw, runtimesByPhase } = this.#parts;
    const runtimes = runtimesByPhase[phase];
    const isTickPhase = phase === "preTick" || phase === "tick" || phase === "postTick";
    const profiling = this.#profiling;
    if (profiling) this.#parts.profiler.startPhase();
    let failure: ToyArtError | undefined;
    this.#phase = phase;
    debugDraw.lifetime = isTickPhase ? "tick" : "frame";
    world.beginPhase(phase);
    try {
      for (let i = 0; i < runtimes.length; i++) {
        const runtime = runtimes[i];
        if (!runtime.record.enabled) continue;
        try {
          if (profiling) this.#runProfiled(runtime);
          else runtime.record.run(world, runtime.context);
        } catch (cause) {
          failure = this.#handleSystemError(runtime, phase, cause);
          if (failure !== undefined) break;
        }
      }
    } finally {
      try {
        world.endPhase();
      } finally {
        this.#phase = null;
        debugDraw.lifetime = "frame";
      }
    }
    if (profiling) this.#parts.profiler.endPhase(PHASE_INDEX[phase]);
    if (failure !== undefined) throw failure;
  }

  /** Runs one System and adds its time to the profiler's accumulators (M18 §5.1). */
  #runProfiled(runtime: SystemRuntime): void {
    const profiler = this.#parts.profiler;
    const start = profiler.now();
    try {
      runtime.record.run(this.#parts.world, runtime.context);
    } finally {
      const end = profiler.now();
      const index = runtime.profileIndex;
      profiler.systemMs[index] += end - start;
      profiler.systemRuns[index] += 1;
      if (profiler.marks && index === profiler.drawIndex) measure(DRAW_MEASURE, start, end);
    }
  }

  /** Apply the onSystemError policy; returns the error to throw after the flush, if any. */
  #handleSystemError(
    runtime: SystemRuntime,
    phase: Phase,
    cause: unknown,
  ): ToyArtError | undefined {
    const { settings, clock } = this.#parts;
    const error = coreErrors.systemFailed({
      system: runtime.record.name,
      phase,
      tick: clock.tick,
      cause,
    });
    switch (settings.onSystemError) {
      case "throw":
        return error;
      case "pause":
        log.error(error);
        runtime.record.enabled = false;
        clock.pause();
        return undefined;
      case "log": {
        const now = performance.now();
        if (now - runtime.lastLoggedAt >= RATE_LIMIT_MS) {
          runtime.lastLoggedAt = now;
          log.error(error);
        }
        return undefined;
      }
    }
  }

  /** TAE1105, at most once per second. */
  #warnCatchUp(dropped: number): void {
    const now = performance.now();
    if (now - this.#lastCatchUpWarningAt < RATE_LIMIT_MS) return;
    this.#lastCatchUpWarningAt = now;
    log.warn(
      coreErrors.catchUpLimitReached({
        dropped,
        maxCatchUpTicks: this.#parts.settings.maxCatchUpTicks,
      }),
    );
  }
}
