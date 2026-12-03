/**
 * The M12 part of the realtime client (contract §10.4, §11.2): `CriticalData` and
 * `CriticalUnavailable` into the client's {@link CriticalChunkStore}, and the editor's
 * `CriticalParams` preview requests.
 *
 * - A message for another Level (or, while no Level change runs, another Game World) is dropped,
 *   and so is a `CriticalData` whose revision is not greater than the Chunk's applied (or queued)
 *   one, or a `CriticalUnavailable` older than it.
 * - The store is cleared when the client joins a Room, leaves it, and on `LevelChange`. Rejoining
 *   the same Open World Game World (same `worldId`, after a reconnect that did not resume) keeps
 *   it, as `RealtimeChunks` keeps its Edit Layers, so the Chunk requests carry their known
 *   revisions and the server sends no Critical Data that did not change (M13 §7.1, §7.2).
 * - Game payload tags decode with the descriptors registered by `registerCriticalData`; an unknown
 *   tag logs TAE8119 once per tag and keeps the output with `data: undefined`, and the message is
 *   kept, so descriptors registered later decode it again. Any other decoding failure logs TAE8119
 *   and the Chunk is not applied.
 *
 * This module is the eager part: the checks above and the store. The decoder and the preview
 * requests (`critical_receiver.ts`) load through `import()` when the client joins a Room, so a
 * Game's eager chunks do not carry them; a `CriticalData` that arrives first waits for them.
 *
 * The real client and the replication tests' fake client both delegate to it. Internal module.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import type { LevelRecipeSetting } from "@toyart/world";
import type { CriticalDataDescriptor } from "../game/descriptors.ts";
import type {
  CriticalData,
  CriticalUnavailable,
  ToClientMessage,
  ToServerMessage,
} from "../generated/protocol.g.ts";
import type {
  JoinedRoom,
  RealtimeLevelFlow,
  RealtimeStatus,
  RealtimeTimers,
} from "../realtime/realtime_types.ts";
import type { RequestCounter } from "../realtime/room_requests.ts";
import type * as Receiver from "./critical_receiver.ts";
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

type ReceiverModule = typeof Receiver;

let receiver: ReceiverModule | null = null;
let receiverLoad: Promise<ReceiverModule> | null = null;

/** Loads `critical_receiver.ts` once per page (tests await it before delivering synchronously). */
export function loadReceiver(): Promise<ReceiverModule> {
  receiverLoad ??= import("./critical_receiver.ts").then((module) => (receiver = module));
  return receiverLoad;
}

/** A Chunk's key in the message maps. */
function chunkKey(x: number, z: number): string {
  return `${x},${z}`;
}

/** Critical Data receipt, its store and preview requests of one client. */
export class RealtimeCritical {
  readonly #log = getLogger("net");
  readonly #context: CriticalContext;
  readonly #formats = new Map<number, CriticalDataDescriptor<unknown>>();
  readonly #unknownTagsLogged = new Set<number>();
  /** The latest CriticalData per Chunk waiting for the decoder to load. */
  readonly #queued = new Map<string, CriticalData>();
  /** Applied CriticalData with outputs no descriptor knew, by Chunk (decoded again on register). */
  readonly #undecoded = new Map<string, CriticalData>();
  #previews: Receiver.CriticalPreviews | null = null;
  /** The Game World of the last Open World Room joined ("" when none): a rejoin keeps the store. */
  #openWorldId = "";
  /** The decoded Critical Data of the Room's Level. */
  readonly store = new CriticalChunkStore();

  constructor(context: CriticalContext) {
    this.#context = context;
  }

  /** Previews waiting for their answer. */
  get pendingPreviews(): number {
    return this.#previews?.size ?? 0;
  }

  /**
   * `RealtimeClient.registerCriticalData`: Game descriptors for `CriticalData` outputs. Chunks
   * applied before with outputs of these tags are decoded again. Returns a function that
   * unregisters them.
   */
  registerCriticalData(
    descriptors: readonly CriticalDataDescriptor<unknown>[],
  ): () => void {
    for (const descriptor of descriptors) {
      this.#formats.set(descriptor.tag, descriptor);
      this.#unknownTagsLogged.delete(descriptor.tag);
    }
    const tags = new Set(descriptors.map((descriptor) => descriptor.tag));
    for (const data of [...this.#undecoded.values()]) {
      if (data.outputs.some((output) => tags.has(output.dataTag))) this.#apply(data);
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
  async sendCriticalParams(
    level: string,
    setting: LevelRecipeSetting | null,
  ): Promise<CriticalParamsOutcome> {
    const module = await loadReceiver();
    this.#previews ??= new module.CriticalPreviews(this.#context);
    return await this.#previews.send(level, setting);
  }

  /** Applies a received message; the client calls it before its `on` handlers. */
  handle(message: ToClientMessage): void {
    switch (message.type) {
      case "Welcome":
        // Not resumed: the Room is gone, but its data stays until the next RoomJoined decides.
        if (!message.data.resumed || message.data.room === null) {
          this.#queued.clear();
          this.#previews?.rejectAll("the Room was left");
        }
        break;
      case "RoomJoined": {
        const rejoin = message.data.openWorld !== null &&
          message.data.worldId === this.#openWorldId;
        if (!rejoin) this.#clear();
        this.#openWorldId = message.data.openWorld !== null ? message.data.worldId : "";
        void loadReceiver(); // ready before the Room's first CriticalData, as a rule
        break;
      }
      case "RoomLeft":
        this.#leave("the Room was left");
        break;
      case "LevelChange":
        this.#clear();
        break;
      case "CriticalData":
        this.#onData(message.data);
        break;
      case "CriticalUnavailable":
        this.#onUnavailable(message.data);
        break;
      case "CriticalParamsResult":
        this.#previews?.onResult(message.data);
        break;
    }
  }

  /** Rejects every waiting preview with TAE8120 and `reason` (connection lost or closed). */
  rejectAll(reason: string): void {
    this.#previews?.rejectAll(reason);
  }

  /** Forgets the Room's data (applied, queued and kept). */
  #clear(): void {
    this.#openWorldId = "";
    this.store.clear();
    this.#queued.clear();
    this.#undecoded.clear();
  }

  /** The Room is gone: forget its data and fail its previews. */
  #leave(reason: string): void {
    this.#clear();
    this.#previews?.rejectAll(reason);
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
    const key = chunkKey(data.chunkX, data.chunkZ);
    const queued = this.#queued.get(key)?.revision ?? 0;
    const applied = this.store.appliedRevision(data.chunkX, data.chunkZ);
    if (data.revision <= Math.max(applied, queued)) {
      this.#log.debug(`stale CriticalData revision ${data.revision} dropped`);
      return;
    }
    if (receiver !== null) {
      this.#apply(data);
      return;
    }
    this.#queued.set(key, data);
    void loadReceiver().then(() => {
      // Applied in arrival order of Chunks; a clear (Room left, Level change) emptied the queue.
      for (const waiting of [...this.#queued.values()]) this.#apply(waiting);
      this.#queued.clear();
    });
  }

  /** Decodes `data` into the store (the decoder is loaded). */
  #apply(data: CriticalData): void {
    const key = chunkKey(data.chunkX, data.chunkZ);
    const unknown = receiver!.applyCriticalData(
      this.store,
      data,
      this.#formats,
      this.#unknownTagsLogged,
      this.#log,
    );
    if (unknown) this.#undecoded.set(key, data);
    else this.#undecoded.delete(key);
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
}
