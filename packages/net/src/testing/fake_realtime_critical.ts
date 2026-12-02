/**
 * The M12 part of the fake realtime server (contract §10.2, §10.4, §11.2): tests push Critical
 * Data with `sendCriticalData` (revisions count up per Room and Chunk) or a failure with
 * `sendCriticalUnavailable`, and decide how `CriticalParams` previews are answered. Payloads come
 * from the encoders of `critical_encode.ts`.
 *
 * Tests only; import it by relative path.
 *
 * @module
 */

import type {
  CriticalOutput,
  CriticalParams,
  ToClientMessage,
} from "../generated/protocol.g.ts";
import type { FakePlayer, FakeRoom } from "./fake_realtime_room.ts";

/** How the fake answers a preview: a result, or null for no answer (the request times out). */
export type FakeCriticalParamsHandler = (
  player: FakePlayer,
  params: CriticalParams,
) => { readonly ok: boolean; readonly code?: string } | null;

/** Options of {@link FakeCritical.sendCriticalData}. */
export interface FakeCriticalDataOptions {
  /** Only this Room (default: every Room). */
  readonly roomId?: string;
  /** Default: one more than the last revision sent for the Room and Chunk. */
  readonly revision?: number;
  /** Default "level.recipe". */
  readonly recipe?: string;
  /** Default: the Room's Level. */
  readonly level?: string;
  /** Default: the Room's Game World id. */
  readonly worldId?: string;
}

/** What the critical part needs from the fake server. */
export interface FakeCriticalContext {
  rooms(): readonly FakeRoom[];
  /** Sends to a Player's open connection (nothing when it has none). */
  send(playerId: number, message: ToClientMessage): void;
}

/** Critical Data delivery and previews of the fake server. */
export class FakeCritical {
  readonly #context: FakeCriticalContext;
  readonly #revisions = new Map<string, number>();
  /** Answers `CriticalParams`; default ok (with the last revision sent for Chunk 0, 0). */
  onCriticalParams: FakeCriticalParamsHandler = () => ({ ok: true });

  constructor(context: FakeCriticalContext) {
    this.#context = context;
  }

  /** The last revision sent for a Room and Chunk (0 when none). */
  revision(roomId: string, chunk: { readonly x: number; readonly z: number }): number {
    return this.#revisions.get(`${roomId}/${chunk.x}/${chunk.z}`) ?? 0;
  }

  /** Sends `CriticalData` of one Chunk to every member of the Room(s); returns the revision. */
  sendCriticalData(
    chunk: { readonly x: number; readonly z: number },
    outputs: readonly CriticalOutput[],
    options: FakeCriticalDataOptions = {},
  ): number {
    let revision = 0;
    for (const room of this.#targets(options.roomId)) {
      const key = `${room.roomId}/${chunk.x}/${chunk.z}`;
      revision = options.revision ?? (this.#revisions.get(key) ?? 0) + 1;
      this.#revisions.set(key, Math.max(revision, this.#revisions.get(key) ?? 0));
      const message: ToClientMessage = {
        type: "CriticalData",
        data: {
          worldId: options.worldId ?? room.worldId,
          level: options.level ?? room.level,
          chunkX: chunk.x,
          chunkZ: chunk.z,
          revision,
          recipe: options.recipe ?? "level.recipe",
          outputs: [...outputs],
        },
      };
      for (const member of room.members) this.#context.send(member.playerId, message);
    }
    return revision;
  }

  /** Sends `CriticalUnavailable` for one Chunk to every member of the Room(s). */
  sendCriticalUnavailable(
    chunk: { readonly x: number; readonly z: number },
    code: string,
    message: string,
    options: { readonly roomId?: string; readonly revision?: number } = {},
  ): void {
    for (const room of this.#targets(options.roomId)) {
      const revision = options.revision ?? this.revision(room.roomId, chunk);
      for (const member of room.members) {
        this.#context.send(member.playerId, {
          type: "CriticalUnavailable",
          data: {
            worldId: room.worldId,
            level: room.level,
            chunkX: chunk.x,
            chunkZ: chunk.z,
            revision,
            code,
            message,
          },
        });
      }
    }
  }

  /** Handles a client's `CriticalParams` (the fake server's dispatch calls it). */
  handleParams(player: FakePlayer, params: CriticalParams): void {
    const answer = this.onCriticalParams(player, params);
    if (answer === null) return;
    const room = player.room;
    const revision = answer.ok && room !== null ? this.revision(room.roomId, { x: 0, z: 0 }) : 0;
    this.#context.send(player.playerId, {
      type: "CriticalParamsResult",
      data: { requestId: params.requestId, ok: answer.ok, code: answer.code ?? "", revision },
    });
  }

  #targets(roomId: string | undefined): readonly FakeRoom[] {
    const rooms = this.#context.rooms();
    return roomId === undefined ? rooms : rooms.filter((room) => room.roomId === roomId);
  }
}
