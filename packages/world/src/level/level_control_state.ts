/**
 * The state machine behind the `level` Resource (M04 §6.6): requests, fades counted in Ticks, the
 * Tick hold while a Level's Assets load (D10), the switch, and the current Level's Asset lease.
 * Internal module; the public types live in `level_control.ts`.
 *
 * Timing: a request at Tick T fades out over N = ceil(durationS · tickRate) Ticks (0 for a cut);
 * boundary B is the afterTick after the last fade-out Tick (for a cut inside a phase: right after
 * Tick T; for a document cut outside phases: the request itself). If the request is resolved at B
 * the switch runs there; otherwise Ticks hold (`time.hold("level:<id>")`, phase "loading") until the
 * resolve settles, so the switch Tick is T + N whatever the load took. Fade-in runs N Ticks more.
 *
 * @module
 */

import { getLogger, isToyArtError, type World } from "@toyart/core";
import type { LoadProgress } from "@toyart/assets";
import { worldErrors } from "../world_errors.ts";
import type { ResolvedLevel } from "../seams.ts";
import type {
  LevelControl,
  LevelPhase,
  LevelRequestOptions,
  TickBoundaryScheduler,
} from "./level_control.ts";
import { isLevelDefinition, type LevelDefinition, type LevelSource } from "./level_definition.ts";
import type { LevelDocument } from "./level_document.ts";
import {
  type LevelLease,
  loadGivenLevel,
  type PreparedLevel,
  prepareLevelAsync,
  prepareLevelNow,
} from "./level_request.ts";
import {
  defaultSpawnPoint,
  loadLevelNow,
  loadResolvedLevelNow,
  validateLevel,
} from "./load_level.ts";
import { type HotReloadRecord, LevelHotReload } from "./level_hot_reload.ts";

const levelLog = getLogger("level");

/** The `ready` of a Level control with no pending switch. */
const SETTLED: Promise<void> = Promise.resolve();

/** `progress` while loading before the first report of the preload. */
const NO_PROGRESS: Readonly<LoadProgress> = Object.freeze({
  loadedItems: 0,
  totalItems: 0,
  loadedBytes: 0,
  totalBytes: 0,
  fraction: 0,
});

/** Default fade length per direction, seconds. */
const DEFAULT_FADE_S = 0.35;

/** One request waiting for its switch. */
interface PendingRequest {
  readonly label: string;
  /** The requested Spawn Point; undefined = the document's default (`settings.spawnPoint`). */
  readonly spawnPoint: string | undefined;
  /** False: load without running the Level Script (M08 §13.3). */
  readonly runScript: boolean;
  /** True: editorOnly entries spawn too (the editor's Edit State). */
  readonly spawnEditorOnly: boolean;
  readonly code: LevelDefinition | null;
  prepared: PreparedLevel | null;
  error: unknown;
}

/** Internal: the value of the `level` Resource. */
export class LevelControlState implements LevelControl {
  readonly #world: World;
  readonly #scheduler: TickBoundaryScheduler;
  readonly #onLoaded: () => void;
  #current: string | null = null;
  #currentId: string | null = null;
  /** The current code Level (null for documents and before the first load). */
  #currentCode: LevelDefinition | null = null;
  /** The Spawn Point the current Level was loaded at. */
  #currentSpawnPoint = "default";
  #codePending: LevelDefinition | null = null;
  #pending: PendingRequest | null = null;
  #ready: Promise<void> = SETTLED;
  #resolveReady: (() => void) | null = null;
  #rejectReady: ((error: unknown) => void) | null = null;
  /** A boundary callback is queued (it switches whatever is pending when it runs). */
  #scheduled = false;
  #phase: LevelPhase = "idle";
  #fadeTicks = 0;
  #fadeTotal = 0;
  /** A fade step is queued on afterTick. */
  #fadeScheduled = false;
  /** The first afterTick after a request made inside a phase belongs to that request's own Tick. */
  #skipFadeTick = false;
  #releaseHold: (() => void) | null = null;
  /** The latest preload report of the pending request (M05 §12.5), or null. */
  #progress: Readonly<LoadProgress> | null = null;
  /** The current Level when it came from a document. */
  #resolved: ResolvedLevel | null = null;
  #lease: LevelLease | null = null;
  /** Bumped by every Level load (code or document), not by a hot reload's in-place replace. */
  #loadSerial = 0;
  readonly #hotReload: LevelHotReload;

  constructor(world: World, scheduler: TickBoundaryScheduler, onLoaded: () => void = () => {}) {
    this.#world = world;
    this.#scheduler = scheduler;
    this.#onLoaded = onLoaded;
    this.#hotReload = new LevelHotReload(world, scheduler, {
      current: () => this.#resolved,
      replace: (level, lease, source) => {
        this.#resolved = level;
        this.#swapLease(lease);
        this.#hotReload.source = source;
      },
    });
  }

  get current(): string | null {
    return this.#current;
  }

  get currentId(): string | null {
    return this.#currentId;
  }

  get pending(): string | null {
    return this.#pending?.label ?? null;
  }

  get phase(): LevelPhase {
    return this.#phase;
  }

  get fade(): number {
    return this.#fadeTotal === 0 ? 0 : this.#fadeTicks / this.#fadeTotal;
  }

  get progress(): Readonly<LoadProgress> | null {
    return this.#phase === "loading" ? this.#progress ?? NO_PROGRESS : null;
  }

  get ready(): Promise<void> {
    return this.#ready;
  }

  get document(): Readonly<LevelDocument> | null {
    return this.#resolved?.document ?? null;
  }

  /** Internal seam (M04 §18.2): true while LevelControl holds Ticks for a pending resolve (phase "loading"). */
  get isHoldingTicks(): boolean {
    return this.#phase === "loading";
  }

  /** Internal seam (engine hot reload wiring): the current resolved Level, or null for code Levels. */
  get resolvedLevel(): ResolvedLevel | null {
    return this.#resolved;
  }

  /**
   * Internal seam (engine Critical Data dressing, M12 §13.1): a number that changes with every
   * Level load and stays the same across hot reloads of the Level or its Prefabs, which replace
   * `document` in place. 0 before the first load.
   */
  get loadSerial(): number {
    return this.#loadSerial;
  }

  /** Internal seam (`runLevelScript`, M08 §13.3): the current code Level, or null for documents. */
  get currentDefinition(): LevelDefinition | null {
    return this.#currentCode;
  }

  /** Internal seam (M08 §13.1, §13.3): the Spawn Point the current Level was loaded at. */
  get currentSpawnPoint(): string {
    return this.#currentSpawnPoint;
  }

  /** Internal seam (automation `lastHotReload()`): the last applied hot reload, or null. */
  get lastHotReload(): HotReloadRecord | null {
    return this.#hotReload.last;
  }

  /**
   * Internal seam (engine `level_wiring.ts`, §6.9): a document the current Level uses changed
   * (`assetId` is the Level, one of its Prefabs, or any dependency). Re-resolves the current Level
   * from the loaded documents and applies the diff by Stable ID at the next Tick boundary; a
   * document that does not load logs TAE7307 and keeps the running Level. Resolves when applied
   * (false when the change does not concern the current Level or failed).
   */
  applyContentChange(
    change: { readonly assetId: string; readonly file?: string; readonly receivedAt?: number },
  ): Promise<boolean> {
    return this.#hotReload.apply(change);
  }

  /** The pending code request (loadLevel snapshots it before a load). */
  get pendingRequest(): LevelDefinition | null {
    return this.#codePending;
  }

  request(source: LevelSource, options: LevelRequestOptions = {}): void {
    const label = labelOf(source);
    if (this.#scheduler.attached === false) {
      throw worldErrors.levelRequestBeforeStart({ level: label });
    }
    const code = isLevelDefinition(source) ? source : null;
    if (code !== null) validateLevel(this.#world, code);
    if (this.#pending !== null) {
      levelLog.warn(
        worldErrors.levelRequestReplaced({ previous: this.#pending.label, next: label }),
      );
      this.#pending.prepared?.lease.release();
    }
    const pending: PendingRequest = {
      label,
      spawnPoint: options.spawnPoint,
      runScript: options.script !== false,
      spawnEditorOnly: options.spawnEditorOnly === true,
      code,
      prepared: null,
      error: undefined,
    };
    this.#pending = pending;
    this.#codePending = code;
    this.#ensureReady();
    if (code === null) this.#prepare(pending, source as string | LevelDocument, options);

    const transition = options.transition ?? { kind: "cut" };
    const fadeTicks = transition.kind === "fade"
      ? Math.ceil((transition.durationS ?? DEFAULT_FADE_S) * this.#world.resource("time").tickRate)
      : 0;
    if (this.#phase === "loading") {
      // Ticks are already held for an earlier request: switch as soon as this one is resolved.
      if (code !== null || pending.prepared !== null || pending.error !== undefined) {
        if (this.#world.phase === null) this.#switchTo(pending);
        else this.#scheduleBoundary(label);
      }
    } else if (fadeTicks > 0) {
      this.#startFadeOut(fadeTicks);
    } else if (this.#phase === "idle" || this.#phase === "fadingIn") {
      this.#phase = "idle";
      this.#fadeTicks = 0;
      if (code === null && this.#world.phase === null) this.#boundary();
      else this.#scheduleBoundary(label);
    }
  }

  /**
   * Step 7 of §10.3: called by loadLevel after every code Level load. Clears the request that was
   * pending before the load (a load replaces it), but not one made during the load (from
   * `level.setup`), which still switches at the next Tick boundary. Releases the previous Level's
   * Asset lease, then notifies the Level-loaded listener (the renderer prewarm, M03 §11.4).
   */
  noteLoaded(
    level: LevelDefinition,
    pendingBeforeLoad: LevelDefinition | null,
    spawnPoint = "default",
  ): void {
    this.#current = level.name;
    this.#currentId = level.id ?? null;
    this.#loadSerial++;
    this.#currentCode = level;
    this.#currentSpawnPoint = spawnPoint;
    this.#resolved = null;
    this.#swapLease(null);
    if (this.#codePending === pendingBeforeLoad && this.#pending?.code === pendingBeforeLoad) {
      this.#pending.prepared?.lease.release();
      this.#pending = null;
      this.#codePending = null;
    }
    if (this.#pending === null) this.#settleReady(null);
    this.#onLoaded();
  }

  /** Start resolving a document request: at once when everything is loaded, otherwise async. */
  #prepare(
    pending: PendingRequest,
    source: string | LevelDocument,
    options: LevelRequestOptions,
  ): void {
    try {
      const document = typeof source === "string" ? source : loadGivenLevel(this.#world, source);
      pending.prepared = prepareLevelNow(this.#world, document);
      if (pending.prepared !== null) return;
      this.#progress = null;
      const onProgress = (progress: LoadProgress) => {
        if (this.#pending === pending) this.#progress = progress;
        options.onProgress?.(progress);
      };
      prepareLevelAsync(this.#world, document, onProgress).then(
        (prepared) => {
          if (this.#pending !== pending || pending.prepared !== null) {
            prepared.lease.release();
            return;
          }
          pending.prepared = prepared;
          this.#afterLoad(pending);
        },
        (error) => {
          if (this.#pending !== pending) return;
          pending.error = error;
          this.#afterLoad(pending);
        },
      );
    } catch (error) {
      pending.error = error;
    }
  }

  /** A resolve settled: if Ticks are held for it, switch now (outside phases, between Frames). */
  #afterLoad(pending: PendingRequest): void {
    if (this.#phase !== "loading" || this.#pending !== pending) return;
    if (this.#world.phase !== null) {
      this.#scheduler.afterTick(() => this.#afterLoad(pending), pending.label);
      return;
    }
    this.#switchTo(pending);
  }

  #startFadeOut(ticks: number): void {
    const visible = this.fade;
    this.#fadeTotal = ticks;
    this.#fadeTicks = Math.round(visible * ticks);
    this.#phase = "fadingOut";
    this.#skipFadeTick = this.#world.phase !== null;
    this.#scheduleFadeStep();
  }

  #scheduleFadeStep(): void {
    if (this.#fadeScheduled) return;
    this.#fadeScheduled = true;
    this.#scheduler.afterTick(() => this.#fadeStep(), this.#pending?.label);
  }

  /** One Tick of fading (afterTick). */
  #fadeStep(): void {
    this.#fadeScheduled = false;
    if (this.#phase === "fadingOut") {
      if (this.#skipFadeTick) {
        this.#skipFadeTick = false;
        this.#scheduleFadeStep();
        return;
      }
      this.#fadeTicks = Math.min(this.#fadeTicks + 1, this.#fadeTotal);
      if (this.#fadeTicks >= this.#fadeTotal) this.#boundary();
      else this.#scheduleFadeStep();
    } else if (this.#phase === "fadingIn") {
      this.#fadeTicks = Math.max(this.#fadeTicks - 1, 0);
      if (this.#fadeTicks === 0) this.#phase = "idle";
      else this.#scheduleFadeStep();
    }
  }

  #scheduleBoundary(label: string): void {
    if (this.#scheduled) return;
    this.#scheduler.afterTick(() => this.#boundary(), label);
    this.#scheduled = true;
  }

  /** Boundary B: switch when the request is resolved, else hold Ticks until it is. */
  #boundary(): void {
    this.#scheduled = false;
    const pending = this.#pending;
    if (pending === null) {
      this.#endTransition();
      return;
    }
    if (pending.code === null && pending.prepared === null && pending.error === undefined) {
      this.#phase = "loading";
      this.#releaseHold ??= this.#world.resource("time").hold(`level:${pending.label}`);
      return;
    }
    this.#switchTo(pending);
  }

  /** Runs the switch of §6.5 for `pending` (or fails it), then fades in. */
  #switchTo(pending: PendingRequest): void {
    try {
      if (pending.code !== null) {
        const before = this.#codePending;
        const spawnPoint = pending.spawnPoint ?? "default";
        loadLevelNow(this.#world, pending.code, spawnPoint, pending.runScript);
        this.noteLoaded(pending.code, before, spawnPoint);
      } else if (pending.error !== undefined) {
        this.#fail(pending, pending.error);
      } else {
        this.#switchToDocument(pending, pending.prepared!);
      }
    } catch (error) {
      if (this.#pending === pending) this.#fail(pending, error);
      if (pending.code !== null) throw error; // code Levels fail at the Tick boundary, as in M03
    } finally {
      this.#releaseTickHold();
      this.#endTransition();
    }
  }

  #switchToDocument(pending: PendingRequest, prepared: PreparedLevel): void {
    const level = prepared.resolution.level;
    const spawnPoint = pending.spawnPoint ?? defaultSpawnPoint(level.document);
    try {
      loadResolvedLevelNow(this.#world, level, spawnPoint, pending.runScript, {
        skipEditorOnly: !pending.spawnEditorOnly,
      });
    } catch (error) {
      prepared.lease.release();
      throw error;
    }
    this.#current = level.document.name;
    this.#currentId = level.document.id;
    this.#loadSerial++;
    this.#currentCode = null;
    this.#currentSpawnPoint = spawnPoint;
    this.#resolved = level;
    this.#hotReload.source = prepared.source;
    this.#swapLease(prepared.lease);
    if (this.#pending === pending) {
      this.#pending = null;
      this.#codePending = null;
      this.#settleReady(null);
    }
    const failed = [
      ...new Set([...prepared.lease.failed, ...prepared.resolution.failedPrefabs]),
    ].sort();
    const setAside = prepared.resolution.setAside;
    if (failed.length > 0 || setAside.length > 0) {
      levelLog.warn(
        worldErrors.levelAssetsFailed({
          level: level.document.name,
          count: failed.length,
          failed: [...failed, ...setAside.map((path) => `set aside ${path}`)],
        }),
      );
    }
    this.#onLoaded();
  }

  /** A failed request: `ready` rejects, the current Level stays. */
  #fail(pending: PendingRequest, error: unknown): void {
    if (this.#pending === pending) {
      this.#pending = null;
      this.#codePending = null;
    }
    pending.prepared?.lease.release();
    if (pending.code === null) levelLog.error(isToyArtError(error) ? error : String(error));
    this.#settleReady(error);
  }

  /** After a switch (or failure): fade back in when faded, else idle. */
  #endTransition(): void {
    if (this.#fadeTicks > 0 && this.#fadeTotal > 0) {
      this.#phase = "fadingIn";
      this.#scheduleFadeStep();
    } else {
      this.#phase = "idle";
      this.#fadeTicks = 0;
    }
  }

  #releaseTickHold(): void {
    const release = this.#releaseHold;
    this.#releaseHold = null;
    release?.();
  }

  /** Make the next Level's lease current, then release the previous one (shared Assets stay loaded). */
  #swapLease(next: LevelLease | null): void {
    const previous = this.#lease;
    this.#lease = next;
    if (previous !== next) previous?.release();
  }

  #ensureReady(): void {
    if (this.#resolveReady !== null) return;
    this.#ready = new Promise<void>((resolve, reject) => {
      this.#resolveReady = resolve;
      this.#rejectReady = reject;
    });
    this.#ready.catch(() => {}); // a failed code switch is also thrown at the Tick boundary
  }

  /** Resolve (error null) or reject the pending `ready` promise. */
  #settleReady(error: unknown): void {
    const resolve = this.#resolveReady;
    const reject = this.#rejectReady;
    this.#resolveReady = null;
    this.#rejectReady = null;
    if (error === null) resolve?.();
    else reject?.(error);
  }
}

/** Name or Asset ID of a source, for `pending`, holds and logs. */
function labelOf(source: LevelSource): string {
  if (typeof source === "string") return source;
  if (isLevelDefinition(source)) return source.name;
  const document = source as Partial<LevelDocument>;
  return String(document.id ?? document.name ?? "level");
}
