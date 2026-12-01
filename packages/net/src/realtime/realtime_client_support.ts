/**
 * Defaults and small helpers of the realtime client (M09 contract §7): the reconnect delays and
 * timeouts, the close codes the client uses, the default timers and WebSocket factory, and the
 * public shape of a Welcome.
 *
 * Internal module.
 *
 * @module
 */

import type { Welcome } from "../generated/protocol.g.ts";
import type { RealtimeTimers, WebSocketFactory, WelcomeInfo } from "./realtime_types.ts";

/** Default reconnect delays (§7.5). */
export const DEFAULT_RECONNECT_DELAYS_MS: readonly number[] = Object.freeze([
  1000,
  2000,
  4000,
  8000,
  16000,
]);
/** Delay after the list is used up. */
export const DEFAULT_MAX_RECONNECT_DELAY_MS = 30_000;
/** Room request timeout. */
export const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;
/** No Welcome within this time after opening the socket fails the attempt (TAE8101). */
export const HANDSHAKE_TIMEOUT_MS = 10_000;

/** Close codes the client uses. */
export const CLIENT_CLOSE_CODES = Object.freeze({
  /** `close()` and encoding switches. */
  normal: 1000,
  /** `dropConnection()`. */
  dropped: 4000,
  /** No Welcome or no message in time. */
  timeout: 4001,
  /** A message could not be decoded. */
  invalidMessage: 4002,
});

/** The global timers. */
export const defaultTimers: RealtimeTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms) as unknown as number,
  clearTimeout: (handle) => clearTimeout(handle),
};

/** The default WebSocket factory: the global `WebSocket` (browsers and Deno). */
export function globalWebSocket(): WebSocketFactory {
  return (url, protocols) => {
    const WebSocketClass = (globalThis as { WebSocket?: new (u: string, p: string) => unknown })
      .WebSocket;
    if (WebSocketClass === undefined) throw new Error("there is no global WebSocket");
    return new WebSocketClass(url, protocols) as ReturnType<WebSocketFactory>;
  };
}

/** A promise with its settle functions. */
export interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

/** A new Deferred. */
export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** The public shape of a Welcome. */
export function welcomeInfo(welcome: Welcome): WelcomeInfo {
  return Object.freeze({
    connectionId: welcome.connectionId,
    playerId: welcome.playerId,
    accountId: welcome.accountId,
    displayName: welcome.displayName,
    mode: welcome.mode,
    serverEngineVersion: welcome.engineVersion,
    tickRateHz: welcome.tickRateHz,
    chunkSizeMeters: welcome.chunkSizeMeters,
    heartbeatMs: welcome.heartbeatMs,
    timeoutMs: welcome.timeoutMs,
    resumeGraceMs: welcome.resumeGraceMs,
    resumed: welcome.resumed,
    maxMessageBytes: welcome.maxMessageBytes,
    maxComponentBytes: welcome.maxComponentBytes,
  });
}
