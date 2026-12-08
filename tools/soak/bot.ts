/**
 * A Soak Bot (M18 contract §16.2, ADR 0122): a protocol-level client of the Game server. It signs
 * in as a tab-scoped guest through `@toyart/net`, connects `createRealtimeClient` with Deno's
 * `WebSocket` and the NET-20 network simulation, quick joins the Open World Room, places its
 * Player Character (the Level's player Prefab), requests the Chunks of the `low` Streaming Rings
 * (the client decodes and keeps them like any client; the bot never builds anything from them)
 * and sends owned updates at the server's tick rate along a seeded walk (`bot_paths.ts`).
 *
 * It records what a soak checks: bytes received, the positions it sent (by estimated server
 * time), the latest position it saw of every other Entity, drops, resumes and Corrections. Every
 * bot runs on its own timer; many bots share one Deno process.
 *
 * @module
 */

import {
  createNetClient,
  createRealtimeClient,
  dequantizePosition,
  type NetTransform,
  quantizePosition,
  quantizeRotation,
  quantizeVelocity,
  type RealtimeClient,
  type WebSocketFactory,
} from "@toyart/net";
import { BotPath, type BotPosition, botSeed } from "./bot_paths.ts";

/** The `low` Quality Streaming Rings in Chunks (M18 §0: simulate 1, render 2, low detail 4). */
export const LOW_RINGS = { simulate: 1, render: 2, lowDetail: 4 } as const;
/** Chunks farther than the low-detail ring plus this are released (hysteresis, TUNED). */
const RELEASE_MARGIN = 1;
/** How long a bot remembers what it sent, ms (covers latency, jitter and loss retransmits). */
const SENT_HISTORY_MS = 30_000;

/** The network simulation of one bot (NET-20). */
export interface BotNetworkSimulation {
  readonly latencyMs: number;
  readonly jitterMs: number;
  readonly lossPercent: number;
}

/** Options of {@link SoakBot}. */
export interface SoakBotOptions {
  /** The bot's index in the run (0-based); names it and seeds its walk. */
  readonly index: number;
  /** The Game server origin. */
  readonly serverUrl: string;
  /** The Open World Level Asset ID. */
  readonly level: string;
  /** The Prefab the Player Character is placed with (the Level's player Prefab; "" for none). */
  readonly prefab: string;
  /** The soak seed. */
  readonly seed: number;
  readonly simulation: BotNetworkSimulation;
  /** Where to walk when the Room sends no spawn. */
  readonly fallbackSpawn: BotPosition;
  /** Injected fetch (tests). */
  readonly fetch?: typeof fetch;
  /** Injected WebSocket (tests); default Deno's. */
  readonly webSocket?: WebSocketFactory;
}

/** A position the bot sent, at the server time it estimated when sending. */
export interface SentPosition {
  readonly serverTimeMs: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** The latest position the bot saw of another Entity in its Snapshots. */
export interface SeenPosition {
  readonly serverTick: number;
  readonly serverTimeMs: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A Soak Bot; {@link start} joins, {@link stop} leaves. */
export class SoakBot {
  readonly index: number;
  readonly #options: SoakBotOptions;
  readonly #sent: SentPosition[] = [];
  readonly #seen = new Map<number, SeenPosition>();
  readonly #transform: NetTransform = { chunkX: 0, chunkZ: 0, x: 0, y: 0, z: 0, rotation: 0 };
  #client: RealtimeClient | null = null;
  #path: BotPath | null = null;
  #timer: ReturnType<typeof setInterval> | null = null;
  #lastStepMs = 0;
  #clientSeq = 0;
  #placed = false;
  #stopping = false;
  #wasConnected = false;
  #chunk: { x: number; z: number } | null = null;
  #wanted = new Set<string>();
  #chunkSizeM = 64;
  #disconnects = 0;
  #resumes = 0;
  #corrections = 0;

  constructor(options: SoakBotOptions) {
    this.index = options.index;
    this.#options = options;
  }

  /** The Net Id of the bot's Player Character (0 before the join). */
  get playerNetId(): number {
    return this.#client?.room?.playerNetId ?? 0;
  }

  /** The Room the bot is in, or null. */
  get roomId(): string | null {
    return this.#client?.room?.info.roomId ?? null;
  }

  /** Bytes received so far (all message types, before the network simulation). */
  get bytesReceived(): number {
    let total = 0;
    for (const entry of this.#client?.stats.byType() ?? []) {
      if (entry.direction === "in") total += entry.totalBytes;
    }
    return total;
  }

  /** Connections that dropped while the bot was running. */
  get disconnects(): number {
    return this.#disconnects;
  }

  /** Drops after which the bot resumed its seat. */
  get resumes(): number {
    return this.#resumes;
  }

  /** Corrections of its Player Character the server sent. */
  get corrections(): number {
    return this.#corrections;
  }

  /** Signs in, connects, quick joins the Open World and starts walking; rejects when any step fails. */
  async start(): Promise<void> {
    const options = this.#options;
    const token = await signInGuest(
      options.serverUrl,
      `Soak bot ${options.index + 1}`,
      options.fetch,
    );
    const client = createRealtimeClient({
      serverUrl: options.serverUrl,
      accessToken: () => token,
      simulation: options.simulation,
      ...(options.webSocket === undefined ? {} : { webSocket: options.webSocket }),
    });
    this.#client = client;
    let spawn: NetTransform | null = null;
    client.on("RoomJoined", (joined) => {
      spawn = joined.spawn;
    });
    client.on("Snapshot", (snapshot) => this.#record(snapshot));
    client.on("Correction", (correction) => {
      if (correction.netId !== this.playerNetId) return;
      this.#corrections++;
      const position = dequantizePosition(correction.transform, this.#chunkSizeM, {
        x: 0,
        y: 0,
        z: 0,
      });
      this.#path?.reset(position);
    });
    client.onStatus(() => this.#onStatus());
    const welcome = await client.connect();
    this.#chunkSizeM = welcome.chunkSizeMeters;
    await client.quickJoin(options.level);
    const start = spawn === null
      ? options.fallbackSpawn
      : dequantizePosition(spawn, this.#chunkSizeM, { x: 0, y: 0, z: 0 });
    this.#path = new BotPath({ seed: botSeed(options.seed, options.index), spawn: start });
    this.#lastStepMs = performance.now();
    this.#step();
    this.#timer = setInterval(() => this.#step(), 1000 / welcome.tickRateHz);
  }

  /** Stops walking and closes the connection. */
  stop(): void {
    this.#stopping = true;
    if (this.#timer !== null) clearInterval(this.#timer);
    this.#timer = null;
    this.#client?.close();
  }

  /**
   * The distance from `position` to the nearest position this bot sent between
   * `serverTimeMs - beforeMs` and `serverTimeMs + afterMs`, or null when it sent none then.
   */
  nearestSent(
    position: BotPosition,
    serverTimeMs: number,
    beforeMs = 3000,
    afterMs = 500,
  ): number | null {
    let best: number | null = null;
    for (const sent of this.#sent) {
      if (
        sent.serverTimeMs < serverTimeMs - beforeMs || sent.serverTimeMs > serverTimeMs + afterMs
      ) continue;
      const distance = Math.hypot(sent.x - position.x, sent.y - position.y, sent.z - position.z);
      if (best === null || distance < best) best = distance;
    }
    return best;
  }

  /** The latest position this bot saw of `netId`, or undefined. */
  seenOf(netId: number): SeenPosition | undefined {
    return this.#seen.get(netId);
  }

  #onStatus(): void {
    const client = this.#client;
    if (client === null) return;
    if (client.status === "connected") {
      if (this.#wasConnected === false && client.welcome?.resumed === true) this.#resumes++;
      this.#wasConnected = true;
      return;
    }
    if (
      this.#wasConnected && !this.#stopping &&
      (client.status === "reconnecting" || client.status === "closed")
    ) {
      this.#disconnects++;
    }
    this.#wasConnected = false;
  }

  #step(): void {
    const client = this.#client;
    const path = this.#path;
    if (client === null || path === null || client.status !== "connected" || client.room === null) {
      return;
    }
    const now = performance.now();
    const position = path.advance((now - this.#lastStepMs) / 1000);
    this.#lastStepMs = now;
    this.#requestChunks(position);
    quantizePosition(position, this.#chunkSizeM, this.#transform);
    const yaw = Math.atan2(-path.velocity.z, path.velocity.x);
    this.#transform.rotation = quantizeRotation({
      x: 0,
      y: Math.sin(yaw / 2),
      z: 0,
      w: Math.cos(yaw / 2),
    });
    const room = client.room;
    client.send({
      type: "OwnedUpdate",
      data: {
        clientSeq: ++this.#clientSeq,
        playerId: room.playerId,
        entities: [{
          netId: room.playerNetId,
          transform: { ...this.#transform },
          velocity: quantizeVelocity(path.velocity, { x: 0, y: 0, z: 0 }),
          teleport: false,
          level: room.info.level,
          prefab: this.#placed || this.#options.prefab === "" ? null : this.#options.prefab,
          components: [],
          removedComponents: [],
        }],
      },
    });
    this.#placed = true;
    // What the server stores: the quantized position (mm), at the server time the bot estimates.
    const stored = dequantizePosition(this.#transform, this.#chunkSizeM, { x: 0, y: 0, z: 0 });
    this.#sent.push({
      serverTimeMs: client.clock.serverNow(),
      x: stored.x,
      y: stored.y,
      z: stored.z,
    });
    const oldest = client.clock.serverNow() - SENT_HISTORY_MS;
    while (this.#sent.length > 0 && this.#sent[0].serverTimeMs < oldest) this.#sent.shift();
  }

  /** Wants the `low` rings around the bot's Chunk when it changed; releases what fell out. */
  #requestChunks(position: BotPosition): void {
    const client = this.#client!;
    const x = Math.floor(position.x / this.#chunkSizeM);
    const z = Math.floor(position.z / this.#chunkSizeM);
    if (this.#chunk !== null && this.#chunk.x === x && this.#chunk.z === z) return;
    this.#chunk = { x, z };
    client.chunks.request(ringWants(x, z));
    const keep = LOW_RINGS.lowDetail + RELEASE_MARGIN;
    const released: { x: number; z: number }[] = [];
    const wanted = new Set<string>();
    for (const id of this.#wanted) {
      const [cx, cz] = id.split(",").map(Number);
      if (Math.max(Math.abs(cx - x), Math.abs(cz - z)) > keep) released.push({ x: cx, z: cz });
      else wanted.add(id);
    }
    for (let dz = -LOW_RINGS.lowDetail; dz <= LOW_RINGS.lowDetail; dz++) {
      for (let dx = -LOW_RINGS.lowDetail; dx <= LOW_RINGS.lowDetail; dx++) {
        wanted.add(`${x + dx},${z + dz}`);
      }
    }
    this.#wanted = wanted;
    if (released.length > 0) client.chunks.release(released);
  }

  #record(
    snapshot: {
      serverTick: number;
      serverTimeMs: number;
      spawns: readonly { netId: number; transform: NetTransform }[];
      updates: readonly { netId: number; transform: NetTransform | null }[];
    },
  ): void {
    for (const spawn of snapshot.spawns) this.#see(spawn.netId, spawn.transform, snapshot);
    for (const update of snapshot.updates) {
      if (update.transform !== null) this.#see(update.netId, update.transform, snapshot);
    }
  }

  #see(
    netId: number,
    transform: NetTransform,
    snapshot: { serverTick: number; serverTimeMs: number },
  ): void {
    const position = dequantizePosition(transform, this.#chunkSizeM, { x: 0, y: 0, z: 0 });
    this.#seen.set(netId, {
      serverTick: snapshot.serverTick,
      serverTimeMs: snapshot.serverTimeMs,
      x: position.x,
      y: position.y,
      z: position.z,
    });
  }
}

/** The Chunk wants of the `low` rings around Chunk (`x`, `z`): full detail to the render ring, low beyond. */
export function ringWants(
  x: number,
  z: number,
): { key: { x: number; z: number }; detail: "full" | "low"; priority: "now" | "ahead" }[] {
  const wants: {
    key: { x: number; z: number };
    detail: "full" | "low";
    priority: "now" | "ahead";
  }[] = [];
  for (let dz = -LOW_RINGS.lowDetail; dz <= LOW_RINGS.lowDetail; dz++) {
    for (let dx = -LOW_RINGS.lowDetail; dx <= LOW_RINGS.lowDetail; dx++) {
      const ring = Math.max(Math.abs(dx), Math.abs(dz));
      wants.push({
        key: { x: x + dx, z: z + dz },
        detail: ring <= LOW_RINGS.render ? "full" : "low",
        priority: ring <= LOW_RINGS.simulate ? "now" : "ahead",
      });
    }
  }
  return wants.sort((a, b) => ringOf(a.key, x, z) - ringOf(b.key, x, z));
}

function ringOf(key: { x: number; z: number }, x: number, z: number): number {
  return Math.max(Math.abs(key.x - x), Math.abs(key.z - z));
}

/**
 * Signs in a tab-scoped Guest Account through `@toyart/net` and returns its Access Token (the net
 * client keeps it private, so it is read from the sign-in answer as it passes through `fetch`).
 */
export async function signInGuest(
  serverUrl: string,
  displayName: string,
  baseFetch: typeof fetch = (input, init) => globalThis.fetch(input, init),
): Promise<string> {
  let token: string | null = null;
  const watching: typeof fetch = async (input, init) => {
    const response = await baseFetch(input, init);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (response.ok && new URL(url, serverUrl).pathname === "/api/auth/guest") {
      const body = await response.clone().json() as { accessToken?: unknown };
      if (typeof body.accessToken === "string") token = body.accessToken;
    }
    return response;
  };
  const net = createNetClient({ serverUrl, fetch: watching });
  try {
    await net.auth.guest({ displayName, persistent: false });
  } finally {
    net.dispose();
  }
  if (token === null) throw new Error("the guest sign-in answered without an access token");
  return token;
}
