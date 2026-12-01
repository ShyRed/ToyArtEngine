/**
 * Heartbeat and liveness of one welcomed connection (M09 contract §7.4, NET-14): `Ping` five times
 * at connect `STARTUP_PING_INTERVAL_MS` apart (TUNED), then every `Welcome.heartbeatMs`; every Pong
 * is a clock sample; no frame for `Welcome.timeoutMs` reports a timeout.
 *
 * Internal module.
 *
 * @module
 */

import type { Ping, Pong } from "../generated/protocol.g.ts";
import type { ClockEstimator } from "./clock_sync.ts";
import type { RealtimeTimers } from "./realtime_types.ts";

/** Pings sent right after the Welcome, for a quick first clock estimate. */
export const STARTUP_PINGS = 5;
/** Interval of the startup Pings (TUNED). */
export const STARTUP_PING_INTERVAL_MS = 200;
/** Pings waiting for a Pong beyond this many are forgotten (oldest first). */
const MAX_PENDING_PINGS = 16;

/** What a heartbeat needs from its client. */
export interface HeartbeatContext {
  readonly now: () => number;
  readonly wallClock: () => number;
  readonly timers: RealtimeTimers;
  readonly clock: ClockEstimator;
  /** Sends a Ping on the connection. */
  sendPing(ping: Ping): void;
  /** No frame arrived for `timeoutMs`. */
  onTimeout(silentMs: number): void;
}

/** The heartbeat of one connection; `stop()` clears its timers. */
export class Heartbeat {
  readonly #context: HeartbeatContext;
  readonly #heartbeatMs: number;
  readonly #timeoutMs: number;
  /** Pings in flight: clientTimeMs (wall) and sentAt (monotonic) pairs, oldest first. */
  readonly #pending: { clientTimeMs: number; sentAt: number }[] = [];
  #pingsSent = 0;
  #lastReceivedAt: number;
  #pingTimer: number | null = null;
  #watchdog: number | null = null;
  #stopped = false;

  constructor(context: HeartbeatContext, heartbeatMs: number, timeoutMs: number) {
    this.#context = context;
    this.#heartbeatMs = heartbeatMs;
    this.#timeoutMs = timeoutMs;
    this.#lastReceivedAt = context.now();
  }

  /** Sends the first Ping and starts the timers. */
  start(): void {
    this.#ping();
    this.#armWatchdog(this.#timeoutMs);
  }

  /** A frame arrived. */
  received(): void {
    this.#lastReceivedAt = this.#context.now();
  }

  /** A Pong arrived: one clock sample when it answers a Ping of this connection. */
  pong(pong: Pong): void {
    const index = this.#pending.findIndex((ping) => ping.clientTimeMs === pong.clientTimeMs);
    if (index < 0) return;
    const [ping] = this.#pending.splice(index, 1);
    this.#context.clock.addSample(
      this.#context.now() - ping.sentAt,
      pong.serverTimeMs,
      ping.clientTimeMs,
    );
  }

  /** Clears the timers; nothing is sent afterwards. */
  stop(): void {
    this.#stopped = true;
    if (this.#pingTimer !== null) this.#context.timers.clearTimeout(this.#pingTimer);
    if (this.#watchdog !== null) this.#context.timers.clearTimeout(this.#watchdog);
    this.#pingTimer = null;
    this.#watchdog = null;
  }

  #ping(): void {
    if (this.#stopped) return;
    const clientTimeMs = Math.round(this.#context.wallClock());
    this.#pending.push({ clientTimeMs, sentAt: this.#context.now() });
    if (this.#pending.length > MAX_PENDING_PINGS) this.#pending.shift();
    this.#pingsSent += 1;
    this.#context.sendPing({ clientTimeMs, rttMs: pingRttMs(this.#context.clock.rttMs) });
    if (this.#stopped) return;
    const delay = this.#pingsSent < STARTUP_PINGS ? STARTUP_PING_INTERVAL_MS : this.#heartbeatMs;
    this.#pingTimer = this.#context.timers.setTimeout(() => {
      this.#pingTimer = null;
      this.#ping();
    }, delay);
  }

  #armWatchdog(delayMs: number): void {
    this.#watchdog = this.#context.timers.setTimeout(() => {
      this.#watchdog = null;
      if (this.#stopped) return;
      const silent = this.#context.now() - this.#lastReceivedAt;
      if (silent >= this.#timeoutMs) this.#context.onTimeout(silent);
      else this.#armWatchdog(this.#timeoutMs - silent);
    }, delayMs);
  }
}

/** `Ping.rttMs` (M10 §12.2): the RTT estimate rounded into 0..60000; 0 before the first sample. */
export function pingRttMs(rttMs: number): number {
  return Number.isFinite(rttMs) ? Math.min(60000, Math.max(0, Math.round(rttMs))) : 0;
}
