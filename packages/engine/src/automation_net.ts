/**
 * Automation additions of M06 (contract §13.3; `ToyArtAutomation` stays `version: 1`): the net
 * client's state and its sign-in methods, so e2e tests drive Accounts without a UI. Everything
 * that crosses it is JSON. `updateSettings` (M05, `automation_ui.ts`) changes settings.
 *
 * @module
 */

import { type AccountInfo, netErrors } from "@toyart/net";
import type { AutomationHost } from "./automation.ts";
import { netGlueOf, type NetStatus } from "./net/net_glue.ts";

/** The sign-in methods `netAuth` can call. */
export type NetAuthMethod = "guest" | "register" | "login" | "upgrade" | "logout";

/** Arguments of `netAuth`: `displayName` for guest; username, password (and displayName) otherwise. */
export interface NetAuthArgs {
  readonly username?: string;
  readonly password?: string;
  readonly displayName?: string;
}

/** The M06 automation methods (merged into ToyArtAutomation). */
export interface NetAutomation {
  /** The net client's state (`settingsSource`, `appliedBeforeFirstFrame`, ...), or null when `game.net` is null. */
  net(): NetStatus | null;
  /** Calls `game.net.auth[method](args)`; resolves to the signed-in Account (null after logout). */
  netAuth(method: NetAuthMethod, args?: NetAuthArgs): Promise<AccountInfo | null>;
}

/** A JSON copy of an Account. */
function accountCopy(account: AccountInfo): AccountInfo {
  return { ...account, roles: [...account.roles] };
}

/** Builds the M06 automation methods of the Game behind `host`. */
export function createNetAutomation(host: AutomationHost): NetAutomation {
  const { game } = host;
  return {
    net() {
      host.assertUsable("__toyart.net()");
      return netGlueOf(game.world)?.status() ?? null;
    },
    async netAuth(method, args = {}) {
      host.assertUsable("__toyart.netAuth()");
      const net = game.net;
      if (net === null) {
        throw netErrors.serverUnavailable({
          serverUrl: "(none)",
          reason: "game.net is null (account.enabled is false)",
        });
      }
      const credentials = {
        username: args.username ?? "",
        password: args.password ?? "",
        ...(args.displayName === undefined ? {} : { displayName: args.displayName }),
      };
      switch (method) {
        case "guest":
          return accountCopy(
            await net.auth.guest(
              args.displayName === undefined ? {} : { displayName: args.displayName },
            ),
          );
        case "register":
          return accountCopy(await net.auth.register(credentials));
        case "login":
          return accountCopy(
            await net.auth.login({
              username: credentials.username,
              password: credentials.password,
            }),
          );
        case "upgrade":
          return accountCopy(await net.auth.upgrade(credentials));
        case "logout":
          await net.auth.logout();
          return null;
        default:
          throw new TypeError(`__toyart.netAuth: unknown method "${String(method)}"`);
      }
    },
  };
}
