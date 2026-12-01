/**
 * Automation additions of M09 (contract §11.6; `ToyArtAutomation` stays `version: 1`):
 * `__toyart.room` drives and reads the realtime connection of the Game's Room, and
 * `__toyart.state().room` carries `room.state()`. Everything that crosses it is JSON. Like all of
 * `window.__toyart`, it exists only in dev and automation builds.
 *
 * @module
 */

import {
  type NetTypeStats,
  type NetworkSimulationSettings,
  type RealtimeEncoding,
  realtimeErrors,
  type ReplicatedEntityInfo,
  replicationOf,
} from "@toyart/net";
import type { AutomationHost } from "./automation.ts";
import {
  createRoomAuthorityAutomation,
  type RoomAuthorityAutomation,
} from "./automation_room_authority.ts";

/** `__toyart.room.state()`: the Room and connection in one JSON object. */
export interface RoomAutomationState {
  /** `game.room.status`: "offline", "idle", "connecting", "connected", "reconnecting" or "closed". */
  readonly status: string;
  /** "msgpack" or "json" ("msgpack" while offline). */
  readonly encoding: string;
  readonly roomId: string | null;
  readonly joinCode: string | null;
  readonly playerId: number | null;
  /** Players in the Room (0 outside one). */
  readonly players: number;
  /** Smoothed round-trip time, ms (0 before the first Pong). */
  readonly rttMs: number;
  /** Snapshots per second over the last 2 s. */
  readonly snapshots: number;
}

/** `__toyart.room` (M09 §11.6; M10 §13.5 adds {@link RoomAuthorityAutomation}). */
export interface RoomAutomation extends RoomAuthorityAutomation {
  state(): RoomAutomationState;
  /** Every replicated Entity this client knows: its own and Remote Copies (JSON copies). */
  entities(): readonly ReplicatedEntityInfo[];
  /** Sets the network simulator (latency, jitter, loss); TAE8111 offline. */
  simulate(settings: Partial<NetworkSimulationSettings>): void;
  /** Reconnects with the other encoding and resumes; TAE8111 offline. */
  setEncoding(encoding: RealtimeEncoding): Promise<void>;
  /** Closes the socket abruptly so the reconnect path runs; TAE8111 offline. */
  dropConnection(): void;
  /** Bytes per second in and out, and per message type and direction. */
  stats(): {
    inBytesPerSecond: number;
    outBytesPerSecond: number;
    byType: readonly NetTypeStats[];
  };
}

/** The M09 automation member (merged into ToyArtAutomation). */
export interface RoomAutomationMember {
  readonly room: RoomAutomation;
}

/** `room.state()` of a Game (also `__toyart.state().room`). */
export function roomAutomationState(host: AutomationHost): RoomAutomationState {
  const room = host.game.room;
  const client = room.realtime;
  const info = room.info;
  const rtt = client?.clock.rttMs ?? Number.NaN;
  return {
    status: room.status,
    encoding: client?.encoding ?? "msgpack",
    roomId: info?.roomId ?? null,
    joinCode: info?.joinCode ?? null,
    playerId: room.playerId,
    players: info?.players ?? 0,
    rttMs: Number.isFinite(rtt) ? rtt : 0,
    snapshots: client?.stats.snapshotsPerSecond ?? 0,
  };
}

/** Builds `__toyart.room` for the Game behind `host`. */
export function createRoomAutomation(host: AutomationHost): RoomAutomationMember {
  const { game } = host;
  /** The realtime client, or TAE8111 while the Room is offline. */
  const client = (site: string) => {
    host.assertUsable(`__toyart.room.${site}()`);
    const realtime = game.room.realtime;
    if (realtime === null || game.room.status === "offline") {
      throw realtimeErrors.notConnected({ site: `__toyart.room.${site}()`, status: "offline" });
    }
    return realtime;
  };
  const room: RoomAutomation = {
    ...createRoomAuthorityAutomation(host),
    state() {
      host.assertUsable("__toyart.room.state()");
      return roomAutomationState(host);
    },
    entities() {
      host.assertUsable("__toyart.room.entities()");
      const view = replicationOf(game.world);
      if (view === null) return [];
      return JSON.parse(JSON.stringify(view.entities())) as ReplicatedEntityInfo[];
    },
    simulate(settings) {
      client("simulate").simulation.set(settings);
    },
    setEncoding(encoding) {
      try {
        return client("setEncoding").setEncoding(encoding);
      } catch (error) {
        return Promise.reject(error);
      }
    },
    dropConnection() {
      client("dropConnection").dropConnection();
    },
    stats() {
      host.assertUsable("__toyart.room.stats()");
      const stats = game.room.realtime?.stats;
      if (stats === undefined) return { inBytesPerSecond: 0, outBytesPerSecond: 0, byType: [] };
      return {
        inBytesPerSecond: stats.inBytesPerSecond,
        outBytesPerSecond: stats.outBytesPerSecond,
        byType: stats.byType().map((entry) => ({ ...entry })),
      };
    },
  };
  return { room };
}
