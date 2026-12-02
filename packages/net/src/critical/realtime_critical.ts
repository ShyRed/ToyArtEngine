/**
 * The M12 part of the realtime client (contract §10.4, §11.2): `CriticalData` and
 * `CriticalUnavailable` into the client's {@link CriticalChunkStore}, and the editor's
 * `CriticalParams` preview requests.
 *
 * - A message for another Level (or, while no Level change runs, another Game World) is dropped,
 *   and so is a `CriticalData` whose revision is not greater than the Chunk's applied one, or a
 *   `CriticalUnavailable` older than it.
 * - The store is cleared when the client joins or leaves a Room, on `LevelChange`, and when a
 *   reconnect does not resume the Room.
 * - Game payload tags decode with the descriptors registered by `registerCriticalData`; an unknown
 *   tag logs TAE8119 once per tag and keeps the output with `data: undefined`. Any other decoding
 *   failure logs TAE8119 and the Chunk is not applied.
 *
 * The real client and the replication tests' fake client both delegate to it. Internal module.
 *
 * @module
 */

import { getLogger, type ToyArtError } from "@toyart/core";
import type { LevelRecipeSetting } from "@toyart/world";
import type { CriticalDataDescriptor } from "../game/descriptors.ts";
import type {
  CriticalData,
  CriticalParamsResult,
  CriticalUnavailable,
  LevelRecipeSetting as WireLevelRecipeSetting,
  ToClientMessage,
  ToServerMessage,
} from "../generated/protocol.g.ts";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import type {
  JoinedRoom,
  RealtimeLevelFlow,
  RealtimeStatus,
  RealtimeTimers,
} from "../realtime/realtime_types.ts";
import type { RequestCounter } from "../realtime/room_requests.ts";
import { decodeCriticalChunk } from "./critical_decode.ts";
import { CriticalChunkStore } from "./critical_store.ts";

/** TUNED: `sendCriticalParams` rejects with TAE8120 after this long without an answer (§11.2). */
export const CRITICAL_PARAMS_TIMEOUT_MS = 10_000;

/** The answer to a Level Recipe preview (`CriticalParamsResult`). */
export interface CriticalParamsOutcome {
  /** False when the server refused the preview (`code` says why). */
  readonly ok: boolean;
  /** The refusal code (TAE8944, TAE8948, TAE8949, ...); "" when ok. */
  readonly code: string;
  /** The Critical Data revision the preview produced (0 when refused). */
  readonly revision: number;
}

/** What the M12 client part needs from its client. */
export interface CriticalContext {
  readonly timers: RealtimeTimers;
  /** The client's request id counter (shared with every other request). */
  readonly ids: RequestCounter;
  status(): RealtimeStatus;
  room(): JoinedRoom | null;
  levelFlow(): RealtimeLevelFlow;
  /** Sends a message; throws TAE8111 when not connected. */
  send(message: ToServerMessage): void;
}

interface PendingPreview {
  readonly level: string;
  readonly resolve: (outcome: CriticalParamsOutcome) => void;
  readonly reject: (error: ToyArtError) => void;
  readonly timer: number;
}

/** Critical Data receipt, its store and preview requests of one client. */
export class RealtimeCritical {
  readonly #log = getLogger("net");
  readonly #context: CriticalContext;
  readonly #formats = new Map<number, CriticalDataDescriptor<unknown>>();
  readonly #unknownTagsLogged = new Set<number>();
  readonly #pending = new Map<number, PendingPreview>();
  /** The decoded Critical Data of the Room's Level. */
  readonly store = new CriticalChunkStore();

  constructor(context: CriticalContext) {
    this.#context = context;
  }

  /** Previews waiting for their answer. */
  get pendingPreviews(): number {
    return this.#pending.size;
  }

  /**
   * `RealtimeClient.registerCriticalData`: Game descriptors for `CriticalData` outputs. Returns a
   * function that unregisters them.
   */
  registerCriticalData(
    descriptors: readonly CriticalDataDescriptor<unknown>[],
  ): () => void {
    for (const descriptor of descriptors) {
      this.#formats.set(descriptor.tag, descriptor);
      this.#unknownTagsLogged.delete(descriptor.tag);
    }
    return () => {
      for (const descriptor of descriptors) {
        if (this.#formats.get(descriptor.tag) === descriptor) {
          this.#formats.delete(descriptor.tag);
        }
      }
    };
  }

  /**
   * `RealtimeClient.sendCriticalParams`: previews `setting` for the Room's Level (null ends the
   * preview). Resolves with the server's answer, refusals included; rejects with TAE8120 when not
   * in a Room, after {@link CRITICAL_PARAMS_TIMEOUT_MS} or when the Room is left.
   */
  sendCriticalParams(
    level: string,
    setting: LevelRecipeSetting | null,
  ): Promise<CriticalParamsOutcome> {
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

  /** Applies a received message; the client calls it before its `on` handlers. */
  handle(message: ToClientMessage): void {
    switch (message.type) {
      case "Welcome":
        if (!message.data.resumed || message.data.room === null) this.#leave("the Room was left");
        break;
      case "RoomJoined":
        this.store.clear();
        break;
      case "RoomLeft":
        this.#leave("the Room was left");
        break;
      case "LevelChange":
        this.store.clear();
        break;
      case "CriticalData":
        this.#onData(message.data);
        break;
      case "CriticalUnavailable":
        this.#onUnavailable(message.data);
        break;
      case "CriticalParamsResult":
        this.#onResult(message.data);
        break;
    }
  }

  /** Rejects every waiting preview with `error` (connection lost or closed). */
  rejectAll(error: ToyArtError): void {
    for (const [requestId, pending] of [...this.#pending]) {
      this.#settle(requestId);
      pending.reject(error);
    }
  }

  /** The Room is gone: forget its data and fail its previews. */
  #leave(reason: string): void {
    this.store.clear();
    for (const [requestId, pending] of [...this.#pending]) {
      this.#settle(requestId);
      pending.reject(realtimeErrors.criticalPreviewFailed({ level: pending.level, reason }));
    }
  }

  /** True when a message names the Level (and Game World) this client plays. */
  #current(worldId: string, level: string): boolean {
    const room = this.#context.room();
    if (room === null || room.info.level !== level) return false;
    // During a Level change the Game World id arrives with LevelStart; compare it when idle only.
    return this.#context.levelFlow().phase !== "idle" || room.worldId === worldId;
  }

  #onData(data: CriticalData): void {
    if (!this.#current(data.worldId, data.level)) {
      this.#log.debug(`CriticalData for ${data.level} (${data.worldId}) dropped: not this Level`);
      return;
    }
    if (data.revision <= this.store.appliedRevision(data.chunkX, data.chunkZ)) {
      this.#log.debug(`stale CriticalData revision ${data.revision} dropped`);
      return;
    }
    try {
      this.store.apply(decodeCriticalChunk(data, {
        formats: this.#formats,
        onUnknownTag: (tag, stepId) => {
          if (this.#unknownTagsLogged.has(tag)) return;
          this.#unknownTagsLogged.add(tag);
          this.#log.error(realtimeErrors.criticalDataInvalid({
            level: data.level,
            stepId,
            reason: `no registered Critical Data type has tag ${tag}`,
          }));
        },
      }));
    } catch (error) {
      this.#log.error(`CriticalData of ${data.level} was not applied`, error);
    }
  }

  #onUnavailable(data: CriticalUnavailable): void {
    if (!this.#current(data.worldId, data.level)) return;
    if (data.revision < this.store.appliedRevision(data.chunkX, data.chunkZ)) return;
    this.store.fail(data.chunkX, data.chunkZ, {
      code: data.code,
      message: data.message,
      revision: data.revision,
    });
  }

  #onResult(result: CriticalParamsResult): void {
    const pending = this.#pending.get(result.requestId);
    if (pending === undefined) return;
    this.#settle(result.requestId);
    pending.resolve(Object.freeze({
      ok: result.ok,
      code: result.code,
      revision: result.revision,
    }));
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
