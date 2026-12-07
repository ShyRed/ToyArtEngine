/**
 * The World Transformation player (M16 contract §15.2, ADR 0108) behind the `transformations`
 * Resource. Runs keep a start: a Tick offline (`play`), a time on the shared server clock online
 * (`WorldTransformationStarted`). Each Tick, `update` applies the stages whose `atS` was reached,
 * in order (a stage applied late shortens its style transition), and finishes runs past their
 * length. `settle` applies the final state of every transformation whose Flag is set and that is
 * not running, without SFX or particles (late join, Level change).
 *
 * @module
 */

import type { AssetId } from "@toyart/assets";
import type { FlagsResource } from "../flags/flags_resource.ts";
import { kitErrors } from "../kit_errors.ts";
import { applyStage, type TransformationEffects } from "./transformation_effects.ts";
import {
  assertValidTransformation,
  transformationLengthS,
  type WorldTransformationDocument,
} from "./transformation_format.ts";
import type { WorldTransformations } from "./world_transformations.ts";

/** The clocks and services a player reads (the Game's, or a test's). */
export interface TransformationHost {
  /** True while in a Room. */
  online(): boolean;
  /** The shared server clock (Unix ms), or null offline. */
  serverNowMs(): number | null;
  /** Loads a transformation document (any validation error rejects). */
  load(id: AssetId): Promise<unknown>;
  /** The Flags (null without the kit's flags Resource). */
  flags(): FlagsResource | null;
  /** Where stage effects go. */
  readonly effects: TransformationEffects;
}

/** One playing transformation. */
interface Run {
  readonly document: WorldTransformationDocument;
  /** Offline: the start Tick (set on the first update). */
  startTick: number | null;
  /** Online: the start on the shared clock (Unix ms). */
  readonly startTimeMs: number | null;
  /** The Tick reported in `transformationStarted`. */
  startedTick: number;
  /** Index of the next stage to apply. */
  next: number;
  /** The Level the run started on (the player's Level serial then). */
  readonly level: number;
  announced: boolean;
  readonly resolve: () => void;
  readonly finished: Promise<void>;
}

/**
 * What one update reports for the events. The player reuses this object and its arrays on every
 * update (PERF-05): read it before the next update.
 */
export interface TransformationUpdate {
  readonly started: { readonly id: string; readonly startedTick: number }[];
  readonly finished: string[];
}

/** The player: the Resource value plus the kit's control side. */
export class TransformationPlayer implements WorldTransformations {
  readonly #host: TransformationHost;
  readonly #runs: Run[] = [];
  readonly #documents = new Map<string, WorldTransformationDocument>();
  readonly #loading = new Map<string, Promise<WorldTransformationDocument>>();
  /** Ids whose final state was applied since the last Level change. */
  readonly #settled = new Set<string>();
  /** Ids whose document failed to load or validate (not retried by `ready`). */
  readonly #failed = new Set<string>();
  /** Counts Level changes; a run remembers the one it started on. */
  #level = 0;
  /** The update result, reused. */
  readonly #update: TransformationUpdate = { started: [], finished: [] };

  constructor(host: TransformationHost) {
    this.#host = host;
  }

  get active(): readonly string[] {
    return this.#runs.map((run) => run.document.id);
  }

  applied(id: string): boolean {
    const document = this.#documents.get(id);
    if (document === undefined) return false;
    return (this.#host.flags()?.get(document.flag, "world") ?? 0) !== 0;
  }

  play(id: AssetId): Promise<void> {
    if (this.#host.online()) return Promise.reject(kitErrors.transformationPlayOnline({ id }));
    const running = this.#runs.find((run) => run.document.id === id);
    if (running !== undefined) return running.finished;
    return this.document(id).then((document) => {
      const again = this.#runs.find((run) => run.document.id === id);
      return again?.finished ?? this.#start(document, null, 0);
    });
  }

  /** Starts a run from the server's `WorldTransformationStarted` (online). */
  async startOnline(id: string, startTimeMs: number, serverTick: number): Promise<void> {
    const document = await this.document(id as AssetId);
    if (this.#runs.some((run) => run.document.id === id)) return;
    void this.#start(document, startTimeMs, serverTick);
  }

  /** Loads (once) and validates a document (TAE9040). */
  document(id: AssetId): Promise<WorldTransformationDocument> {
    const known = this.#documents.get(id);
    if (known !== undefined) return Promise.resolve(known);
    let loading = this.#loading.get(id);
    if (loading === undefined) {
      loading = this.#host.load(id).then((loaded) => {
        const document = assertValidTransformation(loaded, id);
        this.#documents.set(id, document);
        return document;
      });
      loading.catch(() => this.#loading.delete(id));
      this.#loading.set(id, loading);
    }
    return loading;
  }

  /**
   * Starts loading every id not loaded yet; true once each is loaded or failed. `failed` receives
   * each load error once.
   */
  ready(ids: readonly string[], failed: (error: unknown) => void): boolean {
    let ready = true;
    for (const id of ids) {
      if (this.#documents.has(id) || this.#failed.has(id)) continue;
      ready = false;
      if (this.#loading.has(id)) continue;
      this.document(id as AssetId).catch((error) => {
        this.#failed.add(id);
        failed(error);
      });
    }
    return ready;
  }

  /**
   * Forgets the final states applied (a new Level loaded). A run still playing keeps going on the
   * new Level and applies its full final state when it finishes (its earlier stages went to the
   * previous Level's Entities).
   */
  levelChanged(): void {
    this.#settled.clear();
    this.#level++;
  }

  /**
   * Applies the final state (silent) of each loaded transformation in `ids` whose Flag is set, that
   * is not running and was not settled since the last Level change.
   */
  settle(ids: readonly string[]): string[] {
    const settled: string[] = [];
    for (const id of ids) {
      const document = this.#documents.get(id);
      if (document === undefined || this.#settled.has(id) || !this.applied(id)) continue;
      if (this.#runs.some((run) => run.document.id === id)) continue;
      for (const stage of document.stages) {
        applyStage(this.#host.effects, stage, { lateS: Infinity, silent: true });
      }
      this.#settled.add(id);
      settled.push(id);
    }
    return settled;
  }

  /** One Tick: applies due stages, reports started and finished runs. */
  update(tick: number, tickRateHz: number): TransformationUpdate {
    const update = this.#update;
    update.started.length = 0;
    update.finished.length = 0;
    if (this.#runs.length === 0) return update;
    for (let i = 0; i < this.#runs.length; i++) {
      const run = this.#runs[i];
      if (run.startTick === null && run.startTimeMs === null) {
        run.startTick = tick;
        run.startedTick = tick;
      }
      const elapsedS = this.#elapsedS(run, tick, tickRateHz);
      if (!run.announced) {
        run.announced = true;
        update.started.push({ id: run.document.id, startedTick: run.startedTick });
      }
      const stages = run.document.stages;
      while (run.next < stages.length && stages[run.next].atS <= elapsedS + 1e-9) {
        const stage = stages[run.next];
        if (run.next === 0 && run.startTimeMs === null) {
          this.#host.flags()?.set(run.document.flag, 1, "world");
        }
        applyStage(this.#host.effects, stage, { lateS: Math.max(0, elapsedS - stage.atS) });
        run.next++;
      }
      if (run.next >= stages.length && elapsedS + 1e-9 >= transformationLengthS(run.document)) {
        this.#runs.splice(i--, 1);
        if (run.level !== this.#level) {
          // Started on an earlier Level: the stages before the change missed this Level.
          for (const stage of stages) {
            applyStage(this.#host.effects, stage, { lateS: Infinity, silent: true });
          }
        }
        this.#settled.add(run.document.id);
        update.finished.push(run.document.id);
        run.resolve();
      }
    }
    return update;
  }

  #elapsedS(run: Run, tick: number, tickRateHz: number): number {
    if (run.startTimeMs !== null) {
      const now = this.#host.serverNowMs();
      return now === null ? 0 : Math.max(0, (now - run.startTimeMs) / 1000);
    }
    return Math.max(0, tick - (run.startTick ?? tick)) / tickRateHz;
  }

  #start(
    document: WorldTransformationDocument,
    startTimeMs: number | null,
    startedTick: number,
  ): Promise<void> {
    let resolve!: () => void;
    const finished = new Promise<void>((done) => resolve = done);
    this.#runs.push({
      document,
      startTick: null,
      startTimeMs,
      startedTick,
      next: 0,
      level: this.#level,
      announced: false,
      resolve,
      finished,
    });
    return finished;
  }
}
