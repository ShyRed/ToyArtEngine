/**
 * Helpers that keep the `template:smoke` browser step inside the CI job budget (M07 §10.2): the
 * Game server output streamed line by line with a prefix, and one overall deadline that caps every
 * wait. A hang is then reported by the script, and a job GitHub cancels still shows the output.
 *
 * @module
 */

/** Turns output chunks into complete lines, each starting with a prefix. */
export interface LinePrefixer {
  /** Adds a chunk; returns the complete lines it finished (with prefix and "\n"), or "". */
  push(chunk: string): string;
  /** Returns the unfinished last line (with prefix and "\n"), or "" when there is none. */
  flush(): string;
}

/** A {@link LinePrefixer} for `prefix` (for example `"[game] "`); "\r\n" counts as one break. */
export function createLinePrefixer(prefix: string): LinePrefixer {
  let pending = "";
  return {
    push(chunk) {
      pending += chunk;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? "";
      return lines.map((line) => `${prefix}${line}\n`).join("");
    },
    flush() {
      const rest = pending;
      pending = "";
      return rest === "" ? "" : `${prefix}${rest}\n`;
    },
  };
}

/**
 * The timeout for the next wait: `capMs`, shortened to the time left before `deadline`. Throws
 * once the deadline has passed, so no wait gets 0 (Playwright reads 0 as "no timeout").
 */
export function timeoutWithin(deadline: number, now: number, capMs: number): number {
  const left = deadline - now;
  if (left <= 0) throw new Error(`the browser step ran out of its time budget`);
  return Math.min(capMs, left);
}
