/**
 * The decoding half of the realtime client's Critical Data (M12 contract §11.2): decoding a
 * `CriticalData` message into the store (TAE8119 for undecodable payloads and, once per tag, for
 * tags no registered descriptor knows) and the editor's `CriticalParams` preview requests with
 * their answers, timeouts and failures (TAE8120).
 *
 * `realtime_critical.ts` loads this module through `import()` when the client joins a Room, a
 * `CriticalData` arrives or a preview is sent, so a Game's eager chunks carry neither the decoder
 * nor these texts.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, type Logger, type ToyArtError } from "@toyart/core";
import type { LevelRecipeSetting } from "@toyart/world";
import type { CriticalDataDescriptor } from "../game/descriptors.ts";
import type {
  CriticalData,
  CriticalParamsResult,
  LevelRecipeSetting as WireLevelRecipeSetting,
} from "../generated/protocol.g.ts";
import { decodeCriticalChunk } from "./critical_decode.ts";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import type { CriticalChunkStore } from "./critical_store.ts";
import {
  CRITICAL_PARAMS_TIMEOUT_MS,
  type CriticalContext,
  type CriticalParamsOutcome,
} from "./realtime_critical.ts";

/**
 * Decodes `data` into `store`. Returns true when an output's tag had no descriptor (its output is
 * kept with `data: undefined`; `logged` remembers the tags already reported as TAE8119). Any
 * other decoding failure logs TAE8119 and leaves the store as it was.
 */
export function applyCriticalData(
  store: CriticalChunkStore,
  data: CriticalData,
  formats: ReadonlyMap<number, CriticalDataDescriptor<unknown>>,
  logged: Set<number>,
  log: Logger = getLogger("net"),
): boolean {
  let unknown = false;
  try {
    store.apply(decodeCriticalChunk(data, {
      formats,
      onUnknownTag: (tag, stepId) => {
        unknown = true;
        if (logged.has(tag)) return;
        logged.add(tag);
        log.error(realtimeErrors.criticalDataInvalid({
          level: data.level,
          stepId,
          reason: `no registered Critical Data type has tag ${tag}`,
        }));
      },
    }));
  } catch (error) {
    log.error(`CriticalData of ${data.level} was not applied`, error);
    return false;
  }
  return unknown;
}

interface PendingPreview {
  readonly level: string;
  readonly resolve: (outcome: CriticalParamsOutcome) => void;
  readonly reject: (error: ToyArtError) => void;
  readonly timer: number;
}

/** The preview requests of one client. */
export class CriticalPreviews {
  readonly #context: CriticalContext;
  readonly #pending = new Map<number, PendingPreview>();

  constructor(context: CriticalContext) {
    this.#context = context;
  }

  /** Previews waiting for their answer. */
  get size(): number {
    return this.#pending.size;
  }

  /** Sends `CriticalParams` for `level`; see `RealtimeClient.sendCriticalParams`. */
  send(level: string, setting: LevelRecipeSetting | null): Promise<CriticalParamsOutcome> {
    const status = this.#context.status();
    if (status !== "connected" || this.#context.room() === null) {
      return Promise.reject(realtimeErrors.criticalPreviewFailed({
        level,
        reason: status !== "connected" ? `the client is ${status}` : "the client is in no Room",
      }));
    }
    const requestId = this.#context.ids.next();
    return new Promise<CriticalParamsOutcome>((resolve, reject) => {
      const timer = this.#context.timers.setTimeout(() => {
        this.#pending.delete(requestId);
        reject(realtimeErrors.criticalPreviewFailed({
          level,
          reason: `no answer within ${CRITICAL_PARAMS_TIMEOUT_MS} ms`,
        }));
      }, CRITICAL_PARAMS_TIMEOUT_MS);
      this.#pending.set(requestId, { level, resolve, reject, timer });
      try {
        this.#context.send({
          type: "CriticalParams",
          data: { requestId, level, recipe: setting === null ? null : wireSetting(setting) },
        });
      } catch (error) {
        this.#settle(requestId);
        reject(error);
      }
    });
  }

  /** Resolves the preview a `CriticalParamsResult` answers. */
  onResult(result: CriticalParamsResult): void {
    const pending = this.#pending.get(result.requestId);
    if (pending === undefined) return;
    this.#settle(result.requestId);
    pending.resolve(Object.freeze({
      ok: result.ok,
      code: result.code,
      revision: result.revision,
    }));
  }

  /** Rejects every waiting preview with TAE8120 and `reason` (Room left, connection lost). */
  rejectAll(reason: string): void {
    for (const [requestId, pending] of [...this.#pending]) {
      this.#settle(requestId);
      pending.reject(realtimeErrors.criticalPreviewFailed({ level: pending.level, reason }));
    }
  }

  #settle(requestId: number): void {
    const pending = this.#pending.get(requestId);
    if (pending === undefined) return;
    this.#context.timers.clearTimeout(pending.timer);
    this.#pending.delete(requestId);
  }
}

/** A Level document's `settings.recipe` as the wire struct (overrides sorted, values as JSON). */
export function wireSetting(setting: LevelRecipeSetting): WireLevelRecipeSetting {
  return {
    name: setting.name,
    seed: setting.seed,
    overrides: Object.keys(setting.overrides).sort().map((key) => ({
      key,
      json: JSON.stringify(setting.overrides[key]),
    })),
  };
}
