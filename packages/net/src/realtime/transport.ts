/**
 * One WebSocket of the realtime client (M09 contract §7.2, NET-01): one message per frame (binary
 * MessagePack or JSON text), the send queue with `OwnedUpdate` coalescing under backpressure, the
 * decode of incoming frames with `CLIENT_DECODE_LIMITS`, the traffic counters (before the
 * simulator) and the simulator's delay lines in both directions.
 *
 * The message codec loads on demand (M18 §2.3, `protocol_codec_loader.ts`): until it is there the
 * transport holds back `onOpen` (so `Hello` is sent once it can be encoded) and keeps received
 * frames to decode them afterwards. When it fails to load, the transport closes like a failed
 * socket (`onClose` with code 1006), and the client's reconnect path tries again.
 *
 * A transport lives for one socket; the client makes a new one for every connection attempt.
 * `close()` detaches it: after that no hook is called. When the socket closes while the simulator
 * still holds received frames, they are delivered first and `onClose` follows the last one.
 *
 * Internal module.
 *
 * @module
 */

import { isToyArtError, type ToyArtError } from "@toyart/core";
import {
  messageDirection,
  type OwnedUpdate,
  type ProtocolMessage,
  type ProtocolMessageType,
  type ToClientMessage,
} from "../generated/protocol.g.ts";
import { MessagePackWriter } from "../wire/msgpack_writer.ts";
import { CLIENT_DECODE_LIMITS } from "../wire/wire_limits.ts";
import type { NetStatsRecorder } from "./net_stats.ts";
import { mergeOwnedUpdates } from "./owned_update_merge.ts";
import type { NetworkSimulator, SimulatedDelay } from "./network_simulation.ts";
import { realtimeErrors } from "./realtime_errors.ts";
import {
  loadedProtocolCodec,
  loadProtocolCodec,
  type ProtocolCodec,
} from "./protocol_codec_loader.ts";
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
  /** The unencoded message (queued OwnedUpdates are merged under backpressure). */
  readonly message: ProtocolMessage;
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
  #opened = false;
  /** The message codec, or null while it loads. */
  #codec: ProtocolCodec | null = loadedProtocolCodec();
  /** The socket opened while the codec was still loading: `onOpen` runs once it is there. */
  #openPending = false;
  /** Frames received while the codec was still loading, in arrival order. */
  readonly #framesBeforeCodec: unknown[] = [];
  /** The socket closed while received frames still waited for their simulated delay. */
  #socketGone = false;
  /** The close event held back until those frames are delivered. */
  #pendingClose: { readonly code: number; readonly reason: string } | null = null;

  constructor(socket: WebSocketLike, context: TransportContext, hooks: TransportHooks) {
    this.#socket = socket;
    this.#context = context;
    this.#hooks = hooks;
    socket.binaryType = "arraybuffer";
    socket.onopen = () => {
      if (this.#closed) return;
      this.#opened = true;
      if (this.#codec === null) {
        this.#openPending = true;
        return;
      }
      this.#hooks.onOpen();
      this.#flushOutgoing();
    };
    socket.onmessage = (event) => this.#receive(event.data);
    socket.onclose = (event) => {
      if (this.#closed) return;
      if (this.#incoming.length > 0) {
        // Frames still in the simulator's delay line (for example a Disconnect or Refused sent
        // right before the close) are delivered first; onClose follows the last of them.
        this.#socketGone = true;
        this.#pendingClose = { code: event.code, reason: event.reason };
        this.#detachSocket();
        this.#flushIncoming();
        return;
      }
      this.#detach();
      this.#hooks.onClose(event.code, event.reason);
    };
    socket.onerror = () => {
      // A close event always follows an error; the reconnect path runs from there.
    };
    if (this.#codec === null) {
      loadProtocolCodec().then(
        (codec) => this.#codecLoaded(codec),
        (error: unknown) => this.#codecFailed(error),
      );
    }
  }

  /** True once the socket opened (TAE8101's `stage` tells a missing `/ws` from a refusal). */
  get opened(): boolean {
    return this.#opened;
  }

  /** True once `close()` ran or the socket closed. */
  get closed(): boolean {
    return this.#closed || this.#socketGone;
  }

  /** Messages queued and not yet handed to the socket. */
  get queuedMessages(): number {
    return this.#outgoing.length;
  }

  /**
   * Encodes and queues a message, then flushes what is due. Throws TAE8107 for an invalid
   * message. Under backpressure the queued `OwnedUpdate`s are merged into a newer one
   * (`mergeOwnedUpdates`), so only one stays queued and none of their deltas is lost.
   */
  send(message: ProtocolMessage): void {
    if (this.#closed || this.#socketGone) return;
    if (message.type === "OwnedUpdate" && this.#socket.bufferedAmount > BACKPRESSURE_BYTES) {
      message = { type: "OwnedUpdate", data: this.#coalesceOwnedUpdates(message.data) };
    }
    const codec = this.#codec;
    if (codec === null) {
      // onOpen waits for the codec, and every message is sent after it (Hello first).
      throw new Error("RealtimeTransport.send() ran before the message codec loaded");
    }
    const payload = this.#context.encoding === "json"
      ? codec.encodeMessageJson(message)
      : codec.encodeMessage(message, this.#writer).slice();
    const bytes = typeof payload === "string" ? utf8Length(payload) : payload.byteLength;
    this.#context.stats.record("out", message.type, bytes);
    const due = this.#simulate(this.#lastOutDue);
    this.#lastOutDue = due;
    this.#outgoing.push({ type: message.type, message, payload, due });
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

  /**
   * Removes the queued OwnedUpdates of `newest`'s Player and returns `newest` with their deltas
   * merged in. Updates of the connection's other Players (guest seats, M20 §11.5) stay queued: an
   * update speaks for one Player.
   */
  #coalesceOwnedUpdates(newest: OwnedUpdate): OwnedUpdate {
    let merged: OwnedUpdate | null = null;
    for (let i = 0; i < this.#outgoing.length; i++) {
      const entry = this.#outgoing[i];
      if (entry.message.type !== "OwnedUpdate") continue;
      if (entry.message.data.playerId !== newest.playerId) continue;
      merged = merged === null ? entry.message.data : mergeOwnedUpdates(merged, entry.message.data);
      this.#outgoing.splice(i, 1);
      i -= 1;
    }
    return merged === null ? newest : mergeOwnedUpdates(merged, newest);
  }

  #detach(): void {
    this.#closed = true;
    this.#detachSocket();
    if (this.#inTimer !== null) this.#context.timers.clearTimeout(this.#inTimer);
    this.#inTimer = null;
    this.#incoming.length = 0;
  }

  /** Drops the socket's handlers and the send queue; received frames stay queued. */
  #detachSocket(): void {
    this.#socket.onopen = null;
    this.#socket.onmessage = null;
    this.#socket.onclose = null;
    this.#socket.onerror = null;
    if (this.#outTimer !== null) this.#context.timers.clearTimeout(this.#outTimer);
    this.#outTimer = null;
    this.#outgoing.length = 0;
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
    if (this.#closed || this.#socketGone || this.#outTimer !== null) return;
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

  /** The codec arrived: the held-back `onOpen`, then the frames that waited for it. */
  #codecLoaded(codec: ProtocolCodec): void {
    if (this.#closed) return;
    this.#codec = codec;
    if (this.#openPending) {
      this.#openPending = false;
      this.#hooks.onOpen();
      this.#flushOutgoing();
    }
    const frames = this.#framesBeforeCodec.splice(0);
    for (const frame of frames) this.#receive(frame);
  }

  /** The codec did not load: the transport closes like a failed socket. */
  #codecFailed(error: unknown): void {
    if (this.#closed) return;
    this.#detach();
    try {
      this.#socket.close();
    } catch {
      // Already closing; nothing left to do.
    }
    const reason = error instanceof Error ? error.message : String(error);
    this.#hooks.onClose(1006, `the message codec did not load: ${reason}`);
  }

  #receive(data: unknown): void {
    if (this.#closed || this.#socketGone) return;
    const codec = this.#codec;
    if (codec === null) {
      this.#framesBeforeCodec.push(data);
      return;
    }
    let message: ProtocolMessage;
    let bytes: number;
    try {
      const binary = frameBytes(data);
      if (binary !== null) {
        bytes = binary.byteLength;
        message = codec.decodeMessage(binary, CLIENT_DECODE_LIMITS);
      } else if (typeof data === "string") {
        bytes = utf8Length(data);
        message = codec.decodeMessageJson(data, CLIENT_DECODE_LIMITS);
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
    const pendingClose = this.#pendingClose;
    if (pendingClose !== null && this.#incoming.length === 0) {
      this.#pendingClose = null;
      // A handler that already called close() (for example after Disconnect{kicked}) wins.
      if (this.#closed) return;
      this.#detach();
      this.#hooks.onClose(pendingClose.code, pendingClose.reason);
    }
  }
}
