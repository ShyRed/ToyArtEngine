/**
 * Command palette ranking (EDT-18, M08 §16.3): fuzzy subsequence matching ranked by match start
 * and gaps, recent commands first. Pure.
 *
 * @module
 */

/** A subsequence match: lower `score` ranks higher. */
export interface FuzzyMatch {
  /** Indices of the matched characters in the text. */
  readonly positions: readonly number[];
  /** Match start plus the sum of gaps between matched characters. */
  readonly score: number;
}

/**
 * Matches `query` as a case-insensitive subsequence of `text`, preferring the earliest start and
 * then the tightest run. null when it is not a subsequence. The empty query matches with score 0.
 */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const q = query.trim().toLowerCase();
  if (q === "") return { positions: [], score: 0 };
  const t = text.toLowerCase();
  let best: FuzzyMatch | null = null;
  // Try every start position of the first character; greedy forward from each.
  for (let start = t.indexOf(q[0]); start !== -1; start = t.indexOf(q[0], start + 1)) {
    const positions = [start];
    let at = start;
    for (let i = 1; i < q.length; i++) {
      at = t.indexOf(q[i], at + 1);
      if (at === -1) break;
      positions.push(at);
    }
    if (positions.length < q.length) break;
    let gaps = 0;
    for (let i = 1; i < positions.length; i++) gaps += positions[i] - positions[i - 1] - 1;
    const score = start + gaps;
    if (best === null || score < best.score) best = { positions, score };
  }
  return best;
}

/** A ranked palette entry. */
export interface RankedCommand<C> {
  readonly command: C;
  readonly match: FuzzyMatch;
}

/**
 * Commands matching `query`, best first: score, then recency (`recent`, most recent first), then
 * title. With an empty query, recent commands come first in recency order, then the rest by title.
 */
export function rankCommands<C extends { readonly id: string; readonly title: string }>(
  commands: readonly C[],
  query: string,
  recent: readonly string[] = [],
): RankedCommand<C>[] {
  const recency = (id: string) => {
    const at = recent.indexOf(id);
    return at === -1 ? Infinity : at;
  };
  const ranked: RankedCommand<C>[] = [];
  for (const command of commands) {
    const match = fuzzyMatch(query, command.title);
    if (match !== null) ranked.push({ command, match });
  }
  ranked.sort((a, b) =>
    a.match.score - b.match.score ||
    recency(a.command.id) - recency(b.command.id) ||
    a.command.title.localeCompare(b.command.title, "en")
  );
  return ranked;
}

/** Most recent commands the palette keeps. */
export const RECENT_COMMANDS = 8;

/** `recent` with `id` moved to the front, at most {@link RECENT_COMMANDS} long. */
export function rememberCommand(recent: readonly string[], id: string): string[] {
  return [id, ...recent.filter((other) => other !== id)].slice(0, RECENT_COMMANDS);
}
