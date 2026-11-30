/**
 * The settings mirror (M06 contract §13.3): keeps the Account's copy of the `settings` Data
 * Document in step with Local Settings.
 *
 * - **At sign-in** the Account copy wins when it exists (adopted through
 *   `SettingsStoreInternal.adopt`); otherwise the local document is uploaded.
 * - **Later changes** not caused by an adopt upload canonical text {@link ACCOUNT_SETTINGS_DEBOUNCE_MS}
 *   after the last change; `pagehide` sends a pending upload with `keepalive`.
 * - **Failures** (TAE8001, TAE8002) log one warning per failure streak and retry on the next
 *   change; the Game keeps its local settings (S9).
 *
 * Internal module.
 *
 * @module
 */

import { formatDocument } from "@toyart/assets";
import { isToyArtError, type Logger } from "@toyart/core";
import type { NetClient } from "@toyart/net";
import type { SettingsStoreInternal } from "../settings/settings_store.ts";

/** Delay between the last settings change and its upload (TUNED, contract §13.3). */
export const ACCOUNT_SETTINGS_DEBOUNCE_MS = 1000;

/** The window-like target of `pagehide` (globalThis in browsers). */
export interface PageHideTarget {
  addEventListener(type: "pagehide", listener: () => void): void;
  removeEventListener(type: "pagehide", listener: () => void): void;
}

/** The mirror of one Game. */
export interface SettingsMirror {
  /** "account" once the Account copy was adopted (until sign-out). */
  readonly source: "local" | "account";
  /** True while an upload is scheduled or in flight. */
  readonly pending: boolean;
  /** True when the Account copy was adopted before `markFirstFrame()`. */
  readonly adoptedBeforeFirstFrame: boolean;
  /** GET the Account copy, then adopt it or upload the local document. Never rejects. */
  syncAtSignIn(): Promise<void>;
  /** The first Frame is about to run: later adopts no longer count as "before". */
  markFirstFrame(): void;
  /** Sign-out: drop a scheduled upload; the local settings stay. */
  signedOut(): void;
  /** Logs a failure once per streak (TAE8001/TAE8002 as warnings; TAE8003 is ignored). */
  reportFailure(error: unknown): void;
  /** Sends a scheduled upload now (keepalive), then stops listening. */
  dispose(): void;
}

/** Creates the mirror between `settings` and the signed-in Account of `client`. */
export function createSettingsMirror(
  client: NetClient,
  settings: SettingsStoreInternal,
  log: Logger,
  page: Partial<PageHideTarget> = globalThis as Partial<PageHideTarget>,
): SettingsMirror {
  let source: "local" | "account" = "local";
  let timer: ReturnType<typeof setTimeout> | null = null;
  let uploadsInFlight = 0;
  let adopting = false;
  let firstFrameStarted = false;
  let adoptedBeforeFirstFrame = false;
  let failureLogged = false;

  const reportFailure = (error: unknown) => {
    if (isToyArtError(error, "TAE8003") || failureLogged) return;
    failureLogged = true;
    log.warn(isToyArtError(error) ? error : `Account settings: ${String(error)}`);
  };

  const cancelTimer = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const upload = async (keepalive: boolean): Promise<void> => {
    cancelTimer();
    if (client.auth.account === null) return;
    uploadsInFlight += 1;
    try {
      await client.accountSettings.put(formatDocument(settings.value as never), { keepalive });
      failureLogged = false;
    } catch (error) {
      reportFailure(error);
    } finally {
      uploadsInFlight -= 1;
    }
  };

  const unsubscribe = settings.onChange(() => {
    if (adopting || client.auth.account === null) return;
    cancelTimer();
    timer = setTimeout(() => {
      timer = null;
      void upload(false);
    }, ACCOUNT_SETTINGS_DEBOUNCE_MS);
  });

  const onPageHide = () => {
    if (timer !== null) void upload(true);
  };
  page.addEventListener?.("pagehide", onPageHide);

  return {
    get source() {
      return source;
    },
    get pending() {
      return timer !== null || uploadsInFlight > 0;
    },
    get adoptedBeforeFirstFrame() {
      return adoptedBeforeFirstFrame;
    },
    async syncAtSignIn() {
      try {
        const text = await client.accountSettings.get();
        if (text === null) {
          await upload(false);
          return;
        }
        adopting = true;
        let adopted: boolean;
        try {
          adopted = settings.adopt(text, "account");
        } finally {
          adopting = false;
        }
        if (!adopted) return;
        source = "account";
        if (!firstFrameStarted) adoptedBeforeFirstFrame = true;
      } catch (error) {
        reportFailure(error);
      }
    },
    markFirstFrame() {
      firstFrameStarted = true;
    },
    signedOut() {
      cancelTimer();
      source = "local";
    },
    reportFailure,
    dispose() {
      if (timer !== null) void upload(true);
      cancelTimer();
      unsubscribe();
      page.removeEventListener?.("pagehide", onPageHide);
    },
  };
}
