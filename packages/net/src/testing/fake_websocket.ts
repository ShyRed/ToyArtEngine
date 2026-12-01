/**
 * An in-memory WebSocket pair for realtime tests (M09 contract §15): `FakeWebSocket` is the
 * client end (a `WebSocketLike`), `FakeServerSocket` the server end. Frames, opens and closes are
 * delivered through microtasks, so neither side ever runs inside the other's call, as with a real
 * socket. Binary frames reach the client as `ArrayBuffer` copies.
 *
 * Tests only; import it by relative path. No network permission is needed.
 *
 * @module
 */

import type { WebSocketFactory, WebSocketLike } from "../realtime/realtime_types.ts";

/** `WebSocket.readyState` values. */
export const READY_STATE = Object.freeze({ CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });

/** A copy of a frame (the sender may reuse its buffer). */
function copyFrame(data: string | Uint8Array): string | Uint8Array {
  return typeof data === "string" ? data : data.slice();
}

/** The server end of a fake socket. */
export class FakeServerSocket {
  /** The client end. */
  readonly client: FakeWebSocket;
  /** Called with every frame the client sent (text or bytes). */
  onmessage: ((data: string | Uint8Array) => void) | null = null;
  /** Called once when the client closed the socket. */
  onclose: ((code: number, reason: string) => void) | null = null;
  #closed = false;

  constructor(client: FakeWebSocket) {
    this.client = client;
  }

  /** The URL the client opened. */
  get url(): string {
    return this.client.url;
  }

  /** The subprotocol the client offered. */
  get offeredProtocol(): string {
    return this.client.offeredProtocol;
  }

  /** True once either side closed. */
  get closed(): boolean {
    return this.#closed;
  }

  /** Completes the opening handshake with the offered subprotocol. */
  accept(): void {
    if (this.client.readyState !== READY_STATE.CONNECTING) return;
    queueMicrotask(() => this.client.serverOpened());
  }

  /** Fails the opening handshake (the client sees an error and close 1006). */
  fail(): void {
    if (this.#closed) return;
    this.#closed = true;
    queueMicrotask(() => this.client.serverClosed(1006, "", true));
  }

  /** Sends one frame to the client. */
  send(data: string | Uint8Array): void {
    if (this.#closed) return;
    const frame = copyFrame(data);
    queueMicrotask(() => this.client.serverSent(frame));
  }

  /** Closes the socket from the server side. */
  close(code = 1000, reason = ""): void {
    if (this.#closed) return;
    this.#closed = true;
    queueMicrotask(() => this.client.serverClosed(code, reason, false));
  }

  /** @internal The client closed. */
  clientClosed(code: number, reason: string): void {
    if (this.#closed) return;
    this.#closed = true;
    this.onclose?.(code, reason);
  }

  /** @internal The client sent a frame. */
  clientSent(data: string | Uint8Array): void {
    if (!this.#closed) this.onmessage?.(data);
  }
}

/** The client end of a fake socket. */
export class FakeWebSocket implements WebSocketLike {
  binaryType: "arraybuffer" | "blob" = "blob";
  readyState: number = READY_STATE.CONNECTING;
  protocol = "";
  /** Unsent bytes as the client sees them; tests set it to simulate backpressure. */
  bufferedAmount = 0;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  readonly url: string;
  readonly offeredProtocol: string;
  /** Every frame the client sent, in order. */
  readonly sent: (string | Uint8Array)[] = [];
  /** The close code and reason once closed. */
  closeEvent: { code: number; reason: string } | null = null;
  readonly server: FakeServerSocket;

  constructor(url: string, protocol: string) {
    this.url = url;
    this.offeredProtocol = protocol;
    this.server = new FakeServerSocket(this);
  }

  send(data: string | Uint8Array): void {
    if (this.readyState !== READY_STATE.OPEN) {
      throw new Error(`FakeWebSocket.send in readyState ${this.readyState}`);
    }
    const frame = copyFrame(data);
    this.sent.push(frame);
    queueMicrotask(() => this.server.clientSent(frame));
  }

  close(code = 1000, reason = ""): void {
    if (this.readyState === READY_STATE.CLOSED || this.readyState === READY_STATE.CLOSING) return;
    this.readyState = READY_STATE.CLOSING;
    queueMicrotask(() => {
      this.server.clientClosed(code, reason);
      this.#finishClose(code, reason);
    });
  }

  /** @internal The server accepted. */
  serverOpened(): void {
    if (this.readyState !== READY_STATE.CONNECTING) return;
    this.readyState = READY_STATE.OPEN;
    this.protocol = this.offeredProtocol;
    this.onopen?.({ type: "open" });
  }

  /** @internal The server sent a frame. */
  serverSent(frame: string | Uint8Array): void {
    if (this.readyState !== READY_STATE.OPEN) return;
    const data = typeof frame === "string" ? frame : frame.slice().buffer;
    this.onmessage?.({ data });
  }

  /** @internal The server closed or refused the socket. */
  serverClosed(code: number, reason: string, error: boolean): void {
    if (this.readyState === READY_STATE.CLOSED) return;
    if (error) this.onerror?.({ type: "error" });
    this.#finishClose(code, reason);
  }

  #finishClose(code: number, reason: string): void {
    if (this.readyState === READY_STATE.CLOSED) return;
    this.readyState = READY_STATE.CLOSED;
    this.closeEvent = { code, reason };
    this.onclose?.({ code, reason });
  }
}

/**
 * A WebSocketFactory over fake sockets: every socket the client opens is handed to `onConnection`
 * (which calls `accept()`, `fail()` or nothing) and kept in `sockets`.
 */
export function createFakeWebSocketFactory(
  onConnection: (socket: FakeServerSocket) => void,
): { readonly factory: WebSocketFactory; readonly sockets: readonly FakeWebSocket[] } {
  const sockets: FakeWebSocket[] = [];
  const factory: WebSocketFactory = (url, protocols) => {
    const socket = new FakeWebSocket(url, protocols);
    sockets.push(socket);
    onConnection(socket.server);
    return socket;
  };
  return { factory, sockets };
}
