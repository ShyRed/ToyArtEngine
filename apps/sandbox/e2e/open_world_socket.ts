/**
 * A headless realtime client for the Open World e2e tests (M13 §12.1): a guest's socket that
 * quick joins the sandbox Open World and sends raw `ChunkRequest`s, which a page cannot (its
 * `RealtimeChunks` never asks beyond its rings). Every byte goes through the generated codec.
 * Not a test file.
 *
 * @module
 */

import {
  type ChunkWant,
  PROTOCOL_SCHEMA_HASH,
  PROTOCOL_VERSION,
  type ProtocolMessage,
  type ProtocolMessageType,
  type ToServerMessage,
} from "../../../packages/net/src/generated/protocol.g.ts";
import {
  decodeMessage,
  encodeMessage,
} from "../../../packages/net/src/generated/protocol_codec.g.ts";
import { realtimeUrl } from "../../../tools/server/realtime_smoke.ts";

type DataOf<T extends ProtocolMessageType> = Extract<ProtocolMessage, { type: T }>["data"];

/** One msgpack socket in an Open World Room, with a queue of decoded messages. */
export class OpenWorldSocket {
  readonly #socket: WebSocket;
  readonly #queue: ProtocolMessage[] = [];
  #closed: Error | null = null;

  private constructor(socket: WebSocket) {
    this.#socket = socket;
    socket.binaryType = "arraybuffer";
    socket.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        this.#queue.push(decodeMessage(new Uint8Array(event.data)));
      }
    };
    socket.onclose = (event) => {
      this.#closed = new Error(`socket closed (${event.code} ${event.reason})`);
    };
  }

  /** Connects with `accessToken`, says Hello and quick joins `level`; resolves after RoomJoined. */
  static async join(origin: string, accessToken: string, level: string): Promise<OpenWorldSocket> {
    const socket = new WebSocket(realtimeUrl(origin), "toyart-msgpack");
    await new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve();
      socket.onerror = () => reject(new Error("the realtime WebSocket failed to open"));
    });
    const connection = new OpenWorldSocket(socket);
    connection.send({
      type: "Hello",
      data: {
        protocolVersion: PROTOCOL_VERSION,
        schemaHash: PROTOCOL_SCHEMA_HASH,
        engineVersion: "", // An empty engine version skips the engine check (M17 §4.3).
        accessToken,
        resumeToken: "",
        clientTimeMs: Date.now(),
      },
    });
    await connection.expect("Welcome");
    connection.send({ type: "QuickJoin", data: { requestId: 1, level, components: [] } });
    const joined = await connection.expect("RoomJoined");
    if (joined.openWorld === null || joined.openWorld === undefined) {
      throw new Error(`RoomJoined for ${level} carries no openWorld info`);
    }
    return connection;
  }

  /** Sends one message. */
  send(message: ToServerMessage): void {
    this.#socket.send(encodeMessage(message).slice());
  }

  /** Requests the given Chunks (`full`/`low`, priority `now`, nothing known). */
  requestChunks(wants: readonly Pick<ChunkWant, "chunkX" | "chunkZ" | "detail">[]): void {
    this.send({
      type: "ChunkRequest",
      data: {
        wants: wants.map((want) => ({
          ...want,
          priority: "now",
          knownRevision: 0,
          knownEditSeq: 0,
        })),
      },
    });
  }

  /** The next message of `type` matching `accept`; others are skipped. */
  async expect<T extends ProtocolMessageType>(
    type: T,
    accept: (data: DataOf<T>) => boolean = () => true,
    timeoutMs = 20_000,
  ): Promise<DataOf<T>> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const message = this.#queue.shift();
      if (message !== undefined) {
        if (message.type === type && accept(message.data as DataOf<T>)) {
          return message.data as DataOf<T>;
        }
        continue;
      }
      if (this.#closed !== null) throw this.#closed;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`no matching ${type} within ${timeoutMs} ms`);
  }

  /** Closes the socket. */
  close(): void {
    this.#socket.onclose = null;
    try {
      this.#socket.close(1000, "open world e2e done");
    } catch {
      // already closed
    }
  }
}
