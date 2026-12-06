/**
 * The M10 part of the fake realtime server (contract §6, §8, §10.4, §11, simplified), for tests
 * of the realtime client, replication and the engine: Ownership Transfer (request, release, held,
 * revoke), delegated simulation by reported RTT, Owner-routed Entity messages with a pluggable
 * verdict, Game Actions with a pluggable handler, Edit ops and the Room Level flow.
 *
 * Simplifications against the real server: no distance or cooldown check on ownership requests,
 * no idle release, answers come at once (not in the next Tick), and Level changes need no loading
 * on the server.
 *
 * Tests only; import it by relative path.
 *
 * @module
 */

import type {
  EditOp,
  EntityMessage,
  EntityState,
  GameAction,
  GameError,
  LevelChangeReason,
  OwnershipReason,
  ToClientMessage,
  ToServerMessage,
} from "../generated/protocol.g.ts";
import type { FakeEntity, FakePlayer, FakeRoom } from "./fake_realtime_room.ts";

/** The answer of a fake Game Action handler: a result payload or a Game error. */
export type FakeGameActionAnswer =
  | { readonly ok: true; readonly payload: Uint8Array }
  | { readonly ok: false; readonly error: GameError };

/** Answers a Game Action; null leaves it unanswered (a client timeout). */
export type FakeGameActionHandler = (
  player: FakePlayer,
  action: GameAction,
) => FakeGameActionAnswer | null;

/** What happens to an Entity message (M10 §6.5). */
export type FakeEntityMessageVerdict = "deliver" | "drop" | "consumed";

/** What the authority part needs from the server. */
export interface FakeAuthorityContext {
  /** Sends a message on a Player's open connection (nothing when it has none). */
  send(playerId: number, message: ToClientMessage): void;
  /** True while the Player has an open connection. */
  connected(playerId: number): boolean;
  /** The server Tick of a Room (for event and delivery stamps). */
  serverTick(room: FakeRoom): number;
  /** M20: called first in `changeLevel` (the fake server removes the Room's guest seats). */
  beforeLevelChange?(room: FakeRoom): void;
}

/** The Game error of an unknown Game Action (TAE8919). */
const UNKNOWN_ACTION: GameError = Object.freeze({
  code: "TAE8919",
  key: "engine.errors.unknownGameTag",
  params: [],
});

/** Ownership, delegation, Entity messages, Game Actions, Edit ops and the Level flow. */
export class FakeAuthority {
  /** Answers Game Actions (default: TAE8919 for every tag). */
  onGameAction: FakeGameActionHandler | null = null;
  /** Judges Entity messages before delivery (default: deliver). */
  onEntityMessage:
    | ((sender: FakePlayer, message: EntityMessage) => FakeEntityMessageVerdict)
    | null = null;
  /** The last `Ping.rttMs` per Player id (0 = unknown). */
  readonly rtt = new Map<number, number>();
  readonly #context: FakeAuthorityContext;

  constructor(context: FakeAuthorityContext) {
    this.#context = context;
  }

  /** Handles an M10 message of a Player in a Room; false when the type is not an M10 one. */
  handle(player: FakePlayer, message: ToServerMessage): boolean {
    switch (message.type) {
      case "GameAction":
        this.#gameAction(player, message.data);
        return true;
      case "EntityMessage":
        this.#entityMessage(player, message.data);
        return true;
      case "RequestOwnership":
        this.#request(player, message.data.requestId, message.data.netId);
        return true;
      case "ReleaseOwnership":
        this.#release(player, message.data.requestId, message.data.netId);
        return true;
      case "LevelReady":
        this.#levelReady(player, message.data.changeId);
        return true;
      default:
        return false;
    }
  }

  /**
   * One Tick of delegated simulation (M10 §6.3): every delegated Entity whose Owner is 0 or not a
   * connected member goes to the connected member with the lowest RTT (0 ranks last; ties: lowest
   * Player id), which gets `OwnershipChanged{delegated | ownerLeft}`. No candidate: Owner 0.
   */
  delegate(room: FakeRoom): void {
    for (const entity of room.entities.values()) {
      if (entity.networked === null || !entity.networked.delegated) continue;
      const owner = entity.ownerPlayerId;
      const ownerHere = owner !== 0 && this.#context.connected(owner) &&
        room.members.some((member) => member.playerId === owner);
      if (ownerHere) continue;
      const candidate = this.#lowestRtt(room);
      if (candidate === null) {
        room.setOwner(entity.netId, 0);
        continue;
      }
      const reason: OwnershipReason = owner === 0 ? "delegated" : "ownerLeft";
      room.setOwner(entity.netId, candidate.playerId);
      this.#grant(candidate.playerId, 0, entity, reason);
    }
  }

  /** Records an Edit op of a Room's Game World and sends it to every member (`EditOps{full: false}`). */
  addEditOp(room: FakeRoom, op: EditOp): void {
    room.editOps.push(op);
    for (const member of room.members) {
      this.#context.send(member.playerId, {
        type: "EditOps",
        data: { worldId: room.worldId, full: false, ops: [op] },
      });
    }
  }

  /** A member joined (or started a Level): it gets the whole Edit Layer (`EditOps{full: true}`). */
  sendFullEditOps(room: FakeRoom, player: FakePlayer): void {
    this.#context.send(player.playerId, {
      type: "EditOps",
      data: { worldId: room.worldId, full: true, ops: [...room.editOps] },
    });
  }

  /**
   * Starts a Level change (M10 §11.1 step 3): networked Entities and Player Characters are
   * despawned, `level` and `worldId` switch, baselines reset, and every member gets `LevelChange`.
   * `networked` lists the new Level's networked Entities (spawned now, Owner 0).
   */
  changeLevel(
    room: FakeRoom,
    level: string,
    reason: LevelChangeReason = "change",
    networked: readonly Parameters<FakeRoom["spawn"]>[0][] = [],
  ): number {
    this.#context.beforeLevelChange?.(room);
    for (const entity of [...room.entities.values()]) {
      if (entity.networked !== null || room.members.some((m) => m.netId === entity.netId)) {
        if (entity.networked !== null) room.despawn(entity.netId);
        else entity.transform = null; // the Player Character waits for LevelStart
      }
    }
    room.level = level;
    room.worldId = level;
    room.editOps.length = 0;
    room.levelChangeId += 1;
    room.levelChanging = true;
    room.ready.clear();
    for (const init of networked) room.spawn(init);
    room.resetBaselines();
    for (const member of room.members) {
      this.#context.send(member.playerId, {
        type: "LevelChange",
        data: { changeId: room.levelChangeId, level, reason, readyTimeoutMs: 30_000 },
      });
    }
    return room.levelChangeId;
  }

  /** Starts play for one member after its `LevelReady` (M10 §11.1 step 4). */
  #levelReady(player: FakePlayer, changeId: number): void {
    const room = player.room;
    if (room === null || changeId !== room.levelChangeId || room.ready.has(player.playerId)) return;
    room.ready.add(player.playerId);
    if (!room.members.every((member) => room.ready.has(member.playerId))) return;
    room.levelChanging = false;
    for (const member of room.members) {
      const character = room.entities.get(member.netId);
      if (character !== undefined && room.spawnPoint !== null) {
        room.move(member.netId, room.spawnPoint);
      }
      this.#context.send(member.playerId, {
        type: "LevelStart",
        data: {
          changeId,
          level: room.level,
          worldId: room.worldId,
          spawn: room.spawnPoint === null ? null : { ...room.spawnPoint },
          serverTick: this.#context.serverTick(room),
        },
      });
      this.sendFullEditOps(room, member);
    }
  }

  #gameAction(player: FakePlayer, action: GameAction): void {
    const answer = this.onGameAction === null
      ? { ok: false as const, error: UNKNOWN_ACTION }
      : this.onGameAction(player, action);
    if (answer === null) return;
    this.#context.send(player.playerId, {
      type: "GameActionResult",
      data: {
        requestId: action.requestId,
        actionTag: action.actionTag,
        ok: answer.ok,
        payload: answer.ok ? answer.payload : new Uint8Array(0),
        error: answer.ok ? null : answer.error,
      },
    });
  }

  #entityMessage(sender: FakePlayer, message: EntityMessage): void {
    const room = sender.room;
    const entity = room?.entities.get(message.netId);
    if (room === null || entity === undefined) return;
    const verdict = this.onEntityMessage?.(sender, message) ?? "deliver";
    if (verdict !== "deliver") return;
    const owner = entity.ownerPlayerId;
    if (owner === 0 || !this.#context.connected(owner)) return;
    this.#context.send(owner, {
      type: "EntityMessageDelivery",
      data: {
        serverTick: this.#context.serverTick(room),
        fromPlayerId: sender.playerId,
        netId: message.netId,
        messageTag: message.messageTag,
        payload: message.payload,
      },
    });
  }

  /** M10 §6.2 request checks (without distance and cooldown). */
  #request(player: FakePlayer, requestId: number, netId: number): void {
    const room = player.room!;
    const entity = room.entities.get(netId);
    const deny = (code: string) => this.#answer(player.playerId, requestId, netId, entity, code);
    if (entity === undefined || entity.networked === null || !entity.networked.transferable) {
      return deny("TAE8926");
    }
    if (entity.heldBy !== 0 && entity.heldBy !== player.playerId) return deny("TAE8927");
    if (entity.ownerPlayerId === player.playerId) {
      entity.heldBy = player.playerId;
      return this.#grant(player.playerId, requestId, entity, "requested");
    }
    const previous = entity.ownerPlayerId;
    entity.heldBy = player.playerId;
    room.setOwner(netId, player.playerId);
    this.#grant(player.playerId, requestId, entity, "requested");
    if (previous !== 0 && this.#context.connected(previous)) {
      this.#context.send(previous, {
        type: "OwnershipChanged",
        data: {
          requestId: 0,
          netId,
          ownerPlayerId: player.playerId,
          granted: false,
          reason: "revoked",
          code: "",
          state: null,
        },
      });
    }
  }

  /** M10 §6.2 release: back to the default authority (delegated: by RTT, maybe the releaser). */
  #release(player: FakePlayer, requestId: number, netId: number): void {
    const room = player.room!;
    const entity = room.entities.get(netId);
    if (entity === undefined || entity.ownerPlayerId !== player.playerId) {
      return this.#answer(player.playerId, requestId, netId, entity, "TAE8930");
    }
    entity.heldBy = 0;
    let owner = 0;
    if (entity.networked?.delegated === true) owner = this.#lowestRtt(room)?.playerId ?? 0;
    room.setOwner(netId, owner);
    this.#context.send(player.playerId, {
      type: "OwnershipChanged",
      data: {
        requestId,
        netId,
        ownerPlayerId: owner,
        granted: true,
        reason: "released",
        code: "",
        state: owner === player.playerId ? stateOf(entity) : null,
      },
    });
    if (owner !== 0 && owner !== player.playerId) this.#grant(owner, 0, entity, "delegated");
  }

  #grant(playerId: number, requestId: number, entity: FakeEntity, reason: OwnershipReason): void {
    this.#context.send(playerId, {
      type: "OwnershipChanged",
      data: {
        requestId,
        netId: entity.netId,
        ownerPlayerId: playerId,
        granted: true,
        reason,
        code: "",
        state: stateOf(entity),
      },
    });
  }

  #answer(
    playerId: number,
    requestId: number,
    netId: number,
    entity: FakeEntity | undefined,
    code: string,
  ): void {
    this.#context.send(playerId, {
      type: "OwnershipChanged",
      data: {
        requestId,
        netId,
        ownerPlayerId: entity?.ownerPlayerId ?? 0,
        granted: false,
        reason: "denied",
        code,
        state: null,
      },
    });
  }

  #lowestRtt(room: FakeRoom): FakePlayer | null {
    let best: FakePlayer | null = null;
    let bestRtt = Infinity;
    for (const member of room.members) {
      if (!this.#context.connected(member.playerId)) continue;
      const rtt = this.rtt.get(member.playerId) ?? 0;
      const rank = rtt === 0 ? Number.MAX_SAFE_INTEGER : rtt;
      if (
        rank < bestRtt || (rank === bestRtt && best !== null && member.playerId < best.playerId)
      ) {
        best = member;
        bestRtt = rank;
      }
    }
    return best;
  }
}

/** The last accepted state of an Entity (M10 `EntityState`). */
function stateOf(entity: FakeEntity): EntityState {
  return {
    transform: { ...(entity.transform ?? { chunkX: 0, chunkZ: 0, x: 0, y: 0, z: 0, rotation: 0 }) },
    velocity: { ...entity.velocity },
    components: [...entity.components].map(([componentId, blob]) => ({
      componentId,
      data: blob.data,
    })),
  };
}
