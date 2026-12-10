/**
 * The icon sprite's URL (UI-21, M22 contract §5.3, ADR 0139): `toy-icons.svg` is one external SVG
 * of `<symbol id="toy-icon-<name>">` elements, referenced by `<use href>`, so icons cost no
 * JavaScript. The `new URL` with a literal path lets Vite emit the sprite as a hashed asset.
 *
 * @module
 */

import { ICON_NAMES, type IconName } from "./icon_names.g.ts";

/** Hashed URL of toy-icons.svg (`new URL(…, import.meta.url).href`). */
export const ICON_SPRITE_URL: string =
  new URL("../../assets/icons/toy-icons.svg", import.meta.url).href;

/** `${ICON_SPRITE_URL}#toy-icon-${name}`. */
export function iconHref(name: IconName): string {
  return `${ICON_SPRITE_URL}#toy-icon-${name}`;
}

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
