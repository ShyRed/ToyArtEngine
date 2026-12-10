/**
 * The font budget of `perf:check` (UI-20, M22 contract §4.6): sums the vendored WOFF2 files under
 * `packages/ui/assets/fonts/` (already compressed: bytes, not gzip) and compares them with the
 * budget file's `limits.fonts`:
 *
 * - `preloadBytes`: the files a browser Game preloads at start (the display and body roles' Latin
 *   files: Nunito Latin);
 * - `playerLatinBytes`: every Latin file of the Player fonts (Nunito, Atkinson Hyperlegible Next);
 * - `studioLatinBytes`: every Latin file of the Studio fonts (Inter, JetBrains Mono).
 *
 * Fonts are outside the 80 kB eager JavaScript cap and inside the First Playable Set (§18).
 *
 * @module
 */

import { PLAYER_FONT_FILES } from "../../packages/ui/src/fonts/font_faces.g.ts";
import { STUDIO_FONT_FILES } from "../../packages/ui/src/fonts/studio_font_faces.g.ts";
import { FONT_FAMILIES } from "../../packages/ui/src/fonts/font_families.ts";
import type { FontFaceFile } from "../../packages/ui/src/fonts/font_types.ts";

/** The measured (or allowed) font bytes of §4.6. */
export interface FontSizes {
  readonly preloadBytes: number;
  readonly playerLatinBytes: number;
  readonly studioLatinBytes: number;
}

/** The font tables to measure (tests pass their own). */
export interface FontTables {
  readonly player: readonly FontFaceFile[];
  readonly studio: readonly FontFaceFile[];
}

/** The vendored tables of `@toyart/ui`. */
export const VENDORED_FONT_TABLES: FontTables = {
  player: PLAYER_FONT_FILES,
  studio: STUDIO_FONT_FILES,
};

/** The families preloaded at start: those of the display and body roles. */
const START_FAMILIES = new Set([FONT_FAMILIES.display, FONT_FAMILIES.body]);

/** Bytes of the files that pass `keep` (each file's URL is a `file:` URL under Deno). */
async function sum(
  files: readonly FontFaceFile[],
  keep: (file: FontFaceFile) => boolean,
): Promise<number> {
  let total = 0;
  for (const file of files) if (keep(file)) total += (await Deno.stat(new URL(file.url))).size;
  return total;
}

/** Measures the vendored font files of §4.6. */
export async function measureFonts(tables: FontTables = VENDORED_FONT_TABLES): Promise<FontSizes> {
  return {
    preloadBytes: await sum(
      tables.player,
      (file) => file.preload && START_FAMILIES.has(file.family),
    ),
    playerLatinBytes: await sum(tables.player, (file) => file.subset === "latin"),
    studioLatinBytes: await sum(tables.studio, (file) => file.subset === "latin"),
  };
}

/** Report lines and the problems (each a size above its limit) of a measurement. */
export function compareFonts(
  measured: FontSizes,
  limits: FontSizes,
): { readonly lines: string[]; readonly problems: string[] } {
  const lines: string[] = [];
  const problems: string[] = [];
  for (const key of ["preloadBytes", "playerLatinBytes", "studioLatinBytes"] as const) {
    const line = `fonts ${key}: ${measured[key]} bytes (limit ${limits[key]})`;
    lines.push(line);
    if (measured[key] > limits[key]) problems.push(`${line} is over the limit`);
  }
  return { lines, problems };
}
