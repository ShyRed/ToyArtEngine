/**
 * The positions a Soak Bot sent (M18 contract §16.3), by the server time it estimated when sending,
 * for the desync rounds: a position another bot saw must be one of them. The history keeps
 * {@link SENT_HISTORY_MS}; a window that reaches back past what was dropped cannot be judged, so
 * {@link SentHistory.nearest} answers null for it instead of a distance to a later position.
 *
 * @module
 */

/** How long a bot remembers what it sent, ms (covers latency, jitter and loss retransmits). */
export const SENT_HISTORY_MS = 30_000;

/** A position the bot sent, at the server time it estimated when sending. */
export interface SentPosition {
  readonly serverTimeMs: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A position to compare. */
export interface HistoryPosition {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** The sent positions of one bot, oldest first. */
export class SentHistory {
  readonly #sent: SentPosition[] = [];
  /** The server time of the newest dropped entry; -Infinity while nothing was dropped. */
  #droppedUntilMs = -Infinity;

  /** Records a sent position and drops what is older than {@link SENT_HISTORY_MS} before it. */
  record(position: SentPosition): void {
    this.#sent.push(position);
    const oldest = position.serverTimeMs - SENT_HISTORY_MS;
    while (this.#sent.length > 0 && this.#sent[0].serverTimeMs < oldest) {
      this.#droppedUntilMs = this.#sent.shift()!.serverTimeMs;
    }
  }

  /**
   * The distance from `position` to the nearest position sent between `serverTimeMs - beforeMs`
   * and `serverTimeMs + afterMs`; null when none was sent then, or when entries of that window may
   * have been dropped already (the position seen may be one of them).
   */
  nearest(
    position: HistoryPosition,
    serverTimeMs: number,
    beforeMs: number,
    afterMs: number,
  ): number | null {
    const from = serverTimeMs - beforeMs;
    if (from <= this.#droppedUntilMs) return null;
    let best: number | null = null;
    for (const sent of this.#sent) {
      if (sent.serverTimeMs < from || sent.serverTimeMs > serverTimeMs + afterMs) continue;
      const distance = Math.hypot(sent.x - position.x, sent.y - position.y, sent.z - position.z);
      if (best === null || distance < best) best = distance;
    }
    return best;
  }
}
