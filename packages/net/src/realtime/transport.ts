/**
 * One WebSocket of the realtime client (M09 contract §7.2, NET-01): one message per frame (binary
 * MessagePack or JSON text), the send queue with `OwnedUpdate` coalescing under backpressure, the
 * decode of incoming frames with `CLIENT_DECODE_LIMITS`, the traffic counters (before the
 * simulator) and the simulator's delay lines in both directions.
 *
 * A transport lives for one socket; the client makes a new one for every connection attempt.
 * `close()` detaches it: after that no hook is called.
 *
 * Internal module.
 *
 * @module
 */

import { isToyArtError, type ToyArtError } from "@toyart/core";
import {
  decodeMessage,
  decodeMessageJson,
  encodeMessage,
  encodeMessageJson,
  messageDirection,
  type ProtocolMessage,
  type ProtocolMessageType,
  type ToClientMessage,
} from "../generated/protocol.g.ts";
import { MessagePackWriter } from "../wire/msgpack_writer.ts";
import { CLIENT_DECODE_LIMITS } from "../wire/wire_limits.ts";
import type { NetStatsRecorder } from "./net_stats.ts";
import type { NetworkSimulator, SimulatedDelay } from "./network_simulation.ts";
import { realtimeErrors } from "./realtime_errors.ts";
import type { RealtimeEncoding, RealtimeTimers, WebSocketLike } from "./realtime_types.ts";

/** Above this many unsent bytes in the socket, queued `OwnedUpdate`s are coalesced (TUNED 1 MB). */
export const BACKPRESSURE_BYTES = 1024 * 1024;
/** How often a backpressured queue checks the socket again (TUNED). */
export const BACKPRESSURE_POLL_MS = 50;

/** `WebSocket.OPEN`. */
const OPEN = 1;

/** What a transport tells its client. */
export interface TransportHooks {
  /** The socket opened. */
  onOpen(): void;
  /** A frame arrived (before the simulator's delay): the liveness signal. */
  onReceive(): void;
  /** A decoded server message, after the simulator's delay, in arrival order. */
  onMessage(message: ToClientMessage): void;
  /** A frame could not be decoded (TAE8107). */
  onInvalid(error: ToyArtError): void;
  /** The socket closed or failed without `close()`. */
  onClose(code: number, reason: string): void;
}

/** What a transport needs from its client. */
export interface TransportContext {
  readonly encoding: RealtimeEncoding;
  readonly now: () => number;
  readonly timers: RealtimeTimers;
  readonly simulator: NetworkSimulator;
  readonly stats: NetStatsRecorder;
}

interface OutgoingEntry {
  readonly type: ProtocolMessageType;
  readonly payload: Uint8Array | string;
  readonly due: number;
}

interface IncomingEntry {
  readonly message: ToClientMessage;
  readonly due: number;
}

/** UTF-8 byte length of a string, without encoding it. */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

/** The bytes of a binary frame, or null when `data` is not binary. */
function frameBytes(data: unknown): Uint8Array | null {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return null;
}

/** One socket with its queues. */
export class RealtimeTransport {
  readonly #socket: WebSocketLike;
  readonly #context: TransportContext;
  readonly #hooks: TransportHooks;
  readonly #writer = new MessagePackWriter();
  readonly #delay: SimulatedDelay = { due: 0, lost: false };
  readonly #outgoing: OutgoingEntry[] = [];
  readonly #incoming: IncomingEntry[] = [];
  #lastOutDue = Number.NEGATIVE_INFINITY;
  #lastInDue = Number.NEGATIVE_INFINITY;
  #outTimer: number | null = null;
  #inTimer: number | null = null;
  #closed = false;

  constructor(socket: WebSocketLike, context: TransportContext, hooks: TransportHooks) {
    this.#socket = socket;
    this.#context = context;
    this.#hooks = hooks;
    socket.binaryType = "arraybuffer";
    socket.onopen = () => {
      if (this.#closed) return;
      this.#hooks.onOpen();
      this.#flushOutgoing();
    };
    socket.onmessage = (event) => this.#receive(event.data);
    socket.onclose = (event) => {
      if (this.#closed) return;
      this.#detach();
      this.#hooks.onClose(event.code, event.reason);
    };
    socket.onerror = () => {
      // A close event always follows an error; the reconnect path runs from there.
    };
  }

  /** True once `close()` ran or the socket closed. */
  get closed(): boolean {
    return this.#closed;
  }

  /** Messages queued and not yet handed to the socket. */
  get queuedMessages(): number {
    return this.#outgoing.length;
  }

  /**
   * Encodes and queues a message, then flushes what is due. Throws TAE8107 for an invalid
   * message. Under backpressure a queued `OwnedUpdate` is replaced by a newer one.
   */
  send(message: ProtocolMessage): void {
    if (this.#closed) return;
    const payload = this.#context.encoding === "json"
      ? encodeMessageJson(message)
      : encodeMessage(message, this.#writer).slice();
    const bytes = typeof payload === "string" ? utf8Length(payload) : payload.byteLength;
    this.#context.stats.record("out", message.type, bytes);
    if (message.type === "OwnedUpdate" && this.#socket.bufferedAmount > BACKPRESSURE_BYTES) {
      for (let i = this.#outgoing.length - 1; i >= 0; i--) {
        if (this.#outgoing[i].type === "OwnedUpdate") this.#outgoing.splice(i, 1);
      }
    }
    const due = this.#simulate(this.#lastOutDue);
    this.#lastOutDue = due;
    this.#outgoing.push({ type: message.type, payload, due });
    this.#flushOutgoing();
  }

  /** Closes the socket with `code` and detaches: no hook runs afterwards. */
  close(code: number, reason: string): void {
    if (this.#closed) return;
    this.#detach();
    try {
      this.#socket.close(code, reason);
    } catch {
      // Already closing; nothing left to do.
    }
  }

  #detach(): void {
    this.#closed = true;
    this.#socket.onopen = null;
    this.#socket.onmessage = null;
    this.#socket.onclose = null;
    this.#socket.onerror = null;
    if (this.#outTimer !== null) this.#context.timers.clearTimeout(this.#outTimer);
    if (this.#inTimer !== null) this.#context.timers.clearTimeout(this.#inTimer);
    this.#outTimer = null;
    this.#inTimer = null;
    this.#outgoing.length = 0;
    this.#incoming.length = 0;
  }

  /** The due time of the next message on a delay line; counts simulated loss. */
  #simulate(previousDue: number): number {
    const simulator = this.#context.simulator;
    const enabled = simulator.enabled;
    simulator.delay(this.#context.now(), previousDue, this.#delay);
    if (enabled) this.#context.stats.recordSimulated(this.#delay.lost);
    return this.#delay.due;
  }

  #flushOutgoing(): void {
    if (this.#closed || this.#outTimer !== null) return;
    if (this.#socket.readyState !== OPEN) return; // onopen flushes
    const now = this.#context.now();
    while (this.#outgoing.length > 0) {
      const head = this.#outgoing[0];
      if (head.due > now) {
        this.#scheduleOut(head.due - now);
        return;
      }
      if (this.#socket.bufferedAmount > BACKPRESSURE_BYTES) {
        this.#scheduleOut(BACKPRESSURE_POLL_MS);
        return;
      }
      this.#outgoing.shift();
      this.#socket.send(head.payload);
    }
  }

  #scheduleOut(delayMs: number): void {
    this.#outTimer = this.#context.timers.setTimeout(() => {
      this.#outTimer = null;
      this.#flushOutgoing();
    }, delayMs);
  }

  #receive(data: unknown): void {
    if (this.#closed) return;
    let message: ProtocolMessage;
    let bytes: number;
    try {
      const binary = frameBytes(data);
      if (binary !== null) {
        bytes = binary.byteLength;
        message = decodeMessage(binary, CLIENT_DECODE_LIMITS);
      } else if (typeof data === "string") {
        bytes = utf8Length(data);
        message = decodeMessageJson(data, CLIENT_DECODE_LIMITS);
      } else {
        throw realtimeErrors.invalidMessage({
          path: "",
          offset: null,
          reason: "the frame is neither binary nor text",
        });
      }
      if (messageDirection(message.type) !== "toClient") {
        throw realtimeErrors.invalidMessage({
          path: message.type,
          offset: null,
          reason: "the server sent a toServer message",
        });
      }
    } catch (error) {
      const invalid = isToyArtError(error) ? error : realtimeErrors.invalidMessage({
        path: "",
        offset: null,
        reason: error instanceof Error ? error.message : String(error),
      });
      this.#hooks.onInvalid(invalid);
      return;
    }
    this.#context.stats.record("in", message.type, bytes);
    this.#hooks.onReceive();
    if (this.#closed) return;
    const due = this.#simulate(this.#lastInDue);
    this.#lastInDue = due;
    const toClient = message as ToClientMessage;
    if (this.#incoming.length === 0 && due <= this.#context.now()) {
      this.#hooks.onMessage(toClient);
      return;
    }
    this.#incoming.push({ message: toClient, due });
    this.#flushIncoming();
  }

  #flushIncoming(): void {
    if (this.#closed || this.#inTimer !== null) return;
    while (this.#incoming.length > 0 && !this.#closed) {
      const head = this.#incoming[0];
      const now = this.#context.now();
      if (head.due > now) {
        this.#inTimer = this.#context.timers.setTimeout(() => {
          this.#inTimer = null;
          this.#flushIncoming();
        }, head.due - now);
        return;
      }
      this.#incoming.shift();
      this.#hooks.onMessage(head.message);
    }
  }
}
