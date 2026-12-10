/**
 * Engine wiring of `@toyart/net` (M06 contract §13.2, §13.3): the `net` Resource's client, the
 * session restore in `game.start()` and the settings mirror.
 *
 * - `createGameNetClient` builds `game.net` from `serverUrl` and `account` (browser Games: on by
 *   default, same origin; headless Games: only with `account.enabled` and a `serverUrl`).
 * - `start()` calls `beginRestore()` first and awaits `beforeFirstFrame()` right before the first
 *   Frame: restore through the refresh cookie → Account settings → adopt or upload, raced against
 *   `restoreTimeoutMs`. A timeout or an unreachable server leaves the local settings (S9); work
 *   still in flight may finish later and adopt then (logged once at info).
 * - Every later sign-in (guest, register, login, a different Account) syncs the settings again;
 *   upgrade keeps the Account, so nothing is re-synced.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, isToyArtError, type World } from "@toyart/core";
import {
  type AccountInfo,
  createNetClient,
  type NetClient,
  type NetClientOptions,
} from "@toyart/net";
import type {
  AccountOptions,
  GameOptionsBase,
  HeadlessGameOptions,
  RealtimeClientSeams,
} from "../game_options.ts";
import { type AccessTokenTracker, createAccessTokenTracker } from "./realtime_token.ts";
import type { SettingsStoreInternal } from "../settings/settings_store.ts";
import {
  createSettingsMirror,
  type PageHideTarget,
  type SettingsMirror,
} from "./settings_mirror.ts";

/** Default longest wait in start() for restore plus Account settings (TUNED, §13.2). */
export const DEFAULT_RESTORE_TIMEOUT_MS = 1500;

/** What `__toyart.net()` reports (JSON). */
export interface NetStatus {
  readonly serverUrl: string;
  readonly account: AccountInfo | null;
  readonly settingsSource: "local" | "account";
  /** True when the Account settings were adopted before Frame 1 ran. */
  readonly appliedBeforeFirstFrame: boolean;
  readonly pendingSettingsUpload: boolean;
}

/**
 * How the start-up sign-in ended (M09 §11.3): "answered" (the Game server answered, with or
 * without a session), "unavailable" (no Game server: TAE8001, e.g. Vite alone) or "skipped"
 * (`account.restore` is false).
 */
export type RestoreOutcome = "answered" | "unavailable" | "skipped";

/** The net wiring of one Game. */
export interface NetGlue {
  readonly client: NetClient;
  /**
   * Starts restore → Account settings (start(), before the Plugins load). Once per Game. With
   * `tabGuest` (M09 §12, `#tab-guest` in dev and automation builds) it skips the cookie restore and
   * signs in a tab-scoped guest (`guest({ persistent: false })`) instead.
   */
  beginRestore(options?: { readonly tabGuest?: boolean }): void;
  /** How the start-up sign-in ended; "skipped" when it never began. Never rejects. */
  restoreOutcome(): Promise<RestoreOutcome>;
  /** Waits for the restore, at most `restoreTimeoutMs` after it began; never rejects. */
  beforeFirstFrame(): Promise<void>;
  /** The automation snapshot. */
  status(): NetStatus;
  /** Stops listeners and timers (a pending upload is sent with keepalive); keeps the session. */
  dispose(): void;
}

/**
 * The `net` Resource's value: a client, or null when disabled. A browser Game without an explicit
 * `account.enabled` or `serverUrl` and without a page origin (a test DOM) gets null instead of
 * TAE8006; an explicit request for a client throws TAE8006 for a missing or invalid URL.
 */
export function createGameNetClient(
  options: GameOptionsBase,
  kind: "browser" | "headless",
): NetClient | null {
  const enabled = options.account?.enabled ?? kind === "browser";
  if (!enabled) return null;
  const net = kind === "headless" ? (options as HeadlessGameOptions).net : undefined;
  const explicit = options.account?.enabled === true || options.serverUrl !== undefined;
  try {
    const tracker = createAccessTokenTracker(net?.fetch);
    const client = createNetClient({
      serverUrl: options.serverUrl,
      fetch: tracker.fetch,
      ...sessionClockOf(net?.realtime),
    });
    trackers.set(client, tracker);
    return client;
  } catch (error) {
    if (!explicit && isToyArtError(error, "TAE8006")) return null;
    throw error;
  }
}

/**
 * The HTTP session's clock from the realtime seams (M24 §6.2): a Test Room's fake wall clock and
 * timers time the Access Token too, so nothing on the network path reads the wall clock.
 */
function sessionClockOf(
  realtime: RealtimeClientSeams | undefined,
): Pick<NetClientOptions, "clock"> {
  const wallClock = realtime?.wallClock;
  const timers = realtime?.timers;
  return wallClock === undefined || timers === undefined ? {} : { clock: { wallClock, timers } };
}

const glues = new WeakMap<World, NetGlue>();
const trackers = new WeakMap<NetClient, AccessTokenTracker>();

/** The access tokens seen by a client `createGameNetClient` made (M09 §11.3), else undefined. */
export function accessTokenTrackerOf(client: NetClient): AccessTokenTracker | undefined {
  return trackers.get(client);
}

/** The net wiring of `world`'s Game, or undefined when `game.net` is null. */
export function netGlueOf(world: World): NetGlue | undefined {
  return glues.get(world);
}

/**
 * Wires `client` to the Game of `world` (createGame, after the settings store is attached).
 * `startup.tabGuest` (M09 §12) is what `beginRestore()` does without options.
 */
export function installNetGlue(
  world: World,
  client: NetClient,
  settings: SettingsStoreInternal,
  account: AccountOptions = {},
  page?: Partial<PageHideTarget>,
  startup: { readonly tabGuest?: boolean } = {},
): NetGlue {
  const log = getLogger("net");
  const restoreTimeoutMs = account.restoreTimeoutMs ?? DEFAULT_RESTORE_TIMEOUT_MS;
  const mirror: SettingsMirror | null = account.syncSettings === false
    ? null
    : createSettingsMirror(client, settings, log, page);
  let lastAccountId: string | null = null;
  let sync: Promise<void> = Promise.resolve();
  let restore: Promise<void> | null = null;
  let outcome: RestoreOutcome = "skipped";
  let restoreStartedAt = 0;
  let restoreDone = false;
  let restoreLate = false;

  const stopListening = client.auth.onChange((signedIn) => {
    if (signedIn === null) {
      lastAccountId = null;
      mirror?.signedOut();
      return;
    }
    if (signedIn.id === lastAccountId) return; // refresh or upgrade: the same Account
    lastAccountId = signedIn.id;
    if (mirror !== null) sync = mirror.syncAtSignIn();
  });

  const glue: NetGlue = {
    client,
    beginRestore(options = startup) {
      const tabGuest = options.tabGuest === true;
      if ((account.restore === false && !tabGuest) || restore !== null) return;
      restoreStartedAt = performance.now();
      restore = (async () => {
        try {
          const restored = tabGuest
            ? await client.auth.guest({ persistent: false })
            : await client.auth.restore();
          outcome = "answered";
          if (restored !== null) await sync;
        } catch (error) {
          // TAE8001: no Game server answered; any other error is an answer (a problem).
          if (outcome !== "answered") {
            outcome = isToyArtError(error, "TAE8001") ? "unavailable" : "answered";
          }
          if (mirror !== null) mirror.reportFailure(error);
          else if (isToyArtError(error)) log.warn(error);
        } finally {
          restoreDone = true;
          if (restoreLate) {
            log.info("The session restore finished after the first Frame; settings applied late.");
          }
        }
      })();
    },
    async restoreOutcome() {
      if (restore !== null) await restore;
      return outcome;
    },
    async beforeFirstFrame() {
      if (restore !== null && !restoreDone) {
        const remaining = Math.max(0, restoreTimeoutMs - (performance.now() - restoreStartedAt));
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<void>((resolve) => {
          timer = setTimeout(resolve, remaining);
        });
        await Promise.race([restore, timeout]);
        clearTimeout(timer);
        restoreLate = !restoreDone;
      }
      mirror?.markFirstFrame();
    },
    status() {
      const signedIn = client.auth.account;
      return {
        serverUrl: client.serverUrl,
        account: signedIn === null ? null : { ...signedIn, roles: [...signedIn.roles] },
        settingsSource: mirror?.source ?? "local",
        appliedBeforeFirstFrame: mirror?.adoptedBeforeFirstFrame ?? false,
        pendingSettingsUpload: mirror?.pending ?? false,
      };
    },
    dispose() {
      glues.delete(world);
      stopListening();
      mirror?.dispose();
      client.dispose();
    },
  };
  glues.set(world, glue);
  return glue;
}
