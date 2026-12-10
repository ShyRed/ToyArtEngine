/**
 * A fast macrotask turn for the fake clock of a Test Room (M24 §6.2): one `MessageChannel`
 * message. Like `setTimeout(0)` it runs after every pending microtask (the fake sockets deliver
 * through microtasks), but it does not wait for the timer resolution (about 15 ms on Windows),
 * so a Test Room steps its clients in milliseconds per server Tick.
 *
 * Internal module.
 *
 * @module
 */

/** A turn source; close it when done (an open port keeps the process alive). */
export interface FastTurn {
  /** Resolves on the next macrotask turn. */
  turn(): Promise<void>;
  /** Releases the channel; later turns fall back to `setTimeout(0)`. */
  close(): void;
}

/** Creates a {@link FastTurn}. */
export function createFastTurn(): FastTurn {
  let channel: MessageChannel | null = new MessageChannel();
  const waiting: (() => void)[] = [];
  channel.port1.onmessage = () => waiting.shift()?.();
  return {
    turn() {
      return new Promise<void>((resolve) => {
        if (channel === null) {
          setTimeout(resolve, 0);
          return;
        }
        waiting.push(resolve);
        channel.port2.postMessage(0);
      });
    },
    close() {
      if (channel === null) return;
      channel.port1.close();
      channel.port2.close();
      channel = null;
      for (const resolve of waiting.splice(0)) resolve();
    },
  };
}
