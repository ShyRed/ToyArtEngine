/**
 * "Did you mean" suggestions for unknown names (Components, Resources, events, Systems, fields).
 *
 * @module
 */

/** Largest edit distance that still counts as a likely typo. */
const MAX_DISTANCE = 2;
/** Most suggestions returned. */
const MAX_SUGGESTIONS = 3;

/**
 * Closest names by edit distance (<= 2), at most 3.
 *
 * The distance is the optimal string alignment distance: insertions, deletions, substitutions and
 * swaps of two neighbouring characters each cost 1. Results are sorted by distance, then by their
 * order in `candidates`. Duplicates are returned once.
 */
export function didYouMean(name: string, candidates: readonly string[]): string[] {
  const scored: { candidate: string; distance: number; index: number }[] = [];
  const seen = new Set<string>();
  candidates.forEach((candidate, index) => {
    if (seen.has(candidate)) return;
    seen.add(candidate);
    const distance = editDistance(name, candidate);
    if (distance <= MAX_DISTANCE) scored.push({ candidate, distance, index });
  });
  scored.sort((a, b) => a.distance - b.distance || a.index - b.index);
  return scored.slice(0, MAX_SUGGESTIONS).map((entry) => entry.candidate);
}

/** Optimal string alignment distance between `a` and `b`. */
function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > MAX_DISTANCE) return MAX_DISTANCE + 1;
  // rows[i][j] = distance between the first i characters of a and the first j characters of b.
  const rows: number[][] = [];
  for (let i = 0; i <= a.length; i++) {
    rows.push(new Array<number>(b.length + 1).fill(0));
    rows[i][0] = i;
  }
  for (let j = 0; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const substitution = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + substitution,
      );
      const swapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1];
      if (swapped) best = Math.min(best, rows[i - 2][j - 2] + 1);
      rows[i][j] = best;
    }
  }
  return rows[a.length][b.length];
}

/** `"a"`, `"a" or "b"`, `"a", "b" or "c"`: names quoted and joined for error messages. */
export function quoteList(names: readonly string[]): string {
  const quoted = names.map((name) => `"${name}"`);
  if (quoted.length <= 1) return quoted.join("");
  return `${quoted.slice(0, -1).join(", ")} or ${quoted[quoted.length - 1]}`;
}

/**
 * The did-you-mean suffix every error message uses, or "" without candidates. Two forms, as the M01
 * contract's §10 messages show: `"sentence"` (default) ends a `Why:` line,
 * `' Did you mean "a" or "b"?'`; `"inline"` ends a validation problem,
 * `' (did you mean "a" or "b"?)'`.
 */
export function formatDidYouMean(
  candidates: readonly string[] | undefined,
  form: "sentence" | "inline" = "sentence",
): string {
  if (candidates === undefined || candidates.length === 0) return "";
  const list = quoteList(candidates);
  return form === "sentence" ? ` Did you mean ${list}?` : ` (did you mean ${list}?)`;
}
