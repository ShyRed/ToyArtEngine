/**
 * The dev content-change channel (AST-09, M04 §10.9), browser side: the custom Vite HMR event the
 * content plugin sends when a document, imported file or manifest changes.
 *
 * Production builds never reach this module (D15).
 *
 * @module
 */

import type { Unsubscribe } from "@toyart/core";
import type { AssetId } from "../asset_id.ts";

/** The custom HMR event name. */
export const CONTENT_CHANGED_EVENT = "toyart:content-changed";

/** One changed content file. */
export interface ContentChange {
  readonly id: AssetId;
  /** "/"-normalized, relative to the root. */
  readonly file: string;
  readonly hash: string;
  /** Documents only: the new text (saves a fetch). */
  readonly text?: string;
  readonly removed?: boolean;
}

/** The part of Vite's `import.meta.hot` the channel uses. */
export interface ContentHotChannel {
  on(event: string, listener: (data: ContentChange) => void): void;
  off?(event: string, listener: (data: ContentChange) => void): void;
}

/**
 * Subscribe `listener` to content changes on a Vite hot channel (`import.meta.hot`); returns the
 * unsubscribe function. Without a channel (production, headless) it does nothing.
 */
export function connectContentChanges(
  hot: ContentHotChannel | undefined,
  listener: (change: ContentChange) => void,
): Unsubscribe {
  if (hot === undefined) return () => {};
  hot.on(CONTENT_CHANGED_EVENT, listener);
  return () => hot.off?.(CONTENT_CHANGED_EVENT, listener);
}
