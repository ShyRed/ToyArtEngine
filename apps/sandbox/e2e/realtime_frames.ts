/**
 * Socket timing for e2e tests: decodes every frame a page's realtime socket (`/ws`) sends and
 * receives, and resolves when the first frame a predicate accepts goes by. Playwright reports a
 * frame when the page's main thread handles it, whatever the page's frame rate: a page that runs
 * only a few Frames per second still gets times close to the wire, but a received frame waits
 * for any long task in progress (a page blocked for 2 s reported a frame the server sent 0.3 s
 * into the block at 2.0 s). A budget of the server's delivery times the receiving side with a
 * protocol-level client instead (`critical.e2e.ts`).
 *
 * @module
 */

import type { Page } from "playwright";
import {
  decodeMessage,
  decodeMessageJson,
} from "../../../packages/net/src/generated/protocol_codec.g.ts";

/** A decoded protocol message of a realtime socket. */
export type RealtimeMessage = ReturnType<typeof decodeMessage>;

/** Which way a frame went: `sent` by the page, or `received` from the server. */
export type FrameDirection = "sent" | "received";

/** A matched frame: when this process saw it (`Date.now()`) and the decoded message. */
export interface TimedFrame {
  readonly at: number;
  readonly message: RealtimeMessage;
}

type Listener = (message: RealtimeMessage, direction: FrameDirection) => void;

const listenersByPage = new WeakMap<Page, Set<Listener>>();

/** Wait for a matching frame at most this long, ms. */
const FRAME_TIMEOUT_MS = 10_000;

/** Starts decoding the page's realtime socket frames. Call once per page, before it connects. */
export function tapFrames(page: Page): void {
  const listeners = new Set<Listener>();
  listenersByPage.set(page, listeners);
  page.on("websocket", (socket) => {
    if (!new URL(socket.url()).pathname.endsWith("/ws")) return;
    const forward = (payload: string | Uint8Array, direction: FrameDirection) => {
      if (listeners.size === 0) return;
      let message: RealtimeMessage;
      try {
        message = typeof payload === "string"
          ? decodeMessageJson(payload)
          : decodeMessage(new Uint8Array(payload));
      } catch {
        return; // not a protocol frame
      }
      for (const listener of [...listeners]) listener(message, direction);
    };
    socket.on("framesent", ({ payload }) => forward(payload, "sent"));
    socket.on("framereceived", ({ payload }) => forward(payload, "received"));
  });
}

/**
 * Resolves with the first frame in `direction` that `match` accepts, from now on. Rejects after
 * 10 s. The page must have been tapped with {@link tapFrames}.
 */
export function nextFrame(
  page: Page,
  direction: FrameDirection,
  match: (message: RealtimeMessage) => boolean,
): Promise<TimedFrame> {
  const listeners = listenersByPage.get(page);
  if (listeners === undefined) return Promise.reject(new Error("tapFrames(page) was not called"));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      listeners.delete(listener);
      reject(new Error(`no matching ${direction} frame within ${FRAME_TIMEOUT_MS} ms`));
    }, FRAME_TIMEOUT_MS);
    const listener: Listener = (message, seen) => {
      if (seen !== direction || !match(message)) return;
      listeners.delete(listener);
      clearTimeout(timer);
      resolve({ at: Date.now(), message });
    };
    listeners.add(listener);
  });
}
