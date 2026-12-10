/**
 * The loading Screen's source of a browser Game after `start()` (M22 §4.4, §13.3), around the
 * Level and prewarm source of `level_prewarm.ts`:
 *
 * - **Fonts:** once a Level load and its warm-up are done, the Screen stays up while the Work
 *   Queue `fonts` has pending loads, for at most {@link FONT_LOAD_WAIT_S}; after that the fallback
 *   shows and the swap happens later. Fonts that load while nothing else loads never show it.
 * - **Level name:** `LoadingProgress.levelNameKey` is `level.<tail>` (the loading Level's Asset ID
 *   without its `level.` prefix), and only when the active String Tables have that key.
 *
 * Allocation-free while nothing changes: a progress with a name is built once per base progress.
 *
 * Internal module.
 *
 * @module
 */

import { FONT_LOAD_WAIT_S, type LoadingProgress } from "@toyart/ui";

/** The String Table key of a Level's display name: `level.<tail>` of its Asset ID or name. */
export function levelNameKeyOf(levelId: string): string {
  return levelId.startsWith("level.") ? levelId : `level.${levelId}`;
}

/** What {@link createGameLoadingSource} reads. */
export interface GameLoadingSourceDeps {
  /** The Level and prewarm source (`createLoadingSource`). */
  readonly base: () => Readonly<LoadingProgress> | null;
  /** The loading Level's Asset ID (the pending one, else the current one), or null. */
  readonly levelId: () => string | null;
  /** The active String Tables (`ui.localization`). */
  readonly strings: { has(key: string): boolean; readonly version: number };
  /** The Work Queue `fonts`. */
  readonly fonts: { pending(): number };
  /** Longest wait for the fonts, seconds; default {@link FONT_LOAD_WAIT_S}. */
  readonly waitS?: number;
  /** Clock in milliseconds; default `performance.now()`. */
  readonly now?: () => number;
}

/** The progress shown while the Screen waits for the fonts. */
const FONTS_PROGRESS: Readonly<LoadingProgress> = /* @__PURE__ */ Object.freeze({
  loadedItems: 1,
  totalItems: 1,
  loadedBytes: 0,
  totalBytes: 0,
  fraction: 1,
});

/** Creates the loading Screen's source of a browser Game (see the module doc). */
export function createGameLoadingSource(
  deps: GameLoadingSourceDeps,
): () => Readonly<LoadingProgress> | null {
  const waitMs = (deps.waitS ?? FONT_LOAD_WAIT_S) * 1000;
  const now = deps.now ?? (() => performance.now());
  /** A Level load or warm-up was seen and has not ended yet (fonts may still hold it). */
  let loading = false;
  let fontsSince: number | null = null;
  // The name key of the last Level id and String Table version.
  let nameOf: string | null = null;
  let nameVersion = -1;
  let nameKey: string | undefined;
  // The last progress with a name, built from `named` with `namedKey`.
  let named: Readonly<LoadingProgress> | null = null;
  let namedKey: string | undefined;
  let withName: Readonly<LoadingProgress> | null = null;

  const progressNow = (): Readonly<LoadingProgress> | null => {
    const progress = deps.base();
    if (progress !== null) {
      loading = true;
      fontsSince = null;
      return progress;
    }
    if (loading && deps.fonts.pending() > 0) {
      const time = now();
      fontsSince ??= time;
      if (time - fontsSince < waitMs) return FONTS_PROGRESS;
    }
    loading = false;
    fontsSince = null;
    return null;
  };
  const currentNameKey = (): string | undefined => {
    const id = deps.levelId();
    if (id !== nameOf || deps.strings.version !== nameVersion) {
      nameOf = id;
      nameVersion = deps.strings.version;
      const key = id === null ? null : levelNameKeyOf(id);
      nameKey = key !== null && deps.strings.has(key) ? key : undefined;
    }
    return nameKey;
  };

  return () => {
    const progress = progressNow();
    if (progress === null) return null;
    const key = currentNameKey();
    if (key === undefined) return progress;
    if (progress !== named || key !== namedKey) {
      named = progress;
      namedKey = key;
      withName = Object.freeze({ ...progress, levelNameKey: key });
    }
    return withName;
  };
}
