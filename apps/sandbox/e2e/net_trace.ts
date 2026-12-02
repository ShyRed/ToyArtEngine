/**
 * A realtime trace of one e2e page for failure reports: when its `/ws` sockets opened and closed,
 * how many frames it sent and received per second, and its `[net]` log lines. A test prints
 * `summary()` when it fails, so a CI-only stall (a page that stops sending Pings, a socket the
 * server closes for silence) shows when it started.
 *
 * @module
 */

import type { BrowserContext, Page } from "playwright";

/** At most this many events are kept (the oldest are dropped). */
const MAX_EVENTS = 400;

/** A page's realtime trace. */
export interface NetTrace {
  /** The trace as text, one event per line, seconds since the trace started. */
  summary(): string;
}

/** Starts tracing `page`'s realtime sockets and `[net]` log lines. */
export function traceNet(page: Page, label: string): NetTrace {
  const start = Date.now();
  const events: string[] = [];
  const add = (text: string) => {
    events.push(`${((Date.now() - start) / 1000).toFixed(1)}s ${text}`);
    if (events.length > MAX_EVENTS) events.shift();
  };
  /** Frames per socket and direction in the current second, flushed when the second changes. */
  let second = -1;
  let counts = new Map<string, number>();
  const flush = () => {
    if (counts.size === 0) return;
    add([...counts].map(([key, count]) => `${key}×${count}`).join(" "));
    counts = new Map();
  };
  const count = (key: string) => {
    const now = Math.floor((Date.now() - start) / 1000);
    if (now !== second) {
      flush();
      second = now;
    }
    counts.set(key, (counts.get(key) ?? 0) + 1);
  };
  let sockets = 0;
  page.on("websocket", (socket) => {
    if (!new URL(socket.url()).pathname.endsWith("/ws")) return;
    const id = `ws${++sockets}`;
    add(`${id} open`);
    socket.on("framesent", () => count(`${id} sent`));
    socket.on("framereceived", () => count(`${id} received`));
    socket.on("close", () => {
      flush();
      add(`${id} closed`);
    });
  });
  page.on("console", (message) => {
    const text = message.text();
    if (text.startsWith("[net]")) add(`${message.type()}: ${text.slice(0, 200)}`);
    else if (text.startsWith("[net-trace]")) add(text.slice(0, 1200));
  });
  return {
    summary() {
      flush();
      return `--- realtime trace of ${label} ---\n${events.join("\n")}`;
    },
  };
}

/**
 * Makes every page of `context` log why its `/ws` sockets close, as `[net-trace]` console lines a
 * {@link traceNet} trace keeps: each `close()` the page calls (code, reason and the caller's stack)
 * and each `close` event (code, reason, clean or not). Call it before the context opens a page.
 */
export async function traceSocketCloses(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const Native = globalThis.WebSocket;
    const isRealtime = (url: string | URL) => new URL(url, location.href).pathname.endsWith("/ws");
    class TracedWebSocket extends Native {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        if (!isRealtime(url)) return;
        this.addEventListener("close", (event) => {
          console.info(
            `[net-trace] socket closed: code ${event.code}${
              event.reason === "" ? "" : ` "${event.reason}"`
            }, clean ${event.wasClean}`,
          );
        });
      }
      override close(code?: number, reason?: string): void {
        if (isRealtime(this.url)) {
          const stack = (new Error().stack ?? "").split("\n").slice(2, 9).join(" | ");
          console.info(`[net-trace] close(${code ?? ""}, "${reason ?? ""}") called at ${stack}`);
        }
        super.close(code, reason);
      }
    }
    globalThis.WebSocket = TracedWebSocket;
  });
}
