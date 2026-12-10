/**
 * The icon name check of `<toy-icon>` (UI-21, M22 contract §5.2, §5.3, §2.3): whether a name is
 * in the sprite, the nearest known name, and TAE2027 once per unknown name. `<toy-icon>` loads
 * this module through `import()` the first time it renders, so the generated name list and the
 * TAE2027 text stay out of a Game's eager chunks.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { uiAssetErrors } from "../ui_asset_errors.ts";
import { ICON_NAMES, type IconName } from "./icon_names.g.ts";

/** True when `name` is an icon of the sprite. */
export function isIconName(name: string): name is IconName {
  return (ICON_NAMES as readonly string[]).includes(name);
}

/** Levenshtein distance of two short strings. */
function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[b.length];
}

/** The icon name closest to `name` (edit distance ≤ 3), or null (for TAE2027). */
export function nearestIconName(name: string): IconName | null {
  let best: IconName | null = null;
  let bestDistance = 4;
  for (const candidate of ICON_NAMES) {
    const d = distance(name, candidate);
    if (d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best;
}

/** Names already reported with TAE2027 (one module instance per window). */
const reported = new Set<string>();

/** Logs TAE2027 for `name` once. */
export function reportUnknownIcon(name: string): void {
  if (reported.has(name)) return;
  reported.add(name);
  getLogger("ui").warn(uiAssetErrors.unknownIcon({ name, nearest: nearestIconName(name) }));
}
