/**
 * The realtime part of `deno task server:smoke` (QA-11, M09 contract §15.3): with a guest's Access
 * Token, open `/ws` with the `toyart-msgpack` subprotocol, send `Hello`, expect `Welcome`, quick join
 * a Level, expect `RoomJoined` and one `Snapshot`. Every byte goes through the generated TS codec of
 * `@toyart/net`, so against a Native AOT binary this proves the server's source-generated
 * MessagePack formatters and resolver work without reflection.
 *
 * @module
 */

import {
  PROTOCOL_SCHEMA_HASH,
  PROTOCOL_VERSION,
  type ProtocolMessage,
  type ProtocolMessageType,
  type ToServerMessage,
} from "../../packages/net/src/generated/protocol.g.ts";
import { decodeMessage, encodeMessage } from "../../packages/net/src/generated/protocol_codec.g.ts";

/** The subprotocol of the binary encoding. */
export const REALTIME_SUBPROTOCOL = "toyart-msgpack";

/** The Level key the smoke test quick joins (the server only checks the key pattern in M09). */
export const SMOKE_LEVEL = "level.smoke";

/** How long the smoke test waits for each expected message. */
export const REALTIME_TIMEOUT_MS = 10_000;

/** The part of a WebSocket the smoke test uses (Deno's global `WebSocket` satisfies it). */
export interface SmokeSocket {
  binaryType: "arraybuffer" | "blob";
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: Uint8Array): void;
  close(code?: number, reason?: string): void;
}

/** Opens a socket to `url` offering exactly `protocol`. */
export type SmokeSocketFactory = (url: string, protocol: string) => SmokeSocket;

/** What the realtime smoke test saw. */
export interface RealtimeSmokeResult {
  readonly playerId: number;
  readonly roomId: string;
  readonly playerNetId: number;
  readonly snapshotTick: number;
}

/** The `ws(s)://…/ws` URL of a server origin (`http(s)://host:port`). */
export function realtimeUrl(origin: string): string {
  const url = new URL("/ws", origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

const denoWebSocket: SmokeSocketFactory = (url, protocol) =>
  new WebSocket(url, protocol) as unknown as SmokeSocket;

/**
 * Runs Hello → Welcome → QuickJoin → RoomJoined → Snapshot against `origin` and closes the socket.
 * Rejects with the server's TAE code on `Refused`, `RoomRefused` or `Disconnect`, on a close before
 * the next expected message, and after `timeoutMs` without it.
 */
export async function runRealtimeSmoke(
  origin: string,
  accessToken: string,
  open: SmokeSocketFactory = denoWebSocket,
  timeoutMs: number = REALTIME_TIMEOUT_MS,
): Promise<RealtimeSmokeResult> {
  const connection = new SmokeConnection(
    open(realtimeUrl(origin), REALTIME_SUBPROTOCOL),
    timeoutMs,
  );
  try {
    await connection.opened;
    connection.send({
      type: "Hello",
      data: {
        protocolVersion: PROTOCOL_VERSION,
        schemaHash: PROTOCOL_SCHEMA_HASH,
        // Empty skips the engine version check (M17 §4.3): the binary may be a pre-release pack.
        engineVersion: "",
        accessToken,
        resumeToken: "",
        clientTimeMs: Date.now(),
      },
    });
    const welcome = await connection.expect("Welcome");
    connection.send({
      type: "QuickJoin",
      data: { requestId: 1, level: SMOKE_LEVEL, components: [] },
    });
    const joined = await connection.expect("RoomJoined");
    const snapshot = await connection.expect("Snapshot");
    if (joined.room.level !== SMOKE_LEVEL || joined.playerId !== welcome.playerId) {
      throw new Error(
        `RoomJoined does not match: level ${joined.room.level}, Player ${joined.playerId} (Welcome ${welcome.playerId})`,
      );
    }
    return {
      playerId: welcome.playerId,
      roomId: joined.room.roomId,
      playerNetId: joined.playerNetId,
      snapshotTick: snapshot.serverTick,
    };
  } finally {
    connection.close();
  }
}

type DataOf<T extends ProtocolMessageType> = Extract<ProtocolMessage, { type: T }>["data"];

/** One socket with a queue of decoded messages and promise-based waits. */
class SmokeConnection {
  readonly opened: Promise<void>;
  readonly #socket: SmokeSocket;
  readonly #timeoutMs: number;
  readonly #queue: ProtocolMessage[] = [];
  #failure: Error | null = null;
  #wake: (() => void) | null = null;

  constructor(socket: SmokeSocket, timeoutMs: number) {
    this.#socket = socket;
    this.#timeoutMs = timeoutMs;
    socket.binaryType = "arraybuffer";
    this.opened = new Promise((resolve, reject) => {
      socket.onopen = () => resolve();
      socket.onerror = () => {
        const error = new Error("the realtime WebSocket failed to open or errored");
        this.#fail(error);
        reject(error);
      };
    });
    this.opened.catch(() => {}); // observed by the caller's await
    socket.onmessage = (event) => {
      try {
        if (!(event.data instanceof ArrayBuffer)) {
          throw new Error("expected a binary frame on toyart-msgpack");
        }
        this.#queue.push(decodeMessage(new Uint8Array(event.data)));
      } catch (error) {
        this.#fail(error instanceof Error ? error : new Error(String(error)));
      }
      this.#wake?.();
    };
    socket.onclose = (event) => {
      this.#fail(
        new Error(`the server closed the realtime connection (${event.code} ${event.reason})`),
      );
    };
  }

  send(message: ToServerMessage): void {
    this.#socket.send(encodeMessage(message).slice());
  }

  /** The next message of `type`; Pongs, Snapshots and others before it are skipped. */
  async expect<T extends ProtocolMessageType>(type: T): Promise<DataOf<T>> {
    const deadline = Date.now() + this.#timeoutMs;
    while (true) {
      const message = this.#queue.shift();
      if (message !== undefined) {
        refuseOnError(message);
        if (message.type === type) return message.data as DataOf<T>;
        continue;
      }
      if (this.#failure !== null) throw this.#failure;
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`no ${type} within ${this.#timeoutMs} ms`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        this.#wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.#wake = null;
    }
  }

  close(): void {
    this.#socket.onclose = null;
    this.#socket.onmessage = null;
    try {
      this.#socket.close(1000, "smoke test done");
    } catch {
      // already closed
    }
  }

  #fail(error: Error): void {
    this.#failure ??= error;
    this.#wake?.();
  }
}

/** Throws for the server's answers that end the smoke test. */
function refuseOnError(message: ProtocolMessage): void {
  switch (message.type) {
    case "Refused":
      throw new Error(
        `the server refused the Hello: ${message.data.code} ${message.data.reason} ${message.data.message}`,
      );
    case "RoomRefused":
      throw new Error(
        `the server refused the quick join: ${message.data.code} ${message.data.reason}`,
      );
    case "Disconnect":
      throw new Error(
        `the server disconnected: ${message.data.code} ${message.data.reason} ${message.data.message}`,
      );
  }
}
